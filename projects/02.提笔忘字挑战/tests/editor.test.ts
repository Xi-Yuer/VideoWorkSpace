import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, cpSync, mkdtempSync, rmSync, symlinkSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { load, json, save, validate, validMeaning } from '../src/pipeline/content';
import { parseLines, writeScript, rewriteLine } from '../src/providers/deepseek';
import { shuffled, parseVocabulary, replaceOneWord, vocabulary } from '../src/providers/vocabulary';
import { timeline } from '../src/timeline';
import { generateArt, loadArt, artPublic, deleteArt, selectedArt } from '../src/pipeline/art';
import { draft as makeDraft, rewriteCue, saveEpisode } from '../src/web/session';
import { planAssets, quote } from '../src/pipeline/assets';

const p = load('dict-001');
const pool = json('content/vocabulary/words.json').slice(10, 20);
const raw = JSON.stringify({ items: pool, scene: '竹林深处的小屋' });
test('候选词过滤历史词、重复、缺笔顺、重复词头和越界释义，保留完整中文读音', () => {
  const bad = [
    pool[2],
    { ...pool[1], word: '龘龘' },
    { ...pool[0], word: '词汇', meaning: '词汇就是词。' },
    { ...pool[0], word: '草地', meaning: '长'.repeat(45) },
  ];
  const result = parseVocabulary(
    JSON.stringify({ items: [...bad, ...pool.slice(0, 8)] }),
    new Set([pool[0].word]),
  );
  assert.equal(result.items.length, 7);
  assert.equal(
    result.items.some((c) => c.word === pool[0].word),
    false,
  );
  assert.ok(result.items.every((c) => c.pinyin.split(' ').length === 2));
  assert.throws(() => parseVocabulary('{"items":[]}', new Set()), /不足五词/);
  const five = pool.slice(0, 5).map((r: { word: string }) => r.word);
  assert.throws(
    () => parseVocabulary(JSON.stringify({ items: pool.slice(0, 5) }), new Set(), five.reverse()),
    /不匹配/,
  );
  assert.throws(() => parseVocabulary('bad', new Set()), /JSON/);
});
test('最长释义和台词按时长排入，题中没有插话，旧稿缺释义时仅允许预览', () => {
  const episode = structuredClone(p.raw);
  episode.review = 'checked';
  const max = '简'.repeat(44);
  assert.ok(validMeaning(max));
  assert.ok(!validMeaning(max + '。'));
  const entry = episode.items[0].entry;
  delete episode.items[0].entry;
  delete episode.items[0].meaning;
  assert.throws(() => validate(episode, episode.id, true), /释义/);
  assert.equal(timeline(validate(episode, episode.id), [10, 10, 10, 10, 10]).scenes[0].meaning, undefined);
  episode.items[0].meaning = max;
  episode.items[0].entry = entry;
  const opening = '好'.repeat(22),
    closing = '呀'.repeat(36);
  const lines = parseLines(p, JSON.stringify({ opening, closing }));
  const t = timeline(validate(episode, episode.id, true), [480, 17, 28, 30, 30, 15, 480], 1, lines);
  assert.deepEqual(
    t.cues.map((c) => c.kind),
    ['opening', ...Array(5).fill('word'), 'closing'],
  );
  assert.equal(t.scenes[0].start, 492);
  const dwell = t.scenes[0].end - t.scenes[0].hold;
  assert.ok(dwell >= 45 && dwell <= 60);
  assert.equal(t.frames, t.cues.at(-1)!.end + 8);
  assert.throws(() => parseLines(p, JSON.stringify({ opening, closing, middle: '再来' })), /只允许/);
  assert.throws(
    () => parseLines(p, JSON.stringify({ opening: '试试' + p.questions[0].word, closing })),
    /泄露/,
  );
  assert.throws(() => parseLines(p, JSON.stringify({ opening, closing }), [[opening]]), /重复/);
});
async function isolated(run: () => Promise<void>) {
  const cwd = process.cwd(),
    dir = mkdtempSync(join(tmpdir(), 'dict-test-'));
  const env = { ...process.env },
    original = globalThis.fetch;
  try {
    // New workbench episodes must not consume the vocabulary reserved for these fixtures.
    cpSync('content/vocabulary', join(dir, 'content/vocabulary'), { recursive: true });
    cpSync('content/episodes/dict-001.json', join(dir, 'content/episodes/dict-001.json'));
    cpSync('content/episodes/dict-002.json', join(dir, 'content/episodes/dict-002.json'));
    for (const s of ['themes', 'node_modules']) symlinkSync(join(cwd, s), join(dir, s), 'dir');
    process.chdir(dir);
    writeFileSync('.env', 'DEEPSEEK_API_KEY=mock\nBUDGET_CNY=1\nDEEPSEEK_MODEL=deepseek-flash\n');
    Object.assign(process.env, {
      BUDGET_CNY: '1',
      DEEPSEEK_API_KEY: 'mock',
      DEEPSEEK_MODEL: 'deepseek-flash',
    });
    await run();
  } finally {
    process.chdir(cwd);
    globalThis.fetch = original;
    for (const k of Object.keys(process.env)) if (!(k in env)) delete process.env[k];
    Object.assign(process.env, env);
    rmSync(dir, { recursive: true, force: true });
  }
}
test('选词附带释义和场景，一次生成，保留出处，台词每次单独请求', () =>
  isolated(async () => {
    let calls = 0;
    globalThis.fetch = async (_url, init) => {
      calls++;
      const body = JSON.parse(String(init?.body));
      const data = JSON.parse(body.messages[1].content);
      if (calls === 1) {
        assert.ok(data.exclude.includes('犹豫'));
        assert.ok(!data.exclude.includes('龃龉'));
        assert.match(body.messages[0].content, /提笔忘字/);
        assert.match(body.messages[0].content, /不按难度排序/);
        assert.match(body.messages[0].content, /偏旁混淆/);
      }
      const content =
        calls === 1
          ? raw
          : JSON.stringify({
              opening: calls === 2 ? '拿出纸笔吧。' : '写个词试试。',
              closing: calls === 2 ? '再回想一下。' : '刚才卡在哪儿？',
            });
      return Response.json({ choices: [{ finish_reason: 'stop', message: { content } }] });
    };
    const selection = await vocabulary('易忘词');
    assert.equal(calls, 1);
    assert.ok(selection.scene);
    const list = selection.items.slice(0, 5);
    const words = list.map((i) => i.word),
      meanings = list.map((i) => i.meaning);
    const id = 'dict-998';
    saveEpisode(id, words, 'ink-paper', true, meanings, selection.id);
    const q = load(id);
    assert.equal(q.raw.review, 'draft');
    assert.ok(q.raw.items.every((i) => i.source.includes(selection.id)));
    assert.deepEqual(
      q.questions.map((i) => i.meaning),
      meanings,
    );
    const f = 'content/episodes/' + id + '.json';
    save(f, { ...q.raw, review: 'checked', reviewNote: 'test' });
    meanings[0] = '手动修改。';
    saveEpisode(id, words, 'ink-paper', false, meanings);
    assert.equal(json(f).review, 'draft');
    assert.ok(!json(f).reviewNote);
    for (let i = 0; i < 2; i++) await writeScript(q, false, () => {});
    assert.equal(calls, 3);
    await assert.rejects(vocabulary('', []), /不同/);
  }));
