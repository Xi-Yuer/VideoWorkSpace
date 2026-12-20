import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { json, save, type Project } from '../pipeline/content';
import { answer, type Line } from '../timeline';
import { openingLimit, closingLimit, type Script } from '../script';

export type { Script } from '../script';
export { openingLimit, closingLimit } from '../script';

const historyFile = 'local/host-history.json';
const rates = {
  'deepseek-flash': [2, 8],
  'deepseek-v4-pro': [9, 27],
} as const;
const maxTokens = 512;

export function deepseekModel() {
  const name = process.env.DEEPSEEK_MODEL || 'deepseek-flash';
  if (name !== 'deepseek-flash' && name !== 'deepseek-v4-pro')
    throw Error('DEEPSEEK_MODEL 需为 deepseek-flash 或 deepseek-v4-pro');
  return name;
}

const instruction = `你给《单字认读挑战》写普通话主持稿。只返回 JSON 对象 {"opening":"开场","closing":"收尾"}。
开场要有趣、像当面拦一句，换角度换说法。不要写「五个字」「这五个字」「说这五个字」，不要报题数，也不要每期都用「单蹦」「敢认吗」。最多二十二字符。收尾引导回忆不用提示认识几个，最多三十六字符。不要透露题目、拼音或答案，不编造数据，不喊关注。不要复用 recent 里的近期台词，也不要只改一两个字或沿用近期套话。题单只用来避免泄题。中间五题程序自动朗读。`;


function messages(p: Project, recent: string[][]) {
  const vocab: { word: string; focus: string }[] = existsSync('content/vocabulary/words.json')
    ? json('content/vocabulary/words.json')
    : [];
  const words = p.raw.items.map(({ word, target, difficulty, focus }, i) => ({
    question: i + 1,
    word, target,
    difficulty,
    focus: (focus ?? vocab.find((v) => v.word === word)?.focus ?? '').slice(0, 36),
  }));
  return [
    { role: 'system', content: instruction },
    { role: 'user', content: JSON.stringify({ words, recent: recent.slice(-5) }) },
  ];
}

// Reserve peak non-cached rates. The extra history and chat envelope are bounded.
export function scriptEstimate(p: Project) {
  const [input, output] = rates[deepseekModel()];
  const inputLimit = Buffer.byteLength(JSON.stringify(messages(p, []))) + 2400;
  return (inputLimit * input + maxTokens * output) / 1e6;
}

const normalized = (s: string) => s.replace(/[^\p{Script=Han}]/gu, '');
// Compare adjacent character pairs so punctuation and small edits cannot hide reused lines.
function similar(a: string, b: string) {
  if (a === b) return true;
  if (Math.min(a.length, b.length) < 7) return false;
  const pairs = (s: string) => new Set([...s.slice(1)].map((_, i) => s.slice(i, i + 2)));
  const left = pairs(a), right = pairs(b);
  const common = [...left].filter(pair => right.has(pair)).length;
  return 2 * common / (left.size + right.size) >= 0.75;
}

export function parseLines(p: Project, content: string, recent: string[][] = [], kept?: 'opening' | 'closing'): Line[] {
  let raw;
  try {
    raw = JSON.parse(content);
  } catch {
    throw Error('DeepSeek 未返回有效的 JSON 主持稿');
  }
  if (!raw || Object.keys(raw).length !== 2 || !('opening' in raw) || !('closing' in raw))
    throw Error('主持稿只允许开场和收尾');
  const used = recent.flat().map(normalized);
  function check(text: unknown, after: number, limit: number) {
    if (
      typeof text !== 'string' ||
      [...text].length > limit ||
      normalized(text).length < 3 ||
      !/^[\p{Script=Han}，。！？、…“”‘’]+$/u.test(text)
    )
      throw Error('台词长度或格式不符合要求');
    const key = normalized(text);
    if (p.questions.slice(after).some((q) => key.includes(q.word))) throw Error('台词提前泄露答案');
    const kind = after === 0 ? 'opening' : 'closing';
    if (kind !== kept && used.some(old => similar(old, key))) throw Error('主持台词与近期内容重复');
    return text;
  }
  const lines: Line[] = [{ kind: 'opening', text: check(raw.opening, 0, openingLimit) }];
  for (const [i, q] of p.questions.entries()) {
    const question = i + 1;
    lines.push({ kind: 'word', question, text: answer(q) });
  }
  lines.push({ kind: 'closing', text: check(raw.closing, p.questions.length, closingLimit) });
  if (similar(normalized(raw.opening), normalized(raw.closing))) throw Error('开场与收尾重复');
  return lines;
}
function staleOpening(text: string) {
  return /五个字/.test(normalized(text));
}

export function localScript(p: Project): Script {
  return {
    episode: p.raw.id,
    created: new Date().toISOString(),
    model: 'offline',
    lines: parseLines(p, JSON.stringify({ opening: '这几个字，拆开以后你还认识吗？', closing: '不用等组词，你读出了几个？' })),
  };
}

export async function writeScript(
  p: Project,
  offline: boolean,
  reserve: (amount: number, key: string) => void,
  editable = false,
) {
  const recent: string[][] = !offline && existsSync(historyFile) ? json(historyFile) : [];
  const script = localScript(p);
  let familiar = false;
  const id = randomUUID();
  if (!offline) {
    let response = await requestJSON(messages(p, recent), maxTokens, scriptEstimate(p), id, reserve);
    try {
      script.lines = parseLines(p, response.content, recent);
      if (staleOpening(script.lines[0].text)) throw Error('开场不要反复提五个字');
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      if (!/重复|五个字/.test(message)) throw error;
      response = await requestJSON(messages(p, recent), maxTokens, scriptEstimate(p), randomUUID(), reserve);
      script.lines = parseLines(p, response.content, recent);
      if (staleOpening(script.lines[0].text)) throw Error('开场不要反复提五个字');
    }
    familiar = script.lines.some(l => l.kind !== 'word' && recent.flat().some(old =>
      similar(normalized(old), normalized(l.text))));
    script.model = response.model;
    script.usage = response.usage;
    const newLines = script.lines.filter((l) => l.kind !== 'word').map((l) => l.text);
    if (!newLines.every(text => recent.flat().includes(text)))
      save(historyFile, [...recent, newLines].slice(-30));
  }
  const path = 'local/scripts/' + p.raw.id + '/' + id + '.json';
  save(path, script);
  return { script, path, familiar };
}

