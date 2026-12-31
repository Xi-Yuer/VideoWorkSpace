import { copyFileSync } from 'node:fs';
import { db, hash, save, mark, tx, assertUnique, validate, get } from './content';
import { script, check, type Episode } from '../model';
import { prepare, voiceSource } from './assets';
import { acquireLock, releaseLock } from './lock';
import { defaultQuality, profiles, type Quality } from '../quality';
import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
  renameSync,
  rmSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { coverFrame, fps, silent, type Movie } from '../timeline';
import { checkImages, checkTiming, FrameError, height, maxRepairs, width } from './frame-check';
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browserExecutable = process.env.CHROME_PATH || (existsSync(chrome) ? chrome : null);
let bundleUrl: string | undefined;
export async function render(movie: Movie, out: string, still?: number, quality: Quality = defaultQuality) {
  if (!browserExecutable || !existsSync(browserExecutable))
    throw Error('未找到本机 Chrome，请配置 CHROME_PATH');
  const { bundle } = await import('@remotion/bundler');
  const { renderMedia, renderStill, selectComposition } = await import('@remotion/renderer');
  bundleUrl ??= await bundle({ entryPoint: resolve('src/index.tsx'), symlinkPublicDir: true });
  const options = {
    scale: profiles[quality].scale,
    serveUrl: bundleUrl,
    browserExecutable,
    inputProps: { movie },
  };
  const composition = await selectComposition({ ...options, id: 'Challenge' });
  if (still !== undefined) {
    await renderStill({
      ...options,
      composition,
      frame: still,
      output: out,
      imageFormat: out.endsWith('.png') ? 'png' : 'jpeg',
    });
    return;
  }
  let percent = 0;
  await renderMedia({
    ...options,
    composition,
    outputLocation: out,
    codec: 'h264',
    pixelFormat: 'yuv420p',
    audioCodec: 'aac',
    colorSpace: 'bt709',
    disableSharedMemoryCapture: true,
    concurrency: quality === '4k' ? 2 : 4,
    crf: 13,
    x264Preset: 'fast',
    ...(quality === '4k'
      ? { imageFormat: 'jpeg' as const, jpegQuality: 95 }
      : { imageFormat: 'png' as const }),
    audioBitrate: '320k',
    onProgress: ({ progress }) => {
      if (progress >= percent + 0.2) {
        percent = progress;
        console.log(Math.round(progress * 100) + '%');
      }
    },
  });
}
export function coverPath(e: Episode) {
  return 'generated/cover-' + hash(e) + '.jpg';
}
export async function renderCover(e: Episode) {
  const file = 'public/' + coverPath(e);
  if (existsSync(file)) return;
  const movie = silent(e);
  const temp = file + '.tmp.jpg';
  try {
    await render(movie, temp, coverFrame(movie));
    renameSync(temp, file);
  } finally {
    rmSync(temp, { force: true });
  }
}
export function inspect(file: string, movie: Movie, quality: Quality = defaultQuality) {
  const { frames } = movie;
  const info = JSON.parse(
    execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', file], {
      encoding: 'utf8',
    }),
  );
  const video = info.streams.find((s: any) => s.codec_type === 'video');
  const audio = info.streams.find((s: any) => s.codec_type === 'audio');
  if (
    video?.codec_name !== 'h264' ||
    audio?.codec_name !== 'aac' ||
    video.width !== profiles[quality].width ||
    video.height !== profiles[quality].height ||
    video.pix_fmt !== 'yuv420p' ||
    video.avg_frame_rate !== `${fps}/1` ||
    Number(video.nb_frames) !== frames
  )
    throw Error(
      '视频规格或音轨时长不符 ' +
        JSON.stringify({
          format: video?.pix_fmt,
          frames: video?.nb_frames,
          expected: frames,
          audio: audio?.duration,
        }),
    );
  if (Math.abs(Number(audio.duration) - frames / fps) > 0.2) throw Error('音频时长不符');
  const pts = execFileSync(
    'ffprobe',
    ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'packet=pts', '-of', 'csv=p=0', file],
    { encoding: 'utf8' },
  );
  checkTiming(pts.trim().split(/\s+/).map(Number), video.time_base, frames);
  const images = execFileSync(
    'ffmpeg',
    [
      '-v',
      'error',
      '-xerror',
      '-i',
      file,
      '-an',
      '-vf',
      `scale=${width}:${height}:flags=area,format=gray`,
      '-fps_mode',
      'passthrough',
      '-f',
      'rawvideo',
      '-',
    ],
    { maxBuffer: (frames + 1) * width * height },
  );
  checkImages(images, frames, movie.episode);
  return {
    profile: quality,
    width: video.width,
    height: video.height,
    frames,
    fps,
    duration: Number(info.format.duration),
    video: 'h264',
    audio: 'aac',
    decode: true,
    checkedFrames: frames,
  };
}
function checkedExport(dir: string, frames?: number) {
  try {
    const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
    return (
      manifest.check?.checkedFrames > 0 &&
      (frames === undefined || manifest.check.checkedFrames === frames) &&
      ['video.mp4', 'manifest.json', 'cover.jpg', 'caption.txt'].every((f) => existsSync(join(dir, f)))
    );
  } catch {
    return false;
  }
}
// 只重绘孤立坏帧，不拿相邻帧顶替，避免倒数和揭晓停住。
export async function verifyExport(file: string, movie: Movie, profile: Quality) {
  try {
    return inspect(file, movie, profile);
  } catch (error) {
    if (!(error instanceof FrameError) || !error.indices.length || error.indices.length > maxRepairs) throw error;
    console.warn(error.message + '，按原时间轴重绘并复检');
    const inputs: string[] = [];
    const filters: string[] = [];
    const stills: string[] = [];
    const fixed = file + '.fixed.mp4';
    try {
      for (const [i, n] of error.indices.entries()) {
        const still = file + '.' + n + '.png';
        stills.push(still);
        await render(movie, still, n, profile);
        inputs.push('-i', still);
        filters.push(
          `[${i + 1}:v]scale=out_color_matrix=bt709,format=yuv420p[still${i}]`,
          `[${i ? 'patched' + i : '0:v'}][still${i}]overlay=enable='eq(n,${n})'[patched${i + 1}]`,
        );
      }
      execFileSync('ffmpeg', [
        '-v',
        'error',
        '-xerror',
        '-i',
        file,
        ...inputs,
        '-filter_complex_threads',
        '1',
        '-filter_complex',
        filters.join(';'),
        '-map',
        `[patched${error.indices.length}]`,
        '-map',
        '0:a',
        '-fps_mode',
        'passthrough',
        '-c:v',
        'libx264',
        '-preset',
        'fast',
        '-crf',
        '13',
        '-pix_fmt',
        'yuv420p',
        '-colorspace',
        'bt709',
        '-color_trc',
        'bt709',
        '-color_primaries',
        'bt709',
        '-c:a',
        'copy',
        '-movflags',
        '+faststart',
        fixed,
      ]);
      const quality = inspect(fixed, movie, profile);
      renameSync(fixed, file);
      return { ...quality, repairedFrames: error.indices };
    } finally {
      for (const still of [...stills, fixed]) rmSync(still, { force: true });
    }
  }
}
export async function produce(
  e: Episode,
  batch: string,
  quality: Quality,
  offline = false,
  stills = false,
  force = false,
  final = !offline,
) {
  if (!/^[a-z0-9-]+$/.test(batch)) throw Error('批次名不合法');
  const row = get(e.id);
  if (row.trash || row.episode.revision !== e.revision) throw Error('期号已删除或版本过期');
  validate(e);
  check(e, final);
  if (!row.archived) assertUnique(e);
  const voice = offline ? 'local' : voiceSource();
  const frozen = !offline ? db.prepare('SELECT body FROM frozen WHERE id=?').get(e.id) : undefined;
  const saved: Movie | undefined = frozen ? JSON.parse(String(frozen.body)) : undefined;
  const matched = saved && (row.archived || saved.episode.revision === e.revision);
  if (row.archived && !offline && !matched) throw Error('归档混音缺失，请恢复备份');
  const movie: Movie = matched ? { ...saved!, episode: e } : await prepare(e, voice);
  const signature = hash([movie, quality, offline, stills, batch, 'poetry-v2']);
  const old = db.prepare('SELECT dir FROM exports WHERE signature=? ORDER BY rowid DESC').get(signature);
  if (!force && old && checkedExport(String(old.dir), movie.frames)) return { dir: String(old.dir), reused: true };
  if (!movie.audio || !existsSync('public/' + movie.audio)) throw Error('混音缺失，请重新合成或恢复备份');
  const root = join('outputs', batch, e.id);
  mkdirSync(root, { recursive: true });
  const next =
    1 +
    Math.max(
      0,
      ...readdirSync(root)
        .filter((f) => /^v\d+$/.test(f))
        .map((f) => Number(f.slice(1))),
    );
  const dir = join(root, 'v' + String(next).padStart(3, '0')),
    tmp = mkdtempSync(join(root, '.render-'));
  try {
    const video = join(tmp, 'video.mp4');
    await render(movie, video, undefined, quality);
    const checked = await verifyExport(video, movie, quality);
    await render(movie, join(tmp, 'cover.jpg'), coverFrame(movie), quality);
    if (stills)
      for (const [i, s] of movie.scenes.entries()) {
        for (const [folder, frame] of [
          ['questions', s.countdown + 3],
          ['answers', s.answer + 4],
        ] as const) {
          mkdirSync(join(tmp, folder), { recursive: true });
          await render(movie, join(tmp, folder, i + 1 + '.jpg'), frame, quality);
        }
      }
    mkdirSync(join(tmp, 'originals'));
    for (const [i, q] of e.items.entries())
      if (q.image) copyFileSync('public/' + q.image, join(tmp, 'originals', i + 1 + '.png'));
    copyFileSync('public/' + e.logo, join(tmp, 'logo.png'));
    copyFileSync('public/' + movie.audio, join(tmp, 'audio.wav'));
    save(join(tmp, 'episode.json'), e);
    save(join(tmp, 'script.json'), script(e));
    save(join(tmp, 'manifest.json'), {
      signature,
      quality,
      check: checked,
      offline,
      movie,
      images: e.items.map((q) => db.prepare('SELECT meta FROM assets WHERE path=?').get(q.image)?.meta),
    });
    writeFileSync(
      join(tmp, 'caption.txt'),
      e.title + '\n' + e.items.length + ' 道题，你能猜出几道？\n#看图猜诗词 #古诗词 #' + e.blog,
    );
    tx(() => {
      if (get(e.id).episode.revision !== e.revision) throw Error('导出期间内容已变化，请重新导出');
      if (!offline) mark(e);
      db.prepare('INSERT INTO exports VALUES(?,?,?)').run(dir, e.id, signature);
      renameSync(tmp, dir);
    });
    return { dir, reused: false };
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}
export async function batchRun(
  ids: string[],
  batch: string,
  quality: Quality,
  offline: boolean,
  stills = false,
  retry = false,
  force = false,
  final = !offline,
) {
  if (!/^[a-z0-9-]+$/.test(batch) || !ids.length || new Set(ids).size !== ids.length)
    throw Error('批次为空、重复或编号不合法');
  acquireLock();
  try {
    const file = 'outputs/' + batch + '/report.json',
      params = { ids, batch, quality, offline, stills };
    const prior = retry ? JSON.parse(readFileSync(file, 'utf8')) : null;
    if (retry && hash(prior.params) !== hash(params)) throw Error('请使用与原批次相同的参数');
    const inputs = ids.map((id) => {
      try {
        return get(id).episode.revision;
      } catch {
        return null;
      }
    });
    if (retry && hash(prior.inputs) !== hash(inputs)) throw Error('题单已修改，请用普通导出重新计算复用');
    const results: { id: string; dir?: string; error?: string; reused?: boolean }[] = [];
    for (const id of ids) {
      const prev = prior?.results.find((r: { id: string }) => r.id === id);
      if (prev?.dir && checkedExport(prev.dir)) {
        results.push({ ...prev, reused: true });
        continue;
      }
      try {
        results.push({
          id,
          ...(await produce(get(id).episode, batch, quality, offline, stills, force, final)),
        });
      } catch (err) {
        results.push({ id, error: err instanceof Error ? err.message : '导出失败' });
      }
    }
    const report = {
      params,
      inputs,
      results,
      requested: ids.length,
      success: results.filter((r) => r.dir).length,
      reused: results.filter((r) => r.reused).length,
      failed: results.filter((r) => r.error).length,
    };
    save(file, report);
    return report;
  } finally {
    releaseLock();
  }
}
