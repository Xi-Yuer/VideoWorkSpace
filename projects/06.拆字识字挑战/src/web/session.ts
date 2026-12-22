import { existsSync } from 'node:fs';
import { Library } from '../library';
import { deepSeek, suggest } from '../providers/characters';
import { writeHost } from '../providers/host';
import { cachedAssetKey, planAssets, prepare, reserve } from '../pipeline/assets';
import { archiveEpisode, deleteEpisode, episodes, hash, json, load, nextId, read, save, saveEpisode, themes, usedQuestions, validId, type Project } from '../pipeline/content';
import { artAction, artBoard, projectArtwork } from '../pipeline/art';
import { glyphRequest } from '../pipeline/glyphs';
import { makeCover } from '../pipeline/cover';
import { deliver } from '../pipeline/export';
import { acquireLock, releaseLock } from '../pipeline/lock';
import { parseQuality } from '../quality';
import { configure, refreshSettings, settings } from './settings';

type Prepared = Awaited<ReturnType<typeof prepare>>;
type Progress = { fingerprint: string; offline: boolean; prepared: Prepared };
const progressPath = (id: string, offline: boolean) => `local/previews/${id}/${offline ? 'offline' : 'configured'}.json`;
const library = new Library();
let active = false;

async function production<T>(job: () => Promise<T>) {
  if (active) throw Error('已有制作任务，请稍后再试');
  acquireLock();
  active = true;
  try {
    refreshSettings();
    return await job();
  } finally {
    active = false;
    releaseLock();
  }
}

export function state() {
  if (!active) refreshSettings();
  const saved = episodes();
  return { episodes: saved, library: library.entries(), themes: themes(), settings: settings(), nextId: nextId(saved) };
}

function mediaPlan(p: Project, offline: boolean) {
  const { archived: _archived, ...episode } = p.raw;
  const assets = planAssets(p, offline, undefined, projectArtwork(p));
  const fingerprint = hash(JSON.stringify([
    episode, p.theme, p.questions, offline, assets.script.lines,
    assets.files.map(({ key, provider }) => [key, provider]),
    read('src/timeline.ts'), read('src/pipeline/sound.ts'),
    read('src/components/Quiz.tsx'), read('src/pipeline/glyphs.ts'),
    existsSync('data/glyphs/decomposition.json') ? read('data/glyphs/decomposition.json') : '',
  ]));
  return { assets, fingerprint };
}

export function coverOptions(id: unknown, theme: unknown) {
  if (!validId(id) || typeof theme !== 'string') throw Error('封面期号或主题无效');
  load(id);
  if (!active) refreshSettings();
  return artBoard(id, theme);
}

function cached(id: string, offline: boolean): Progress | null {
  const path = progressPath(id, offline);
  if (!existsSync(path)) return null;
  let value: Progress | null;
  try { value = json(path) as Progress | null; } catch { return null; }
  const m = value?.prepared?.movie;
  if (value?.offline !== offline || !m ||
      !/^generated\/[0-9a-f]{64}\.png$/.test(m.bg) || !/^generated\/[0-9a-f]{64}\.wav$/.test(m.sound) ||
      !existsSync('public/' + m.bg) || !existsSync('public/' + m.sound))
    return null;
  return value;
}

const publicPreview = (value: Progress) => ({
  key: value.prepared.key, movie: value.prepared.movie, offline: value.offline,
});

export function restorePreview(id: unknown, offline: boolean) {
  if (!validId(id)) throw Error('无效期号');
  if (!active) refreshSettings();
  for (const mode of [offline, !offline]) {
    try {
      const value = cached(id, mode);
      if (!value) continue;
      const p = load(id);
      const { assets, fingerprint } = mediaPlan(p, mode);
      if (value.fingerprint === fingerprint && value.prepared.key === cachedAssetKey(p, assets))
        return { preview: publicPreview(value) };
    } catch {
      // Missing materials or incompatible cached preview are resolved by composing again.
    }
  }
  return { preview: null };
}

