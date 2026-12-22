type Point = [number, number];

const samples = 96;

function tokens(path: string) {
  return path.match(/[A-Za-z]|-?\d*\.?\d+(?:e[-+]?\d+)?/gi) ?? [];
}

function quadratic(p0: Point, p1: Point, p2: Point, t: number): Point {
  const u = 1 - t;
  return [
    u * u * p0[0] + 2 * u * t * p1[0] + t * t * p2[0],
    u * u * p0[1] + 2 * u * t * p1[1] + t * t * p2[1],
  ];
}

function cubic(p0: Point, p1: Point, p2: Point, p3: Point, t: number): Point {
  const u = 1 - t;
  return [
    u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0],
    u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1],
  ];
}

/** Flatten one closed stroke outline into a polyline. */
export function outline(path: string): Point[] | null {
  const list = tokens(path);
  const points: Point[] = [];
  let index = 0;
  let command = '';
  let current: Point = [0, 0];
  let start: Point = [0, 0];
  const number = () => Number(list[index++]);
  const point = (): Point => [number(), number()];
  while (index < list.length) {
    if (/^[A-Za-z]$/.test(list[index])) command = list[index++];
    if (command === 'M') {
      current = point();
      start = current;
      points.push(current);
      command = 'L';
    } else if (command === 'L') {
      current = point();
      points.push(current);
    } else if (command === 'Q') {
      const control = point();
      const end = point();
      for (let step = 1; step <= 8; step++) points.push(quadratic(current, control, end, step / 8));
      current = end;
    } else if (command === 'C') {
      const first = point();
      const second = point();
      const end = point();
      for (let step = 1; step <= 10; step++) points.push(cubic(current, first, second, end, step / 10));
      current = end;
    } else if (command === 'Z') {
      current = start;
      command = '';
    } else {
      return null;
    }
  }
  if (points.length > 1) {
    const first = points[0];
    const last = points[points.length - 1];
    if (Math.hypot(first[0] - last[0], first[1] - last[1]) < 0.01) points.pop();
  }
  return points.length >= 3 && points.every(([x, y]) => Number.isFinite(x) && Number.isFinite(y)) ? points : null;
}

function resample(points: Point[], count: number): Point[] {
  const lengths = [0];
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    lengths.push(lengths[i] + Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  const total = lengths[lengths.length - 1];
  const result: Point[] = [];
  let segment = 0;
  for (let i = 0; i < count; i++) {
    const distance = (total * i) / count;
    while (segment < points.length - 1 && lengths[segment + 1] < distance) segment++;
    const a = points[segment];
    const b = points[(segment + 1) % points.length];
    const span = lengths[segment + 1] - lengths[segment];
    const t = span > 0 ? (distance - lengths[segment]) / span : 0;
    result.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
  }
  return result;
}

function normalize(points: Point[]): Point[] {
  const xs = points.map(([x]) => x);
  const ys = points.map(([, y]) => y);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  const width = Math.max(1, Math.max(...xs) - minX);
  const height = Math.max(1, Math.max(...ys) - minY);
  const scale = Math.max(width, height);
  const offsetX = (scale - width) / 2;
  const offsetY = (scale - height) / 2;
  return points.map(([x, y]) => [(x - minX + offsetX) / scale, (y - minY + offsetY) / scale]);
}

function area(points: Point[]) {
  let sum = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    sum += a[0] * b[1] - b[0] * a[1];
  }
  return sum;
}

/** Pair points on the standalone outline with points on the outline used inside the answer. */
export function alignOutline(sourcePath: string, targetPath: string): { source: Point[]; target: Point[] } | null {
  const sourceOutline = outline(sourcePath);
  const targetOutline = outline(targetPath);
  if (!sourceOutline || !targetOutline) return null;
  let source = resample(sourceOutline, samples);
  const target = resample(targetOutline, samples);
  if (Math.sign(area(source)) !== Math.sign(area(target))) source = [source[0], ...source.slice(1).reverse()];
  const sourceShape = normalize(source);
  const targetShape = normalize(target);
  let bestShift = 0;
  let bestCost = Infinity;
  for (let shift = 0; shift < samples; shift++) {
    let cost = 0;
    for (let i = 0; i < samples; i++) {
      const a = sourceShape[(i + shift) % samples];
      const b = targetShape[i];
      cost += (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2;
      if (cost >= bestCost) break;
    }
    if (cost < bestCost) {
      bestCost = cost;
      bestShift = shift;
    }
  }
  return {
    source: target.map((_, i) => source[(i + bestShift) % samples]),
    target,
  };
}

export function polygon(points: Point[]) {
  return points.map(([x, y], i) => `${i ? 'L' : 'M'} ${x.toFixed(2)} ${y.toFixed(2)}`).join(' ') + ' Z';
}
