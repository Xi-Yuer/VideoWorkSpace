import type { Character, Layout } from './character';

export const fps = 30;
export type Theme = {
  name: string;
  title: string;
  accent: string;
  text: string;
  paper: string;
  rule: string;
  ink: string;
  red: string;
  timer: string;
  wash: string;
  font: string;
  size: number;
  gap: number;
  gridTop: number;
  strokeSpeed: number;
  tickGain: number;
  brushGain: number;
};

export type Question = Character;
/** Strokes of one component, taken from the answer glyph. Bounds are [minX, minY, maxX, maxY] in source coordinates, with y pointing up. */
export type StrokeGroup = {
  strokes: string[];
  bounds: [number, number, number, number];
  /** The same part written on its own, shown before the parts move together. */
  standalone?: { strokes: string[]; bounds: [number, number, number, number] };
};
export type GlyphParts = { groups: StrokeGroup[] };
/** Ranges are half-open; answerShown is the first frame with the finished glyph and its details. */
export type Scene = Character & {
  start: number;
  countdown: number;
  reveal: number;
  answerShown: number;
  answerVoice: number;
  end: number;
  /** Present when the answer's strokes can be grouped into this question's parts. */
  glyph?: GlyphParts | null;
};
export type Line =
  | { kind: 'opening'; text: string }
  | { kind: 'closing'; text: string }
  | { kind: 'answer'; question: number; text: string };
export type Cue = Line & { start: number; end: number };
export type Movie = {
  cues: Cue[];
  theme: Theme;
  issue: string;
  bg: string;
  sound: string;
  scenes: Scene[];
  frames: number;
};

export const openingFrames = 2 * fps;
export const closingFrames = 3 * fps;
export const countdownFrames = 3 * fps;
const countdownExitFrames = 9;
export const mergeFrames = 20;
export const revealMixStartFrames = mergeFrames - 5;
export const revealFrames = mergeFrames + 10;
export const chimeSec = 0.42;
export const chimeFrames = Math.ceil(chimeSec * fps);
export const answerLeadFrames = Math.max(revealFrames, chimeFrames) + 2;
const answerHoldFrames = 24;
const narrationPad = 12;

const clamp = (n: number) => Math.min(1, Math.max(0, n));
const smooth = (n: number) => n * n * (3 - 2 * n);
const lerp = (a: number, b: number, amount: number) => a + (b - a) * amount;

export function countdownValue(scene: Scene, frame: number) {
  return frame >= scene.countdown && frame < scene.reveal ? Math.ceil((scene.reveal - frame) / fps) : null;
}

export function countdownExitProgress(scene: Scene, frame: number) {
  return smooth(clamp((frame - scene.reveal) / countdownExitFrames));
}

export function revealProgress(scene: Scene, frame: number) {
  const progress = clamp((frame - scene.reveal) / mergeFrames);
  const handoff = scene.reveal + revealMixStartFrames;
  return {
    // Keep both ends soft, with most travel before the final settling frames.
    move: smooth(progress + .48 * progress * (1 - progress)),
    mix: smooth(clamp((frame - handoff) / (scene.answerShown - handoff))),
    complete: frame >= scene.answerShown,
  };
}

// [center x, center y, shorter side] of each slot in the finished glyph, in reading order.
type Slot = readonly [number, number, number];
const slots: Record<Layout, readonly Slot[]> = {
  lr: [[-.24, 0, .48], [.24, 0, .48]],
  tb: [[0, -.24, .48], [0, .24, .48]],
  lr3: [[-.33, 0, .32], [0, 0, .32], [.33, 0, .32]],
  tb3: [[0, -.33, .32], [0, 0, .32], [0, .33, .32]],
  'top-two': [[-.24, -.24, .46], [.24, -.24, .46], [0, .24, .48]],
  'bottom-two': [[0, -.24, .48], [-.24, .24, .46], [.24, .24, .46]],
};

export const glyphSize = (size: number) => size * 1.24;
export const clueSize = (size: number) => size * .47;

export function partPose(layout: Layout, index: number, move: number, theme: Pick<Theme, 'size' | 'gap'>) {
  const target = slots[layout];
  const [x, y, side] = target[index];
  const glyph = glyphSize(theme.size);
  const clue = clueSize(theme.size);
  // Before the answer appears, leave more space between the separated parts and their grids.
  const startX = (index - (target.length - 1) / 2) * (clue + theme.gap * 2.8);
  const horizontal = layout === 'lr' || layout === 'lr3';
  return {
    // On stacked layouts, open vertical space before drawing the pieces toward the same column.
    x: lerp(startX, x * glyph, horizontal ? move : move * move),
    y: y * glyph * (1 - (1 - move) ** 2),
    fontSize: lerp(clue, glyph * side * .94, move),
  };
}

export function openingEnd(cue?: Cue) {
  return Math.max(openingFrames, cue ? cue.end + narrationPad : 0);
}

export const spokenAnswer = (q: Question) => `${q.answer}。${q.meaning}`;

export function defaultLines(questions: Question[]): Line[] {
  return questions.map((q, i) => ({ kind: 'answer', question: i + 1, text: spokenAnswer(q) }));
}

export function timeline(
  questions: Question[],
  voiceFrames: number[],
  _speed = 1,
  lines = defaultLines(questions),
) {
  if (voiceFrames.length !== lines.length || voiceFrames.some((n) => !Number.isSafeInteger(n) || n <= 0))
    throw Error('每句台词需要一段有效录音');

  const cues: Cue[] = [];
  function place(start: number) {
    const line = lines[cues.length];
    const end = start + voiceFrames[cues.length];
    const cue: Cue = { ...line, start, end };
    cues.push(cue);
    return cue;
  }

  let next = openingEnd(lines[0]?.kind === 'opening' ? place(4) : undefined);
  const scenes: Scene[] = questions.map((q, i) => {
    const line = lines[cues.length];
    if (line?.kind !== 'answer' || line.question !== i + 1 || line.text !== spokenAnswer(q))
      throw Error('揭晓口播须按题序读完整字与释义');
    const start = next;
    const countdown = start;
    const reveal = countdown + countdownFrames;
    const answerShown = reveal + revealFrames;
    const answerVoice = reveal + answerLeadFrames;
    const cue = place(answerVoice);
    next = Math.max(cue.end, answerShown) + answerHoldFrames;
    return { ...q, start, countdown, reveal, answerShown, answerVoice, end: next };
  });

  let frames = next + closingFrames;
  if (lines[cues.length]?.kind === 'closing') frames = Math.max(frames, place(next + 4).end + narrationPad);
  if (cues.length !== lines.length) throw Error('存在未排入时间轴的台词');
  return { scenes, cues, frames };
}
