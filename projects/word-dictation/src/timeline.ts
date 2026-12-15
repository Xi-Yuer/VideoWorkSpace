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
export type Letter = Glyph & { start: number; ends: number[]; end: number };
export type Question = {
  entry?: Entry;
  citation?: Citation;
  meaning?: string;
  word: string;
  pinyin: string[];
  glyphs: Glyph[];
};
export type Scene = {
  entry?: Entry;
  citation?: Citation;
  meaning?: string;
  word: string;
  pinyin: string[];
  letters: Letter[];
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

function schedule(glyph: Glyph, start: number, speed: number): Letter {
  const weights = glyph.medians.map((points) => {
    let len = 0;
    for (let i = 1; i < points.length; i++)
      len += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
    return Math.sqrt(len + 70);
  });
  const duration = Math.max(36, Math.min(75, Math.round((16 + weights.length * 3.9) / speed)));
  const total = weights.reduce((a, b) => a + b, 0);
  let cum = 0;
  const ends = weights.map(
    (w, i) => start + 2 * (i + 1) + Math.round(((duration - 2 * weights.length) * (cum += w)) / total),
  );
  return { ...glyph, start, ends, end: start + duration };
}

export function timeline(
  questions: Question[],
  voiceFrames: number[],
  speed = 1,
  lines: Line[] = questions.map((q, i) => ({ kind: 'word', question: i + 1, text: q.word + '。' })),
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
  const scenes: Scene[] = questions.map(({ word, pinyin, glyphs, meaning, entry, citation }, i) => {
    const line = lines[cues.length];
    if (line?.kind !== 'word' || line.question !== i + 1 || line.text !== word + '。')
      throw Error('台词与题序不一致');
    const start = next,
      voice = start + 9,
      countdown = place(voice),
      reveal = countdown + 90;
    const left = schedule(glyphs[0], reveal, speed);
    const right = schedule(glyphs[1], left.end, speed);
    const hold = right.end;
    // Short-video pace: glance the gloss ~1.5–2s, then hard-cut to the next word.
    const reading =
      entry && meaning
        ? Math.max(
            45,
            Math.min(
              60,
              Math.ceil(
                ([...meaning].length + entry.examples.join('').length + (citation?.quote.length ?? 0)) *
                  1.2,
              ),
            ),
          )
        : undefined;
    next = hold + (reading ?? (meaning ? Math.max(45, Math.min(60, [...meaning].length * 2)) : 24));
    return {
      word,
      meaning,
      entry,
      citation,
      pinyin,
      letters: [left, right],
      start,
      voice,
      countdown,
      reveal,
      hold,
      end: next,
    };
  });
  let frames = next + 48;
  if (lines[cues.length]?.kind === 'closing') frames = Math.max(frames, place(next + 3) + 8);
  if (cues.length !== lines.length) throw Error('存在未排入时间轴的台词');
  return { scenes, cues, frames };
}
