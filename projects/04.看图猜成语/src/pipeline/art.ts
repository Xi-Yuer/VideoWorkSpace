import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import {
  copyFileSync,
  readdirSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { hash, json, read, save, validId } from './content';
import { assertBudget, quote, releaseReservation, reserve } from './budget';
import { generate, imageModel, SubmissionHttpError, type Source } from '../providers/cloud';
import { getStyle } from './illustrations';
import { envPath } from '../environment';

export type ArtItem = {
  id: string;
  prompt: string;
  file: string;
  model: string;
  provider: Source;
  created: string;
  theme?: string;
  origin?: string;
  project?: string;
  cost?: number;
};
export type ArtBoard = {
  theme: string;
  prompt: string;
  selected: string | null;
  items: ArtItem[];
};

const env = process.env;
/** Global durable gallery; survives episode delete/renumber. */
export const LIBRARY = 'library';
const root = (id: string) => 'local/art/' + id;
const manifestPath = (id: string) => root(id) + '/manifest.json';
type ImageEntry = { episode: string; item: ArtItem; path: string };
const workspaceGallery = 'workspace-gallery';
const require = createRequire(import.meta.url);
function sharedArt() {
  const workspace = dirname(envPath());
  const file = join(workspace, 'tools/shared-art.cjs');
  if (workspace === resolve('.') || !existsSync(file)) return undefined;
  return require(file) as {
    list(): Omit<ImageEntry, 'episode'>[];
    archived(file: string): string;
    resolve(file: string): string;
    remember(item: ArtItem, path: string): boolean;
  };
}

function storedArtPath(id: string, file: string) {
  const shared = `${root(LIBRARY)}/${file}`;
  if (existsSync(shared)) return shared;
  const legacy = `${root(id)}/${file}`;
  return existsSync(legacy) ? legacy : sharedArt()?.archived(file) ?? '';
}

function source(s = 'local'): Source {
  if (s === 'local' || s === 'bailian' || s === 'volcengine') return s;
  throw Error('来源需为 local / bailian / volcengine');
}

function empty(theme: string): ArtBoard {
  return { theme, prompt: themePrompt(theme), selected: null, items: [] };
}

export function themePrompt(theme: string) {
  if (!validId(theme) || !existsSync('themes/' + theme + '/prompt.txt')) throw Error('主题不存在');
  return read('themes/' + theme + '/prompt.txt').trim();
}

export function loadArt(id: string, theme: string): ArtBoard {
  if (!validId(id) || !validId(theme)) throw Error('期号或主题不合法');
  const file = manifestPath(id);
  if (!existsSync(file)) return empty(theme);
  const raw = json(file) as ArtBoard;
  if (!raw || typeof raw.prompt !== 'string' || !Array.isArray(raw.items)) throw Error('配图清单损坏');
  const storedTheme =
    raw.theme ??
    (existsSync('content/episodes/' + id + '.json')
      ? json('content/episodes/' + id + '.json').theme
      : theme);
  const items = raw.items
    .filter(
      (it) =>
        it &&
        /^[a-f0-9]{16}$/.test(it.id) &&
        it.file === it.id + '.png' &&
        storedArtPath(id, it.file),
    )
    .map((it) => ({ ...it, theme: it.theme ?? storedTheme }));
  const selected =
    storedTheme === theme && items.some((it) => it.id === raw.selected) ? raw.selected : null;
  return {
    theme,
    prompt: storedTheme === theme && raw.prompt ? raw.prompt : themePrompt(theme),
    selected,
    items,
  };
}

function persist(id: string, board: ArtBoard) {
  mkdirSync(root(id), { recursive: true });
  save(manifestPath(id), board);
  return board;
}

function rememberLibrary(item: ArtItem, pngPath: string) {
  if (!pngPath || !existsSync(pngPath)) throw Error('配图文件不存在');
  if (sharedArt()?.remember(item, pngPath)) return;
  mkdirSync(root(LIBRARY), { recursive: true });
  const dest = root(LIBRARY) + '/' + item.file;
  if (!existsSync(dest)) {
    const temp = `${dest}.${randomUUID()}.tmp`;
    try {
      copyFileSync(pngPath, temp);
      renameSync(temp, dest);
    } finally { rmSync(temp, { force: true }); }
  }
  const board = loadArt(LIBRARY, item.theme || 'dark-scroll');
  if (!board.items.some((it) => it.id === item.id)) {
    board.items.push({ ...item, origin: item.origin ?? LIBRARY });
    board.theme = LIBRARY;
    persist(LIBRARY, board);
  }
}
export function salvageArt(id: string) {
  if (!validId(id) || id === LIBRARY || !existsSync(root(id))) return;
  for (const item of loadArt(id, 'dark-scroll').items) {
    rememberLibrary({ ...item, origin: item.origin ?? id }, storedArtPath(id, item.file));
  }
}
function allImages() {
  const list = new Map<string, ImageEntry>();
  if (existsSync('local/art'))
    for (const episode of readdirSync('local/art').filter(validId)) {
      for (const item of loadArt(episode, 'dark-scroll').items) {
        // Prefer the durable library copy when the same id appears in multiple places.
        if (!list.has(item.id) || episode === LIBRARY)
          list.set(item.id, { episode, item, path: storedArtPath(episode, item.file) });
      }
    }
  for (const entry of sharedArt()?.list() ?? [])
    list.set(entry.item.id, { ...entry, episode: workspaceGallery });
  return [...list.values()].sort((a, b) => b.item.created.localeCompare(a.item.created));
}
function thumbnail(episode: string, it: ArtItem) {
  const storedIn = episode === workspaceGallery || sharedArt()?.archived(it.file) ? workspaceGallery :
    storedArtPath(episode, it.file).startsWith(root(LIBRARY) + '/') ? LIBRARY : episode;
  return { ...it, episode: episode === workspaceGallery ? LIBRARY : episode, url: '/art/' + storedIn + '/' + it.file };
}
export function artPublic(id: string, board: ArtBoard, reused = false) {
  let price = 0;
  try {
    const background = backgroundGeneration(id);
    price = background.provider === 'bailian'
      ? quote(background.provider, 'image', { model: background.model })
      : imagePrice(background.provider);
  } catch {
    price = 0;
  }
  const library = allImages()
    .filter((x) => !board.items.some((it) => it.id === x.item.id))
    .map((x) => thumbnail(x.episode, x.item));
  return {
    prompt: board.prompt,
    selected: board.selected,
    items: board.items.map((it) => thumbnail(id, it)),
    library,
    price,
    reused,
  };
}

// Each episode keeps its selected ID, while the image itself lives in the shared library.
export function reuseArt(id: string, theme: string, itemId: string) {
  if (id === LIBRARY) throw Error('请先选定要使用背景的期号');
  const board = loadArt(id, theme);
  const match = allImages().find((x) => x.item.id === itemId);
  if (!match) throw Error('这张配图已不可用，请刷新图库');
  const { item, episode } = match;
  rememberLibrary({ ...item, origin: item.origin ?? episode }, match.path);
  if (!board.items.some((it) => it.id === itemId)) {
    board.items.push({ ...item, origin: item.origin ?? episode });
  }
  board.selected = itemId;
  board.prompt = item.prompt;
  return artPublic(id, persist(id, board), true);
}

// Only called for new issues. An existing issue's choice is never changed by later picks.
export function inheritArt(id: string, theme: string) {
  loadArt(id, theme);
  const file = manifestPath(id);
  if (existsSync(file) && json(file).theme === theme) return;
  const previous = (existsSync('local/art') ? readdirSync('local/art') : [])
    .filter(other => validId(other) && other !== id && other !== LIBRARY && existsSync(manifestPath(other)))
    .map(other => ({ other, time: statSync(manifestPath(other)).mtimeMs }))
    .sort((a, b) => b.time - a.time);
  const preferred = previous.map(({ other }) => loadArt(other, theme).selected).find(Boolean)
    ?? allImages().find(({ item }) => item.theme === theme)?.item.id;
  if (preferred) reuseArt(id, theme, preferred);
}

function imagePrice(provider: Source) {
  return quote(provider, 'image');
}

// Cover backgrounds use the same provider and model as this episode's question illustrations.
// Episode 1 uses the Bailian style, whose DASHSCOPE_API_KEY is the credential that succeeds.
function backgroundGeneration(id: string): { provider: Source; model: string } {
  const configured = source(env.IMAGE_PROVIDER);
  if (configured === 'local') return { provider: 'local', model: imageModel('local') };
  let styleId = 'guofeng-v1';
  for (const file of [`local/workbench/${id}/draft.json`, `content/episodes/${id}.json`]) {
    if (!validId(id) || !existsSync(file)) continue;
    try {
      const raw = json<{ styleId?: unknown; episode?: { styleId?: unknown } }>(file);
      const candidate = raw.episode?.styleId ?? raw.styleId;
      if (validId(candidate)) {
        styleId = candidate;
        break;
      }
    } catch {
      // Use the saved episode or the default style when this file cannot be read.
    }
  }
  try {
    const style = getStyle(styleId);
    return { provider: style.provider, model: style.provider === 'local' ? imageModel('local') : style.model };
  } catch {
    return { provider: configured, model: imageModel(configured) };
  }
}

export function selectedArt(id: string, theme: string) {
  const board = loadArt(id, theme);
  if (!board.selected) return null;
  const item = board.items.find((it) => it.id === board.selected);
  return item ? { ...item, path: storedArtPath(id, item.file) } : null;
}

export function saveArtPrompt(id: string, theme: string, prompt: string) {
  if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > 4000)
    throw Error('请填写有效的配图提示词');
  const board = loadArt(id, theme);
  board.prompt = prompt.trim();
  return artPublic(id, persist(id, board));
}

