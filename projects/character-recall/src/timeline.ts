import type { Entry, Citation } from './lexicon';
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
export type Glyph = { strokes: string[]; medians: [number, number][][] };
export type Question = {
  entry?: Entry;
  citation?: Citation;
  meaning?: string;
  target: string;
  targetIndex: number;
  word: string;
  pinyin: string[];
  glyphs: Glyph[];
};
export type Scene = {
  entry?: Entry;
  citation?: Citation;
  meaning?: string;
  target: string;
  targetIndex: number;
  word: string;
  pinyin: string[];
  letters: Glyph[];
  hint: number;
  start: number;
  voice: number;
  countdown: number;
  reveal: number;
  hold: number;
  end: number;
};
export type Line =
  | { kind: 'opening' | 'closing'; text: string }
  | { kind: 'word'; question: number; text: string };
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

export const answer = (q: Pick<Question, 'target' | 'word'>) => q.target + '，' + q.word + '。';

// Keep the full pronunciation and a 0.4-second pause for longer clips.
export function answerEnd(voice: number, spokenEnd: number) {
  return Math.max(voice + 75, spokenEnd + 12);
}

export function timeline(
  questions: Question[],
  voiceFrames: number[],
  _speed = 1,
  lines: Line[] = questions.map((q, i) => ({ kind: 'word', question: i + 1, text: answer(q) })),
) {
  if (voiceFrames.length !== lines.length || voiceFrames.some((n) => !Number.isSafeInteger(n) || n <= 0))
    throw Error('每句台词需要一段有效录音');
  const cues: Cue[] = [];
  function place(start: number) {
    const line = lines[cues.length];
    const end = start + voiceFrames[cues.length];
    cues.push({ ...line, start, end });
    return end;
  }
  let next = 0;
  if (lines[0]?.kind === 'opening') next = place(4) + 8;
  const scenes: Scene[] = questions.map(({ glyphs, ...q }, i) => {
    const line = lines[cues.length];
    if (line?.kind !== 'word' || line.question !== i + 1 || line.text !== answer(q))
      throw Error('台词与题序不一致');
    const start = next;
    const countdown = start;
    const reveal = countdown + 90;
    const hint = reveal + 9;
    const voice = hint + 45;
    const spokenEnd = place(voice);
    next = answerEnd(voice, spokenEnd);
    return { ...q, letters: glyphs, start, countdown, reveal, hint, voice, hold: voice, end: next };
  });
  let frames = next + 90;
  if (lines[cues.length]?.kind === 'closing') frames = Math.max(frames, place(next + 3) + 8);
  if (cues.length !== lines.length) throw Error('存在未排入时间轴的台词');
  return { scenes, cues, frames };
}
