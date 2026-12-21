import { execFile } from 'node:child_process';
import { existsSync, readdirSync, rmSync, statSync } from 'node:fs';
import { promisify } from 'node:util';
import { blankEpisode, deleteEpisode, discardIdiom, discardedIdioms, hash, history, json, listEpisodes, loadEpisode, nextEpisodeId, read, save, saveEpisode, validateEpisode, validateImageAnswer, validateImageDescription, validId, type Episode } from '../pipeline/content';
import { acquireLock, releaseLock } from '../pipeline/lock';
import { assertBudget } from '../pipeline/budget';
import { draftEpisode, draftQuestion, draftScript, draftStoryboard } from '../providers/idioms';
import { artPublic, deleteArt, generateArt, inheritArt, loadArt, reuseArt, saveArtPrompt, selectArt, themePrompt } from '../pipeline/art';
import { createStyle, generateIllustration, getStyle, listIllustrations, listStyles, markIllustration, markUsage, quoteIllustration, selectedIllustration, uploadIllustration, uploadReference } from '../pipeline/illustrations';
import { demoPictures, prepare, previewVoice, quoteAssets, silentPreview, voiceConfig, workbenchAssetKey } from '../pipeline/assets';
import { cleanup, deliver } from '../pipeline/export';
import { reuseExport } from '../pipeline/reuse';
import { parseQuality } from '../quality';
import { validSpeakerId } from '../providers/cloud';
import { configure, isSource, refreshSettings, settings } from './settings';
import { applyHost, hostCopy, matchingHost, rememberHost, resolveVoiceMode, sampleHost, type HostDraft } from './host';

type Prepared = Awaited<ReturnType<typeof prepare>>;
const exec = promisify(execFile);

type DraftRecord = {
  episode: Episode;
  host?: HostDraft;
  updated: number;
};

const draftFile = (id: string) => `local/workbench/${id}/draft.json`;

function draftEpisodeRecord(raw: unknown): Episode {
  const e = objectDraft(raw);
  if (!validId(e.id)) throw Error('期号不合法');
  const items = Array.isArray(e.items) ? e.items : [];
  return {
    id: e.id,
    title: typeof e.title === 'string' ? e.title : '看图猜成语',
    audience: typeof e.audience === 'string' ? e.audience : '成年人为主，兼顾亲子共玩',
    theme: e.theme === 'dark-scroll' ? 'dark-scroll' : 'ink-paper',
    review: e.review === 'checked' || e.review === 'archived' ? e.review : 'draft',
    ...(typeof e.reviewNote === 'string' && e.reviewNote ? { reviewNote: e.reviewNote } : {}),
    items: Array.from({ length: 5 }, (_, i) => {
      const q = items[i] && typeof items[i] === 'object' ? items[i] as Record<string, unknown> : {};
      const text = (key: string) => typeof q[key] === 'string' ? q[key] as string : '';
      const list = (key: string) => Array.isArray(q[key]) ? (q[key] as unknown[]).filter((v): v is string => typeof v === 'string') : [];
      return {
        id: validId(q.id) ? q.id : `q${i + 1}`,
        idiom: text('idiom'),
        pinyin: list('pinyin'),
        difficulty: q.difficulty === '中等' || q.difficulty === '挑战' ? q.difficulty : q.difficulty === '简单' ? '简单' : (['简单', '简单', '中等', '中等', '挑战'] as const)[i],
        shortMeaning: text('shortMeaning'), meaning: text('meaning'), example: text('example'),
        ...(Array.isArray(q.synonyms) ? { synonyms: list('synonyms') } : {}),
        ...(Array.isArray(q.antonyms) ? { antonyms: list('antonyms') } : {}),
        source: text('source'), sourceNote: text('sourceNote'), clue: text('clue'),
        subjects: text('subjects'), actions: text('actions'), setting: text('setting'), layers: text('layers'),
        imagePrompt: text('imagePrompt'),
        requiredElements: list('requiredElements'), excludedElements: list('excludedElements'),
        confusable: list('confusable'), narration: text('narration'), hint: text('hint'),
        ...(validId(q.imageId) ? { imageId: q.imageId } : {}),
      };
    }),
    opening: typeof e.opening === 'string' ? e.opening : '',
    closing: typeof e.closing === 'string' ? e.closing : '',
    caption: typeof e.caption === 'string' ? e.caption : '',
    countdownSeconds: typeof e.countdownSeconds === 'number' && Number.isFinite(e.countdownSeconds) ? e.countdownSeconds : 3,
    readMeaning: e.readMeaning !== false,
    useHints: e.useHints === true,
    ...(validId(e.styleId) ? { styleId: e.styleId } : {}),
  };
}

