import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { load, validate, batchIds, validId, save } from '../src/pipeline/content';
import { timeline } from '../src/timeline';
import { planAssets, quote, budget } from '../src/pipeline/assets';
import { generate, speechStream } from '../src/providers/cloud';

const p = load('dict-001');
test('两期 10 词均有完整轨迹且不重题', () => {
  const cwd = process.cwd();
  const dir = mkdtempSync(join(tmpdir(), 'dict-batch-'));
  let ids: string[];
  try {
    process.chdir(dir);
    save('content/batches/pilot.json', { batch_id: 'pilot', episodes: ['dict-001', 'dict-002'] });
    ids = batchIds('pilot');
    save('content/batches/pilot.json', { batch_id: 'pilot', episodes: [] });
    assert.throws(() => batchIds('pilot'), /批次格式/);
  } finally {
    process.chdir(cwd);
    rmSync(dir, { recursive: true, force: true });
  }
  const words = ids.flatMap((id) => load(id).questions);
  assert.equal(new Set(words.map((q) => q.word)).size, 10);
  for (const q of words)
    for (const glyph of q.glyphs) {
      assert.equal(glyph.strokes.length, glyph.medians.length);
      assert.ok(glyph.medians.every((points) => points.length >= 2));
    }
  assert.equal(validId('../dict-001'), false);
  assert.throws(() => validate({ ...p.raw, review: 'draft' }, p.raw.id, true), /核对/);
});
test('输入保护，缺字、数量、重复词、来源、拼音', () => {
  const bad = structuredClone(p.raw);
  delete bad.items[0].entry;
  bad.items[0].word = '龘龘';
  bad.items[0].pinyin = undefined;
  assert.throws(() => validate(bad, bad.id), /缺少笔顺/);
  bad.items[0].word = bad.items[1].word;
  assert.throws(() => validate(bad, bad.id), /重复/);
  bad.items[0].word = '犹豫';
  bad.items[0].source = '';
  assert.throws(() => validate(bad, bad.id), /来源/);
  bad.items[0].source = '测试';
  bad.items[0].pinyin = ['yóu'];
  assert.throws(() => validate(bad, bad.id), /拼音/);
  bad.items.pop();
  assert.throws(() => validate(bad, bad.id), /五题/);
});
test('多音字、轻声和核对说明', () => {
  const data = structuredClone(p.raw);
  delete data.items[0].entry;
  data.items[0].word = '银行';
  delete data.items[0].pinyin;
  assert.deepEqual(validate(data, data.id)[0].pinyin, ['yín', 'háng']);
  data.items[0].word = '玻璃';
  data.items[0].pinyin = ['bō', 'li'];
  data.items[0].readingNote = '用例指定末字轻声';
  assert.deepEqual(validate(data, data.id)[0].pinyin, ['bō', 'li']);
  data.items[0].pinyin = ['bō', 'lǐ'];
  delete data.items[0].readingNote;
  assert.throws(() => validate(data, data.id), /readingNote/);
});
test('朗读完再计 90 帧，左右不交叉，保留复盘', () => {
  const audioFrames = [12, 101, 27, 80, 18];
  const { scenes, frames } = timeline(p.questions, audioFrames);
  for (const [idx, s] of scenes.entries()) {
    assert.equal(s.reveal - s.voice - audioFrames[idx], 90);
    assert.equal(s.letters[0].start, s.reveal);
    assert.equal(s.letters[1].start, s.letters[0].end);
    assert.equal(s.hold, s.letters[1].end);
    for (const letter of s.letters) {
      const n = letter.end - letter.start;
      assert.ok(n >= 36 && n <= 75);
      letter.ends.forEach((v, i) => assert.ok(v > (letter.ends[i - 1] ?? letter.start)));
    }
    assert.equal(s.meaning, p.questions[idx].meaning);
    assert.ok(s.entry?.examples.every((t) => t.includes(s.word)));
    assert.ok(s.end - s.hold >= 45 && s.end - s.hold <= 60);
    if (idx) assert.equal(s.start, scenes[idx - 1].end);
  }
  assert.equal(frames - scenes[4].end, 48);
});
test('主题互换复用全部语音，修改一词仅变一个语音键', () => {
  const dark = load('dict-001', 'dark-scroll'),
    ink = load('dict-001', 'ink-paper');
  const a = planAssets(dark, true),
    b = planAssets(ink, true);
  assert.notEqual(a.files[0].key, b.files[0].key);
  assert.deepEqual(a.files.slice(1), b.files.slice(1));
  const edit = structuredClone(dark);
  edit.questions[2].word = '礼貌';
  const c = planAssets(edit, true);
  assert.equal(c.files.filter((f, i) => f.key !== a.files[i].key).length, 1);
  assert.equal(quote(a.files), 0);
  const old = process.env.BUDGET_CNY;
  try {
    process.env.BUDGET_CNY = '1';
    assert.throws(() => budget(1.1), /预算/);
  } finally {
    if (old === undefined) delete process.env.BUDGET_CNY;
    else process.env.BUDGET_CNY = old;
  }
});
test('云端请求只传所需内容，图像与音频返回解析', async () => {
  const original = globalThis.fetch;
  let requests = 0;
  try {
    globalThis.fetch = async (input, init) => {
      requests++;
      const url = String(input);
      if (url.startsWith('https://media.example/')) {
        assert.equal(init?.headers, undefined);
        return new Response('ok');
      }
      const data = JSON.parse(String(init?.body));
      assert.ok(!('review' in data));
      if (url.includes('openspeech')) {
        assert.equal(data.req_params.text, '犹豫。');
        return new Response('{"code":0,"data":"b2s="}\n{"code":20000000}\n');
      }
      if (url.includes('volces.com')) {
        assert.equal(data.prompt, '水墨');
        assert.equal(data.size, '2160x3840');
        return Response.json({ data: [{ url: 'https://media.example/ark' }] });
      }
      if (data.input.text) {
        assert.equal(data.input.voice, 'Cherry');
        return Response.json({ output: { audio: { url: 'https://media.example/sound' } } });
      }
      assert.equal(data.parameters.n, 1);
      return Response.json({
        output: { choices: [{ message: { content: [{ image: 'https://media.example/pic' }] } }] },
      });
    };
    for (const provider of ['bailian', 'volcengine'] as const) {
      assert.equal((await generate(provider, 'image', '水墨')).toString(), 'ok');
      assert.equal((await generate(provider, 'voice', '犹豫。')).toString(), 'ok');
    }
    assert.equal(requests, 7);
    globalThis.fetch = async () => new Response('secret error content', { status: 403 });
    await assert.rejects(generate('bailian', 'voice', '犹豫。'), { message: '生成服务 HTTP 403' });
    assert.throws(() => speechStream('{"code":0,"data":"MA=="}'), /不完整/);
    assert.throws(() => speechStream('{"code":45000000}'), /错误/);
  } finally {
    globalThis.fetch = original;
  }
});