const lineInstruction = (kind: 'opening' | 'closing') =>
  kind === 'opening'
    ? `你只重写竖屏短视频《单字认读挑战》的开场口播。要短、冲、有趣，像当面拦一句。上限二十二字符。换一种说法，不要写「五个字」「这五个字」「说这五个字」，不要报题数，不要沿用「单蹦」「敢认吗」套话。不要解释规则、报名、泄露答案或拼音偏旁。不要复用 recent。只输出 json：{"opening":"……"}`
    : `你只重写竖屏短视频《单字认读挑战》的收尾口播。一两句点卡壳感或回味其中一题，不要写出答案词，不要喊关注点赞。上限三十六字符。只输出 json：{"closing":"……"}`;

export function lineEstimate(kind: 'opening' | 'closing') {
  const [input, output] = rates[deepseekModel()];
  const chat = [
    { role: 'system', content: lineInstruction(kind) },
    { role: 'user', content: '{"words":[{"word":"示例"}],"keep":"旧句","recent":[]}' },
  ];
  return ((Buffer.byteLength(JSON.stringify(chat)) + 256) * input + 256 * output) / 1e6;
}

/** Regenerate only opening or only closing; keep the other line as provided. */
export async function rewriteLine(
  p: Project,
  kind: 'opening' | 'closing',
  keep: string,
  reserve: (amount: number, key: string) => void,
) {
  if (kind !== 'opening' && kind !== 'closing') throw Error('只能重写开场或收尾');
  if (typeof keep !== 'string') throw Error('请先有另一句台词');
  const recent: string[][] = existsSync(historyFile) ? json(historyFile) : [];
  const chat = [
    { role: 'system', content: lineInstruction(kind) },
    {
      role: 'user',
      content: JSON.stringify({
        words: p.questions.map((q, i) => ({ question: i + 1, word: q.word })),
        keep,
        recent: recent.slice(-5),
      }),
    },
  ];
  const id = randomUUID();
  let response = await requestJSON(chat, 256, estimateJSON(chat, 256), id, reserve);
  const kept = kind === 'opening' ? 'closing' : 'opening';
  function read(content: string) {
    let raw;
    try {
      raw = JSON.parse(content);
    } catch {
      throw Error('DeepSeek 未返回有效的 JSON 台词');
    }
    const merged =
      kind === 'opening'
        ? { opening: raw?.opening, closing: keep }
        : { opening: keep, closing: raw?.closing };
    const next = parseLines(p, JSON.stringify(merged), recent, kept);
    if (kind === 'opening' && staleOpening(next[0].text)) throw Error('开场不要反复提五个字');
    return next;
  }
  let lines;
  try {
    lines = read(response.content);
  } catch (error) {
    const message = error instanceof Error ? error.message : '';
    if (!/重复|五个字/.test(message)) throw error;
    response = await requestJSON(chat, 256, estimateJSON(chat, 256), randomUUID(), reserve);
    lines = read(response.content);
  }
  const text = lines.find((l) => l.kind === kind)!.text;
  const familiar = recent.flat().some(old => similar(normalized(old), normalized(text)));
  if (!recent.flat().includes(text)) save(historyFile, [...recent, [text]].slice(-30));
  const script: Script = {
    episode: p.raw.id,
    created: new Date().toISOString(),
    model: response.model,
    usage: response.usage,
    lines,
  };
  const path = 'local/scripts/' + p.raw.id + '/' + id + '.json';
  save(path, script);
  return { script, path, text, kind, familiar };
}

export function estimateJSON(chat: { role: string; content: string }[], limit: number) {
  const [input, output] = rates[deepseekModel()];
  return ((Buffer.byteLength(JSON.stringify(chat)) + 256) * input + limit * output) / 1e6;
}
export async function requestJSON(
  chat: { role: string; content: string }[],
  limit: number,
  cost: number,
  id: string,
  reserve: (amount: number, key: string) => void,
) {
  const token = process.env.DEEPSEEK_API_KEY?.trim();
  if (!token) throw Error('请先在模型设置中配置 DEEPSEEK_API_KEY');
  const model = deepseekModel();
  const body = {
    model,
    messages: chat,
    thinking: { type: 'disabled' },
    response_format: { type: 'json_object' },
    max_tokens: limit,
    stream: false,
  };
  reserve(cost, 'deepseek-' + id);
  let response;
  try {
    response = await fetch('https://api.deepseek.com/chat/completions', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(60000),
    });
  } catch {
    throw Error('DeepSeek 请求未完成，请核对服务状态和账单');
  }
  if (!response.ok) throw Error('DeepSeek HTTP ' + response.status);
  const result = await response.json().catch(() => null);
  const choice = result?.choices?.[0];
  if (choice?.finish_reason !== 'stop' || typeof choice?.message?.content !== 'string')
    throw Error('DeepSeek 响应不完整');

  return {
    model,
    content: choice.message.content as string,
    usage: result.usage
      ? { input: Number(result.usage.prompt_tokens), output: Number(result.usage.completion_tokens) }
      : undefined,
  };
}