function objectDraft(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw Error('草稿应为对象');
  return raw as Record<string, unknown>;
}

function readDraft(id: string): DraftRecord | null {
  if (!validId(id) || !existsSync(draftFile(id))) return null;
  try {
    const raw = json<DraftRecord>(draftFile(id));
    const episode = draftEpisodeRecord(raw.episode);
    if (episode.id !== id) return null;
    return { episode, ...(raw.host ? { host: raw.host } : {}), updated: Number(raw.updated) || 0 };
  } catch {
    return null;
  }
}

function listDrafts(): DraftRecord[] {
  if (!existsSync('local/workbench')) return [];
  return readdirSync('local/workbench', { withFileTypes: true })
    .filter(entry => entry.isDirectory() && validId(entry.name))
    .flatMap(entry => {
      const draft = readDraft(entry.name);
      return draft ? [draft] : [];
    })
    .sort((a, b) => b.updated - a.updated);
}

function episodeFor(id: string): Episode {
  const draft = readDraft(id);
  if (draft) return draft.episode;
  return loadEpisode(id);
}

export const state = () => {
  refreshSettings();
  const episodes = listEpisodes();
  const drafts = listDrafts();
  const byId = new Map(episodes.map(e => [e.id, e]));
  for (const draft of drafts) {
    const saved = byId.get(draft.episode.id);
    if (!saved || JSON.stringify(saved) !== JSON.stringify(draft.episode)) byId.set(draft.episode.id, draft.episode);
  }
  const listed = [...byId.values()].sort((a, b) => a.id.localeCompare(b.id));
  return {
    episodes: listed,
    drafts: drafts.filter(draft => {
      const saved = episodes.find(e => e.id === draft.episode.id);
      return !saved || JSON.stringify(saved) !== JSON.stringify(draft.episode);
    }).map(draft => draft.episode.id),
    styles: listStyles(), config: settings(), production,
    demos: Object.fromEntries(listed.map(e => [e.id, demoPictures(e)])),
  };
};
let busy = false;
let production: string | null = null;
export const productionStatus = () => ({ label: production });
let queue = Promise.resolve();
function queued<T>(label: string, request: () => T | Promise<T>): Promise<T> {
  const run = queue.then(async () => {
    production = label;
    try { return await request(); }
    finally { production = null; }
  });
  queue = run.then(() => undefined, () => undefined);
  return run;
}

async function exclusive<T>(request: () => T | Promise<T>): Promise<T> {
  if (busy) throw Error('已有制作任务，请稍后再试');
  acquireLock();
  busy = true;
  try { return await request(); }
  finally { busy = false; releaseLock(); }
}

