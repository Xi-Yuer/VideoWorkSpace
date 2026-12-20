import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { convert, pinyin, polyphonic, segment } from 'pinyin-pro';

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

const han = (text: string) => text.normalize('NFKC').replace(/[^\p{Script=Han}]/gu, '');
const pinyinKey = (text: string) =>
  text.normalize('NFKC').toLowerCase().replace(/u:/g, 'ü').normalize('NFD')
    .replace(/u\u0308/g, 'v').replace(/[^a-z]/g, '');
const readings = (text: string) => pinyin(text, { type: 'array', toneSandhi: false });

export function validIdiom(text: unknown): text is string {
  return typeof text === 'string' && /^\p{Unified_Ideograph}{4}$/u.test(text);
}

export function object(raw: unknown, label: string): Record<string, unknown> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw Error(label + '应为对象');
  return raw as Record<string, unknown>;
}

function text(value: unknown, label: string, max: number, allowEmpty = false): string {
  if (typeof value !== 'string') throw Error(label + '应为文字');
  const cleaned = value.normalize('NFC').trim();
  if ((!allowEmpty && !cleaned) || [...cleaned].length > max) throw Error(`${label}须填写且不超过 ${max} 字`);
  return cleaned;
}

export const maxQuestionEntries = 12;

function entries(value: unknown, label: string, min = 1): string[] {
  if (!Array.isArray(value) || value.length < min || value.length > maxQuestionEntries)
    throw Error(label + '应为有效的条目列表');
  return Array.from(value, v => text(v, label, 100));
}

function relatedWords(value: unknown, label: string, idiom: string): string[] {
  if (!Array.isArray(value) || value.length > 6) throw Error(label + '最多填写六个词语');
  const words = value.map(word => text(word, label, 8, true)).filter(Boolean);
  if (words.some(word => word === idiom || !/^\p{Script=Han}{2,8}$/u.test(word)))
    throw Error(label + '每项须为不同于本题成语的二至八字中文词语');
  return [...new Set(words)];
}

function questionPinyin(raw: unknown, idiom: string, label: string): string[] {
  if (!Array.isArray(raw) || raw.length !== 4) throw Error(label + '拼音应为四个音节');
  const syllables = Array.from(raw, value => {
    const syllable = text(value, label + '拼音', 9).toLowerCase().replace(/u:|v/g, 'ü');
    return /[0-5]$/.test(syllable) ? convert(syllable, { format: 'numToSymbol' }) : syllable;
  });
  const phrase = readings(idiom);
  const possible = polyphonic(idiom, { type: 'array' });
  const inDictionary = segment(idiom, { toneSandhi: false }).length === 1;
  if (syllables.some((v, i) => !/^\p{Script=Latin}+$/u.test(v) ||
      (v !== phrase[i] && (inDictionary || !possible[i]?.includes(v)))))
    throw Error(label + '拼音与成语读音不符，请检查声调和多音字');
  return syllables;
}

/** Match Han text, equivalents read alike, and Latin/mixed pinyin, ignoring separator and tone variants. */
export function leaksAnswer(line: string, answer: Pick<Question, 'idiom' | 'pinyin'>): boolean {
  const chinese = han(line);
  if (chinese.includes(answer.idiom)) return true;
  const spoken = readings(chinese).map(pinyinKey);
  const alternatives = [answer.pinyin, readings(answer.idiom)]
    .filter(Array.isArray).map(value => value.map(pinyinKey));
  // Compare whole Han syllables, while accepting unsegmented Latin pinyin and mixed spellings.
  const mixed = /\p{Script=Latin}/u.test(line) ? pinyinKey(readings(line.normalize('NFKC')).join('')) : '';
  return alternatives.some(keys => keys.length === 4 && keys.every(Boolean) &&
    (spoken.some((_, index) => keys.every((key, offset) => spoken[index + offset] === key)) ||
     mixed.includes(keys.join(''))));
}

type Answer = Pick<Question, 'idiom' | 'pinyin'>;
const missingAnswer = (answers: Answer[], value: string) =>
  answers.every(answer => !validIdiom(answer.idiom) || !leaksAnswer(value, answer));

