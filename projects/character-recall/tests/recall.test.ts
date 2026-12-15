import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdtempSync, rmSync, symlinkSync, mkdirSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { load, validate } from '../src/pipeline/content';
import { timeline, answer } from '../src/timeline';
import { localScript, parseLines } from '../src/providers/deepseek';
import { parseVocabulary, parseOneWord, replaceOneWord, vocabulary } from '../src/providers/vocabulary';
import { wordHistory } from '../src/providers/word-history';
import { savedScript, rememberScript } from '../src/pipeline/saved-script';
import { saveEpisode, state } from '../src/web/session';

const p = load('read-001');
const second = load('read-002');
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
      assert.ok(s.end >= cues[i+1].end + 12 && s.end - s.voice >= 135);
    }
    assert.ok(frames >= cues[6].end && frames >= scenes[4].end + 90);
  }
  assert.equal(answer(p.questions[4]), '杳，杳无音讯。');
  assert.equal(p.questions[4].pinyin[0], 'yǎo');
  assert.throws(() => parseLines(p, JSON.stringify({opening:'先看尴尬。',closing:'怎么样？'})), /泄露/);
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
  assert.throws(() => load('read-001',undefined,true), /checked/);
  const longest = raw();
  longest.items[0].meaning = '字'.repeat(44);
  validate(longest,longest.id);
  longest.items[0].meaning += '字';
  assert.throws(() => validate(longest,longest.id), /44/);
});

const rows = p.raw.items.map(x => ({...x, focus:x.target+'离开原词不易认出',meaning:'用来表示日常生活中常见的一种状态或情形。'}));
test('候选按目标字和完整词去重，不足时拒绝整批', () => {
  const payload = JSON.stringify({items:rows});
  assert.equal(parseVocabulary(payload,new Set()).items.length,5);
  for (const used of ['尬','尴尬']) {
    assert.throws(() => parseVocabulary(payload,new Set([used])), /不足/);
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
    copyFileSync(join(cwd,'content/episodes/read-002.json'),'content/episodes/read-002.json');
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
    await assert.rejects(vocabulary(''),/不足/);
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
