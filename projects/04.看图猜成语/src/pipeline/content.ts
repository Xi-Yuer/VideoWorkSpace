import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { convert } from 'pinyin-pro';

export type Question = {
  id: string;
  idiom: string;
  pinyin: string[];
  difficulty: '简单' | '中等' | '挑战';
  shortMeaning: string;
  meaning: string;
  example: string;
  synonyms?: string[];
  antonyms?: string[];
  source: string;
  sourceNote: string;
  clue: string;
  subjects: string;
  actions: string;
  setting: string;
  layers: string;
  imagePrompt: string;
  requiredElements: string[];
  excludedElements: string[];
  confusable: string[];
  narration: string;
  hint: string;
  imageId?: string;
};

export type Episode = {
  id: string;
  title: string;
  audience: string;
  theme: 'ink-paper' | 'dark-scroll';
  review: 'draft' | 'checked' | 'archived';
  reviewNote?: string;
  items: Question[];
  opening: string;
  closing: string;
  caption: string;
  countdownSeconds: number;
  readMeaning: boolean;
  useHints: boolean;
  styleId?: string;
};

export const difficulties = ['简单', '简单', '中等', '中等', '挑战'] as const;
export const hash = (input: string | Buffer) => createHash('sha256').update(input).digest('hex');
export const read = (path: string) => readFileSync(path, 'utf8');
export const json = <T = any>(path: string): T => JSON.parse(read(path));

