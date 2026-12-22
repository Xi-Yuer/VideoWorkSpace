import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { copyFileSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename, dirname, join, resolve } from 'node:path';
import { generate, imageModel, models, type Source } from '../providers/cloud';
import { envPath } from '../environment';
import { assertCloudReady, budget, CloudStateUnknown, reserve } from './assets';
import { hash, json, read, save, validId, type Project } from './content';

const root = 'local/art';
const themes = ['ink-paper', 'dark-scroll'] as const;
const itemId = /^(?:[a-f0-9]{16}|[a-f0-9]{64})$/;
const dir = (id: string, theme: string) => `${root}/${id}/${theme}`;
const saved = (id: string) => existsSync(`content/episodes/${id}.json`);
const isCloud = (value: unknown): value is Exclude<Source, 'local'> =>
  value === 'bailian' || value === 'volcengine';

type ArtItem = {
  id: string;
  prompt: string;
  provider: Exclude<Source, 'local'>;
  model: string;
  workspace: string;
  created: string;
  origin: string;
  theme?: string;
  project?: string;
  sourceId?: string;
};
type SharedArt = {
  list(): { item: ArtItem; path: string }[];
  resolve(file: string): string;
  remember(item: ArtItem & { file: string }, path: string): boolean;
};
const require = createRequire(import.meta.url);
const workspaceGallery = 'workspace-gallery';

function sharedArt(): SharedArt | undefined {
  const workspace = dirname(envPath());
  const file = join(workspace, 'tools/shared-art.cjs');
  if (workspace === resolve('.') || !existsSync(file)) return undefined;
  return require(file) as SharedArt;
}
type StoredBoard = { prompt: string; selected: string | null; items: ArtItem[] };
type Board = StoredBoard & { theme: string; defaultPrompt: string };
const imagePath = (id: string, theme: string, image: string) => `${dir(id, theme)}/${image}.png`;

function isFile(path: string) {
  return lstatSync(path, { throwIfNoEntry: false })?.isFile() === true;
}

function validTheme(theme: string) {
  return themes.some((candidate) => candidate === theme);
}

function promptText(value: unknown) {
  if (typeof value !== 'string' || value.length > 4000 || !value.trim() || value.includes('\0'))
    throw Error('请填写 4000 字以内的背景提示词');
  return value.trim();
}

function localOrSharedPath(path: string, image: string) {
  if (isFile(path)) return path;
  const shared = sharedArt();
  if (!shared) return '';
  return shared.resolve(`${image}.png`) ||
    shared.list().find(({ item }) => item.sourceId === image)?.path || '';
}

function loadBoard(id: string, theme: string): Board {
  if (!validId(id) || !validTheme(theme)) throw Error('期号或主题不合法');
  const defaultPrompt = read(`themes/${theme}/prompt.txt`).trim();
  const manifest = `${dir(id, theme)}/manifest.json`;
  if (!existsSync(manifest)) return { theme, defaultPrompt, prompt: defaultPrompt, selected: null, items: [] };
  const raw: StoredBoard = json(manifest);
  if (!raw || typeof raw.prompt !== 'string' || !Array.isArray(raw.items)) throw Error('背景清单损坏');
  const items = raw.items.filter((item) =>
    item && typeof item.id === 'string' && itemId.test(item.id) && isCloud(item.provider) &&
    typeof item.prompt === 'string' && typeof item.model === 'string' && typeof item.created === 'string' &&
    isFile(localOrSharedPath(imagePath(id, theme, item.id), item.id)),
  ).map((item) => ({
    ...item,
    workspace: typeof item.workspace === 'string' ? item.workspace : '',
    origin: validId(item.origin) ? item.origin : id,
    theme: item.theme ?? theme,
    project: item.project ?? basename(process.cwd()),
  }));
  const selected = items.some((item) => item.id === raw.selected) ? raw.selected : null;
  return { theme, defaultPrompt, prompt: raw.prompt, selected, items };
}

