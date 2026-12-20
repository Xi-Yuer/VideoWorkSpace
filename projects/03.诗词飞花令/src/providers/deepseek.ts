import { leaks } from '../poem';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { json, save, type Project } from '../pipeline/content';
import { spoken, spokenAnswer, type Line } from '../timeline';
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

const instruction = `你给小山芝士《诗词飞花令》写自然、利落的普通话主持稿。像朋友邀人对诗。只返回 JSON 对象 {"opening":"开场","closing":"收尾"}。
开场限22字符，一句短问或挑战，开场单独展示令字与台词，可点令字或预告有正接也有反接。五题里接下句与补上句随机穿插，先读题面再计时，倒数后动画揭晓并朗读答案。收尾限36字符，只问卡在哪题、接对几句或还能想到哪句。只用汉字与中文标点。不得引诗、举例、提示答案、提前揭晓、虚构排名、求赞或复用近期台词。`;

function messages(p: Project, recent: string[][]) {
  const words = { topic: p.raw.topic, prompts: p.questions.map((q) => q.line) };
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
  const left = pairs(a),
    right = pairs(b);
  const common = [...left].filter((pair) => right.has(pair)).length;
  return (2 * common) / (left.size + right.size) >= 0.75;
}

export function parseLines(
  p: Project,
  content: string,
  recent: string[][] = [],
  kept?: 'opening' | 'closing',
): Line[] {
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
    if (leaks(key, p.raw.items) || p.questions.some((q) => key.includes(q.line)))
      throw Error('台词提前泄露答案');
    const kind = after === 0 ? 'opening' : 'closing';
    if (kind !== kept && used.some((old) => similar(old, key))) throw Error('主持台词与近期内容重复');
    return text;
  }
  const lines: Line[] = [{ kind: 'opening', text: check(raw.opening, 0, openingLimit) }];
  for (const [i, q] of p.questions.entries()) {
    const question = i + 1;
    lines.push({ kind: 'word', question, text: spoken(q) });
    lines.push({ kind: 'answer', question, text: spokenAnswer(q) });
  }
  lines.push({ kind: 'closing', text: check(raw.closing, p.questions.length, closingLimit) });
  if (similar(normalized(raw.opening), normalized(raw.closing))) throw Error('开场与收尾重复');
  return lines;
}

export function localScript(p: Project): Script {
  return {
    episode: p.raw.id,
    created: new Date().toISOString(),
    model: 'offline',
    lines: parseLines(
      p,
      JSON.stringify({ opening: '五句飞花令，正接反接都来！', closing: '哪一句让你多想了一会儿？' }),
    ),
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
    const response = await requestJSON(messages(p, recent), maxTokens, scriptEstimate(p), id, reserve);
    script.lines = parseLines(p, response.content, editable ? [] : recent);
    const host = script.lines.filter((l) => l.kind === 'opening' || l.kind === 'closing');
    familiar = host.some((l) => recent.flat().some((old) => similar(normalized(old), normalized(l.text))));
    script.model = response.model;
    script.usage = response.usage;
    const newLines = host.map((l) => l.text);
    if (!newLines.every((text) => recent.flat().includes(text)))
      save(historyFile, [...recent, newLines].slice(-30));
  }
  const path = 'local/scripts/' + p.raw.id + '/' + id + '.json';
  save(path, script);
  return { script, path, familiar };
}

const lineInstruction = (kind: 'opening' | 'closing') =>
  kind === 'opening'
    ? `你只重写竖屏短视频《诗词飞花令》的开场口播。像朋友邀人接诗，一句短问或挑战，限二十二字符。五题有正接也有反接，不引诗、不泄题、不虚构排名、不提前公布答案。只用汉字和中文标点。只输出 json：{"opening":"……"}`
    : `你只重写竖屏短视频《诗词飞花令》的收尾口播。问哪题卡住、接对几句或还有哪些同令诗句。只用汉字和中文标点，不引用诗句或答案，不求赞。上限三十六字符。只输出 json：{"closing":"……"}`;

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
        topic: p.raw.topic,
        prompts: p.questions.map((q) => q.line),
        keep,
        recent: recent.slice(-5),
      }),
    },
  ];
  const id = randomUUID();
  const response = await requestJSON(chat, 256, estimateJSON(chat, 256), id, reserve);
  let raw;
  try {
    raw = JSON.parse(response.content);
  } catch {
    throw Error('DeepSeek 未返回有效的 JSON 台词');
  }
  const merged =
    kind === 'opening' ? { opening: raw?.opening, closing: keep } : { opening: keep, closing: raw?.closing };
  const lines = parseLines(p, JSON.stringify(merged));
  const text = lines.find((l) => l.kind === kind)!.text;
  const familiar = recent.flat().some((old) => similar(normalized(old), normalized(text)));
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
