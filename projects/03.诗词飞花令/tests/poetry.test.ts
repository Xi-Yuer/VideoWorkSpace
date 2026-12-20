import test from 'node:test';
import assert from 'node:assert/strict';
import { load, validate } from '../src/pipeline/content';
import {
  allSlots,
  hidden,
  isReverse,
  projectQuestion,
  questionCount,
  validatePair,
  visible,
} from '../src/poem';
import { localScript, parseLines } from '../src/providers/deepseek';
import { generatePoems, planReverse, selectPoems } from '../src/providers/poetry';
import {
  spoken,
  spokenAnswer,
  timeline,
  answerMotion,
  answerLeadFrames,
  chimeFrames,
  revealFrames,
} from '../src/timeline';

test('poem-001 开场独立、先读题面再倒数、揭晓同时朗读答案', () => {
  const p = load('poem-001');
  const lines = localScript(p).lines;
  const { scenes, cues } = timeline(
    p.questions,
    lines.map((_, i) => (i === 6 ? 306 : 52)),
    1,
    lines,
  );
  assert.equal(cues[0].kind, 'opening');
  assert.ok(scenes[0].start > cues[0].end);
  p.raw.items.forEach((q, i) => {
    const s = scenes[i];
    const prompt = cues.find((c) => c.kind === 'word' && c.question === i + 1)!;
    const answer = cues.find((c) => c.kind === 'answer' && c.question === i + 1)!;
    assert.equal([...s.line][s.anchor], p.raw.topic);
    assert.equal(prompt.text, visible(q) + '。');
    assert.equal(answer.text, hidden(q) + '。');
    assert.equal(prompt.end, s.countdown);
    assert.equal(answer.start, s.answerVoice);
    assert.equal(s.reveal - s.countdown, isReverse(q) ? 90 : 60);
    assert.equal(s.reverse, isReverse(q));
    assert.equal(s.start, i === 0 ? scenes[0].start : scenes[i - 1].end);
    assert.equal(s.answer, hidden(q));
    assert.equal(s.answerVoice, s.reveal + answerLeadFrames);
    assert.ok(s.answerVoice >= s.reveal + chimeFrames);
    assert.ok(s.end > answer.end);
    assert.ok(s.end >= s.reveal + revealFrames);
    for (const [k] of [...s.answer].entries()) {
      assert.equal(answerMotion(s, k, -1), null);
      const final = answerMotion(s, k, revealFrames)!;
      assert.equal(final.opacity, 1);
      assert.equal(Math.abs(final.dx) + Math.abs(final.dy), 0);
    }
  });
  assert.throws(
    () =>
      timeline(
        p.questions,
        lines.map(() => 30),
        1,
        lines.map((l, i) => (i === 1 ? { ...l, text: '答案' } : l)),
      ),
    /只允许/,
  );
  for (const key of ['opening', 'closing'])
    assert.throws(
      () =>
        parseLines(
          p,
          JSON.stringify({
            opening: '一起接诗吧',
            closing: '接上几句了',
            [key]: [...hidden(p.raw.items.at(-1)!)].join('，'),
          }),
        ),
      /泄露/,
    );
});
test('长标题、不同位置、重令字，题名含答案自动隐藏', () => {
  const { raw } = load('poem-001');
  const item = raw.items.find((q) => !isReverse(q) && [...q.first].length === 5)!;
  raw.topic = '云';
  item.first = '云起云落云';
  item.poem = item.second;
  const index = raw.items.indexOf(item);
  const project = () => projectQuestion(item, index, '云', raw.items);
  const q = project();
  assert.equal(q.credit, '');
  assert.deepEqual(q, project());
  assert.ok([0, 2, 4].includes(q.anchor));
});
test('拒绝错误令字、缺题、重复、未核稿和不等长', () => {
  const { raw } = load('poem-001');
  for (const patch of [
    { topic: '雪' },
    { items: raw.items.slice(1) },
    { items: raw.items.map(() => raw.items[0]) },
  ]) {
    assert.throws(() => validate({ ...raw, ...patch }, raw.id));
  }
  assert.throws(() => validate(raw, raw.id, true));
  raw.items[0].first += '月';
  assert.throws(() => validate(raw, raw.id), /五言/);
});
test('诗句可含标点与空格，按汉字计五七言', () => {
  const q = {
    id: 'q1',
    poem: '静夜思',
    author: '李白',
    dynasty: '唐',
    first: '床前明月光，',
    second: '疑是地上霜。',
    source: '全唐诗',
  };
  validatePair(q, 0, '月');
  const projected = projectQuestion(q, 0, '月', [q]);
  assert.equal(projected.line, '床前明月光');
  assert.equal(projected.answer, '疑是地上霜');
});
test('候选不足整组失败，足量时按槽位一次选齐并允许单题补位', () => {
  const { raw } = load('poem-001');
  const thin = JSON.stringify({ topic: raw.topic, items: [null, raw.items[0], raw.items[0], raw.items[2]] });
  const modes3 = new Map([
    [0, false],
    [1, false],
    [2, true],
  ]);
  assert.throws(() => selectPoems(thin, '', [0, 1, 2], new Set(), modes3), /只选出/);
  const slots = raw.items.map((_, i) => i);
  const modes = new Map(slots.map((i) => [i, isReverse(raw.items[i])]));
  const full = JSON.stringify({ topic: raw.topic, items: raw.items });
  const r = selectPoems(full, raw.topic, slots, new Set(), modes);
  assert.equal(r.items.length, questionCount);
  assert.ok(r.items.some((q) => q.reverse));
  assert.ok(r.items.some((q) => !q.reverse));
  const blocked = new Set(raw.items.flatMap((q) => [q.first, q.second]));
  assert.throws(() => selectPoems(full, raw.topic, [0], blocked, new Map([[0, false]])), /只选出/);
  assert.equal(selectPoems(full, raw.topic, [2], new Set(), new Map([[2, true]])).items[0].id, 'q3');
});
test('正反接计划会混排且不全是正接', () => {
  const modes = planReverse(allSlots());
  assert.equal(modes.size, questionCount);
  assert.ok([...modes.values()].some((r) => r));
  assert.ok([...modes.values()].some((r) => !r));
});
test('模拟 DeepSeek 全流程一次返回五题，费用记录隔离', async (t) => {
  const { raw } = load('poem-001');
  const old = process.cwd();
  const fs = await import('node:fs');
  const dir = fs.mkdtempSync((await import('node:os')).tmpdir() + '/poem-');
  const before = { ...process.env };
  try {
    process.chdir(dir);
    fs.mkdirSync('content/episodes', { recursive: true });
    process.env.DEEPSEEK_API_KEY = 'mock';
    process.env.BUDGET_CNY = '1';
    t.mock.method(globalThis, 'fetch', async (_: unknown, init: RequestInit) => {
      const { messages } = JSON.parse(String(init.body));
      assert.match(messages[0].content, /反接/);
      return Response.json({
        choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(raw) } }],
      });
    });
    const r = await generatePoems(
      raw.topic,
      raw.items.map((_, i) => i),
      raw.items.map((q) => ({ ...q, first: '', second: '' })),
    );
    assert.equal(r.items.length, questionCount);
    assert.ok(fs.existsSync('local/spend.json'));
  } finally {
    process.chdir(old);
    fs.rmSync(dir, { recursive: true, force: true });
    for (const k of ['DEEPSEEK_API_KEY', 'BUDGET_CNY'])
      if (before[k] === undefined) delete process.env[k];
      else process.env[k] = before[k];
  }
});