export function save(path: string, data: unknown): void {
  const encoded = JSON.stringify(data, null, 2);
  if (encoded === undefined) throw Error('没有可保存的 JSON 数据');
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.${randomUUID()}.tmp`;
  try {
    writeFileSync(tmp, encoded + '\n', { flag: 'wx' });
    renameSync(tmp, path);
  } finally {
    rmSync(tmp, { force: true });
  }
}

export function validId(id: unknown): id is string {
  return typeof id === 'string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id);
}

export function validIdiom(text: unknown): text is string {
  return typeof text === 'string' && /^\p{Unified_Ideograph}{4}$/u.test(text);
}

export function object(raw: unknown, label: string): Record<string, unknown> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw Error(label + '应为对象');
  return raw as Record<string, unknown>;
}

function text(value: unknown, label: string): string {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string') throw Error(label + '应为文字');
  return value.normalize('NFC').trim();
}

export const maxQuestionEntries = 12;

function entries(value: unknown, label: string): string[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw Error(label + '应为条目列表');
  return value.flatMap(v => typeof v === 'string' && v.trim() ? [v.normalize('NFC').trim()] : []);
}

function questionPinyin(raw: unknown, label: string): string[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) throw Error(label + '拼音应为列表');
  return raw.flatMap(value => {
    if (typeof value !== 'string' || !value.trim()) return [];
    const syllable = value.normalize('NFC').trim().toLowerCase().replace(/u:|v/g, 'ü');
    return [/[0-5]$/.test(syllable) ? convert(syllable, { format: 'numToSymbol' }) : syllable];
  });
}

export function validateSpeech(value: unknown, label: string, _max?: number, _answers?: unknown, _options?: unknown): string {
  return text(value, label);
}

export function validateImageAnswer(raw: unknown, index: number) {
  const q = object(raw, '题目');
  const label = `第 ${index + 1} 题`;
  if (!validId(q.id)) throw Error(label + '题号不合法');
  if (!validIdiom(q.idiom)) throw Error(label + '答案须为规范四字成语');
  return { id: q.id, idiom: q.idiom };
}

export function validateImageDescription(raw: unknown, index: number) {
  const q = object(raw, '题目');
  const label = `第 ${index + 1} 题`;
  const imagePrompt = text(q.imagePrompt, label + '配图提示词');
  return {
    imagePrompt,
    requiredElements: entries(q.requiredElements, label + '必备元素'),
    excludedElements: entries(q.excludedElements, label + '禁用元素'),
  };
}

function validateStoryboard(raw: unknown, index: number) {
  const q = object(raw, '分镜');
  const label = `第 ${index + 1} 题`;
  const layers = text(q.layers, label + '画面层次');
  return {
    clue: text(q.clue, label + '线索'),
    subjects: text(q.subjects, label + '角色'),
    actions: text(q.actions, label + '动作'),
    setting: text(q.setting, label + '场景'),
    layers, ...validateImageDescription(q, index),
  };
}

export function validateQuestion(raw: unknown, index: number): Question {
  const q = object(raw, '题目');
  const label = `第 ${index + 1} 题`;
  const { id, idiom } = validateImageAnswer(q, index);
  const difficulty = q.difficulty === '简单' || q.difficulty === '中等' || q.difficulty === '挑战'
    ? q.difficulty : difficulties[index] ?? '简单';
  const pinyin = questionPinyin(q.pinyin, label);
  const confusable = entries(q.confusable, label + '易混项');
  const storyboard = validateStoryboard(q, index);
  const imageId = q.imageId === '' ? undefined : q.imageId;
  if (imageId !== undefined && !validId(imageId)) throw Error(label + '图片编号不合法');
  const synonyms = q.synonyms === undefined ? undefined : entries(q.synonyms, label + '近义词');
  const antonyms = q.antonyms === undefined ? undefined : entries(q.antonyms, label + '反义词');
  return {
    id, idiom, pinyin, difficulty,
    shortMeaning: validateSpeech(q.shortMeaning, label + '短释义'),
    meaning: text(q.meaning, label + '长释义'),
    example: text(q.example, label + '例句'),
    ...(synonyms ? { synonyms } : {}),
    ...(antonyms ? { antonyms } : {}),
    source: text(q.source, label + '出处'),
    sourceNote: text(q.sourceNote, label + '出处备注'),
    ...storyboard,
    confusable,
    narration: validateSpeech(q.narration, label + '答案朗读'),
    hint: validateSpeech(q.hint, label + '提示'),
    ...(imageId === undefined ? {} : { imageId }),
  };
}

export function validateQuestionGroup(items: Question[]): void {
  const ids = new Set<string>();
  for (const q of items) {
    if (ids.has(q.id)) throw Error('本期题号重复');
    ids.add(q.id);
  }
}

export function validateEpisode(raw: unknown): Episode {
  const e = object(raw, '题单');
  if (!validId(e.id)) throw Error('期号不合法');
  if (e.theme !== 'ink-paper' && e.theme !== 'dark-scroll') throw Error('题单主题不合法');
  if (e.review !== 'draft' && e.review !== 'checked' && e.review !== 'archived') throw Error('题单审核状态不合法');
  if (!Array.isArray(e.items) || e.items.length !== difficulties.length) throw Error('题单必须填完五题才能保存');
  if (typeof e.countdownSeconds !== 'number' || !Number.isFinite(e.countdownSeconds) ||
      e.countdownSeconds < 1 || e.countdownSeconds > 30) throw Error('倒数须在 1 至 30 秒内');
  if (typeof e.readMeaning !== 'boolean' || typeof e.useHints !== 'boolean') throw Error('释义与提示开关必须明确');
  const items = Array.from(e.items, (q, i) => validateQuestion(q, i));
  validateQuestionGroup(items);
  const reviewNote = e.reviewNote === undefined ? undefined : text(e.reviewNote, '核对记录');
  const styleId = e.styleId === '' ? undefined : e.styleId;
  if (styleId !== undefined && !validId(styleId)) throw Error('风格编号不合法');
  const title = text(e.title, '标题');
  const caption = text(e.caption, '发布文案');
  return {
    id: e.id, title, audience: text(e.audience, '受众'), theme: e.theme, review: e.review,
    ...(reviewNote ? { reviewNote } : {}), items,
    opening: validateSpeech(e.opening, '开场'),
    closing: validateSpeech(e.closing, '片尾'),
    caption, countdownSeconds: e.countdownSeconds, readMeaning: e.readMeaning, useHints: e.useHints,
    ...(styleId === undefined ? {} : { styleId }),
  };
}

const dir = 'content/episodes';
const ledger = 'local/idiom-history.json';
type HistoryRow = { idiom: string; episode: string };
type UsedRow = HistoryRow & { retired?: true };
type HistoryLedger = { used: UsedRow[]; deleted: string[] };

function episodePath(id: string): string {
  if (!validId(id)) throw Error('期号不合法');
  return `${dir}/${id}.json`;
}

export function loadEpisode(id: string): Episode {
  const path = episodePath(id);
  if (!existsSync(path)) throw Error('期号不存在：' + id);
  let raw: unknown;
  try { raw = json(path); }
  catch { throw Error('题单 JSON 无法读取：' + id); }
  const ep = validateEpisode(raw);
  if (ep.id !== id) throw Error('期号与文件名不一致：' + id);
  return ep;
}

export function listEpisodes(): Episode[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter(entry => entry.isFile() && entry.name.endsWith('.json') && validId(entry.name.slice(0, -5)))
    .map(entry => entry.name.slice(0, -5)).sort().map(loadEpisode);
}

function remembered(): HistoryLedger {
  if (!existsSync(ledger)) return { used: [], deleted: [] };
  let raw: Record<string, unknown>;
  try { raw = object(json(ledger), '历史清单'); }
  catch { throw Error('成语历史清单无法读取'); }
  if (!Array.isArray(raw.used) || !raw.used.every(row => row && validId(row.episode) && validIdiom(row.idiom)) ||
      !Array.isArray(raw.deleted) || !raw.deleted.every(validId)) throw Error('成语历史清单格式错误');
  const deleted = new Set(raw.deleted);
  const used = raw.used.map((row): UsedRow => ({
    idiom: row.idiom, episode: row.episode,
    ...(row.retired === true || deleted.has(row.episode) ? { retired: true } : {}),
  }));
  return { used, deleted: raw.deleted };
}

const rows = (ep: Episode): HistoryRow[] => ep.items.map(q => ({ idiom: q.idiom, episode: ep.id }));
const dedupe = <T extends HistoryRow>(items: T[]) =>
  [...new Map(items.map(row => [`${row.episode}:${row.idiom}`, row])).values()];

export function nextEpisodeId() {
  const episodes = listEpisodes();
  const latestArchived = episodes.reduce((max, { id, review }) =>
    review === 'archived' ? Math.max(max, Number(/^idiom-(\d+)$/.exec(id)?.[1] ?? 0)) : max, 0);
  const used = new Set(episodes.map(({ id }) => id));
  if (existsSync('local/workbench')) {
    for (const entry of readdirSync('local/workbench', { withFileTypes: true })) {
      if (entry.isDirectory() && existsSync(`local/workbench/${entry.name}/draft.json`)) used.add(entry.name);
    }
  }
  const issue = (number: number) => `idiom-${String(number).padStart(3, '0')}`;
  let number = latestArchived + 1;
  while (used.has(issue(number))) number += 1;
  return issue(number);
}

export function history(exceptId?: string): HistoryRow[] {
  return listEpisodes().filter(ep => ep.id !== exceptId).flatMap(rows);
}

const discardedFile = 'local/idiom-discarded.json';
const generatedFile = 'local/idiom-generated.json';

function readWords(path: string): string[] {
  if (!existsSync(path)) return [];
  try {
    const raw = json(path);
    return Array.isArray(raw) ? [...new Set(raw.filter(validIdiom))] : [];
  } catch {
    return [];
  }
}

export function discardedIdioms(): string[] {
  return readWords(discardedFile);
}

export function discardIdiom(idiom: unknown): string[] {
  if (!validIdiom(idiom)) throw Error('请先填写要丢弃的四字成语');
  const next = [...new Set([...discardedIdioms(), idiom])];
  save(discardedFile, next);
  return next;
}

export function generatedIdioms(): string[] {
  const words = readWords(generatedFile);
  if (existsSync('local/workbench')) {
    for (const entry of readdirSync('local/workbench', { withFileTypes: true })) {
      const file = `local/workbench/${entry.name}/draft.json`;
      if (!entry.isDirectory() || !existsSync(file)) continue;
      try {
        const draft = json<{ episode?: { items?: { idiom?: unknown }[] } }>(file);
        for (const item of draft.episode?.items ?? []) if (validIdiom(item?.idiom)) words.push(item.idiom);
      } catch { /* Skip an unreadable draft. */ }
    }
  }
  return [...new Set([...words, ...listEpisodes().flatMap(ep => ep.items.map(q => q.idiom)).filter(validIdiom)])];
}

export function rememberGenerated(idioms: unknown[]): void {
  const next = [...new Set([...readWords(generatedFile), ...idioms.filter(validIdiom)])];
  save(generatedFile, next);
}

export function saveEpisode(raw: unknown): Episode {
  const ep = validateEpisode(raw);
  const path = episodePath(ep.id);
  const old = remembered();
  const prior = listEpisodes().find(item => item.id === ep.id);
  const reusedDeletedId = !prior && old.deleted.includes(ep.id);
  if (reusedDeletedId) save(ledger, {
    used: old.used,
    deleted: old.deleted.filter(id => id !== ep.id),
  });
  save(path, ep);
  return ep;
}

export function deleteEpisode(id: string): void {
  const path = episodePath(id);
  if (!existsSync(path)) return;
  const ep = loadEpisode(id);
  const old = remembered();
  save(ledger, { used: dedupe([...old.used, ...rows(ep)]), deleted: [...new Set([...old.deleted, id])] });
  rmSync(path, { force: true });
}

export function batchEpisodes(batch: string): string[] {
  if (!validId(batch)) throw Error('批次编号不合法');
  const path = `content/batches/${batch}.json`;
  if (!existsSync(path)) throw Error('批次不存在：' + batch);
  let data: Record<string, unknown>;
  try { data = object(json(path), '批次'); }
  catch { throw Error('批次清单无法读取：' + batch); }
  const ids = data.episodes;
  if (data.batch_id !== batch || !Array.isArray(ids) || !ids.length || !ids.every(validId) || new Set(ids).size !== ids.length)
    throw Error('批次格式错误或期号重复');
  return ids;
}

export function blankEpisode(id: string): Episode {
  episodePath(id);
  return {
    id, title: '看图猜成语', audience: '成年人为主，兼顾亲子共玩', theme: 'ink-paper', review: 'draft',
    items: [], opening: '你真看懂了？', closing: '刚才哪一幅让你卡住了？',
    caption: '五幅图里各藏一个成语，看看你能猜出几个。', countdownSeconds: 3, readMeaning: true, useHints: false,
  };
}