test('同模型同提示词跨期复用，删除来源后副本仍可用，固定图无新费用', () =>
  isolated(async () => {
    process.env.IMAGE_PROVIDER = 'bailian';
    process.env.VOICE_PROVIDER = 'local';
    delete process.env.DASHSCOPE_API_KEY;
    const item = {
      id: '1234567890abcdef',
      file: '1234567890abcdef.png',
      theme: 'ink-paper',
      model: 'qwen-image-2.0',
      prompt: '清晨',
      provider: 'bailian',
      created: new Date().toISOString(),
    };
    save('local/art/dict-001/manifest.json', {
      theme: item.theme,
      prompt: item.prompt,
      selected: item.id,
      items: [item],
    });
    cpSync('themes/ink-paper/preview.png', 'local/art/dict-001/' + item.file);
    const board = artPublic('dict-002', loadArt('dict-002', item.theme));
    assert.equal(board.library.length, 1);
    const result = await generateArt('dict-002', item.theme, '清晨');
    assert.equal(result.reused, true);
    deleteArt('dict-001', item.theme, item.id);
    const chosen = selectedArt('dict-002', item.theme)!;
    assert.ok(existsSync(chosen.path));
    assert.equal(selectedArt('dict-002', 'dark-scroll'), null);
    const a = planAssets(load('dict-002'), false, undefined, chosen);
    assert.equal(a.image, 'bailian');
    assert.equal(quote(a.files), 0);
    assert.ok(!existsSync('local/spend.json'));
  }));

