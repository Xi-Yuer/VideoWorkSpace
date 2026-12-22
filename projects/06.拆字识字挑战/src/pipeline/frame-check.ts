import { countdownFrames, fps, mergeFrames, revealFrames, revealMixStartFrames, type Scene } from '../timeline';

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
  if (!Number.isSafeInteger(num) || !Number.isSafeInteger(den) || num < 1 || den < 1)
    throw Error('视频时间基不合法');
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
type Timing = Pick<Scene, 'start' | 'countdown' | 'reveal' | 'answerShown' | 'end'>;

export function coverFrame(scenes: readonly Timing[]) {
  const first = scenes[0];
  if (!first || ![first.start, first.countdown, first.reveal, first.answerShown, first.end].every(Number.isSafeInteger) ||
      first.start < 0 || first.countdown < first.start || first.reveal - first.countdown !== countdownFrames ||
      first.answerShown !== first.reveal + revealFrames || first.end <= first.answerShown)
    throw Error('找不到首题未揭晓的封面帧');
  return first.countdown + Math.floor(fps / 2);
}

export function checkImages(data: Buffer, frames: number, scenes: readonly Timing[]) {
  if (!Number.isSafeInteger(frames) || frames < 1 || data.length !== frames * pixels)
    throw Error('解码帧数不符');
  let end = 0;
  for (const scene of scenes) {
    if (![scene.start, scene.countdown, scene.reveal, scene.answerShown, scene.end].every(Number.isSafeInteger) ||
        scene.start < end || scene.start > scene.countdown || scene.reveal !== scene.countdown + countdownFrames ||
        scene.answerShown !== scene.reveal + revealFrames || scene.end <= scene.answerShown || scene.end > frames)
      throw Error('质检时间轴不合法');
    end = scene.end;
  }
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
  if (damaged.length) throw new FrameError('固定页眉异常', damaged);

  const difference = (a: number, b: number, top: number, bottom: number) => {
    let changed = 0;
    for (let i = top * width; i < bottom * width; i++) {
      if (Math.abs(data[a * pixels + i] - data[b * pixels + i]) > 18) changed++;
    }
    return changed;
  };
  const steady = (start: number, end: number) => {
    if (end - start < 3) return;
    const candidates = [start + 1, Math.floor((start + end) / 2), end - 2];
    const reference = candidates.find((candidate) =>
      candidates.filter((other) => difference(candidate, other, 48, height) <= pixels * 0.005).length >= 2,
    );
    if (reference === undefined) throw Error(`静止画面不稳定，起始帧 ${start}`);
    for (let n = start; n < end; n++) {
      if (difference(reference, n, 48, height) > pixels * 0.005) damaged.push(n);
    }
  };
  const moving = (start: number, end: number, minimum: number, label: string) => {
    let changed = 0;
    // Both themes center the part/glyph stage around y=860 on the 1920px design canvas.
    for (let n = start + 1; n <= end; n++) {
      if (difference(n - 1, n, 75, 151) >= 3) changed++;
    }
    if (changed < minimum) throw Error(`${label}动画运动不足，起始帧 ${start}`);
  };

  if (scenes.length) steady(0, scenes[0].start);
  for (const scene of scenes) {
    let previous: number | undefined;
    for (let n = scene.countdown; n < scene.reveal; n += fps) {
      steady(n, n + fps);
      if (previous !== undefined && difference(previous, n, 153, 177) < 3)
        throw Error(`倒数画面未更新，帧号 ${n}`);
      previous = n;
    }
    steady(scene.answerShown, scene.end);
  }
  if (scenes.length) steady(end, frames);
  if (damaged.length) throw new FrameError('静止画面突变', damaged);
  for (const scene of scenes) {
    // Stroke groups finish changing into the complete glyph when the parts have joined.
    // The frames from there until the answer details appear hold that finished glyph.
    const handoff = scene.reveal + revealMixStartFrames;
    const joined = scene.reveal + mergeFrames;
    moving(scene.reveal, handoff, 4, '部件合拢');
    moving(handoff, joined, 2, '整字过渡');
    if (difference(scene.reveal, scene.answerShown, 75, 151) < 3)
      throw Error(`整字过渡动画运动不足，起始帧 ${joined}`);
  }
}