export function selectArt(id: string, theme: string, itemId: string) {
  const board = loadArt(id, theme);
  if (itemId && !board.items.some((it) => it.id === itemId)) throw Error('配图不存在');
  board.selected = itemId || null;
  return artPublic(id, persist(id, board));
}

export function deleteArt(id: string, theme: string, itemId: string) {
  if (id === LIBRARY) throw Error('只能从本期移出配图，共享图库保留');
  const board = loadArt(id, theme);
  const item = board.items.find((it) => it.id === itemId);
  if (!item) throw Error('配图不存在');
  // Keep the global library copy so the image remains reusable later.
  rememberLibrary(item, storedArtPath(id, item.file));
  rmSync(root(id) + '/' + item.file, { force: true });
  board.items = board.items.filter((it) => it.id !== itemId);
  if (board.selected === itemId) board.selected = null;
  return artPublic(id, persist(id, board));
}

export async function generateArt(id: string, theme: string, prompt?: string, variation = false) {
  if (!validId(id) || id === LIBRARY) throw Error('期号不合法');
  const { provider, model } = backgroundGeneration(id);
  const text = (prompt ?? loadArt(id, theme).prompt).trim();
  if (!text || text.length > 4000) throw Error('请填写有效的配图提示词');
  if (!variation || provider === 'local') {
    const match = matchingArt(theme, provider, model, text);
    if (match) return reuseArt(id, theme, match.item.id);
  }
  const price = imagePrice(provider);
  const itemId = randomUUID().replace(/-/g, '').slice(0, 16);
  const dir = root(id);
  mkdirSync(dir, { recursive: true });
  const rawPath = dir + '/' + itemId + '.bin';
  const pngPath = dir + '/' + itemId + '.png';
  const pendingName = hash(JSON.stringify([provider, model, text])) + '.pending';
  const pending = 'local/art/requests/' + pendingName;

  if (provider === 'local') {
    const preview = 'themes/' + theme + '/preview.png';
    if (!existsSync(preview)) throw Error('主题缺少 preview.png');
    writeFileSync(rawPath, readFileSync(preview));
  } else {
    const credential = provider === 'bailian' ? 'DASHSCOPE_API_KEY' : 'ARK_API_KEY';
    if (!env[credential]?.trim()) throw Error('请在本机配置 ' + credential);
    if (existsSync(dir + '/' + pendingName)) throw Error('上次请求状态未知，请先核对账单 ' + dir + '/' + pendingName);
    if (existsSync(pending)) throw Error('上次请求状态未知，请先核对账单 ' + pending);
    assertBudget(price);
    mkdirSync('local/art/requests', { recursive: true });
    const key = hash(JSON.stringify([model, 'art', id, itemId, text]));
    writeFileSync(pending, JSON.stringify({ model, provider, cost: price, key, time: new Date().toISOString() }), { flag: 'wx' });
    try {
      reserve(price, key);
    } catch (error) {
      rmSync(pending, { force: true });
      throw error;
    }
    try {
      writeFileSync(rawPath, await generate(provider, 'image', text, undefined, model));
    } catch (e) {
      if (e instanceof SubmissionHttpError && (e.status === 401 || e.status === 403)) {
        releaseReservation(key, price);
        rmSync(pending, { force: true });
        const service = provider === 'volcengine' ? '火山方舟' : '阿里云百炼';
        throw Error(`${service}拒绝生图鉴权（HTTP ${e.status}）。请检查「模型设置」的 ${credential} 和图片模型权限，保存后可重试。`);
      }
      throw Error(
        '生成未完成，请核对服务状态 ' +
          (e instanceof Error && /HTTP \d+/.test(e.message) ? e.message.match(/HTTP \d+/)?.[0] : '') +
          ' ' +
          pending,
      );
    }
  }

  execFileSync('ffmpeg', ['-v', 'error', '-xerror', '-y', '-i', rawPath, '-frames:v', '1', pngPath]);
  rmSync(rawPath, { force: true });

  const board = loadArt(id, theme);
  board.prompt = text;
  const item: ArtItem = {
    id: itemId,
    theme,
    prompt: text,
    file: itemId + '.png',
    model,
    provider,
    cost: price,
    origin: id,
    created: new Date().toISOString(),
  };
  board.items.push(item);
  board.selected = itemId;
  rememberLibrary(item, pngPath);
  persist(id, board);
  rmSync(pngPath, { force: true });
  if (provider !== 'local') renameSync(pending, rawPath + '.receipt');
  return artPublic(id, board);
}