test('随机打乱不看难度，手动补词条严格按原顺序，拒绝模型引文与过简释义', () => {
  const five = pool.slice(0, 5);
  const words = five.map((v: { word: string }) => v.word);
  assert.deepEqual(
    shuffled(words, () => 0),
    [...words.slice(1), words[0]],
  );
  assert.deepEqual(
    shuffled(words, (n) => n - 1),
    words,
  );
  const rich = five.map((v: object) => ({ ...v, citation: '未核出处' }));
  const parsed = parseVocabulary(JSON.stringify({ items: rich }), new Set(words), words);
  assert.deepEqual(
    parsed.items.map((v) => v.word),
    words,
  );
  assert.ok(!('citation' in parsed.items[0]));
  rich[0].meaning = '简单描述。';
  assert.throws(() => parseVocabulary(JSON.stringify({ items: rich }), new Set(), words), /不匹配/);
});

test('未采用的候选可再次生成，保存后排除，补词条仍允许原词', () =>
  isolated(async () => {
    const created = new Date().toISOString();
    save('local/vocabulary/old.json', { created, mode: 'replace', item: { word: '尴尬' } });
    save('local/vocabulary/defs.json', { created, mode: 'define', items: pool });
    let response = JSON.stringify({ items: [...pool, json('content/vocabulary/words.json')[2]] });
    const requests: string[][] = [];
    globalThis.fetch = async (_url, init) => {
      const body = JSON.parse(String(init?.body));
      requests.push(JSON.parse(body.messages[1].content).exclude);
      return Response.json({ choices: [{ finish_reason: 'stop', message: { content: response } }] });
    };
    const batch = await vocabulary();
    assert.ok(!requests[0].includes('尴尬'));
    const item = batch.items.find(i => i.word === '尴尬')!;
    response = JSON.stringify({ item });
    assert.equal((await replaceOneWord(['测试'])).item.word, item.word);
    assert.ok(!requests[1].includes(item.word) && requests[1].includes('测试'));
    const items = [item, ...batch.items.filter(i => i !== item).slice(0,4)];
    const unused = batch.items.find(i => !items.includes(i))!;
    saveEpisode('dict-999',items.map(i=>i.word),'ink-paper',true,undefined,batch.id);
    response = JSON.stringify({items:batch.items});
    await assert.rejects(vocabulary('换一批'), /不足五词/);
    assert.ok(items.every(i => requests[2].includes(i.word)));
    assert.ok(!requests[2].includes(unused.word));
    response = JSON.stringify({ items });
    await vocabulary('', items.map(i => i.word));
    assert.equal(requests[3], undefined);
    assert.equal(requests.length, 4);
  }));

test('主持稿过滤标点变化和近似改写，单句重写允许保留另一句', () => {
  const history = [['别划，这几个字手写你未必扛得住。']];
  const content = JSON.stringify({ opening: '别划。这几个字手写你未必扛得住吧！', closing: '你猜中了吗？' });
  assert.throws(() => parseLines(p, content, history), /重复/);
  assert.equal(parseLines(p, content, history, 'opening').length, 7);
});

test('换词保存后每个词保留自己的来源，超过一百二十条的采用历史完整发给模型', () =>
  isolated(async () => {
    let content = raw;
    let exclude: string[] = [];
    globalThis.fetch = async (_url, init) => {
      exclude = JSON.parse(JSON.parse(String(init?.body)).messages[1].content).exclude;
      return Response.json({ choices: [{ finish_reason: 'stop', message: { content } }] });
    };
    const batch = await vocabulary();
    const words = batch.items.slice(0, 5).map((item) => item.word);
    const fresh = json('content/vocabulary/words.json').find((item: { word: string }) => item.word === '抱歉');
    content = JSON.stringify({ item: fresh });
    const replacement = await replaceOneWord(words);
    words[1] = replacement.item.word;
    const sources = words.map((_, i) => i === 1 ? replacement.id : batch.id);
    saveEpisode('dict-997', words, 'ink-paper', true, undefined, sources);
    const saved = load('dict-997').raw.items;
    assert.ok(saved.every((item, i) => item.source.includes(sources[i])));
    const previous = Array.from({length:150}, (_, i) => ({word:'测'+String.fromCharCode(0x4e00+i)}));
    for (let i=0; i<30; i++) {
      const id = 'dict-' + (700+i);
      save('outputs/single/'+id+'/v001/episode.json',{id,items:previous.slice(i*5,i*5+5)});
    }
    content = JSON.stringify({ item: previous[0] });
    await assert.rejects(replaceOneWord(['测试']), /已出现/);
    assert.ok(exclude.includes('测试') && previous.every(i => exclude.includes(i.word)));
    assert.ok(!exclude.includes(batch.items[1].word));
    content = raw;
    await assert.rejects(vocabulary(), /不足五词/);
    assert.ok(previous.every(i => exclude.includes(i.word)));
  }));