export function validateSpeech(
  value: unknown, label: string, max: number, answers: Answer[], options: { empty?: boolean; reads?: string } = {},
): string {
  const line = text(value, label, max, options.empty);
  if (!line && options.empty) return line;
  if (!missingAnswer(answers, line)) throw Error(label + '泄露本期答案');
  if (!/^[\p{Script=Han}，。！？、；：…—“”‘’「」『』《》,!?;:.\s]+$/u.test(line) || !han(line) ||
      /[\r\n]/.test(line) || (options.reads && !line.includes(options.reads)))
    throw Error(label + '读稿应为可直接朗读的一句中文' + (options.reads ? '，并读出本题成语' : ''));
  return line;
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
  const imagePrompt = text(q.imagePrompt, label + '配图提示词', 1200);
  if (/\d+\s*[:：x×]\s*\d+|画幅|宽高比|(?:画风|风格|画幅|分辨率)[为是：:]/i.test(imagePrompt))
    throw Error(label + '配图提示词只写画面内容，不设风格、画幅或分辨率');
  return {
    imagePrompt,
    requiredElements: entries(q.requiredElements, label + '必备元素'),
    excludedElements: entries(q.excludedElements, label + '禁用元素'),
  };
}

function validateStoryboard(raw: unknown, index: number) {
  const q = object(raw, '分镜');
  const label = `第 ${index + 1} 题`;
  const layers = text(q.layers, label + '画面层次', 360);
  if (!/(前景|近景)/.test(layers) || !/中景/.test(layers) || !/(远景|背景)/.test(layers))
    throw Error(label + '画面层次须说明前景、中景和远景');
  return {
    clue: text(q.clue, label + '线索', 100),
    subjects: text(q.subjects, label + '角色', 250),
    actions: text(q.actions, label + '动作', 250),
    setting: text(q.setting, label + '场景', 250),
    layers, ...validateImageDescription(q, index),
  };
}

export function validateQuestion(raw: unknown, index: number, useHints = true, otherAnswers: Answer[] = []): Question {
  const q = object(raw, '题目');
  const label = `第 ${index + 1} 题`;
  const { id, idiom } = validateImageAnswer(q, index);
  const difficulty = difficulties[index];
  if (!difficulty || q.difficulty !== difficulty) throw Error(label + '难度须按简单、简单、中等、中等、挑战排列');
  const pinyin = questionPinyin(q.pinyin, idiom, label);
  const ownAnswer = { idiom, pinyin };
  const answers = [ownAnswer, ...otherAnswers];
  const confusable = entries(q.confusable, label + '易混项', 0);
  if (confusable.some(word => !validIdiom(word) || word === q.idiom))
    throw Error(label + '易混项应为不同于答案的四字成语');
  const storyboard = validateStoryboard(q, index);
  const imageId = q.imageId === '' ? undefined : q.imageId;
  if (imageId !== undefined && !validId(imageId)) throw Error(label + '图片编号不合法');
  const synonyms = q.synonyms === undefined ? undefined : relatedWords(q.synonyms, label + '近义词', idiom);
  const antonyms = q.antonyms === undefined ? undefined : relatedWords(q.antonyms, label + '反义词', idiom);
  if (synonyms?.some(word => antonyms?.includes(word))) throw Error(label + '近义词和反义词不能混用');
  return {
    id, idiom, pinyin, difficulty,
    shortMeaning: validateSpeech(q.shortMeaning, label + '短释义', 50, []),
    meaning: text(q.meaning, label + '长释义', 260),
    example: text(q.example, label + '例句', 150),
    ...(synonyms ? { synonyms } : {}),
    ...(antonyms ? { antonyms } : {}),
    source: text(q.source, label + '出处', 160),
    sourceNote: text(q.sourceNote, label + '出处备注', 300),
    ...storyboard,
    confusable,
    narration: validateSpeech(q.narration, label + '答案朗读', 64,
      otherAnswers.filter(answer => answer.idiom !== idiom), { reads: idiom }),
    hint: validateSpeech(q.hint, label + '提示', 64, answers, { empty: true }),
    ...(imageId === undefined ? {} : { imageId }),
  };
}