function persist(id: string, { theme, prompt, selected, items }: Board) {
  save(`${dir(id, theme)}/manifest.json`, { prompt, selected, items });
}

function publicItem(episode: string, theme: string, item: ArtItem) {
  const { id, prompt, provider, model, created, origin, project } = item;
  return {
    id, prompt, provider, model, created, origin, project, episode, theme: item.theme ?? theme,
    url: `/art/${episode}/${theme}/${id}.png`,
  };
}

type Entry = { episode: string; theme: string; item: ArtItem; path: string };
function gallery(id: string, board: Board) {
  const images = new Map<string, Entry>();
  const contents = new Map<string, string>();
  const add = (entry: Entry) => {
    if (!isFile(entry.path)) return;
    const content = hash(readFileSync(entry.path));
    const previous = contents.get(content);
    if (previous !== undefined) return;
    if (images.has(entry.item.id)) return;
    images.set(entry.item.id, entry);
    contents.set(content, entry.item.id);
  };
  const episodes = existsSync(root) ? readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && validId(entry.name)).map((entry) => entry.name).sort() : [];
  for (const episode of [id, ...episodes.filter((episode) => episode !== id)]) {
    for (const theme of themes) {
      let items: ArtItem[];
      try {
        items = episode === id && theme === board.theme ? board.items : loadBoard(episode, theme).items;
      } catch {
        // A damaged manifest elsewhere must not make this episode's own background unusable.
        continue;
      }
      for (const item of items) {
        add({ episode, theme, item, path: localOrSharedPath(imagePath(episode, theme, item.id), item.id) });
      }
    }
  }
  for (const { item, path } of sharedArt()?.list() ?? []) {
    if (!itemId.test(item.id) || !isCloud(item.provider)) continue;
    // Keep a locally generated image's original ID when the shared gallery exposes an alias.
    const local = [...images.values()].find((entry) => entry.item.id === item.sourceId);
    if (local) continue;
    add({
      episode: workspaceGallery,
      theme: validTheme(item.theme ?? '') ? item.theme! : board.theme,
      item: { ...item, workspace: item.workspace ?? '', origin: validId(item.origin) ? item.origin : 'library' },
      path,
    });
  }
  return [...images.values()].sort((a, b) =>
    Number(b.theme === board.theme) - Number(a.theme === board.theme) ||
    b.item.created.localeCompare(a.item.created));
}

function generation() {
  const provider = process.env.IMAGE_PROVIDER || 'local';
  if (provider === 'local') return { provider, price: null, problem: '本机模式不生成新图，可使用主题原图或复用已有图片。' } as const;
  if (!isCloud(provider)) return { provider: null, price: null, problem: '请在模型设置中选择图片来源。' } as const;
  const model = imageModel(provider);
  const workspace = provider === 'bailian' ? process.env.DASHSCOPE_WORKSPACE_ID ?? '' : '';
  const amount = provider === 'bailian' ? 0.2 : Number(process.env.VOLC_IMAGE_CNY);
  const price = Number.isFinite(amount) && amount > 0 ? amount : null;
  const credential = provider === 'bailian' ? 'DASHSCOPE_API_KEY' : 'ARK_API_KEY';
  const problem = price === null ? '请在模型设置中填写火山引擎生图单价。'
    : workspace && !/^[a-zA-Z0-9-]+$/.test(workspace) ? '百炼工作空间编号不合法。'
      : !process.env[credential]?.trim() ? `请在本机配置 ${credential}。` : '';
  return { provider, model, workspace, price, problem };
}

function sameRecipe({ item }: Entry, _theme: string, config: Pick<ArtItem, 'provider' | 'model' | 'workspace'>) {
  return item.provider === config.provider && item.model === config.model &&
    (!item.workspace || item.workspace === config.workspace);
}

