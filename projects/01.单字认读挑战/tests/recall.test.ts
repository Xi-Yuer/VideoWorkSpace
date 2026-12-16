import { drawFive } from '../src/question-mix';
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
  const ambiguous = raw();
  ambiguous.items[1] = {...ambiguous.items[1],word:'银行',target:'行',targetIndex:1,
    entry:{pos:'名词',examples:['商业银行','他在银行工作。'],english:'bank'}};
  assert.throws(() => validate(ambiguous,ambiguous.id), /歧义/);
  const missing = raw();
  delete missing.items[0].entry;
  assert.throws(() => validate(missing,missing.id), /词性/);
  const py = raw();
  py.items[0].pinyin = ['gān','gā'];
  assert.throws(() => validate(py,py.id), /readingNote/);
  assert.throws(() => validate(p.raw,p.raw.id,true), /checked/);
  const longest = raw();
  longest.items[0].meaning = '字'.repeat(44);
  validate(longest,longest.id);
  longest.items[0].meaning += '字';
  assert.throws(() => validate(longest,longest.id), /44/);
});

const rows = p.raw.items.map(x => ({...x, entry:x.entry!, focus:x.target+'离开原词不易认出',meaning:'用来表示日常生活中常见的一种状态或情形。'}));
test('候选按目标字和完整词去重，不足时保留合格候选', () => {
  const payload = JSON.stringify({items:rows});
  assert.equal(parseVocabulary(payload,new Set()).items.length,5);
  for (const used of ['尬','尴尬']) {
    const partial = parseVocabulary(payload,new Set([used]));
    assert.equal(partial.items.length,4);
    assert.equal(partial.rejected['已采用或本轮重复'],1);
    assert.throws(() => parseOneWord(JSON.stringify({item:rows[0]}),new Set([used])));
  }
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
    assert.equal((await vocabulary('')).items.length,0);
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


test('单一词长不自动覆盖，混合候选按 2+1+2 出题，指定成语时只保留成语', () => {
  const onlyShort = ['尴尬','蝴蝶','葡萄','蜻蜓','惭愧'].map(word=>({word,entry:{pos:'名词'}}));
  const partial = drawFive(onlyShort);
  assert.equal(partial.chosen.length,2);
  assert.equal(partial.available.length,5);
  assert.deepEqual(partial.missing,['1 个三字词','2 个四字成语']);
  const items = [...onlyShort, {word:'跷跷板',entry:{pos:'名词'}},...rows];
  const full = drawFive(items);
  assert.equal(full.missing.length,0);
  assert.deepEqual(full.chosen.map(q=>q.word.length),[2,4,3,2,4]);
  const idioms = parseVocabulary(JSON.stringify({items:rows}),new Set(),undefined,[],'四字成语');
  assert.equal(idioms.items.length,3);
  assert.ok(idioms.items.every(q=>q.entry.pos==='成语'));
});

test('候选保留简明释义、可缺选题理由，仍拦截多音字和超长例句', () => {
  const items = [
    {...rows[0],meaning:'处境为难。',focus:undefined,difficulty:'3'},
    {...rows[1],word:'银行',target:'行'},
    {...rows[2],entry:{...rows[2].entry,examples:['彩色蝴蝶','蝴蝶'+'飞'.repeat(18)]}},
  ];
  const r = parseVocabulary(JSON.stringify({items}),new Set());
  assert.equal(r.items.length,1);
  assert.equal(r.items[0].meaning,'处境为难。');
  assert.equal(r.rejected['多音或读音不明'],1);
  assert.equal(r.rejected['搭配或例句超长'],1);
});

test('手动补题只发一次请求，保留原候选来源，补齐缺少的三字词', async () => {
  const cwd = process.cwd(), dir = mkdtempSync(join(tmpdir(),'recall-resume-'));
  const oldFetch = globalThis.fetch, env = {...process.env};
  try {
    process.chdir(dir);
    symlinkSync(join(cwd,'node_modules'),'node_modules');
    mkdirSync('content/episodes',{recursive:true});
    process.env.DEEPSEEK_API_KEY = 'mock';
    const requests: any[] = [];
    globalThis.fetch = async (_, init) => {
      const body = JSON.parse(String(init?.body));
      requests.push(JSON.parse(body.messages[1].content));
      assert.match(body.messages[0].content,/四字成语.*三字词.*双字词/);
      const items = requests.length === 1 ? rows : [{
        target:'蒲',word:'蒲公英',meaning:'一种开黄色花的草本植物。',
        entry:{pos:'名词',examples:['一株蒲公英','风吹散了蒲公英的种子。'],english:'dandelion'},
      }, ...rows];
      return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify({items})}}]});
    };
    const first = await vocabulary();
    assert.equal(requests.length,1);
    const draw = drawFive(first.items);
    assert.deepEqual(draw.missing,['1 个三字词']);
    const next = await vocabulary('',undefined,[],first.id);
    assert.equal(requests.length,2);
    assert.deepEqual(requests[1].补题需求,draw.missing);
    const result = drawFive(next.items);
    assert.equal(result.chosen.length,5);
    assert.equal(result.chosen[2].word,'蒲公英');
    for (const q of draw.chosen) {
      assert.ok(requests[1].exclude.includes(q.target) && requests[1].exclude.includes(q.word));
      assert.ok(result.chosen.some(x=>x.word===q.word && x.sourceId===first.id));
    }
  } finally {
    globalThis.fetch = oldFetch;
    process.env = env;
    process.chdir(cwd);
    rmSync(dir,{recursive:true,force:true});
  }
});