function data(s: unknown) {
  if (typeof s !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(s) || s.length > 14_000_000)
    throw Error('请选择不超过 10 MB 的 PNG、JPEG 或 WebP 图片');
  return Buffer.from(s, 'base64');
}
function imageEpisode(raw: Episode) {
  const episode = validateEpisode(raw);
  return { ...episode, styleId: getStyle(episode.styleId).id };
}
function store(raw: unknown) {
  const episode = validateEpisode(raw);
  const previous = listEpisodes().find(row => row.id === episode.id);
  if (previous?.review === 'archived') throw Error('归档期不能修改');
  for (const q of episode.items) {
    if (q.imageId && !selectedIllustration(episode, q))
      throw Error(`${q.id} 的题图已不存在、成语不符或画风版本不同`);
  }
  const saved = saveEpisode(episode);
  for (const q of saved.items) if (q.imageId) markUsage(q.imageId, saved.id);
  return saved;
}
function previewRecord(e: Episode, offline: boolean) {
  const code = [
    'src/timeline.ts', 'src/pipeline/assets.ts', 'src/pipeline/sound.ts',
    `themes/${e.theme}/theme.json`,
  ].map(path => hash(read(path)));
  const stamp = hash(JSON.stringify([e, offline, voiceConfig(offline), workbenchAssetKey(e, offline), code]));
  return { stamp, file: `local/workbench/${e.id}/${stamp}.json` };
}
function isPrepared(p: Prepared) {
  const paths = [p.movie.audio, p.movie.bg, ...p.movie.images].filter(Boolean);
  return paths.every(path => {
    try { return statSync(path.startsWith('public/') ? path : 'public/' + path.replace(/^\//, '')).isFile(); }
    catch { return false; }
  });
}

function restore(file: string, stamp: string) {
  try {
    const p = json(file) as Prepared;
    if (isPrepared(p)) return { token: stamp, movie: p.movie, reused: true };
  } catch { /* Missing or obsolete local preview. */ }
  return null;
}

function savedHost(e: Episode) {
  const matched = matchingHost(e) ?? matchingHost(e, true);
  if (matched) return matched;
  for (const confirmed of [true, false]) {
    const path = `local/workbench/${e.id}/host${confirmed ? '-confirmed' : ''}.json`;
    if (!existsSync(path)) continue;
    try {
      const raw = json(path);
      if (!['sample', 'ai', 'reused', 'current'].includes(raw.mode)) continue;
      return {
        mode: raw.mode, copy: hostCopy(applyHost(e, raw.copy)),
        voiceMode: resolveVoiceMode(raw.mode, raw.voiceMode),
      };
    } catch { /* Keep looking for a usable saved script. */ }
  }
}

function previewFiles(id: string) {
  const dir = `local/workbench/${id}`;
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter(name => /^[a-f0-9]{64}\.json$/.test(name))
    .map(name => ({ file: `${dir}/${name}`, stamp: name.slice(0, -5), mtime: statSync(`${dir}/${name}`).mtimeMs }))
    .sort((a, b) => b.mtime - a.mtime);
}

function restorePreview(e: Episode, draft: NonNullable<ReturnType<typeof savedHost>>) {
  const actual = applyHost(e, draft.copy);
  const offline = draft.voiceMode === 'local';
  const current = previewRecord(actual, offline);
  const exact = restore(current.file, current.stamp);
  if (exact) return exact;
  const assets = JSON.stringify(workbenchAssetKey(actual, offline));
  for (const { file, stamp } of previewFiles(e.id)) {
    const restored = restore(file, stamp);
    if (!restored || restored.movie.episode?.id !== e.id) continue;
    try {
      if (JSON.stringify(restored.movie.episode) !== JSON.stringify(actual)) continue;
      if (JSON.stringify(workbenchAssetKey(restored.movie.episode, offline)) !== assets) continue;
      return restored;
    } catch { /* Skip a preview whose media no longer matches this episode. */ }
  }
  return null;
}

function latestExport(id: string) {
  if (!existsSync('outputs')) return null;
  const found: { dir: string; status: string; mtime: number }[] = [];
  for (const batch of readdirSync('outputs', { withFileTypes: true })) {
    if (!batch.isDirectory() || !validId(batch.name)) continue;
    const root = `outputs/${batch.name}/${id}`;
    if (!existsSync(root)) continue;
    for (const version of readdirSync(root, { withFileTypes: true })) {
      if (!version.isDirectory() || !/^v\d+$/.test(version.name)) continue;
      const dir = `${root}/${version.name}`;
      if (!existsSync(`${dir}/video.mp4`) || !existsSync(`${dir}/manifest.json`)) continue;
      found.push({ dir, status: 'success', mtime: statSync(`${dir}/video.mp4`).mtimeMs });
    }
  }
  found.sort((a, b) => b.mtime - a.mtime || b.dir.localeCompare(a.dir));
  return found[0] ? { dir: found[0].dir, status: found[0].status } : null;
}

function currentHost(e: Episode, mode: unknown) {
  const draft = matchingHost(e);
  if (!draft || draft.mode !== mode) throw Error('主持稿已变，请重新打开本期确认');
  return draft;
}

const pastHost = (e: Episode) => matchingHost(e, true)?.copy ?? matchingHost(e)?.copy ?? hostCopy(e);

// Each operation is allowlisted by the local HTTP server. The UI never receives
// credential values, and paid operations are reachable only by an explicit click.
export async function dispatch(action: string, b: any) {
  refreshSettings();
  switch (action) {
    case 'new': {
      const e = blankEpisode(nextEpisodeId());
      inheritArt(e.id, e.theme);
      return e;
    }
    case 'settings': return exclusive(() => configure(b.changes));
    case 'save': {
      const saved = store(b.episode);
      rmSync(draftFile(saved.id), { force: true });
      return saved;
    }
    case 'draft-save': {
      const episode = draftEpisodeRecord(b.episode);
      if (existsSync(`content/episodes/${episode.id}.json`) && loadEpisode(episode.id).review === 'archived')
        return { ok: false };
      const previous = readDraft(episode.id);
      const host = b.host === undefined ? previous?.host : b.host;
      save(draftFile(episode.id), {
        episode, ...(host ? { host } : {}), updated: Date.now(),
      });
      return { ok: true };
    }
    case 'draft-load': {
      const draft = readDraft(b.id);
      return draft;
    }
    case 'content-review': {
      if (b.review !== 'checked' && b.review !== 'draft') throw Error('请选择有效的内容审核状态');
      const current = b.episode ?? loadEpisode(b.id);
      if (current.review === 'archived') throw Error('归档期不能修改');
      const saved = store({ ...current, review: b.review, reviewNote: b.note });
      rmSync(draftFile(saved.id), { force: true });
      return saved;
    }
    case 'archive': return exclusive(() => {
      const saved = store({ ...loadEpisode(b.id), review: 'archived' });
      rmSync(draftFile(saved.id), { force: true });
      return saved;
    });
    case 'delete': return exclusive(() => {
      if (existsSync(`content/episodes/${b.id}.json`) && loadEpisode(b.id).review === 'archived') throw Error('归档期不能删除');
      if (existsSync(`content/episodes/${b.id}.json`)) deleteEpisode(b.id);
      rmSync(draftFile(b.id), { force: true });
      return { ok: true };
    });
    case 'history': return history();
    case 'discarded': return discardedIdioms();
    case 'discard': return discardIdiom(b.idiom);
    case 'styles': return listStyles();
    case 'style': return exclusive(() => createStyle(b.style));
    case 'reference': return exclusive(() => ({ id: uploadReference(data(b.data)) }));
    case 'illustrations': return listIllustrations(typeof b.idiom === 'string' ? b.idiom : undefined);
    case 'image-review': return exclusive(() => markIllustration(b.id, b.checked === true));
    case 'backgrounds': {
      if (b.inherit === true && validId(b.id) && !existsSync(`content/episodes/${b.id}.json`)) inheritArt(b.id, b.theme);
      return artPublic(b.id, loadArt(b.id, b.theme));
    }
    case 'background': {
      switch (b.action) {
        case 'default-prompt': return { prompt: themePrompt(b.theme) };
        case 'prompt': return saveArtPrompt(b.id, b.theme, b.prompt);
        case 'generate': return exclusive(() => generateArt(b.id, b.theme, b.prompt, b.variation === true));
        case 'delete': return exclusive(() => deleteArt(b.id, b.theme, b.picture));
        case 'select': return selectArt(b.id, b.theme, b.picture);
        case 'reuse': return reuseArt(b.id, b.theme, b.picture);
        default: throw Error('未知背景操作');
      }
    }
    case 'draft': return exclusive(async () => {
      const generated = await draftEpisode(b.episode, b.topic);
      const episode = draftEpisodeRecord(generated);
      save(draftFile(episode.id), { episode, updated: Date.now() });
      return generated;
    });
    case 'question': return exclusive(() => {
      if (!Number.isInteger(b.index) || b.index < 0 || b.index > 4) throw Error('题号无效');
      return draftQuestion(b.episode, b.index, b.idiom);
    });
    case 'storyboard': return exclusive(() => draftStoryboard(b.episode, b.index));
    case 'host-progress': {
      const e = episodeFor(b.id);
      const stored = readDraft(b.id);
      const draft = stored?.host ?? savedHost(e) ?? null;
      return { draft, preview: draft ? restorePreview(e, draft) : null, output: latestExport(e.id) };
    }
    case 'past-scripts': return listEpisodes().filter(e => e.id !== b.id).map(e => {
      const { opening, closing } = pastHost(e);
      return { id: e.id, opening, closing };
    });
    case 'host-draft': return exclusive(async () => {
      const e = episodeFor(b.id);
      switch (b.mode) {
        case 'sample': return rememberHost(e, 'sample', sampleHost(e));
        case 'current': return rememberHost(e, 'current', hostCopy(e));
        case 'ai': return rememberHost(e, 'ai', hostCopy({ ...e, ...await draftScript(e) }));
        case 'reused': {
          const pick = (id: string, field: 'opening' | 'closing') => {
            const previous = loadEpisode(id);
            if (previous.id === e.id) throw Error('请选择其他期的台词');
            return pastHost(previous)[field];
          };
          const opening = pick(b.opening, 'opening'), closing = pick(b.closing, 'closing');
          return rememberHost(e, 'reused', { ...(b.copy ?? matchingHost(e)?.copy ?? hostCopy(e)), opening, closing },
            false, resolveVoiceMode('reused', b.voiceMode));
        }
        default: throw Error('未知主持稿操作');
      }
    });
    case 'script': return exclusive(async () => {
      const e = episodeFor(b.id);
      const draft = currentHost(e, b.mode);
      const copy = applyHost(e, b.copy);
      const voiceMode = resolveVoiceMode(draft.mode, b.voiceMode ?? draft.voiceMode);
      return rememberHost(e, draft.mode, hostCopy({ ...copy, ...await draftScript(copy, b.field) }), false, voiceMode);
    });
    case 'host-save': {
      const e = episodeFor(b.id);
      const draft = currentHost(e, b.mode);
      return rememberHost(e, draft.mode, b.copy, true, resolveVoiceMode(draft.mode, b.voiceMode ?? draft.voiceMode));
    }
    case 'silent': return silentPreview(validateEpisode(b.episode));
    case 'image-quote':
    case 'image-generate':
    case 'image-upload': {
      const e = b.episode as Episode;
      if (!e || !validId(e.id) || !Array.isArray(e.items)) throw Error('期号无效');
      const i = e.items.findIndex(q => q?.id === b.question);
      if (i < 0 || i > 4) throw Error('题号无效');
      const answer = validateImageAnswer(e.items[i], i);
      const current = { ...e, styleId: getStyle(e.styleId).id };
      if (action === 'image-upload') return exclusive(() => uploadIllustration(current, answer, data(b.data)));
      const q = { ...answer, ...validateImageDescription(e.items[i], i) };
      if (action === 'image-quote') {
        const cny = quoteIllustration(current, q, b.variation === true, true);
        assertBudget(cny);
        return { cny };
      }
      return exclusive(() => generateIllustration(current, q, b.variation === true));
    }
    case 'fill-quote':
    case 'fill-images': {
      const e = imageEpisode(b.episode);
      const missing = e.items.filter(q => !selectedIllustration(e, q));
      const failures: { id: string; error: string }[] = [];
      const ready = missing.flatMap(q => {
        try { return [{ q, cny: quoteIllustration(e, q, false, true) }]; }
        catch (error) { failures.push({ id: q.id, error: cleanError(error) }); return []; }
      });
      const cny = ready.reduce((sum, item) => sum + item.cny, 0);
      assertBudget(cny);
      if (action === 'fill-quote') return { cny, count: ready.length, failures };
      return exclusive(async () => {
        const updated = { ...e, items: e.items.map(q => ({ ...q })) };
        for (const [index, { q }] of ready.entries()) {
          try {
            const result = await generateIllustration(updated, q);
            updated.items.find(item => item.id === q.id)!.imageId = result.id;
          } catch (error) {
            failures.push({ id: q.id, error: cleanError(error) });
            if (/预算|余额|鉴权|HTTP (401|403)|不明|待确认|pending/i.test(failures.at(-1)!.error)) {
              failures.push(...ready.slice(index + 1).map(({ q }) => ({ id: q.id, error: '本轮已暂停，未请求' })));
              break;
            }
          }
        }
        return { episode: updated, failures };
      });
    }
    case 'quote': {
      const e = loadEpisode(b.id), draft = currentHost(e, b.mode);
      const actual = applyHost(e, b.copy);
      const offline = resolveVoiceMode(draft.mode, b.voiceMode ?? draft.voiceMode) === 'local';
      return { ...quoteAssets(actual, offline, undefined, true), token: previewRecord(actual, offline).stamp };
    }
    case 'voice-preview': return exclusive(async () => {
      const source = b.provider ?? settings().voice;
      if (!isSource(source) || typeof b.speaker !== 'string' || !validSpeakerId(source, b.speaker))
        throw Error('请选择有效音色');
      return { file: await previewVoice('你真看懂了？', false, b.speaker, source) };
    });
    case 'voice': return exclusive(async () => {
      const draft = currentHost(loadEpisode(b.id), b.mode);
      return { file: await previewVoice(b.text, resolveVoiceMode(draft.mode, b.voiceMode ?? draft.voiceMode) === 'local') };
    });
    case 'preview': return queued('合成配音', () => exclusive(async () => {
      refreshSettings();
      const e = loadEpisode(b.id);
      const draft = currentHost(e, b.mode);
      const actual = applyHost(e, b.copy);
      const voiceMode = resolveVoiceMode(draft.mode, b.voiceMode ?? draft.voiceMode);
      const offline = voiceMode === 'local';
      const { stamp, file } = previewRecord(actual, offline);
      if (b.quote !== stamp) throw Error('题单、画面或音色已改变，请重新确认配音');
      rememberHost(e, draft.mode, b.copy, true, voiceMode);
      const previous = restore(file, stamp);
      if (previous) return previous;
      const result = await prepare(actual, offline, undefined, true);
      save(file, result);
      return { token: stamp, movie: result.movie, reused: false };
    }));
    case 'export': return queued('导出视频', () => exclusive(async () => {
      refreshSettings();
      const e = loadEpisode(b.id);
      const draft = matchingHost(e);
      if (!draft) throw Error('主持稿已变，请重新合成预览');
      const actual = applyHost(e, draft.copy);
      const { stamp, file } = previewRecord(actual, draft.voiceMode === 'local');
      if (b.token !== stamp || !existsSync(file)) throw Error('题单、画面或音色已改变，请重新合成预览');
      const p = json(file) as Prepared;
      if (!isPrepared(p)) throw Error('预览素材不完整，请重新合成预览');
      try {
        const profile = parseQuality(b.quality);
        return reuseExport(actual, p, 'workbench', profile) ?? await deliver(actual, p, 'workbench', profile);
      } finally { cleanup(); }
    }));
    case 'batch': return queued('批量导出', async () => {
      if (!validId(b.id) || !Array.isArray(b.episodes) || !b.episodes.length || b.episodes.length > 100 ||
          b.episodes.some((id: unknown) => typeof id !== 'string' || !validId(id)) ||
          new Set(b.episodes).size !== b.episodes.length) throw Error('请填写合法、不重复的批次和期号');
      if (['single','workbench'].includes(b.id)) throw Error('该批次号用于制作台或单期导出，请改用其他批次号');
      const ids = (b.episodes as string[]).map(id => loadEpisode(id).id);
      const profile = parseQuality(b.quality), offline = b.offline !== false;
      const manifest = `content/batches/${b.id}.json`;
      const report = `outputs/${b.id}/report.json`;
      if (busy) throw Error('已有制作任务，请稍后再试');
      busy = true;
      try {
        if (existsSync(manifest)) {
          if (JSON.stringify(json(manifest).episodes) !== JSON.stringify(ids))
            throw Error('此批次已有不同清单，请改用新批次号');
        } else {
          if (b.retry) throw Error('未找到原批次清单');
          save(manifest, { batch_id: b.id, episodes: ids });
        }
        const before = existsSync(report) ? statSync(report).mtimeMs : -1;
        const workbench = !b.retry || before < 0 || json(report).config?.workbench === true;
        const args = ['--import', 'tsx', 'src/cli.ts', 'batch', '--batch', b.id, '--quality', profile,
          offline ? '--offline' : '--online', ...(workbench ? ['--workbench'] : [])];
        try {
          await exec(process.execPath, [...args, ...(b.retry ? ['--retry-failed'] : [])], { maxBuffer: 1024 * 1024 });
        } catch (error) {
          const stderr = (error as { stderr?: string }).stderr?.trim();
          if (!existsSync(report) || statSync(report).mtimeMs === before)
            throw Error(stderr?.split('\n').at(-1) || '批量渲染未启动');
        }
        return { ...json(report), report };
      } finally {
        busy = false;
      }
    });
    default: throw Error('未知操作');
  }
}

export function cleanError(error: unknown) {
  const text = error instanceof Error ? error.message : '请求失败';
  return text.replace(/https?:\/\/\S+/gi, '（服务地址已省略）').split('\n')[0].slice(0, 240);
}