test('主持稿一次请求筛选多句，历史窗口一致，未选备选不占历史', () =>
  isolated(async () => {
    const old = '纸笔准备好了吗？';
    const history = [[old], ...Array.from({ length: 29 }, () => ['上一期台词。'])];
    save('local/host-history.json', history);
    let calls = 0;
    const opening = '眼睛认得，手还记得吗？';
    const closing = '哪一笔让你停了最久？';
    globalThis.fetch = async (_, init) => {
      calls++;
      const input = JSON.parse(JSON.parse(String(init?.body)).messages[1].content);
      assert.deepEqual(input.recent, history);
      const content = JSON.stringify({
        opening: ['纸笔准备好了吗！', p.questions[0].word + '怎么写？', opening],
        closing: [opening, closing, '写对了几组？'],
      });
      return Response.json({ choices: [{ finish_reason: 'stop', message: { content } }] });
    };
    const result = await writeScript(p, false, () => {});
    assert.equal(calls, 1);
    assert.deepEqual(result.options, { opening: [opening], closing: [closing, '写对了几组？'] });
    const saved = json('local/host-history.json');
    assert.equal(saved.length, 30);
    assert.deepEqual(saved.at(-1), [opening, closing]);
  }));

test('制作台允许复用重复句，批处理严格查重，单句重写只发一次请求', () =>
  isolated(async () => {
    const opening = '熟悉的字，落笔还认得吗？';
    const closing = '你刚才停在哪一笔？';
    save('local/host-history.json', [[opening]]);
    let content = JSON.stringify({ opening: [opening], closing: [closing] });
    let calls = 0;
    globalThis.fetch = async () => {
      calls++;
      return Response.json({ choices: [{ finish_reason: 'stop', message: { content } }] });
    };
    await assert.rejects(writeScript(p, false, () => {}), /开场.*重复/);
    const draft = await writeScript(p, false, () => {}, true);
    assert.equal(draft.script.lines[0].text, opening);
    assert.ok(draft.familiar);
    assert.equal(draft.script.lines.at(-1)?.text, closing);
    assert.ok(existsSync(draft.path));
    const manual = '手写的感觉还在吗？';
    const repeat = await rewriteLine(p, 'opening', manual, () => {});
    assert.ok(repeat.familiar);
    assert.equal(repeat.script.lines.at(-1)?.text, manual);
    const fresh = '闭上眼，第一笔往哪走？';
    content = JSON.stringify({ opening: [opening, manual, fresh] });
    const result = await rewriteLine(p, 'opening', manual, () => {});
    assert.deepEqual(result.options, [fresh]);
    assert.equal(result.script.lines.at(-1)?.text, manual);
    assert.equal(calls, 4);
  }));

test('制作台优先新句，过期稿件不发起付费请求', () =>
  isolated(async () => {
    const closing = '哪个字还想再试一次？';
    const opening = '写字的手，跟得上眼睛吗？';
    save('local/host-history.json', [[closing]]);
    let count = 0;
    globalThis.fetch = async () => {
      const content = JSON.stringify(++count === 1
        ? { opening: [opening], closing: [closing] }
        : { closing: [closing, '最后一笔，你写对了吗？'] });
      return Response.json({ choices: [{ finish_reason: 'stop', message: { content } }] });
    };
    const d = await makeDraft('dict-001', false);
    assert.equal(d.script.lines.at(-1)?.text, closing);
    assert.ok(d.familiar);
    await assert.rejects(rewriteCue('dict-002', 'closing', opening, d.token), /过期/);
    const result = await rewriteCue('dict-001', 'closing', opening, d.token);
    assert.equal(result.script.lines[0].text, opening);
    assert.equal(result.text, '最后一笔，你写对了吗？');
    assert.equal(count, 2);
  }));
