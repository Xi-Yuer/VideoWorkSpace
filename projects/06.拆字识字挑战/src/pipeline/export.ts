import { defaultQuality, profiles, type Quality } from '../quality';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { accessSync, closeSync, constants, existsSync, mkdirSync, mkdtempSync, openSync, readSync, readdirSync, readFileSync, writeFileSync, renameSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { hash, save, json, validId, type Project } from './content';
import type { prepare, Assets } from './assets';
import { checkImages, checkTiming, coverFrame, FrameError, height, maxRepairs, width } from './frame-check';
import { fps, type Movie } from '../timeline';
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
let bundled: { url: string; inputs: string } | undefined;
export function localBrowser() {
  const browserExecutable = process.env.CHROME_PATH || chrome;
  try {
    accessSync(browserExecutable, constants.X_OK);
  } catch {
    throw Error('未找到本机 Chrome，请设置 CHROME_PATH；导出不会自动下载浏览器');
  }
  return browserExecutable;
}

export async function render(movie: Movie, out: string, still?: number, quality: Quality = defaultQuality) {
  const browserExecutable = localBrowser();
  const inputs = hash(JSON.stringify(renderInputs()));
  const { bundle } = await import('@remotion/bundler');
  const { renderMedia, renderStill, selectComposition } = await import('@remotion/renderer');
  if (bundled?.inputs !== inputs) {
    cleanup();
    bundled = { url: await bundle({ entryPoint: resolve('src/index.tsx'), symlinkPublicDir: true }), inputs };
  }
  const options = {
    scale: profiles[quality].scale,
    serveUrl: bundled.url,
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
    imageFormat: 'png',
    audioBitrate: '320k',
    onProgress: ({ progress }) => {
      if (progress >= percent + 0.2) {
        percent = progress;
        console.log(Math.round(progress * 100) + '%');
      }
    },
  });
}
export function inspect(
  file: string,
  frames: number,
  quality: Quality = defaultQuality,
  scenes: Movie['scenes'] = [],
  cues: Movie['cues'] = [],
) {
  const info = JSON.parse(
    execFileSync('ffprobe', ['-v', 'error', '-protocol_whitelist', 'file,pipe', '-show_streams', '-show_format', '-of', 'json', file], {
      encoding: 'utf8',
    }),
  );
  const video = info.streams.find((s: any) => s.codec_type === 'video');
  const audio = info.streams.find((s: any) => s.codec_type === 'audio');
  const duration = Number(info.format?.duration);
  const audioDuration = Number(audio?.duration);
  if (
    !Number.isSafeInteger(frames) || frames < 1 ||
    info.streams.length !== 2 ||
    !info.format?.format_name?.split(',').includes('mp4') ||
    video?.codec_name !== 'h264' ||
    audio?.codec_name !== 'aac' ||
    video.width !== profiles[quality].width ||
    video.height !== profiles[quality].height ||
    video.pix_fmt !== 'yuv420p' ||
    video.avg_frame_rate !== `${fps}/1` ||
    Number(video.nb_frames) !== frames ||
    !Number.isFinite(duration) || Math.abs(duration - frames / fps) > 0.15 ||
    !Number.isFinite(audioDuration) || Math.abs(audioDuration - frames / fps) > 0.15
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
  const pts = execFileSync(
    'ffprobe',
    ['-v', 'error', '-protocol_whitelist', 'file,pipe', '-select_streams', 'v:0', '-show_entries', 'packet=pts', '-of', 'csv=p=0', file],
    { encoding: 'utf8' },
  );
  checkTiming(pts.trim() ? pts.trim().split(/\s+/).map(Number) : [], video.time_base, frames);
  const images = execFileSync(
    'ffmpeg',
    [
      '-v',
      'error',
      '-xerror',
      '-protocol_whitelist',
      'file,pipe',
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
  checkImages(images, frames, scenes);
  const samples = execFileSync(
    'ffmpeg',
    ['-v', 'error', '-xerror', '-protocol_whitelist', 'file,pipe', '-i', file, '-vn', '-ar', '8000', '-ac', '1', '-f', 's16le', '-'],
    { maxBuffer: Math.ceil(frames / fps + 1) * 16000 },
  );
  const audible = (start: number, end: number) => {
    const last = Math.min(end, Math.floor(samples.length / 2));
    for (let i = start; i < last; i++) {
      if (Math.abs(samples.readInt16LE(i * 2)) > 1000) return true;
    }
    return false;
  };
  if (!audible(0, Math.floor(samples.length / 2))) throw Error('成片音轨静音');
  for (const cue of cues) {
    if (!audible(Math.floor(cue.start * 8000 / fps), Math.ceil(cue.end * 8000 / fps)))
      throw Error(`成片口播片段静音，起始帧 ${cue.start}`);
  }
  return {
    profile: quality,
    videoBitrate: Number(video.bit_rate),
    colorSpace: video.color_space,
    pixelFormat: video.pix_fmt,
    width: video.width,
    height: video.height,
    frames,
    fps,
    duration,
    video: 'h264',
    audio: 'aac',
    decode: true,
    checkedFrames: frames,
    nonSilent: true,
  };
}
// Run inside the unpublished work directory. Repaint only isolated captures,
// never duplicate an adjacent frame (the timer and glyphs can be moving).
export async function verifyExport(file: string, movie: Movie, profile: Quality) {
  try {
    return inspect(file, movie.frames, profile, movie.scenes, movie.cues);
  } catch (error) {
    // Scattered capture faults can exceed the old limit of 8 frames.
    // Repaint those frames from the original timeline, and still reject
    // damage that covers a large share of the video or fails the recheck.
    const repairLimit = Math.max(maxRepairs, Math.floor(movie.frames * 0.05));
    if (!(error instanceof FrameError) || error.indices.length > repairLimit) throw error;
    console.warn(error.message + '，按原时间轴重绘并复检');
    const inputs: string[] = [];
    const filters: string[] = [];
    for (const [i, n] of error.indices.entries()) {
      const still = file + '.' + n + '.png';
      await render(movie, still, n, profile);
      inputs.push('-i', still);
      const start = (n - 0.25) / fps;
      const end = (n + 0.25) / fps;
      filters.push(
        `[${i + 1}:v]scale=out_color_matrix=bt709,format=yuv420p[still${i}]`,
        `[${i ? 'patched' + i : '0:v'}][still${i}]overlay=enable='between(t,${start},${end})'[patched${i + 1}]`,
      );
    }
    const fixed = file + '.fixed.mp4';
    execFileSync('ffmpeg', [
      '-v',
      'error',
      '-xerror',
      '-protocol_whitelist',
      'file,pipe',
      '-i',
      file,
      ...inputs,
      '-filter_complex',
      filters.join(';'),
      '-map',
      `[patched${error.indices.length}]`,
      '-map',
      '0:a',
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
      '-color_range',
      'tv',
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
    try {
      const quality = inspect(fixed, movie.frames, profile, movie.scenes, movie.cues);
      renameSync(fixed, file);
      return { ...quality, repairedFrames: error.indices };
    } finally {
      rmSync(fixed, { force: true });
      for (const n of error.indices) rmSync(file + '.' + n + '.png', { force: true });
    }
  }
}

function componentFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true })
    .flatMap((entry) => entry.isDirectory() ? componentFiles(join(dir, entry.name)) : join(dir, entry.name));
}

function renderInputs(): [string, string][] {
  return [
    ...componentFiles('src/components'),
    'src/character.ts',
    'src/timeline.ts',
    'src/index.tsx',
    'src/quality.ts',
    'src/pipeline/assets.ts',
    'src/pipeline/sound.ts',
    'src/pipeline/export.ts',
    'src/pipeline/frame-check.ts',
    'src/pipeline/glyphs.ts',
    ...(existsSync('data/glyphs/decomposition.json') ? ['data/glyphs/decomposition.json'] : []),
    'public/brand/xiaoshan-zhishi.png',
    'package-lock.json',
  ].sort().map((file) => [file, hash(readFileSync(file))]);
}

export function exportSignature(key: string, quality: Quality, inputs: readonly (readonly [string, string])[]) {
  return hash(JSON.stringify([key, quality, profiles[quality], inputs]));
}

export function signatureFor(key: string, quality: Quality = defaultQuality) {
  return exportSignature(key, quality, renderInputs());
}

const deliverables = ['video.mp4', 'cover.jpg', 'caption.txt', 'script.json', 'episode.json'] as const;
export const verificationVersion = 1;
function digest(file: string) {
  const fd = openSync(file, 'r');
  try {
    const data = Buffer.allocUnsafe(1024 * 1024);
    const sha = createHash('sha256');
    let length: number;
    while ((length = readSync(fd, data, 0, data.length, null)) > 0) sha.update(data.subarray(0, length));
    return sha.digest('hex');
  } finally {
    closeSync(fd);
  }
}

type ExportQuality = Awaited<ReturnType<typeof verifyExport>>;

export function verifiedVersion(dir: string, signature: string) {
  try {
    const manifest = json(`${dir}/manifest.json`);
    const quality = manifest?.quality;
    if (manifest?.verification !== verificationVersion || manifest.signature !== signature ||
        !Number.isSafeInteger(quality?.frames) || quality.frames <= 0 ||
        quality.checkedFrames !== quality.frames || quality.decode !== true || quality.nonSilent !== true ||
        quality.video !== 'h264' || quality.audio !== 'aac' ||
        manifest.videoSha256 !== manifest.files?.['video.mp4'] ||
        !deliverables.every((file) => digest(`${dir}/${file}`) === manifest.files[file]))
      return null;
    return { dir, status: 'reused' as const, quality: quality as ExportQuality };
  } catch {
    // An incomplete or corrupt historical version remains on disk but cannot be reused.
    return null;
  }
}

function versionRoot(batch: string, id: string) {
  if (!validId(batch) || !validId(id)) throw Error('批次或期号无效');
  return `outputs/${batch}/${id}`;
}

function versions(root: string) {
  return existsSync(root)
    ? readdirSync(root).flatMap((name) => {
        const n = /^v(\d{3,})$/.exec(name);
        const version = Number(n?.[1]);
        return Number.isSafeInteger(version) && version > 0 ? [{ name, version }] : [];
      }).sort((a, b) => b.version - a.version)
    : [];
}

export function findVerifiedVersion(batch: string, id: string, signature: string) {
  const root = versionRoot(batch, id);
  for (const { name } of versions(root)) {
    const found = verifiedVersion(`${root}/${name}`, signature);
    if (found) return found;
  }
  return null;
}

export async function deliver(
  p: Project,
  a: Pick<Assets, 'script' | 'preview'> & {
    image: Assets['image'] | 'cached';
    voice: Assets['voice'] | 'cached';
  },
  prepared: Awaited<ReturnType<typeof prepare>>,
  batch: string,
  profile: Quality = defaultQuality,
) {
  const { key, movie, materials } = prepared;
  const signature = signatureFor(key, profile);
  const previous = findVerifiedVersion(batch, p.raw.id, signature);
  if (previous) return previous;
  const root = versionRoot(batch, p.raw.id);
  const next = (versions(root)[0]?.version ?? 0) + 1;
  const dir = `${root}/v${String(next).padStart(3, '0')}`;
  mkdirSync(root, { recursive: true });
  const tmp = mkdtempSync(`${root}/.work-`);
  try {
    const file = tmp + '/video.mp4';
    const cover = coverFrame(movie.scenes);
    const source = tmp + '/source.mp4';
    await render(movie, source, undefined, profile);
    // Chromium/JPEG can produce full-range YUV. Convert the range, not just the tag.
    const format = JSON.parse(
      execFileSync(
        'ffprobe',
        ['-v', 'error', '-protocol_whitelist', 'file,pipe', '-select_streams', 'v:0', '-show_entries', 'stream=pix_fmt', '-of', 'json', source],
        { encoding: 'utf8' },
      ),
    ).streams[0].pix_fmt;
    const encode =
      format === 'yuvj420p'
        ? [
            '-vf',
            'scale=in_range=full:out_range=limited:out_color_matrix=bt709,format=yuv420p',
            '-color_range',
            'tv',
            '-colorspace',
            'bt709',
            '-color_primaries',
            'bt709',
            '-color_trc',
            'bt709',
            '-c:v',
            'libx264',
            '-preset',
            'fast',
            '-crf',
            '13',
          ]
        : ['-c:v', 'copy'];
    execFileSync('ffmpeg', [
      '-v',
      'error',
      '-protocol_whitelist',
      'file,pipe',
      '-i',
      source,
      ...encode,
      '-c:a',
      'copy',
      '-movflags',
      '+faststart',
      file,
    ]);
    rmSync(source);
    const quality = await verifyExport(file, movie, profile);
    execFileSync('ffmpeg', [
      '-v',
      'error',
      '-xerror',
      '-protocol_whitelist',
      'file,pipe',
      '-i',
      file,
      '-vf',
      `select=eq(n\\,${cover})`,
      '-frames:v',
      '1',
      '-q:v',
      '1',
      tmp + '/cover.jpg',
    ]);
    save(tmp + '/episode.json', p.raw);
    save(tmp + '/script.json', a.script);
    writeFileSync(tmp + '/caption.txt',
      `${p.raw.title}\n看部件，三秒猜汉字。你答对了几题？\n#拆字识字 #汉字 #语文挑战\n`);
    const files = Object.fromEntries(deliverables.map((name) => [name, digest(`${tmp}/${name}`)]));
    save(tmp + '/manifest.json', {
      signature,
      verification: verificationVersion,
      videoSha256: files['video.mp4'],
      files,
      coverFrame: cover,
      preview: a.preview,
      theme: p.themeId,
      review: p.raw.review,
      image: a.image,
      voice: a.voice,
      narration: a.script.model,
      cues: movie.cues,
      materials,
      quality,
      timeline: movie.scenes,
      produced: new Date().toISOString(),
    });
    renameSync(tmp, dir);
    return { dir, status: 'success', quality };
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

export function cleanup() {
  if (bundled) {
    rmSync(bundled.url, { recursive: true, force: true });
    bundled = undefined;
  }
}