test('跨题包含答案时拦截，已核题单仍需版本记录', () => {
  const { raw } = load('poem-001');
  const draft = structuredClone(raw);
  // Put q4's answer inside q2's visible line (same length, still contains 令字).
  draft.items[1].first = '风' + draft.items[3].second + '岸';
  assert.throws(() => validate(draft, draft.id), /另一题/);
  raw.review = 'checked';
  raw.reviewNote = '测试数据，仅用于校验';
  assert.throws(() => validate(raw, raw.id, true), /来源待核/);
});

test('选诗记录仅统计采用的题单以及完成的版本，批次复用不重复计数', async () => {
  const { history } = await import('../src/providers/poetry');
  const fs = await import('node:fs');
  const root = fs.mkdtempSync((await import('node:os')).tmpdir() + '/poetry-history-');
  const cwd = process.cwd();
  const { raw } = load('poem-001');
  try {
    process.chdir(root);
    fs.mkdirSync('content/episodes', { recursive: true });
    const ep = { ...raw, items: raw.items.slice(0, 1) };
    fs.writeFileSync('content/episodes/poem-001.json', JSON.stringify(ep));
    for (const path of [
      'outputs/single/poem-001/v001',
      'outputs/pilot/poem-001/v001',
      'outputs/pilot/poem-001/v002.work-22',
    ]) {
      fs.mkdirSync(path, { recursive: true });
      fs.writeFileSync(
        path + '/episode.json',
        JSON.stringify(path.includes('work') ? raw : { ...raw, items: raw.items.slice(0, 2) }),
      );
    }
    assert.equal(history().length, 2);
  } finally {
    process.chdir(cwd);
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('两种底色分别可组 288 个不同无字提示词，随机更换场景与画法', async () => {
  const { composeArt, places, styles } = await import('../src/web/art-idea');
  const ink = new Set(styles.flatMap((_, i) => places.map((p) => composeArt('ink-paper', i, p[2]))));
  const dark = new Set(styles.flatMap((_, i) => places.map((p) => composeArt('dark-scroll', i, p[2]))));
  assert.equal(ink.size, 288);
  assert.equal(dark.size, 288);
  assert.ok([...ink].some((p) => p.includes('浅亮')));
  assert.ok([...dark].some((p) => p.includes('深暗')));
});

test('答案出现后不附加揭晓标签，计时器仅在揭晓前绘制', async () => {
  const fs = await import('node:fs');
  const source = fs.readFileSync('src/components/Quiz.tsx', 'utf8');
  assert.doesNotMatch(source, /上句揭晓|下句揭晓/);
  assert.match(source, /elapsed < 0 \? \([\s\S]*<Timer/);
  assert.equal(spoken({ line: '床前明月光', answer: '疑是地上霜' } as never), '床前明月光。');
  assert.equal(spokenAnswer({ line: '床前明月光', answer: '疑是地上霜' } as never), '疑是地上霜。');
});