function similarImage(a: string, b: string): boolean {
  const left = han(a), right = han(b);
  if (left === right && left) return true;
  if (Math.min(left.length, right.length) < 20) return false;
  const pairs = (s: string) => new Set(Array.from({ length: s.length - 1 }, (_, i) => s.slice(i, i + 2)));
  const x = pairs(left), y = pairs(right);
  return 2 * [...x].filter(part => y.has(part)).length / (x.size + y.size) >= 0.82;
}

export function validateQuestionGroup(items: Question[]): void {
  const seen = new Set<string>();
  const ids = new Set<string>();
  for (const [index, q] of items.entries()) {
    if (ids.has(q.id) || seen.has(q.idiom)) throw Error('本期题号或答案重复');
    ids.add(q.id); seen.add(q.idiom);
    if (items.slice(0, index).some(other => similarImage(other.imagePrompt, q.imagePrompt)))
      throw Error('本期有题目的画面描述相同或过于相似');
    if (!missingAnswer(items, q.clue) || !missingAnswer(items, q.hint))
      throw Error('题中线索或提示泄露本期答案');
    const others = items.filter(other => other !== q);
    if (!missingAnswer(others, q.narration))
      throw Error('题中读稿泄露其他题答案');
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
  const answers = Array.from(e.items, (raw, i) => {
    const q = object(raw, `第 ${i + 1} 题`);
    if (!validIdiom(q.idiom)) throw Error(`第 ${i + 1} 题答案须为规范四字成语`);
    return { idiom: q.idiom, pinyin: questionPinyin(q.pinyin, q.idiom, `第 ${i + 1} 题`) };
  });
  const items = Array.from(e.items, (q, i) => validateQuestion(q, i, e.useHints === true,
    answers.filter((_, n) => n !== i)));
  validateQuestionGroup(items);
  const reviewNote = e.reviewNote === undefined ? undefined : text(e.reviewNote, '核对记录', 800, true);
  if (e.review === 'checked' && (!reviewNote || items.some(q => /待核|待查/.test(q.source + q.sourceNote))))
    throw Error('标为已核对前请补核对记录，并处理待核出处');
  const styleId = e.styleId === '' ? undefined : e.styleId;
  if (styleId !== undefined && !validId(styleId)) throw Error('风格编号不合法');
  const title = text(e.title, '标题', 100);
  const caption = text(e.caption, '发布文案', 300);
  if (!missingAnswer(items, title) || !missingAnswer(items, caption)) throw Error('标题或发布文案泄露本期答案');
  return {
    id: e.id, title, audience: text(e.audience, '受众', 100), theme: e.theme, review: e.review,
    ...(reviewNote ? { reviewNote } : {}), items,
    opening: validateSpeech(e.opening, '开场', 90, items),
    closing: validateSpeech(e.closing, '片尾', 90, []),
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
  const issue = (number: number) => `idiom-${String(number).padStart(3, '0')}`;
  let number = latestArchived + 1;
  while (used.has(issue(number))) number += 1;
  return issue(number);
}

export function history(exceptId?: string): HistoryRow[] {
  return listEpisodes().filter(ep => ep.id !== exceptId).flatMap(rows);
}

export function saveEpisode(raw: unknown): Episode {
  const ep = validateEpisode(raw);
  const path = episodePath(ep.id);
  const old = remembered();
  const episodes = listEpisodes();
  const prior = episodes.find(item => item.id === ep.id);
  const used = new Map(episodes.filter(item => item.id !== ep.id).flatMap(rows).map(row => [row.idiom, row.episode]));
  for (const q of ep.items) {
    const existing = used.get(q.idiom);
    if (existing) throw Error(`${q.idiom} 已在往期 ${existing} 使用`);
  }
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
    items: [], opening: '先别划走，很多人第一眼就会看错。', closing: '刚才哪一幅让你卡住了？',
    caption: '五幅图里各藏一个成语，看看你能猜出几个。', countdownSeconds: 3, readMeaning: true, useHints: false,
  };
}
