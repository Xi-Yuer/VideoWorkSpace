import { randomUUID } from 'node:crypto';
import { existsSync, readdirSync } from 'node:fs';
import { json } from '../pipeline/content';
import { reserve } from '../pipeline/assets';
import { estimateJSON, requestJSON } from './deepseek';
import { type Item, validatePair, han, questionCount, allSlots } from '../poem';

const system = `你是「小山芝士·诗词飞花令」的古诗编辑。面向普通成年人，目标是让人开口接诗。
只返回 JSON {"topic":"一个汉字","scene":"无文字山水意象","items":[{"poem":"题名","dynasty":"朝代","author":"作者","first":"上句","second":"下句","readingNote":"多音字或异文待核点"}]}。
topic 有值就严格沿用，空白时自行选择一个常见、优先避开 recentTopics、足以组题的令字。只取真实流传的古诗原文，相邻上下句按原顺序存放，简体，等长五言或七言，句内无标点空格，题名省略书名号，组诗用·其一等标出。不拼接、不改字凑令、不虚构版本或来源。不确定就换一首，不要少给。
一次必须给够候选：items 至少包含 forward + reverse 条互不重复的合格诗联，宁多勿少，禁止只交半组。forward 指令字在上句（观众接下句），reverse 指令字在下句（观众补上句），反接也不交换原文。先熟后难，起手两题要能脱口而出，兼顾不同作者、令字位置、五七言和意境。不要重复任何半句，避开 exclude，不用有明显版本争议的联。反接题的下句要耳熟且能唯一回想出上句。scene 只写一句适合放在画面底部的风景，呼应令字，不引用诗句，不画字或提示具体答案。`;
const limit = 4200;
export function history() {
  const rows = new Map<string, { episode: string; topic: string; item: Item }>();
  function collect(path: string) {
    const ep = json(path);
    for (const item of ep.items as Item[]) {
      rows.set([ep.id, item.first, item.second].join('/'), { episode: ep.id, topic: ep.topic, item });
    }
  }
  if (existsSync('outputs')) {
    for (const path of readdirSync('outputs', { recursive: true, encoding: 'utf8' })) {
      if (/^[a-z0-9-]+[/\\][a-z0-9-]+[/\\]v\d+[/\\]episode\.json$/.test(path)) collect('outputs/' + path);
    }
  }
  for (const file of readdirSync('content/episodes').sort()) {
    if (file.endsWith('.json')) collect('content/episodes/' + file);
  }
  return [...rows.values()];
}
/** Mix 接下句 / 补上句 so the set is not always upper-then-lower. */
export function planReverse(slots: number[]) {
  const modes = new Map<number, boolean>();
  if (!slots.length) return modes;
  if (slots.length === 1) {
    modes.set(slots[0], Math.random() < 0.45);
    return modes;
  }
  // About 30% reverse; always keep some forward for rhythm.
  const want = Math.min(
    Math.max(1, Math.round(slots.length * 0.3)),
    Math.max(1, slots.length - 2),
  );
  const order = [...slots];
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  for (const i of slots) modes.set(i, false);
  for (const i of order.slice(0, want)) modes.set(i, true);
  return modes;
}
function chat(topic: string, modes: Map<number, boolean>, exclude: string[], recentTopics: string[] = []) {
  const forward = [...modes.values()].filter((r) => !r).length;
  const reverse = [...modes.values()].filter((r) => r).length;
  return [
    { role: 'system', content: system },
    {
      role: 'user',
      content: JSON.stringify({
        topic,
        forward: forward ? forward + 6 : 0,
        reverse: reverse ? reverse + 4 : 0,
        need: modes.size,
        exclude: exclude.slice(-80),
        recentTopics: recentTopics.slice(-16),
      }),
    },
  ];
}
export const poemEstimate = () =>
  estimateJSON(
    chat('令', planReverse(allSlots()), Array(80).fill('句'.repeat(7)), Array(16).fill('令')),
    limit,
  );
export function selectPoems(
  content: string,
  requested: string,
  slots: number[],
  used: Set<string>,
  modes: Map<number, boolean>,
) {
  let data;
  try {
    data = JSON.parse(content);
  } catch {
    throw Error('AI 未返回有效的诗题 JSON，原题单已保留');
  }
  const topic = requested || data?.topic;
  if (
    typeof topic !== 'string' ||
    !/^\p{Script=Han}$/u.test(topic) ||
    topic !== data.topic ||
    !Array.isArray(data.items)
  )
    throw Error('AI 令字或题单格式不符，请重试');
  const items: Item[] = [];
  // Fill reverse slots first; they need the topic in the lower line.
  for (const i of [...slots].sort((a, b) => Number(modes.get(b)) - Number(modes.get(a)))) {
    const reverse = modes.get(i) === true;
    for (const raw of data.items) {
      if (!raw || !['poem', 'author', 'dynasty', 'first', 'second'].every((k) => typeof raw[k] === 'string'))
        continue;
      const q: Item = {
        id: 'q' + (i + 1),
        poem: raw.poem.replace(/[《》]/gu, ''),
        author: raw.author,
        dynasty: raw.dynasty,
        first: han(raw.first),
        second: han(raw.second),
        source: 'DeepSeek 候选 · ' + raw.author + '《' + raw.poem + '》· 版本待核',
        readingNote: typeof raw.readingNote === 'string' ? raw.readingNote : '',
        reverse,
      };
      if (used.has(q.first) || used.has(q.second)) continue;
      try {
        validatePair(q, i, topic);
      } catch {
        continue;
      }
      items.push(q);
      used.add(q.first);
      used.add(q.second);
      break;
    }
  }
  if (items.length < slots.length)
    throw Error('只选出 ' + items.length + '/' + slots.length + ' 题，请再点一次选诗');
  const scene =
    typeof data.scene === 'string' &&
    /^[\p{Script=Han}，。、]{2,48}$/u.test(data.scene) &&
    !items.some((q) => [q.first, q.second].some((s) => han(data.scene).includes(s)))
      ? data.scene
      : '';
  return { topic, items, scene };
}
export async function generatePoems(topic: string, slots: number[], current: Item[]) {
  if (
    typeof topic !== 'string' ||
    (topic && !/^\p{Script=Han}$/u.test(topic)) ||
    !Array.isArray(slots) ||
    !slots.length ||
    new Set(slots).size !== slots.length ||
    slots.some((i) => !Number.isInteger(i) || i < 0 || i >= questionCount) ||
    !Array.isArray(current) ||
    current.length !== questionCount
  )
    throw Error('请检查令字与题号');
  const rows = history();
  const baseUsed = [...rows.map((row) => row.item), ...current]
    .flatMap((q) => [q.first, q.second])
    .filter((v) => typeof v === 'string' && /^\p{Script=Han}{5,7}$/u.test(v));
  const recentTopics = [...new Set(rows.map((r) => r.topic))];
  let lastError: Error | undefined;
  for (let attempt = 0; attempt < 2; attempt++) {
    const modes = planReverse(slots);
    const used = new Set(baseUsed);
    const messages = chat(topic, modes, [...used], recentTopics);
    try {
      const response = await requestJSON(
        messages,
        limit,
        estimateJSON(messages, limit),
        randomUUID(),
        reserve,
      );
      return selectPoems(response.content, topic, slots, used, modes);
    } catch (error) {
      lastError = error instanceof Error ? error : Error(String(error));
      if (!/只选出|格式不符|未返回有效/.test(lastError.message)) throw lastError;
    }
  }
  throw lastError ?? Error('选诗失败，请重试');
}
