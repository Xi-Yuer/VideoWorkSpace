import { defaultQuality, profiles, type Quality } from '../quality';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync, renameSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { hash, save, json, validId, type Episode } from './content';
import type { prepare } from './assets';
import { checkImages, checkTiming, FrameError, height, maxRepairs, width } from './frame-check';
import { coverFrame, fps, type Movie } from '../timeline';
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browserExecutable = process.env.CHROME_PATH || (existsSync(chrome) ? chrome : null);
let bundleUrl: string | undefined;
export async function render(movie: Movie, out: string, still?: number, quality: Quality = defaultQuality) {
  if (!browserExecutable || !existsSync(browserExecutable)) throw Error('未找到本机 Chrome，请配置 CHROME_PATH');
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
      ...options, composition, frame: still, output: out,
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
    ...(quality === '4k' ? { imageFormat: 'jpeg' as const, jpegQuality: 95 } : { imageFormat: 'png' as const }),
    audioBitrate: '320k',
    onProgress: ({ progress }) => {
      if (progress >= percent + 0.2) {
        percent = progress;
        console.log(Math.round(progress * 100) + '%');
      }
    },
  });
}
export function inspect(file: string, movie: Movie, quality: Quality = defaultQuality) {
  const { frames, scenes, cues } = movie;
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
  const pts = execFileSync('ffprobe', [
    '-v', 'error', '-select_streams', 'v:0', '-show_entries', 'packet=pts', '-of', 'csv=p=0', file,
  ], { encoding: 'utf8' });
  checkTiming(pts.trim().split(/\s+/).map(Number), video.time_base, frames);
  const images = execFileSync('ffmpeg', [
    '-v', 'error', '-xerror', '-i', file, '-an', '-vf', `scale=${width}:${height}:flags=area,format=gray`,
    '-fps_mode', 'passthrough', '-f', 'rawvideo', '-',
  ], { maxBuffer: (frames + 1) * width * height });
  checkImages(images, frames, scenes, movie.images);
  if (!movie.audio) throw Error('缺少用于质检的参考混音');
  const reference = movie.audio.startsWith('public/') ? movie.audio : join('public', movie.audio);
  const checkpoints = [
    ...scenes.flatMap((s) => [s.start, s.imageReady, s.countdown, s.reveal, s.answerVoice, s.meaning, s.transition, s.end]),
    ...cues.flatMap((c) => [c.start, c.end]),
  ];
  let audioCheck: { checkedWindows: number; activeWindows: number; minSimilarity: number };
  try {
    audioCheck = JSON.parse(execFileSync('python3', [
      'tools/check_audio.py', file, reference, '--frames', String(frames), '--boundaries', JSON.stringify(checkpoints),
    ], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }));
  } catch (error) {
    throw Error(String((error as { stderr?: string }).stderr || (error as Error).message).trim());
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
    duration: Number(info.format.duration),
    video: 'h264',
    audio: 'aac',
    decode: true,
    checkedFrames: frames,
    nonSilent: true,
    audioCheck,
  };
}
// Run inside the unpublished work directory. Repaint only isolated captures,
// never duplicate an adjacent frame (the timer and glyphs can be moving).
export async function verifyExport(file: string, movie: Movie, profile: Quality) {
  try {
    return inspect(file, movie, profile);
  } catch (error) {
    // Bound the number of simultaneous 4K overlay inputs. Fail closed on
    // widespread damage or timing errors instead of masking a broken render.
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
        '-v', 'error', '-xerror', '-i', file, ...inputs,
        '-filter_complex_threads', '1', '-filter_complex', filters.join(';'),
        '-map', `[patched${error.indices.length}]`, '-map', '0:a',
        '-fps_mode', 'passthrough',
        '-c:v', 'libx264', '-preset', 'fast', '-crf', '13', '-pix_fmt', 'yuv420p',
        '-colorspace', 'bt709', '-color_trc', 'bt709', '-color_primaries', 'bt709',
        '-c:a', 'copy', '-movflags', '+faststart', fixed,
      ]);
      const quality = inspect(fixed, movie, profile);
      renameSync(fixed, file);
      return { ...quality, repairedFrames: error.indices };
    } finally {
      for (const still of [...stills, fixed]) rmSync(still, { force: true });
    }
  }
}

