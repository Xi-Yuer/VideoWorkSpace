import { defaultQuality, profiles, type Quality } from '../quality';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { hash, read, save, json, type Project } from './content';
import type { prepare, Assets } from './assets';
import type { Movie } from '../timeline';
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browserExecutable = process.env.CHROME_PATH || (existsSync(chrome) ? chrome : null);
let bundleUrl: string | undefined;
export async function render(movie: Movie, out: string, still?: number, quality: Quality = defaultQuality) {
  const { bundle } = await import('@remotion/bundler');
  const { renderMedia, renderStill, selectComposition } = await import('@remotion/renderer');
  bundleUrl ??= await bundle({ entryPoint: resolve('src/index.tsx'), symlinkPublicDir: true });
  const options = {
    scale: profiles[quality].scale,
    serveUrl: bundleUrl,
    browserExecutable,
    // Software rasterization alone can still leave blank tiles in the GPU compositor.
    chromiumOptions: { flags: { 'disable-gpu': true, 'disable-gpu-compositing': true } },
    inputProps: { movie },
  };
  const composition = await selectComposition({ ...options, id: 'Challenge' });
  if (still !== undefined) {
    await renderStill({ ...options, composition, frame: still, output: out, imageFormat: 'jpeg' });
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
    // Capture on one tab: switching capture surfaces can corrupt frames at either resolution.
    concurrency: 1,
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
export function inspect(file: string, frames: number, quality: Quality = defaultQuality) {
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
    video.avg_frame_rate !== '30/1' ||
    Number(video.nb_frames) !== frames ||
    Math.abs(Number(audio.duration) - frames / 30) > 0.15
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
  execFileSync('ffmpeg', ['-v', 'error', '-xerror', '-i', file, '-f', 'null', '-']);
  const samples = execFileSync(
    'ffmpeg',
    ['-v', 'error', '-i', file, '-vn', '-ar', '8000', '-ac', '1', '-f', 's16le', '-'],
    { maxBuffer: 6e6 },
  );
  if (
    !new Int16Array(samples.buffer, samples.byteOffset, samples.length / 2).some((v) => Math.abs(v) > 1000)
  )
    throw Error('成片音轨静音');
  return {
    profile: quality,
    videoBitrate: Number(video.bit_rate),
    colorSpace: video.color_space,
    pixelFormat: video.pix_fmt,
    width: video.width,
    height: video.height,
    frames,
    fps: 30,
    duration: Number(info.format.duration),
    video: 'h264',
    audio: 'aac',
    decode: true,
    nonSilent: true,
  };
}
export function signatureFor(key: string, quality: Quality = defaultQuality) {
  return hash(
    [
      key,
      quality,
      JSON.stringify(profiles[quality]),
      read('src/components/Quiz.tsx'),
      read('src/components/Dictionary.tsx'),
      read('src/index.tsx'),
      read('src/pipeline/export.ts'),
      read('package-lock.json'),
    ].join('\n'),
  );
}
export async function deliver(
  p: Project,
  a: Pick<Assets, 'script' | 'preview'> & { image: Assets['image'] | 'cached'; voice: Assets['voice'] | 'cached' },
  prepared: Awaited<ReturnType<typeof prepare>>,
  batch: string,
  profile: Quality = defaultQuality,
) {
  const { key, movie, materials } = prepared;
  const signature = signatureFor(key, profile);
  const root = 'outputs/' + batch + '/' + p.raw.id;
  let n = 1,
    dir = '';
  while (true) {
    dir = root + '/v' + String(n++).padStart(3, '0');
    if (!existsSync(dir)) break;
    if (
      ['manifest.json', 'script.json', 'video.mp4', 'caption.txt', 'episode.json', 'cover.jpg'].every((f) =>
        existsSync(dir + '/' + f),
      )
    ) {
      const prev = json(dir + '/manifest.json');
      if (prev.signature === signature && hash(readFileSync(dir + '/video.mp4')) === prev.videoSha256)
        return { dir, status: 'reused', quality: prev.quality };
    }
  }
  const tmp = dir + '.work-' + process.pid;
  mkdirSync(tmp, { recursive: true });
  try {
    const file = tmp + '/video.mp4';
    const source = '.cache/render-' + signature + '.mp4';
    if (!existsSync(source)) {
      const active = tmp + '/source.mp4';
      await render(movie, active, undefined, profile);
      renameSync(active, source);
    }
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
    const quality = inspect(file, movie.frames, profile);
    execFileSync('ffmpeg', [
      '-v',
      'error',
      '-ss',
      String((movie.scenes[0].voice + 4) / 30),
      '-i',
      file,
      '-frames:v',
      '1',
      '-q:v',
      '1',
      tmp + '/cover.jpg',
    ]);
    save(tmp + '/episode.json', p.raw);
    save(tmp + '/script.json', a.script);
    save(tmp + '/manifest.json', {
      signature,
      videoSha256: hash(readFileSync(file)),
      preview: a.preview,
      theme: p.themeId,
      review: p.raw.review,
      image: a.image,
      voice: a.voice,
      narration: a.script.model,
      cues: movie.cues,
      materials,
      quality,
      timeline: movie.scenes.map(({ letters, ...s }) => ({ ...s, right: letters[1].start })),
      produced: new Date().toISOString(),
    });
    writeFileSync(
      tmp + '/caption.txt',
      p.raw.title +
        '｜听一遍，看拼音，3 秒后揭晓。\n这 5 个词，你能写对几个？\n#提笔忘字 #汉字听写 #笔顺 #语文挑战\n',
    );
    renameSync(tmp, dir);
    rmSync(source, { force: true });
    return { dir, status: 'success', quality };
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