test('未配置服务时先报错，离线模式不会读取云端密钥', () => {
  const original = { ...process.env };
  try {
    Object.assign(process.env, {
      IMAGE_PROVIDER: 'local',
      VOICE_PROVIDER: 'volcengine',
      VOLC_SPEECH_API_KEY: '',
    });
    const demo = structuredClone(p);
    demo.questions[0].word = '僻静';
    process.env.IMAGE_PROVIDER = 'local';
    assert.throws(() => planAssets(demo, false), /VOLC_SPEECH_API_KEY/);
    process.env.VOLC_SPEECH_API_KEY = 'dummy';
    process.env.VOLC_TTS_PER_10K_CNY = '';
    assert.throws(() => planAssets(demo, false), /单价/);
    process.env.IMAGE_PROVIDER = 'bailian';
    const offline = planAssets(demo, true);
    assert.ok(offline.files.every((f) => f.provider === 'local'));
    assert.equal(quote(offline.files), 0);
  } finally {
    for (const k of ['IMAGE_PROVIDER', 'VOICE_PROVIDER', 'VOLC_SPEECH_API_KEY', 'VOLC_TTS_PER_10K_CNY']) {
      if (original[k] === undefined) delete process.env[k];
      else process.env[k] = original[k];
    }
  }
});
