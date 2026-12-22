import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { character, clue, pendingSource, questionCount, sampleSource, text, type Character } from '../character';
import type { Theme } from '../timeline';
import { hostLine } from '../script';

export type Episode = {
  id: string;
  title: string;
  theme: string;
  review: 'draft' | 'checked';
  reviewNote?: string;
  archived?: true;
  opening?: string;
  closing?: string;
  items: Character[];
};
export type Project = {
  raw: Episode;
  questions: Character[];
  theme: Theme;
  themeId: string;
  path: string;
};

const themeIds = ['ink-paper', 'dark-scroll'];
const episodeDir = 'content/episodes';
const retiredDir = 'local/deleted-episodes';
export const validId = (id: unknown): id is string =>
  typeof id === 'string' && /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(id) && id.length <= 64;

export const read = (file: string) => readFileSync(file, 'utf8');
export const json = (file: string) => JSON.parse(read(file));
export const hash = (data: string | Buffer) => createHash('sha256').update(data).digest('hex');

export function save(file: string, value: unknown) {
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.${randomUUID()}.tmp`;
  try {
    writeFileSync(tmp, JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });
    renameSync(tmp, file);
  } finally {
    rmSync(tmp, { force: true });
  }
}

function themePath(id: unknown) {
  if (typeof id !== 'string' || !themeIds.includes(id)) throw Error('请选择浅色水墨或暗金书卷');
  return `themes/${id}`;
}

export function themes() {
  return themeIds.map((id) => {
    const path = themePath(id);
    return { id, theme: json(path + '/theme.json') as Theme, bg: '/' + path + '/preview.png' };
  });
}

export function episode(raw: unknown): Episode {
  if (!raw || typeof raw !== 'object') throw Error('期文件格式不正确');
  const row = raw as Record<string, unknown>;
  if (!validId(row.id)) throw Error('期号须为小写英文字母、数字及连接符');
  if (row.review !== 'draft' && row.review !== 'checked') throw Error('请选择草稿或已校对');
  const theme = row.theme ?? 'ink-paper';
  themePath(theme);
  if (!Array.isArray(row.items) || row.items.length !== questionCount) throw Error(`每期需要 ${questionCount} 题`);
  const items = row.items.map((entry, i) => {
    try {
      return character(entry);
    } catch (error) {
      throw Error(`第 ${i + 1} 题：${error instanceof Error ? error.message : '内容无效'}`);
    }
  });
  if (new Set(items.map((item) => item.answer)).size !== items.length) throw Error('同一期不能重复答案字');
  if (new Set(items.map(clue)).size !== items.length) throw Error('同一期有两题的部件和排列完全相同，请核对');
  const title = text(row.title, 36, '标题');
  const reviewNote = row.reviewNote ? text(row.reviewNote, 240, '校对说明') : undefined;
  if (row.review === 'checked') {
    if (!reviewNote) throw Error('标记已校对前须填写校对说明');
    if (items.some(({ source }) => source === pendingSource || source === sampleSource || /待核|待补|未核/.test(source)))
      throw Error('请先核对各题出处、拆分、读音和释义');
  }
  if (row.archived !== undefined && typeof row.archived !== 'boolean') throw Error('期文件的归档状态无效');
  const opening = hostLine(row.opening, 'opening');
  const closing = hostLine(row.closing, 'closing');
  return { id: row.id, title, theme: theme as string, review: row.review, ...(reviewNote ? { reviewNote } : {}),
    ...(row.archived === true ? { archived: true as const } : {}),
    ...(opening ? { opening } : {}), ...(closing ? { closing } : {}), items };
}


function episodePath(id: string) {
  if (!validId(id)) throw Error('无效期号');
  return `${episodeDir}/${id}.json`;
}

export function load(id: string, theme?: string, final = false): Project {
  const raw = episode(json(episodePath(id)));
  if (raw.id !== id) throw Error('期号与文件名不匹配');
  if (final && raw.review !== 'checked') throw Error('正式导出仅允许已校对的题单');
  const themeId = theme ?? raw.theme;
  const path = themePath(themeId);
  return { raw, questions: raw.items, theme: json(path + '/theme.json') as Theme, themeId, path };
}

export function episodes() {
  return readdirSync(episodeDir)
    .filter((name) => name.endsWith('.json') && validId(name.slice(0, -5)))
    .sort()
    .map((name) => {
      const item = episode(json(episodeDir + '/' + name));
      if (item.id + '.json' !== name) throw Error(`${name} 的期号与文件名不一致`);
      return item;
    });
}

const episodeNumber = (id: string) => Number(/^merge-(\d{1,8})$/.exec(id)?.[1] ?? NaN);
const formatEpisodeId = (number: number) => 'merge-' + String(number).padStart(3, '0');

export function nextId(existing: Episode[]) {
  const used = new Set(existing.map(({ id }) => episodeNumber(id)));
  let number = 1;
  while (used.has(number)) number++;
  return formatEpisodeId(number);
}

export function saveEpisode(raw: unknown, create: boolean) {
  const item = episode(raw);
  const file = episodePath(item.id);
  if (create === existsSync(file))
    throw Error(create ? '该期号已存在，请刷新期列表' : '未找到原期文件');
  if (item.archived) throw Error('请用归档操作变更归档状态');
  if (!create) {
    const old = load(item.id).raw;
    if (old.archived) throw Error('已归档的期不能修改，请先取消归档');
    if (old.review === 'checked' && item.review === 'checked' && JSON.stringify(old.items) !== JSON.stringify(item.items))
      throw Error('题目已变更，请先保存为草稿，重新校对后再标记为已校对');
  }
  save(file, item);
  return item;
}

function episodeDirectories(id: string) {
  const directories = [`local/art/${id}`, `local/previews/${id}`, `local/scripts/${id}`, `outputs/covers/${id}`];
  if (existsSync('outputs')) {
    for (const entry of readdirSync('outputs', { withFileTypes: true })) {
      if (entry.isDirectory() && entry.name !== 'covers') directories.push(`outputs/${entry.name}/${id}`);
    }
  }
  return directories;
}

function movePath(from: string, to: string) {
  if (!existsSync(from) || from === to) return;
  if (existsSync(to)) throw Error(`目标位置已存在，未覆盖：${to}`);
  mkdirSync(dirname(to), { recursive: true });
  renameSync(from, to);
}

function relocateDirectories(from: string, to: string) {
  // Output batch directories follow their episode; destinations belong to the same batch.
  for (const source of episodeDirectories(from)) {
    if (!existsSync(source)) continue;
    movePath(source, source.replace(new RegExp(`/${from}$`), `/${to}`));
  }
}

function renumberDrafts() {
  const list = episodes()
    .map((item) => ({ ...item, num: episodeNumber(item.id) }))
    .filter((item) => Number.isFinite(item.num))
    .sort((a, b) => a.num - b.num);
  const archived = new Set(list.filter((item) => item.archived).map((item) => item.num));
  const map = new Map<string, string>();
  const plan: { from: string; to: string }[] = [];
  let number = 1;
  for (const item of list) {
    if (item.archived) {
      map.set(item.id, item.id);
      continue;
    }
    while (archived.has(number)) number++;
    const to = formatEpisodeId(number++);
    map.set(item.id, to);
    if (item.id !== to) plan.push({ from: item.id, to });
  }
  const temporary = plan.map(({ from, to }, index) => {
    const tmp = `merge-tmp-${index}-${randomUUID()}`;
    relocateEpisode(from, tmp);
    return { tmp, to };
  });
  for (const { tmp, to } of temporary) relocateEpisode(tmp, to);
  return map;
}

function relocateEpisode(from: string, to: string) {
  const raw = json(episodePath(from));
  const oldTitle = `拆字识字挑战 · 第 ${String(episodeNumber(from)).padStart(3, '0')} 期`;
  const title = raw.title === oldTitle
    ? `拆字识字挑战 · 第 ${String(episodeNumber(to)).padStart(3, '0')} 期`
    : raw.title;
  save(episodePath(to), { ...raw, id: to, title });
  rmSync(episodePath(from));
  relocateDirectories(from, to);
  const script = `local/scripts/${to}`;
  if (existsSync(script)) {
    for (const name of readdirSync(script)) {
      if (!name.endsWith('.json')) continue;
      const path = `${script}/${name}`;
      const value = json(path);
      if (value?.episode === from) save(path, { ...value, episode: to });
    }
  }
}

function rewriteBatches(map: Map<string, string>) {
  const unupdated: string[] = [];
  if (!existsSync('content/batches')) return unupdated;
  for (const name of readdirSync('content/batches')) {
    if (!name.endsWith('.json') || !validId(name.slice(0, -5))) continue;
    const file = `content/batches/${name}`;
    try {
      const batch = json(file);
      if (!Array.isArray(batch?.episodes)) continue;
      const next = [...new Set(batch.episodes
        .map((id: string) => map.has(id) ? map.get(id) : id)
        .filter((id: unknown) => typeof id === 'string' && id && existsSync(episodePath(id))))];
      if (JSON.stringify(next) !== JSON.stringify(batch.episodes)) save(file, { ...batch, episodes: next });
    } catch {
      unupdated.push(name);
    }
  }
  return unupdated;
}

export function archiveEpisode(id: string, archived: boolean) {
  const { archived: previous, ...raw } = load(id).raw;
  if (Boolean(previous) !== archived) save(episodePath(id), archived ? { ...raw, archived: true } : raw);
}

export function usedQuestions() {
  const retired = existsSync(retiredDir)
    ? readdirSync(retiredDir).filter((file) => file.endsWith('.json') && validId(file.slice(0, -5)))
        .map((file) => episode(json(`${retiredDir}/${file}`)))
    : [];
  return [...episodes(), ...retired].flatMap(({ items }) => items);
}

export function deleteEpisode(id: string) {
  const file = episodePath(id);
  if (!validId(id)) throw Error('无效期号');
  const renamed: Record<string, string> = {};
  if (existsSync(file)) {
    load(id);
    // Keep each deletion separately so reusing an episode number cannot overwrite its question history.
    const history = `${retiredDir}/${id}-${randomUUID()}`;
    mkdirSync(retiredDir, { recursive: true });
    renameSync(file, `${history}.json`);
    for (const source of episodeDirectories(id)) {
      if (!existsSync(source)) continue;
      // Keep deleted backgrounds inside the gallery so other episodes and projects can still reuse them.
      const target = source.startsWith('local/art/')
        ? `local/art/deleted-${randomUUID()}`
        : `${history}-assets/${source}`;
      movePath(source, target);
    }
  }
  const map = renumberDrafts();
  map.set(id, '');
  for (const [from, to] of map) if (to && from !== to && !from.startsWith('merge-tmp-')) renamed[from] = to;
  return { unupdated: rewriteBatches(map), renamed };
}

export function batchIds(batch: string): string[] {
  if (!validId(batch)) throw Error('无效批次编号');
  const data = json(`content/batches/${batch}.json`);
  if (data?.batch_id !== batch || !Array.isArray(data?.episodes) || !data.episodes.length ||
      !data.episodes.every(validId) || new Set(data.episodes).size !== data.episodes.length)
    throw Error('批次编号、期号或期列表不正确，批次必须非空且不重复');
  const active = (data.episodes as string[]).filter((id) => existsSync(episodePath(id)));
  if (!active.length) throw Error('批次没有可制作的期，请补充期号');
  return active;
}
