import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { character, pendingSource, type Character } from '../src/character';
import { Library } from '../src/library';
import { suggest } from '../src/providers/characters';
import { episode, load, batchIds } from '../src/pipeline/content';

const row = (answer: string, parts: string[], layout: Character['layout'] = 'lr'): Character =>
  ({ answer, parts, layout, pinyin: 'míng', meaning: '仅供回归的释义。', source: '自动化用例' });
const bright = row('明', ['日', '月']);
const woods = { ...row('林', ['木', '木']), pinyin: 'lín', words: ['树林', '竹林'] };
const forest = { ...row('森', ['木', '木', '木'], 'bottom-two'), pinyin: 'sēn', words: ['森林', '阴森'] };
const slow = { ...row('缓', ['纟', '爰']), pinyin: 'huǎn', words: ['缓慢', '迟缓'] };
const wrist = { ...row('腕', ['月', '宛']), pinyin: 'wàn', words: ['手腕', '腕表'] };
const monument = { ...row('碑', ['石', '卑']), pinyin: 'bēi', words: ['石碑', '碑文'] };
const comfort = { ...row('慰', ['尉', '心'], 'tb'), pinyin: 'wèi', words: ['安慰', '慰问'] };
const melt = { ...row('融', ['鬲', '虫']), pinyin: 'róng', words: ['融化', '消融'] };
const throat = { ...row('嗓', ['口', '桑']), pinyin: 'sǎng', words: ['嗓子', '嗓音'] };
const params = { topic: '', count: 5, exclude: ['融'] };

