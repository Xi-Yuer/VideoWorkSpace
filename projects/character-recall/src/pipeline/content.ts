import { validEntry, type Entry, type Citation } from '../lexicon';
import { createHash } from 'node:crypto';
import { readFileSync, existsSync, writeFileSync, mkdirSync, renameSync } from 'node:fs';
import { dirname } from 'node:path';
import { pinyin, polyphonic } from 'pinyin-pro';
import type { Theme, Glyph } from '../timeline';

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
export type Item = {
  entry?: Entry;
  focus?: string;
  meaning?: string;
  meaningSource?: string;
  id: string;
  target: string;
  targetIndex: number;
  word: string;
  pinyin?: string[];
  difficulty: number;
  source: string;
  readingNote?: string;
};
type Episode = {
  id: string;
  title: string;
  audience: string;
  review: 'draft' | 'checked' | 'archived';
  theme: string;
  items: Item[];
};
export function validMeaning(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^[\p{Script=Han}，。；、！？“”《》（）]{3,44}$/u.test(value) &&
    (value.match(/\p{Script=Han}/gu)?.length ?? 0) >= 3
  );
}
export function validate(raw: Episode, id: string, final = false) {
  if (
    raw.id !== id ||
    !raw.title?.trim() ||
    !raw.audience?.trim() ||
    !['draft', 'checked', 'archived'].includes(raw.review) ||
    !Array.isArray(raw.items) ||
    raw.items.length !== 5
  )
    throw Error('检查期号、标题、受众、审核状态及五题数量');
  if (final && raw.review !== 'checked') throw Error('正式导出需要 checked 题单');
  const targets = new Set<string>();
  const ids = new Set(),
    words = new Set();
  const questions = raw.items.map((item) => {
    const { word } = item;
    if (!validId(item.id) || ids.has(item.id) || words.has(word)) throw Error('题号无效或题目重复');
    if (
      !/^\p{Script=Han}{2,4}$/u.test(word) ||
      !item.source?.trim() ||
      ![1, 2, 3, 4, 5].includes(item.difficulty)
    )
      throw Error(item.id + ' 需要二至四字词、来源与 1～5 级难度');
    if ((final || item.meaning !== undefined) && !validMeaning(item.meaning))
      throw Error(word + ' 需要 3～44 字的中文释义，含标点');
    if (!item.entry || !item.meaning || !validEntry(word, item.entry))
      throw Error(word + ' 请检查词性、搭配、例句及英文对译');
    if (!Number.isInteger(item.targetIndex) || !item.target || [...word][item.targetIndex] !== item.target)
      throw Error(word + ' 目标字或位置不符');
    if (polyphonic(item.target, {type:'array'})[0]?.length !== 1)
      throw Error(item.target + ' 单字读音有歧义，请更换目标字');
    if (targets.has(item.target)) throw Error('重复目标字 ' + item.target);
    targets.add(item.target);
    ids.add(item.id);
    words.add(word);
    return { ...wordData(item), target: item.target, targetIndex: item.targetIndex, entry: item.entry, citation: citations()[word]?.[0] };
  });
  return questions;
}
export function wordData(item: Pick<Item, 'word' | 'meaning' | 'pinyin' | 'readingNote'>) {
  const { word } = item;
  if (!/^\p{Script=Han}{2,4}$/u.test(word)) throw Error('需要二至四字词');
  const auto = pinyin(word, { type: 'array' });
  const py = item.pinyin ?? auto;
  if (
    !Array.isArray(py) ||
    py.length !== [...word].length ||
    !py.every((s) => typeof s === 'string' && /^[a-züāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜńňǹḿ]{1,7}$/.test(s))
  )
    throw Error(word + ' 拼音格式有误');
  if (py.join(' ') !== auto.join(' ') && !item.readingNote?.trim())
    throw Error(word + ' 拼音与自动读音不同，请补 readingNote');
  const glyphs = [...word].map((char) => {
    const file = 'node_modules/hanzi-writer-data/' + char + '.json';
    if (!existsSync(file)) throw Error('缺少笔顺 ' + char);
    const g: Glyph = json(file);
    if (!g.strokes?.length || g.medians?.length !== g.strokes.length || g.medians.some((m) => m.length < 2))
      throw Error('笔顺损坏 ' + char);
    return { strokes: g.strokes, medians: g.medians };
  });
  return { word, pinyin: py, glyphs, meaning: item.meaning };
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

export function citations(): Record<string, Citation[]> {
  const file = 'content/vocabulary/citations.json';
  return existsSync(file) ? json(file) : {};
}
