import { fps } from '../timeline';
import type { Episode } from '../model';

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
  if (!Number.isSafeInteger(num) || !Number.isSafeInteger(den) || num <= 0 || den <= 0)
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
export const maxRepairs = 24;
const pixels = width * height;
type Brand = Pick<Episode, 'logoX' | 'logoY' | 'logoWidth' | 'opacity'>;

function region(x1: number, y1: number, x2: number, y2: number) {
  const points: number[] = [];
  const left = Math.max(0, Math.ceil((x1 * width) / 1080));
  const top = Math.max(0, Math.ceil((y1 * height) / 1920));
  const right = Math.min(width, Math.floor((x2 * width) / 1080));
  const bottom = Math.min(height, Math.floor((y2 * height) / 1920));
  for (let y = top; y < bottom; y++) for (let x = left; x < right; x++) points.push(y * width + x);
  return points;
}

function changed(data: Buffer, a: number, b: number, points?: number[]) {
  let n = 0;
  if (points) {
    for (const p of points) if (Math.abs(data[a * pixels + p] - data[b * pixels + p]) > 18) n++;
    return n / Math.max(1, points.length);
  }
  for (let p = 0; p < pixels; p++) if (Math.abs(data[a * pixels + p] - data[b * pixels + p]) > 18) n++;
  return n / pixels;
}

function brightRatio(data: Buffer, frame: number, from = 0, to = pixels) {
  let n = 0;
  const start = frame * pixels;
  for (let p = from; p < to; p++) if (data[start + p] > 28) n++;
  return n / (to - from);
}

function darkRatio(data: Buffer, frame: number, from: number) {
  let n = 0;
  const start = frame * pixels;
  for (let p = from; p < pixels; p++) if (data[start + p] < 20) n++;
  return n / (pixels - from);
}

export function checkImages(data: Buffer, frames: number, brand?: Brand) {
  if (!frames || data.length !== frames * pixels) throw Error('解码帧数不符');
  const faults = new Map<number, string>();
  const logo =
    brand && brand.opacity > 0
      ? region(brand.logoX, brand.logoY, brand.logoX + brand.logoWidth, brand.logoY + brand.logoWidth * 1.2)
      : [];
  const mark = (n: number, why: string) => {
    if (!faults.has(n)) faults.set(n, why);
  };
  const snap = (n: number, points: number[] | undefined, jump: number, hold: number) =>
    changed(data, n, n - 1, points) > jump &&
    changed(data, n, n + 1, points) > jump &&
    changed(data, n - 1, n + 1, points) < hold;

  for (let n = 0; n < frames; n++) {
    if (brightRatio(data, n) < 0.25) mark(n, '黑帧');
    else if (darkRatio(data, n, Math.floor(pixels * 0.4)) > 0.75) mark(n, '画面残缺');
  }
  if (frames > 2) {
    if (changed(data, 0, 1) > 0.2 && changed(data, 0, 2) > 0.2 && changed(data, 1, 2) < 0.03)
      mark(0, '画面单帧跳变');
    if (logo.length && changed(data, 0, 1, logo) > 0.12 && changed(data, 0, 2, logo) > 0.12 && changed(data, 1, 2, logo) < 0.08)
      mark(0, '头像异常');
    const last = frames - 1;
    if (
      changed(data, last, last - 1) > 0.2 &&
      changed(data, last, last - 2) > 0.2 &&
      changed(data, last - 1, last - 2) < 0.03
    )
      mark(last, '画面单帧跳变');
    if (
      logo.length &&
      changed(data, last, last - 1, logo) > 0.12 &&
      changed(data, last, last - 2, logo) > 0.12 &&
      changed(data, last - 1, last - 2, logo) < 0.08
    )
      mark(last, '头像异常');
  }
  for (let n = 1; n + 1 < frames; n++) {
    if (logo.length && snap(n, logo, 0.12, 0.08)) mark(n, '头像异常');
    if (snap(n, undefined, 0.08, 0.03)) mark(n, '画面单帧跳变');
  }
  if (faults.size)
    throw new FrameError([...new Set(faults.values())].join('；'), [...faults.keys()].sort((a, b) => a - b));
}