export function resolveArtFile(id: string, file: string) {
  if (!validId(id) || !/^[a-f0-9]{16}\.png$/.test(file)) return '';
  if (id === workspaceGallery) return sharedArt()?.resolve(file) ?? '';
  return storedArtPath(id, file);
}

function matchingArt(theme: string, provider: Source, model: string, text: string) {
  return allImages().find(
    ({ item }) =>
      item.model === model &&
      item.provider === provider &&
      (provider === 'local' ? item.theme === theme : item.prompt === text),
  );
}

// CLI preflight is read-only. Use the same saved choice, prompt and gallery as the editor.
export function cliArtwork(id: string, theme: string) {
  const selected = selectedArt(id, theme);
  if (selected) return { selected, prompt: selected.prompt };
  const prompt = loadArt(id, theme).prompt;
  const { provider, model } = backgroundGeneration(id);
  const match =
    provider === 'local' ? undefined : matchingArt(theme, provider, model, prompt);
  return {
    prompt,
    selected: match ? { ...match.item, path: match.path } : null,
  };
}
export function archiveArt(
  id: string,
  theme: string,
  file: { path: string; provider: Source; model: string; text: string; key: string },
  png: string,
) {
  if (
    file.provider === 'local' ||
    !file.path.startsWith('.cache/') ||
    matchingArt(theme, file.provider, file.model, file.text)
  )
    return;
  const board = loadArt(id, theme);
  const itemId = file.key.slice(0, 16);
  const name = itemId + '.png';
  const item: ArtItem = {
    id: itemId,
    theme,
    file: name,
    model: file.model,
    provider: file.provider,
    prompt: file.text,
    origin: id,
    created: new Date().toISOString(),
  };
  rememberLibrary(item, png);
  board.items.push(item);
  persist(id, board);
}
