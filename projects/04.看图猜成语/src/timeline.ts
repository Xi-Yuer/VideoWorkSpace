import type { Episode } from './pipeline/content';

export const fps = 30;
export const entryFrames = 18;
export const revealFrames = 24;
export const letterFlight = 12;
export const transitionFrames = 12;
export const chimeFrames = 13;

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

/** question is one-based; frame windows use [start, end). */
export type Line = {
  kind: 'opening' | 'closing' | 'hint' | 'idiom' | 'meaning';
  question?: number;
  text: string;
};
export type Cue = Line & { start: number; end: number };
type Variant = 0 | 1 | 2 | 3;
export type Timing = {
  start: number;
  imageReady: number;
  countdown: number;
  reveal: number;
  revealDone: number;
  answerVoice: number;
  meaning: number;
  transition: number;
  end: number;
  /** Absolute frame of the first visible glyph, indexed by its slot, not its animation order. */
  letters: number[];
  entryVariant: Variant;
  revealVariant: Variant;
};
export type Movie = {
  frames: number;
  scenes: Timing[];
  cues: Cue[];
  theme: Theme;
  bg: string;
  audio: string;
  images: string[];
  episode: Episode;
};

export function coverFrame(movie: Pick<Movie, 'scenes'>) {
  const first = movie.scenes[0];
  return Math.min(first.countdown + 4, first.reveal - 1);
}

export function buildLines(episode: Episode): Line[] {
  const lines: Line[] = [];
  function add(kind: Line['kind'], raw: string | undefined, question?: number) {
    const text = raw?.trim();
    if (text) lines.push(question === undefined ? { kind, text } : { kind, question, text });
  }
  add('opening', episode.opening);
  for (const [i, item] of episode.items.entries()) {
    if (episode.useHints) add('hint', item.hint, i + 1);
    add('idiom', item.narration?.trim() || item.idiom, i + 1);
    if (episode.readMeaning) add('meaning', item.shortMeaning, i + 1);
  }
  add('closing', episode.closing);
  return lines;
}

const revealOrders = [
  [0, 1, 2, 3],
  [3, 2, 1, 0],
  [1, 2, 0, 3],
  [0, 3, 1, 2],
] as const;

function animationSeed(idiom: string, index: number) {
  let seed = 2166136261;
  for (const char of `${index + 1}:${idiom}`) seed = Math.imul(seed ^ char.codePointAt(0)!, 16777619);
  return seed ^ (seed >>> 16);
}

export function timeline(episode: Episode, clipFrames: number[], lines?: Line[]) {
  const expected = buildLines(episode);
  const script = lines ?? expected;
  if (clipFrames.length !== script.length || clipFrames.some((n) => !Number.isSafeInteger(n) || n <= 0))
    throw Error('每句台词需要一段有效录音');
  // An explicit clip manifest must still refer to the current episode's lines.
  if (script.length !== expected.length || script.some((line, i) => line.kind !== expected[i].kind ||
    line.question !== expected[i].question || line.text !== expected[i].text))
    throw Error('台词与题单、题序或朗读配置不一致');

  const countdownLength = Math.round((episode.countdownSeconds ?? 3) * fps);
  if (!Number.isSafeInteger(countdownLength) || countdownLength < 1) throw Error('倒数时长无效');
  const cues: Cue[] = [];
  function place(start: number, kind: Line['kind'], question?: number) {
    const i = cues.length;
    const line = script[i];
    if (line?.kind !== kind || line.question !== question) return start;
    const end = start + clipFrames[i];
    cues.push({ ...line, start, end });
    return end;
  }

  let next = script[0]?.kind === 'opening' ? Math.max(42, place(4, 'opening') + 10) : 0;
  const scenes = episode.items.map((item, i): Timing => {
    const start = next;
    const imageReady = start + entryFrames;
    const countdown = place(imageReady + 1, 'hint', i + 1);
    const reveal = countdown + countdownLength;
    const revealDone = reveal + revealFrames;
    const answerVoice = revealDone; // chime is limited to the first chimeFrames of the flight
    const spokenEnd = place(answerVoice, 'idiom', i + 1);
    const meaning = spokenEnd + 4;
    const meaningEnd = place(meaning, 'meaning', i + 1);
    const readFrames = Math.min(150, Math.max(90, 30 + [...item.shortMeaning].length * 3));
    const transition = Math.max(meaning + readFrames, meaningEnd + 16);
    const end = transition + transitionFrames;
    next = end;

    const seed = animationSeed(item.idiom, i);
    const entryVariant = (seed & 3) as Variant;
    const revealVariant = ((seed >>> 8) & 3) as Variant;
    const letters = Array.from({ length: 4 }, (_, slot) => reveal + 4 * revealOrders[revealVariant].indexOf(slot as Variant));
    return { start, imageReady, countdown, reveal, revealDone, answerVoice, meaning, transition, end, letters, entryVariant, revealVariant };
  });
  const closingEnd = place(next + 8, 'closing');
  if (cues.length !== script.length) throw Error('存在未排入时间轴的台词');
  return { frames: Math.max(next + 150, closingEnd + 18), scenes, cues };
}

/** Preview only: estimate speech timing locally and keep the same frame and rendering contracts. */
export function silentMovie(episode: Episode, theme: Theme, bg = '', images: string[] = []): Movie {
  const lines = buildLines(episode);
  const clipFrames = lines.map((line) => Math.max(24, Math.round([...line.text].length * 5.5)));
  return { ...timeline(episode, clipFrames, lines), episode, theme, bg, images, audio: '' };
}