test('重启后兼容旧字库，并发送完整的字库记录和已用答案历史', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'char-merge-'));
  const file = join(dir, 'library.sqlite');
  let library = new Library(file);
  const known = [
    comfort,
    ...Array.from({ length: 150 }, (_, i) => row(String.fromCodePoint(0x5100 + i), ['日', '木'])),
  ];
  try {
    library.decide(bright, 'accepted');
    library.decide(slow, 'accepted');
    library.storeSuggestions([woods, wrist], [], [], 2);
    const discards = [
      monument,
      ...Array.from({ length: 120 }, (_, i) => row(String.fromCodePoint(0x4e00 + i), ['木', '日'])),
    ];
    for (const item of discards) library.decide(item, 'discarded');
    library.close();
    library = new Library(file);
    assert.deepEqual(library.entries().find(({ item }) => item.answer === '明')?.item, bright);
    assert.deepEqual(library.entries().find(({ item }) => item.answer === '林')?.item.words, woods.words);
    for (const count of [1, 3, 5]) {
      const result = await suggest(library, () => known, async (messages) => {
        const prompt = JSON.parse(messages[1].content);
        assert.equal(prompt.count, count);
        assert.deepEqual(new Set(prompt.exclude.accepted), new Set(['明', '缓', '林', '腕']));
        assert.deepEqual(new Set(prompt.exclude.discarded), new Set(discards.map(({ answer }) => answer)));
        assert.deepEqual(new Set(prompt.exclude.pending), new Set());
        assert.deepEqual(new Set(prompt.exclude.used), new Set([...params.exclude, ...known.map(({ answer }) => answer)]));
        assert.ok(!messages[1].content.includes(bright.meaning));
        assert.ok(!messages[1].content.includes(woods.words[0]));
        return JSON.stringify({ items: [
          { ...wrist, parts: ['月', '夕', '㔾'], layout: 'lr3' },
          slow, discards[0], known[0], melt,
        ] });
      }, { ...params, count });
      assert.deepEqual(result.items, []);
      assert.equal(result.rejected['答案字已出现'], 5);
      assert.match(result.summary, /题目不足.*未填入的题位保留原内容/);
    }
  } finally {
    library.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('收到模型回复后再验证最新审核决定、期题单和同批重复', async () => {
  const library = new Library(':memory:');
  let known: Character[] = [];
  try {
    library.decide(slow, 'accepted');
    const result = await suggest(library, () => known, async () => {
      library.decide(wrist, 'discarded');
      known = [comfort];
      return JSON.stringify({ items: [
        { ...slow, parts: ['纟', '爫', '友'], layout: 'lr3' }, wrist, known[0], throat, throat, melt,
        { ...monument, parts: slow.parts }, row('朋', ['朋', '目']), {},
      ] });
    }, params);
    assert.deepEqual(result.items, [{ ...throat, source: pendingSource }]);
    assert.equal(result.rejected['答案字已出现'], 5);
    assert.equal(result.rejected['相同部件和排列指向不同答案，待核'], 1);
    assert.equal(result.rejected['字段或部件结构不正确'], 2);
    assert.equal(library.entries().find(({ item }) => item.answer === '腕')?.status, 'discarded');
    assert.deepEqual(library.entries().find(({ item }) => item.answer === '嗓')?.item, { ...throat, source: pendingSource });
    assert.equal(library.entries().find(({ item }) => item.answer === '嗓')?.status, 'accepted');
    assert.throws(() => library.decide({ ...monument, parts: slow.parts }, 'accepted'), /另一个答案/);
  } finally {
    library.close();
  }
});

test('模型响应损坏时不会改字库；标准化字形作为同一个答案', async () => {
  const library = new Library(':memory:');
  try {
    library.decide(row('神', ['礻', '申']), 'accepted');
    assert.equal(library.entries()[0].item.answer, '神');
    await assert.rejects(() => suggest(library, () => [], async () => '{', params), /不是|未返回/);
    assert.equal(library.entries().length, 1);
    const same = library.storeSuggestions([row('神', ['示', '申'])], [], [], 1);
    assert.equal(same.items.length, 0);
    assert.equal(same.rejected['答案字已出现'], 1);
  } finally {
    library.close();
  }
});

test('AI 候选过滤不合格组词、生僻字、无声调和已知不同读音，仍保留合格待审题', async () => {
  const library = new Library(':memory:');
  const adjust = { ...row('调', ['讠', '周']), pinyin: 'tiáo', meaning: '使事物配合得当。' };
  const old = [{ ...bright, words: ['明亮', '光明'] }];
  try {
    const result = await suggest(library, () => old, async () => JSON.stringify({ items: [
      adjust, { ...adjust, words: [] }, { ...adjust, words: ['调整'] }, { ...adjust, words: ['调整', '调节', '调和'] },
      { ...adjust, words: '调整、调节' }, { ...adjust, words: ['调整', '校正'] },
      { ...adjust, words: ['调整', ' 调整 '] }, { ...adjust, words: ['调味料', '调节'] },
      { ...adjust, words: ['调调', '调节'] },
      { ...adjust, words: ['调整', '调动'] },
      { ...adjust, pinyin: 'tiao', words: ['调整', '调节'] },
      { ...row('龘', ['龍', '龍', '龍'], 'bottom-two'), pinyin: 'dá', words: ['龘龙', '飞龘'] },
      { ...adjust, words: ['调整', '调龘'] },
      { ...adjust, words: [' 调整 ', '调节'], source: '模型声称已经查证的出处' },
    ] }), params);
    const expected = { ...adjust, words: ['调整', '调节'], source: pendingSource };
    assert.deepEqual(result.items, [expected]);
    assert.deepEqual(result.library.map(({ item, status }) => ({ item, status })), [{ item: expected, status: 'accepted' }]);
    assert.deepEqual(result.rejected, {
      '组词须为两个不同且含答案字的二字词': 8,
      '组词不能用叠字凑数': 1,
      '组词与答案标注的读音不一致': 1,
      '拼音应为一个带声调的音节': 1,
      '答案字太生僻，不适合组词': 1,
      '组词含生僻字': 1,
    });
    assert.deepEqual(old, [{ ...bright, words: ['明亮', '光明'] }]);
    assert.match(result.items[0].source, /待核.*组词/);
    assert.match(result.summary, /题目不足.*未填入的题位保留原内容/);
  } finally {
    library.close();
  }
});

test('随机和主题出题都过滤笔画少、部件全相同的题，不影响人工题和旧字库', async () => {
  const intent = { ...row('意', ['立', '日', '心'], 'tb3'), pinyin: 'yì', words: ['心意', '意愿'] };
  for (const [mode, sentTopic] of [[undefined, '春天'], ['random', ''], ['topic', '春天']] as const) {
    const library = new Library(':memory:');
    try {
      library.decide(woods, 'accepted');
      const result = await suggest(library, () => [], async (messages) => {
        assert.equal(JSON.parse(messages[1].content).topic, sentTopic);
        assert.match(messages[0].content, /主题只作偏好/);
        assert.match(messages[0].content, /单个常见简体汉字/);
        assert.match(messages[0].content, /两个不同的.*二字词/);
        assert.match(messages[0].content, /至少 10 画/);
        return JSON.stringify({ items: [
          { ...bright, words: ['明亮', '光明'], strokes: 18 },
          { ...row('苗', ['艹', '田'], 'tb'), pinyin: 'miáo', words: ['幼苗', '树苗'] },
          forest, wrist, intent,
        ] });
      }, { ...params, topic: ' 春天 ' }, mode);
      assert.deepEqual(result.rejected, { '答案字不足 10 画': 2, '部件全部相同，题目太简单': 1 });
      assert.deepEqual(result.items.map(({ answer }) => answer), ['腕', '意']);
      assert.match(result.summary, /题目不足.*未填入的题位保留原内容/);
      assert.equal(library.entries().find(({ item }) => item.answer === '林')?.status, 'accepted');
      assert.ok(!library.entries().some(({ item }) => ['明', '苗', '森'].includes(item.answer)));
      assert.deepEqual(character(forest), forest);
    } finally {
      library.close();
    }
  }
});

test('人工组词可省略或填一至两个二字词，并保留归一化后的组词', () => {
  const god = row('神', ['礻', '申']);
  assert.deepEqual(character(god), god);
  assert.deepEqual(character({ ...god, words: [] }), god);
  assert.deepEqual(character({ ...god, words: [' 神奇 '] }).words, ['神奇']);
  assert.throws(() => character({ ...god, words: null }), /组词/);
  assert.throws(() => character({ ...god, words: ['精神', '神奇', '眼神'] }), /组词/);
  assert.throws(() => character({ ...god, words: ['神奇', ' 神奇 '] }), /重复/);
  assert.throws(() => character({ ...god, words: ['明亮'] }), /答案字/);
  assert.throws(() => character({ ...god, words: ['神·奇'] }), /二字/);
});

test('允许重复部件；限制释义、结构和正式审核', () => {
  assert.deepEqual(character(forest).parts, ['木', '木', '木']);
  assert.throws(() => character({ ...forest, layout: 'lr' }), /需要 2 个部件/);
  assert.throws(() => character({ ...forest, parts: ['森', '木', '木'] }), /不能和完整答案相同/);
  assert.throws(() => character({ ...forest, meaning: '很'.repeat(37) }), /36/);
  const pilot = batchIds('pilot');
  assert.deepEqual(pilot, ['merge-001', 'merge-002']);
  assert.equal(load(pilot[0]).raw.theme, 'ink-paper');
  assert.equal(load(pilot[1]).raw.theme, 'dark-scroll');
  assert.equal(Math.max(...load(pilot[1]).questions.map(({ meaning }) => [...meaning].length)), 36);
  for (const id of pilot) assert.ok(load(id).questions.every(({ words }) => words?.length === 2));
  assert.throws(() => load(pilot[0], undefined, true), /只|仅允许/);
  assert.throws(() => episode({ ...load(pilot[0]).raw, review: 'checked', reviewNote: '仅供回归' }), /先核对/);
  const sample = load(pilot[0]).raw;
  for (const review of ['draft', 'checked'] as const) {
    const legacy = { ...sample, review, reviewNote: '自动化用例', items: sample.items.map(({ words, ...item }) =>
      ({ ...item, source: '自动化用例' })) };
    assert.deepEqual(episode(legacy).items, legacy.items);
    const withWords = { ...legacy, items: legacy.items.map((item, i) => ({ ...item, words: sample.items[i].words })) };
    assert.deepEqual(episode(withWords).items, withWords.items);
  }
});