function tree(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .sort((a, b) => a.name.localeCompare(b.name))
    .flatMap((entry) => entry.isDirectory() ? tree(join(dir, entry.name)) : [join(dir, entry.name)]);
}

export function signatureFor(key: string, quality: Quality = defaultQuality) {
  const files = [
    ...tree('src/components'), ...tree('public/brand'),
    'src/index.tsx', 'src/timeline.ts', 'src/pipeline/export.ts', 'src/pipeline/frame-check.ts',
    'tools/check_audio.py', 'package-lock.json',
  ];
  return hash(JSON.stringify([key, quality, profiles[quality], files.map((path) => [path, hash(readFileSync(path))])]));
}

const artifacts = ['script.json', 'video.mp4', 'caption.txt', 'episode.json', 'cover.jpg'] as const;
export async function deliver(
  episode: Episode,
  prepared: Awaited<ReturnType<typeof prepare>>,
  batch: string,
  profile: Quality = defaultQuality,
) {
  if (!validId(batch) || !validId(episode.id)) throw Error('导出批次或期号不合法');
  const { key, movie, materials, script, preview } = prepared;
  if (hash(JSON.stringify(episode)) !== hash(JSON.stringify(movie.episode)))
    throw Error('题单已改变，请重新准备素材');
  const signature = signatureFor(key, profile);
  const root = 'outputs/' + batch + '/' + episode.id;
  let n = 1,
    dir = '';
  while (true) {
    dir = root + '/v' + String(n++).padStart(3, '0');
    if (!existsSync(dir)) break;
    try {
      const prev = json(dir + '/manifest.json');
      if (prev.signature === signature && prev.quality?.checkedFrames === movie.frames &&
          prev.quality.audioCheck?.checkedWindows > 0 &&
          artifacts.every((f) => hash(readFileSync(dir + '/' + f)) === prev.sha256?.[f]))
        return { dir, status: 'reused' as const, quality: prev.quality };
    } catch { /* Missing or damaged older versions are not reused. */ }
  }
  mkdirSync(root, { recursive: true });
  const tmp = mkdtempSync(dir + '.work-');
  try {
    const file = tmp + '/video.mp4';
    const source = tmp + '/source.mp4';
    await render(movie, source, undefined, profile);
    // Chromium/JPEG can produce full-range YUV. Convert the range, not just the tag.
    const format = JSON.parse(
      execFileSync(
        'ffprobe',
        ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=pix_fmt', '-of', 'json', source],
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
      '-ss',
      String(coverFrame(movie) / fps),
      '-i',
      file,
      '-frames:v',
      '1',
      '-q:v',
      '1',
      tmp + '/cover.jpg',
    ]);
    save(tmp + '/episode.json', episode);
    save(tmp + '/script.json', script);
    writeFileSync(tmp + '/caption.txt', (episode.caption.trim() || episode.title) + '\n');
    const sha256 = Object.fromEntries(artifacts.map((f) => [f, hash(readFileSync(tmp + '/' + f))]));
    save(tmp + '/manifest.json', {
      signature,
      sha256,
      videoSha256: sha256['video.mp4'],
      preview,
      theme: episode.theme,
      review: episode.review,
      reviewNote: episode.reviewNote,
      cues: movie.cues,
      materials,
      quality,
      timeline: movie.scenes,
      produced: new Date().toISOString(),
    });
    renameSync(tmp, dir);
    return { dir, status: 'success' as const, quality };
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

export function cleanup() {
  if (bundleUrl) {
    rmSync(bundleUrl, { recursive: true, force: true });
    bundleUrl = undefined;
  }
}