function publicBoard(id: string, board: Board, reused = false) {
  const config = generation();
  const { provider, price, problem } = config;
  const { theme, defaultPrompt, prompt, selected, items } = board;
  const themeUrl = `/themes/${theme}/preview.png`;
  const current = items.map((item) => publicItem(id, theme, item));
  const entries = gallery(id, board);
  const ownContents = new Set(items.map((item) =>
    hash(readFileSync(localOrSharedPath(imagePath(id, theme, item.id), item.id)))));
  return {
    theme, defaultPrompt, prompt, selected, provider, price, problem, reused, saved: saved(id),
    themeUrl, selectedUrl: current.find((item) => item.id === selected)?.url ?? themeUrl,
    items: current,
    reusableIds: config.provider === 'bailian' || config.provider === 'volcengine'
      ? entries.filter((entry) => sameRecipe(entry, theme, config)).map(({ item }) => item.id) : [],
    library: entries
      .filter(({ item, path }) => !items.some((current) => current.id === item.id) &&
        !ownContents.has(hash(readFileSync(path))))
      .map(({ episode, theme: originTheme, item }) => publicItem(episode, originTheme, item)),
  };
}

export type ArtBoard = ReturnType<typeof publicBoard>;
export function artBoard(id: string, theme: string): ArtBoard {
  return publicBoard(id, loadBoard(id, theme));
}

export function selectedArtwork(id: string, theme: string): { path: string; provider: Source; model: string; prompt: string } | null {
  const board = loadBoard(id, theme);
  const item = board.items.find((candidate) => candidate.id === board.selected);
  return item ? {
    path: localOrSharedPath(imagePath(id, theme, item.id), item.id),
    provider: item.provider, model: item.model, prompt: item.prompt,
  } : null;
}

export function projectArtwork(p: Project) {
  return selectedArtwork(p.raw.id, p.themeId) ?? {
    path: `${p.path}/preview.png`, provider: 'local' as const, model: models.local.image, prompt: '',
  };
}

export function resolveArtFile(pathname: string): string | undefined {
  const match = /^\/art\/([^/]+)\/([^/]+)\/([a-f0-9]{16}|[a-f0-9]{64})\.png$/.exec(pathname);
  if (!match || !validId(match[1]) || !validTheme(match[2])) return undefined;
  if (match[1] === workspaceGallery) {
    if (!/^[a-f0-9]{16}$/.test(match[3])) return undefined;
    const path = sharedArt()?.resolve(`${match[3]}.png`);
    return path && isFile(path) ? path : undefined;
  }
  const local = imagePath(match[1], match[2], match[3]);
  // Only serve regular, in-repository gallery files, including when a parent is a symlink.
  if (isFile(local) && realpathSync(local) === resolve(local)) return local;
  const path = localOrSharedPath(local, match[3]);
  return path && isFile(path) ? path : undefined;
}

function rememberShared(item: ArtItem, source: string, theme: string) {
  const shared = sharedArt();
  if (!shared) return;
  const known = shared.list();
  const content = hash(readFileSync(source));
  const same = known.find((entry) => isFile(entry.path) && hash(readFileSync(entry.path)) === content);
  if (same) return;
  let id = item.id.length === 16 ? item.id : item.id.slice(0, 16);
  if (known.some((entry) => entry.item.id === id)) id = content.slice(0, 16);
  for (let n = 0; known.some((entry) => entry.item.id === id); n++) id = hash(`${content}:${n}`).slice(0, 16);
  if (!shared.remember({
    ...item, id, file: `${id}.png`, sourceId: item.id, theme: item.theme ?? theme,
    project: item.project ?? basename(process.cwd()),
  }, source)) throw Error('背景未能写入共享图库，请检查共享图库文件');
}

function install(id: string, board: Board, item: ArtItem, source: string) {
  if (!board.items.some((current) => current.id === item.id)) {
    const path = imagePath(id, board.theme, item.id);
    const tmp = `${path}.${randomUUID()}.tmp`;
    mkdirSync(dir(id, board.theme), { recursive: true });
    try {
      copyFileSync(source, tmp);
      renameSync(tmp, path);
    } finally {
      rmSync(tmp, { force: true });
    }
    board.items.unshift({ ...item, theme: item.theme ?? board.theme });
  }
  rememberShared(item, source, board.theme);
  board.selected = item.id;
  if (item.prompt) board.prompt = item.prompt;
  persist(id, board);
}

