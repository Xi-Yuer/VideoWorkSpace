import { fps, type Timing } from '../timeline';
import { geometry } from '../components/geometry';

export class FrameError extends Error {
  constructor(reason: string, readonly indices: number[]) {
    super(reason + '，帧号 ' + indices.join('、'));
  }
}

export function checkTiming(pts: number[], timeBase: string, frames: number) {
  const [num, den] = timeBase.split('/').map(Number);
  if (!Number.isSafeInteger(num) || !Number.isSafeInteger(den) || num <= 0 || den <= 0)
    throw Error('视频时间基不合法');
  // H.264 B-frames arrive in decode order. Check display order instead.
  pts.sort((a, b) => a - b);
  if (pts.length !== frames) throw Error('视频时间戳数量不符');
  for (let i = 0; i < frames; i++) {
    if (pts[i] * num * fps !== i * den) throw Error('视频时间戳异常，帧号 ' + i);
  }
}

export const width = 144, height = 256;
export const maxRepairs = 8;
const pixels = width * height;
type Scene = Pick<Timing, 'start' | 'imageReady' | 'countdown' | 'reveal' | 'revealDone' | 'end' | 'letters'> &
  Partial<Pick<Timing, 'meaning' | 'transition'>>;

/** The offsets are described in 1080px design space, independent of export profile. */
function region(x1: number, y1: number, x2: number, y2: number) {
  const points: number[] = [];
  for (let y = Math.ceil(y1 * height / 1920); y < Math.floor(y2 * height / 1920); y++)
    for (let x = Math.ceil(x1 * width / 1080); x < Math.floor(x2 * width / 1080); x++)
      points.push(y * width + x);
  return points;
}

const header = region(24, 42, 1020, geometry.progress.top - 20);
const { left: ix, top: iy, width: iw, height: ih } = geometry.illustration;
const illustration = region(ix + 14, iy + 14, ix + iw - 14, iy + ih - 14);
const { left: ax, top: ay, width: aw, height: ah } = geometry.slots;
const answer = region(ax, ay, ax + aw, ay + ah);

function snapshot(data: Buffer, points: number[], first: number, end: number) {
  const count = Math.min(end - first, 2 * maxRepairs + 1);
  const samples = new Uint8Array(count);
  const offsets = Array.from({ length: count }, (_, i) =>
    (first + Math.round(i * (end - first - 1) / Math.max(1, count - 1))) * pixels,
  );
  return Uint8Array.from(points, (p) => {
    for (let i = 0; i < count; i++) samples[i] = data[offsets[i] + p];
    return samples.sort()[Math.floor(count / 2)];
  });
}

function distance(a: Uint8Array, b: Uint8Array) {
  let changed = 0;
  for (let i = 0; i < a.length; i++) if (Math.abs(a[i] - b[i]) > 18) changed++;
  return changed;
}

export function checkImages(data: Buffer, frames: number, scenes: Scene[], pictures?: string[]) {
  if (!frames || data.length !== frames * pixels) throw Error('解码帧数不符');
  const regionAt = (frame: number, points: number[]) =>
    Uint8Array.from(points, (point) => data[frame * pixels + point]);
  const changes = (frame: number, points: number[], ref: Uint8Array) => {
    let changed = 0;
    for (let i = 0; i < points.length; i++)
      if (Math.abs(data[frame * pixels + points[i]] - ref[i]) > 18) changed++;
    return changed;
  };
  const between = (a: number, b: number, limit: number) => {
    let changed = 0;
    for (let p = 0; p < pixels; p++)
      if (Math.abs(data[a * pixels + p] - data[b * pixels + p]) > 18 && ++changed > limit) break;
    return changed;
  };
  const faults = new Map<number, string>();
  const report = () => {
    if (faults.size)
      throw new FrameError([...new Set(faults.values())].join('；'), [...faults.keys()].sort((a, b) => a - b));
  };
  const title = snapshot(data, header, 0, frames);
  for (let n = 0; n < frames; n++) {
    let bright = 0;
    for (let i = n * pixels; i < (n + 1) * pixels; i++)
      if (data[i] > 28 && ++bright > pixels / 100) break;
    if (bright <= pixels / 100) faults.set(n, '黑帧');
    else if (changes(n, header, title) > header.length * 0.02) faults.set(n, '固定页眉异常');
  }

  const refs = scenes.map((s) => snapshot(data, illustration, s.imageReady, s.reveal));
  for (const [i, s] of scenes.entries()) {
    // Image entrance/exit are intentional. The countdown and answer are
    // outside this crop; compression noise is not treated as movement.
    const ref = refs[i];
    const previous = i > 0 && (!pictures || Boolean(pictures[i] && pictures[i - 1] && pictures[i] !== pictures[i - 1]))
      ? refs[i - 1] : undefined;
    if (previous && distance(ref, previous) <= illustration.length * 0.012 && faults.size === 0)
      throw Error(`第 ${i + 1} 题稳定题图仍与上一题相同，无法确认换图`);
    const stop = s.transition ?? s.end;
    for (let n = s.imageReady; n < stop; n++) {
      if (faults.has(n)) continue;
      if (changes(n, illustration, ref) > illustration.length * 0.024)
        faults.set(n, previous && changes(n, illustration, previous) <= illustration.length * 0.012
          ? '题图残留上一题' : '静止题图跳变');
    }
    // For a one-frame glitch outside the static regions, compare both
    // neighbours. An intentional transition usually does not snap back.
    for (let n = s.start + 1; n + 1 < s.end; n++) {
      if (faults.has(n) || faults.has(n - 1) || faults.has(n + 1)) continue;
      if (n >= s.countdown - 1 && n <= s.reveal + 1) continue;
      if (between(n - 1, n, pixels * 0.08) > pixels * 0.08 &&
          between(n, n + 1, pixels * 0.08) > pixels * 0.08 &&
          between(n - 1, n + 1, pixels * 0.009) < pixels * 0.009)
        faults.set(n, '画面单帧跳变');
    }
  }
  report();

  for (const [i, s] of scenes.entries()) {
    const title = snapshot(data, answer, s.countdown, s.reveal);
    for (let n = s.countdown; n < s.reveal; n++)
      if (changes(n, answer, title) > answer.length * 0.018) faults.set(n, '揭晓前答案区跳变');
    const final = snapshot(data, answer, s.revealDone, Math.max(s.revealDone + 1, s.meaning ?? s.transition ?? s.end));
    if (distance(title, final) <= answer.length * 0.018)
      throw Error(`第 ${i + 1} 题揭晓前后答案区没有可辨变化`);
    // 逐字入场检查使用短窗口：启动帧可能透明或只露出几像素。
    const letters = [...new Set(s.letters)].sort((a, b) => a - b);
    for (const [index, at] of letters.entries()) {
      const ref = regionAt(at - 1, answer);
      const end = letters[index + 1] ?? s.revealDone;
      let motion = 0;
      for (let n = at; n < end; n++) motion = Math.max(motion, changes(n, answer, ref));
      if (motion < 5) throw Error(`第 ${i + 1} 题揭晓动画可能停帧，帧号 ${at}–${end - 1}`);
    }
    for (let n = s.revealDone + 1; n < (s.meaning ?? s.transition ?? s.end); n++)
      if (changes(n, answer, final) > answer.length * 0.025) faults.set(n, '揭晓后答案区跳变');
  }
  report();
}
