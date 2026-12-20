import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdtempSync, rmSync, symlinkSync, mkdirSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { json, load, validate, type Project } from '../src/pipeline/content';
import { timeline, answer } from '../src/timeline';
import { localScript, parseLines } from '../src/providers/deepseek';
import { parseVocabulary, parseOneWord, replaceOneWord, vocabulary } from '../src/providers/vocabulary';
import { wordHistory } from '../src/providers/word-history';
import { savedScript, rememberScript } from '../src/pipeline/saved-script';
import { saveEpisode, state } from '../src/web/session';

function fixture(id: string): Project {
  const raw = json('tests/fixtures/' + id + '.json');
  const path = 'themes/' + raw.theme;
  return {raw, path, themeId: raw.theme, theme: json(path+'/theme.json'), questions: validate(raw,id)};
}
const p = fixture('read-001');
const second = fixture('read-002');
test('两套主题，所有词长与目标位置，七段朗读，逐帧检查', () => {
  assert.notEqual(p.themeId,second.themeId);
  for (const project of [p, second]) {
    const { lines } = localScript(project);
    const { scenes, cues, frames } = timeline(project.questions, [90,20,210,44,90,100,160], 1, lines);
    assert.equal(cues.length, 7);
    assert.ok(scenes[0].start >= cues[0].end);
    for (const [i,s] of scenes.entries()) {
      assert.equal(s.letters.length, [...s.word].length);
      assert.equal(s.reveal - s.start,90);
      assert.equal(s.hint - s.reveal,9);
      assert.equal(s.voice - s.hint,45);
      assert.equal(s.hold,s.voice);
      assert.equal(cues[i+1].start,s.voice);
      assert.equal(cues[i+1].text, answer(s));
      assert.equal(s.end, Math.max(s.voice + 75, cues[i+1].end + 12));
      if (i) assert.equal(s.start, scenes[i-1].end);
    }
    assert.ok(frames >= cues[6].end && frames >= scenes[4].end + 90);
  }
  assert.equal(answer(p.questions[4]), '杳，杳无音讯。');
  assert.equal(p.questions[4].pinyin[0], 'yǎo');
  assert.throws(() => parseLines(p, JSON.stringify({opening:'先看尴尬。',closing:'怎么样？'})), /泄露/);
});

test('答案显示两秒半，长音频完整保留，释义长度不改变换题时间', () => {
  const questions = p.questions.map(q => ({ ...q, meaning: '释'.repeat(44) }));
  const { scenes, cues } = timeline(questions, [38, 62, 63, 64, 210]);
  assert.deepEqual(scenes.map(s => s.end - s.hold), [75, 75, 75, 76, 222]);
  assert.deepEqual(scenes.map((s, i) => s.end - cues[i].end), [37, 13, 12, 12, 12]);
  assert.ok(scenes.every(s => s.voice - s.start === 90 + 9 + 45));
});

test('目标字、索引、重复、错音、缺项及正式审核门槛', () => {
  const raw = () => structuredClone(p.raw);
  const wrong = raw();
  wrong.items[0].targetIndex = 0;
  assert.throws(() => validate(wrong,wrong.id), /位置/);
  const duplicate = raw();
  duplicate.items[1] = {...duplicate.items[0],id:'q2',word:'真尴尬',targetIndex:2,
    entry:{pos:'形容词',examples:['真的真尴尬','今天真尴尬。'],english:'awkward'}};
  assert.throws(() => validate(duplicate,duplicate.id), /重复目标字/);
  const polyphone = raw();
  polyphone.items[1] = {...polyphone.items[1],word:'银行',target:'行',targetIndex:1,
    meaning:'经营存款、贷款和汇兑等业务的金融机构。',
    entry:{pos:'名词',examples:['商业银行','他在银行工作。'],english:'bank'}};
  const polyphoneQuestions = validate(polyphone,polyphone.id);
  assert.equal(polyphoneQuestions[1].target,'行');
  assert.equal(polyphoneQuestions[1].pinyin[1],'háng');
  const missing = raw();
  delete missing.items[0].entry;
  assert.throws(() => validate(missing,missing.id), /词性/);
  const py = raw();
  py.items[0].pinyin = ['gān','gā'];
  assert.throws(() => validate(py,py.id), /readingNote/);
  assert.throws(() => validate(p.raw,p.raw.id,true), /checked/);
  const longest = raw();
  longest.items[0].meaning = '字'.repeat(60);
  validate(longest,longest.id);
  const longEntry = raw();
  longEntry.items[0].entry = {
    ...longEntry.items[0].entry!,
    examples: ['真的真尴尬场面','认错人以后他尴尬地笑了笑还想解释。'],
  };
  validate(longEntry, longEntry.id);
});

const rows = p.raw.items.map(x => ({...x, entry:x.entry!, focus:x.target+'离开原词不易认出',meaning:'用来表示日常生活中常见的一种状态或情形。'}));
test('候选按完整词去重，不足时保留合格候选', () => {
  const payload = JSON.stringify({items:rows});
  assert.equal(parseVocabulary(payload,new Set()).items.length,5);
  const partial = parseVocabulary(payload,new Set(['尴尬']));
  assert.equal(partial.items.length,4);
  assert.equal(partial.rejected['重复'],1);
  assert.throws(() => parseOneWord(JSON.stringify({item:rows[0]}),new Set(['尴尬'])));
  assert.equal(parseVocabulary(payload,new Set(['尬'])).items.length,5);
});

