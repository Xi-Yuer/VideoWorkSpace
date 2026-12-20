import { fps, type Scene } from '../timeline';

export class FrameError extends Error {
  constructor(
    reason: string,
    readonly indices: number[],
  ) {
    super(reason + '，帧号 ' + indices.join('、'));
  }
}

export function checkTiming(pts: number[], timeBase: string, frames: number) {
  const [num, den] = timeBase.split('/').map(Number);
  // H.264 B-frames arrive in decode order. Check display order instead.
  pts.sort((a, b) => a - b);
  if (pts.length !== frames) throw Error('视频时间戳数量不符');
  for (let i = 0; i < frames; i++) {
    if (pts[i] * num * fps !== i * den) throw Error('视频时间戳异常，帧号 ' + i);
  }
}

export const width = 144,
  height = 256;
export const maxRepairs = 8;
const pixels = width * height;
type Timing = Pick<Scene, 'start' | 'countdown' | 'reveal' | 'end'>;

export function checkImages(data: Buffer, frames: number, scenes: Timing[]) {
  if (data.length !== frames * pixels) throw Error('解码帧数不符');
  // The top 360 design pixels contain only the fixed brand, issue and title.
  // A majority of these samples stays valid even if every repairable
  // frame falls on a reference point (including the first and last).
  const header = Buffer.alloc(width * 48);
  const count = Math.min(frames, 2 * maxRepairs + 1);
  const offsets = Array.from(
    { length: count },
    (_, i) => Math.round((i * (frames - 1)) / Math.max(1, count - 1)) * pixels,
  );
  const samples = new Uint8Array(count);
  for (let i = 0; i < header.length; i++) {
    for (let j = 0; j < count; j++) samples[j] = data[offsets[j] + i];
    header[i] = samples.sort()[Math.floor(count / 2)];
  }
  const damaged: number[] = [];
  for (let n = 0; n < frames; n++) {
    const offset = n * pixels;
    let changed = 0;
    for (let i = 0; i < header.length; i++) {
      if (Math.abs(data[offset + i] - header[i]) > 18) changed++;
    }
    if (changed > header.length * 0.02) damaged.push(n);
  }
  // A corrupt frame also produces a large delta on the next, healthy frame.
  // Fix the identifiable captures first, then run all checks again.
  if (damaged.length) throw new FrameError('固定页眉异常', damaged);
  for (let n = 1; n < frames; n++) {
    const offset = n * pixels;
    const scene = scenes.find((s) => n > s.start && n < s.end);
    if (!scene) continue;
    const age = n - scene.start;
    const flying = (age >= 6 && age <= 15) || (n >= scene.reveal + 4 && n <= scene.reveal + 12);
    const steady =
      (n > scene.countdown && n < scene.reveal && (n - scene.countdown) % fps !== 0) || n > scene.reveal + 22;
    if (!flying && !steady) continue;
    let motion = 0;
    for (let i = offset + header.length; i < offset + pixels; i++) {
      if (Math.abs(data[i] - data[i - pixels]) > 18) motion++;
    }
    if (flying && motion < 3) throw new FrameError('飞字动画停帧', [n]);
    if (steady && motion > pixels * 0.005) throw new FrameError('静止画面突变', [n]);
  }
}