/** Call under the workbench production lock. The marker is shared with the production spending guard. */
async function requestImage(config: { provider: Exclude<Source, 'local'>; model: string; price: number }, prompt: string, key: string) {
  const path = `.cache/${key}.image`;
  if (isFile(path)) return path;
  assertCloudReady();
  budget(config.price);
  mkdirSync('.cache', { recursive: true });
  const pending = `${path}.pending`;
  const staging = `${pending}.tmp`;
  const output = `${path}.tmp.png`;
  save(staging, { model: config.model, price: config.price, time: new Date().toISOString() });
  try {
    // reserve itself checks every pending marker; publish ours after reservation, before the request.
    reserve(config.price, key);
    renameSync(staging, pending);
  } finally {
    rmSync(staging, { force: true });
  }
  try {
    const bytes = await generate(config.provider, 'image', prompt, undefined, config.model);
    if (!bytes.length) throw Error('素材为空');
    execFileSync('ffmpeg', ['-v', 'error', '-xerror', '-protocol_whitelist', 'pipe', '-y',
      '-i', 'pipe:0', '-frames:v', '1', output], { input: bytes });
    renameSync(output, path);
    renameSync(pending, `${path}.receipt`);
    return path;
  } catch (error) {
    throw new CloudStateUnknown(pending, error instanceof Error ? error.message.match(/HTTP \d+/)?.[0] : undefined);
  } finally {
    rmSync(output, { force: true });
  }
}

/** Workbench session owns locking and configuration refresh; no episode content is read here. */
export async function artAction(id: string, theme: string, body: Record<string, unknown>): Promise<ArtBoard> {
  if (Object.keys(body).some((key) => !['id', 'theme', 'action', 'prompt', 'item', 'variation'].includes(key)))
    throw Error('背景操作只接受配图参数，不接收题单或答案');
  const board = loadBoard(id, theme);
  if (body.action === 'prompt') {
    board.prompt = promptText(body.prompt);
    persist(id, board);
    return publicBoard(id, board);
  }
  if (!saved(id)) throw Error('请先保存本期，再选择或生成背景');
  if (body.action === 'select') {
    if (body.item === null || body.item === '') board.selected = null;
    else if (typeof body.item === 'string' && board.items.some((item) => item.id === body.item))
      board.selected = body.item;
    else throw Error('本期没有这张背景，请刷新图库');
    persist(id, board);
    return publicBoard(id, board);
  }
  if (body.action === 'reuse') {
    const entry = gallery(id, board).find(({ item }) => item.id === body.item);
    if (!entry) throw Error('这张背景已不可用，请刷新图库');
    install(id, board, entry.item, entry.path);
    return publicBoard(id, board, true);
  }
  if (body.action !== 'generate') throw Error('未知背景操作');
  const config = generation();
  if (config.provider === 'local' || config.provider === null) throw Error(config.problem);
  const prompt = body.prompt === undefined ? board.prompt : promptText(body.prompt);
  board.prompt = prompt;
  const { provider, model, workspace, price } = config;
  const inputs = ['cover-art', theme, provider, model, workspace, prompt];
  if (body.variation !== true) {
    const entry = gallery(id, board).find((candidate) =>
      sameRecipe(candidate, theme, config) && candidate.item.prompt === prompt);
    if (entry) {
      install(id, board, entry.item, entry.path);
      return publicBoard(id, board, true);
    }
  }
  if (price === null || config.problem) throw Error(config.problem);
  const key = hash(JSON.stringify([...inputs, id, body.variation === true ? randomUUID() : null]));
  const path = await requestImage({ provider, model, price }, prompt, key);
  install(id, board, {
    id: key, prompt, provider, model, workspace, created: new Date().toISOString(), origin: id,
    theme, project: basename(process.cwd()),
  }, path);
  return publicBoard(id, board);
}