test('模拟 DeepSeek、采用历史、制作台保存目标和稿件复用', async () => {
  const cwd=process.cwd(), dir=mkdtempSync(join(tmpdir(),'recall-test-'));
  const fetchOld=globalThis.fetch;
  const env={...process.env};
  try {
    process.chdir(dir);
    for (const name of ['node_modules','themes']) symlinkSync(join(cwd,name),name);
    mkdirSync('content/episodes',{recursive:true});
    copyFileSync(join(cwd,'tests/fixtures/read-002.json'),'content/episodes/read-002.json');
    process.env.DEEPSEEK_API_KEY='mock';
    writeFileSync('.env','DEEPSEEK_API_KEY=mock');
    let exclude: string[] = [];
    globalThis.fetch=async (_,init) => {
      exclude = JSON.parse(JSON.parse(String(init?.body)).messages[1].content).exclude;
      return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify({items:rows})}}]});
    };
    const draw=await vocabulary('');
    assert.equal(wordHistory().length,5);
    assert.ok(exclude.includes('葡') && exclude.includes('葡萄'));
    await vocabulary('日常');
    assert.ok(!exclude.includes('尬') && !exclude.includes('尴尬'));
    const items=draw.items;
    saveEpisode('read-003',items.map(x=>x.word),'ink-paper',true,items.map(x=>x.meaning),draw.id,items.map(x=>x.entry),items.map(x=>x.targetIndex));
    const project=load('read-003');
    assert.equal(wordHistory().length,10);
    await assert.rejects(vocabulary(''), /五道可用的新题/);
    assert.ok(exclude.includes('尬') && exclude.includes('尴尬'));
    await assert.rejects(replaceOneWord(),/已出现/);
    assert.ok(exclude.includes('蹈') && exclude.includes('手舞足蹈'));
    assert.deepEqual(state().episodes.find(x=>x.id==='read-003')!.targets,items.map(x=>x.targetIndex));
    const script=localScript(project);
    rememberScript(project,script);
    assert.deepEqual(savedScript(project,true)?.script,script);
    assert.equal(savedScript(project,false),undefined);
    project.raw.items[0].meaning='修改后的释义';
    assert.equal(savedScript(project,true),undefined);
  } finally {
    globalThis.fetch=fetchOld;
    process.env=env;
    process.chdir(cwd);
    rmSync(dir,{recursive:true,force:true});
  }
});


test('指定主题时仍收下返回的五题候选', () => {
  const idioms = parseVocabulary(JSON.stringify({items:rows}),new Set(),undefined,'四字成语');
  assert.equal(idioms.items.length,5);
});

test('候选保留释义和词条，多音字、较长释义和例句都可收录', () => {
  const longMeaning = '用来说明一种常见情况：'.repeat(4);
  const longExample = '蝴蝶' + '飞'.repeat(18);
  const items = [
    {...rows[0],meaning:longMeaning,focus:undefined,difficulty:'3'},
    {...rows[1],word:'银行',target:'行',
      meaning:'经营存款、贷款和汇兑等业务的金融机构。',
      entry:{pos:'名词',examples:['商业银行','他在银行工作。'],english:'bank'}},
    {...rows[2],entry:{...rows[2].entry,examples:['彩色蝴蝶在花间飞舞','蝴蝶'+'飞'.repeat(18)]}},
  ];
  const r = parseVocabulary(JSON.stringify({items}),new Set());
  assert.equal(r.items.length,3);
  assert.equal(r.items.find(x => x.word === rows[0].word)?.meaning,longMeaning);
  assert.ok(r.items.some(x => x.word === '银行' && x.target === '行' && x.pinyin.includes('háng')));
  assert.ok(r.items.some(x => x.entry.examples[1] === longExample));
  assert.equal(r.rejected['释义格式或长度'],undefined);
  assert.equal(r.rejected['多音或读音不明'],undefined);
  assert.equal(r.rejected['搭配或例句超长'],undefined);
});

test('随机五题只请求一次，并把已采用历史发给模型', async () => {
  const cwd = process.cwd(), dir = mkdtempSync(join(tmpdir(),'recall-five-'));
  const oldFetch = globalThis.fetch, env = {...process.env};
  try {
    process.chdir(dir);
    symlinkSync(join(cwd,'node_modules'),'node_modules');
    mkdirSync('content/episodes',{recursive:true});
    copyFileSync(join(cwd,'tests/fixtures/read-002.json'),'content/episodes/read-002.json');
    process.env.DEEPSEEK_API_KEY = 'mock';
    const requests: any[] = [];
    globalThis.fetch = async (_, init) => {
      const body = JSON.parse(String(init?.body));
      requests.push(JSON.parse(body.messages[1].content));
      assert.match(body.messages[0].content,/出题共五题/);
      assert.equal(requests[0].补题需求, undefined);
      return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify({items:rows})}}]});
    };
    const draw = await vocabulary();
    assert.equal(requests.length,1);
    assert.equal(draw.items.length,5);
    assert.ok(requests[0].exclude.includes('葡') && requests[0].exclude.includes('葡萄'));
    assert.deepEqual(draw.items.map(x => x.word), rows.map(x => x.word));
  } finally {
    globalThis.fetch = oldFetch;
    process.env = env;
    process.chdir(cwd);
    rmSync(dir,{recursive:true,force:true});
  }
});
