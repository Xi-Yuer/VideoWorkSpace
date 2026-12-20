import { han, leaks, questionCount, validatePair, projectQuestion, type Item } from '../poem';
import type { Theme } from '../timeline';
import { createHash } from 'node:crypto';
import { readFileSync, existsSync, writeFileSync, mkdirSync, renameSync } from 'node:fs';
import { dirname } from 'node:path';
export const hash = (b: string | Buffer) => createHash('sha256').update(b).digest('hex');
export const read = (p: string) => readFileSync(p, 'utf8');
export const json = (p: string) => JSON.parse(read(p));
export const save = (path: string, data: unknown) => {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = path + '.' + process.pid;
  writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n');
  renameSync(tmp, path);
};
export function validId(value: unknown): value is string {
  return typeof value === 'string' && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(value);
}
export function batchIds(id: string): string[] {
  if (!validId(id)) throw Error('批次编号不合法');
  const { batch_id, episodes } = json('content/batches/' + id + '.json');
  if (
    batch_id !== id ||
    !Array.isArray(episodes) ||
    !episodes.length ||
    !episodes.every(validId) ||
    new Set(episodes).size !== episodes.length
  )
    throw Error('批次格式错误或期号重复');
  return episodes;
}

export type Episode = {
  id: string;
  title: string;
  audience: string;
  topic: string;
  theme: string;
  items: Item[];
  review: 'draft' | 'checked' | 'archived';
  reviewNote?: string;
};
export function validate(raw: Episode, id: string, final = false) {
  if (
    raw.id !== id ||
    !validId(id) ||
    !raw.title?.trim() ||
    !raw.audience?.trim() ||
    !['draft', 'checked', 'archived'].includes(raw.review) ||
    !Array.isArray(raw.items) ||
    raw.items.length !== questionCount
  )
    throw Error('检查期号、标题、受众、审核状态及五题数量');
  if (typeof raw.topic !== 'string' || !/^\p{Script=Han}$/u.test(raw.topic)) throw Error('令字须为一个汉字');
  if (final && (raw.review !== 'checked' || !raw.reviewNote?.trim()))
    throw Error('正式导出需要 checked 和核对记录');
  const ids = new Set(),
    lines = new Set();
  raw.items.forEach((q, i) => {
    if (typeof q.first === 'string') q.first = han(q.first);
    if (typeof q.second === 'string') q.second = han(q.second);
    validatePair(q, i, raw.topic);
    if (!validId(q.id) || ids.has(q.id) || lines.has(q.first) || lines.has(q.second))
      throw Error('第' + (i + 1) + '题题号或诗句重复');
    ids.add(q.id);
    lines.add(q.first);
    lines.add(q.second);
    if (final && /待核|待查/.test(q.source)) throw Error(q.id + ' 来源待核');
  });
  const questions = raw.items.map((q, i) => projectQuestion(q, i, raw.topic, raw.items));
  if (questions.some((q) => leaks(q.line, raw.items))) throw Error('有题面包含另一题的答案，请换题');
  return questions;
}
export function load(id: string, override?: string, final = false) {
  if (!validId(id)) throw Error('期号不合法');
  const raw: Episode = json('content/episodes/' + id + '.json');
  const questions = validate(raw, id, final);
  const themeId = override ?? raw.theme ?? 'ink-paper';
  if (!validId(themeId)) throw Error('主题编号不合法');
  const path = 'themes/' + themeId;
  const theme: Theme = json(path + '/theme.json');
  if (
    !(
      theme.size >= 260 &&
      theme.size * 2 + theme.gap <= 820 &&
      theme.gap >= 0 &&
      theme.gridTop >= 653 &&
      theme.gridTop + theme.size < 1130 &&
      theme.strokeSpeed > 0 &&
      theme.tickGain >= 0 &&
      theme.tickGain <= 1 &&
      theme.brushGain >= 0 &&
      theme.brushGain <= 1
    )
  )
    throw Error('主题参数不在安全范围内');
  return { raw, questions, theme, themeId, path };
}
export type Project = ReturnType<typeof load>;