async function preview(id: string, offline: boolean) {
  const p = load(id);
  const { assets, fingerprint } = mediaPlan(p, offline);
  const old = cached(id, offline);
  if (old?.fingerprint === fingerprint && old.prepared.key === cachedAssetKey(p, assets)) return publicPreview(old);
  const value = { fingerprint, offline, prepared: await prepare(p, assets) };
  save(progressPath(id, offline), value);
  return publicPreview(value);
}

async function publishLocal(id: string, key: unknown, profile: unknown) {
  if (typeof key !== 'string' || !/^[0-9a-f]{64}$/.test(key)) throw Error('请先合成预览');
  const quality = parseQuality(profile);
  const p = load(id);
  for (const mode of [true, false]) {
    const progress = cached(id, mode);
    if (progress?.prepared.key !== key) continue;
    const { assets, fingerprint } = mediaPlan(p, mode);
    if (fingerprint !== progress.fingerprint || key !== cachedAssetKey(p, assets)) continue;
    const result = await deliver(p, assets, progress.prepared, 'workbench', quality);
    return { ...result, video: '/' + result.dir + '/video.mp4', cover: '/' + result.dir + '/cover.jpg' };
  }
  throw Error('题单、素材或配置已变化，请重新合成预览');
}

export function dispatch(path: string, body: Record<string, unknown>) {
  switch (path) {
    case '/api/settings':
      if (active) throw Error('制作任务进行中，请稍后修改模型设置');
      refreshSettings();
      return { settings: configure(body) };
    case '/api/save': {
      const { episode, create } = body;
      if (typeof create !== 'boolean') throw Error('未指定保存方式');
      return production(async () => ({ episode: saveEpisode(episode, create) }));
    }
    case '/api/episode': {
      const { id, action } = body;
      if (!validId(id)) throw Error('无效期号');
      return production(async () => {
        if (action === 'delete') {
          if (body.confirm !== id) throw Error('请确认要删除的期号');
          const result = deleteEpisode(id);
          return { ...state(), ...result };
        }
        if (action !== 'archive' && action !== 'unarchive') throw Error('未知期管理操作');
        archiveEpisode(id, action === 'archive');
        return state();
      });
    }
    case '/api/art': {
      const { id, theme } = body;
      if (!validId(id) || typeof theme !== 'string') throw Error('封面期号或主题无效');
      return production(async () => {
        const p = load(id);
        if (p.raw.archived) throw Error('已归档的期不能修改封面，请先取消归档');
        return artAction(id, theme, body);
      });
    }
    case '/api/glyphs':
      return { glyphs: glyphRequest(body.questions) };
    case '/api/host':
      return production(() => writeHost(
        body.questions,
        deepSeek(reserve),
        body.kind === 'opening' || body.kind === 'closing' ? body.kind : 'both',
        { opening: body.opening, closing: body.closing },
      ));
    case '/api/library':
      return { library: library.decide(body.item, body.status) };
    case '/api/suggest':
      return production(() => suggest(library, usedQuestions, deepSeek(reserve), {
        topic: body.topic, count: body.count, exclude: body.exclude,
      }, body.mode === 'random' || body.mode === 'topic' ? body.mode : undefined));
    case '/api/preview': {
      const { id, offline } = body;
      if (!validId(id) || typeof offline !== 'boolean') throw Error('请先保存期文件并指定配音模式');
      return production(() => preview(id, offline));
    }
    case '/api/cover': {
      const { id, quality } = body;
      if (!validId(id)) throw Error('无效期号');
      return production(() => makeCover(load(id), parseQuality(quality)));
    }
    case '/api/export': {
      const { id, key, quality } = body;
      if (!validId(id)) throw Error('无效期号');
      return production(() => publishLocal(id, key, quality));
    }
    default:
      throw Error('未知操作');
  }
}
