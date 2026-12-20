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

export type Question = ReturnType<typeof import('./poem').projectQuestion>;
export type Scene = Question & {
  start: number;
  voice: number;
  countdown: number;
  reveal: number;
  answerVoice: number;
  end: number;
};
export type Line =
  | { kind: 'opening' | 'closing'; text: string }
  | { kind: 'word' | 'answer'; question: number; text: string };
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

export const spoken = (q: Question) => q.line + '。';
export const spokenAnswer = (q: Question) => q.answer + '。';
export const flight = 21;
export const revealFrames = 22;
/** Must stay in sync with the reveal chime length in sound.ts. */
export const chimeSec = 0.42;
export const chimeFrames = Math.ceil(chimeSec * fps);
/** Answer speech starts only after the chime finishes, plus a 2-frame gap. */
export const answerLeadFrames = chimeFrames + 2;
export const countdownFrames = (reverse: boolean) => (reverse ? 3 : 2) * fps;
export function answerMotion(q: Question, index: number, elapsed: number) {
  if (elapsed < 0) return null;
  const n = [...q.answer].length;
  const mode = (q.seed >>> 3) % 3;
  const offset = index - (n - 1) / 2;
  const delay = (mode === 1 ? Math.abs(offset) * 2 : index) * 1.6;
  const u = Math.max(0, Math.min(1, (elapsed - delay + 1) / 12));
  const rest = (1 - u) ** 3;
  return {
    opacity: u * u * (3 - 2 * u),
    dx: (mode === 1 ? -offset * 45 : mode === 0 ? -35 : 0) * rest,
    dy: (mode === 2 ? -68 : 52) * rest,
    angle: (mode === 2 ? offset * 6 : -6) * rest,
    scale: 1 - rest * 0.32 + Math.sin(Math.PI * u) * 0.07,
  };
}
export function defaultLines(questions: Question[]): Line[] {
  return questions.flatMap((q, i) => [
    { kind: 'word' as const, question: i + 1, text: spoken(q) },
    { kind: 'answer' as const, question: i + 1, text: spokenAnswer(q) },
  ]);
}
export function timeline(
  questions: Question[],
  voiceFrames: number[],
  _speed = 1,
  lines: Line[] = defaultLines(questions),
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

  // Opening plays on its own beat with the topic seal before question one starts.
  const openingEnd = lines[0]?.kind === 'opening' ? place(4) + 12 : 0;
  let next = openingEnd;
  const scenes: Scene[] = questions.map((q, i) => {
    const prompt = lines[cues.length];
    if (prompt?.kind !== 'word' || prompt.question !== i + 1 || prompt.text !== spoken(q))
      throw Error('朗读只允许按题序读已知句');
    const start = next;
    const voice = start + flight;
    const countdown = place(voice);
    const reveal = countdown + countdownFrames(q.reverse);
    // Glyphs begin at reveal; speech waits out the chime so the first syllables stay clear.
    const answerVoice = reveal + answerLeadFrames;
    const answer = lines[cues.length];
    if (answer?.kind !== 'answer' || answer.question !== i + 1 || answer.text !== spokenAnswer(q))
      throw Error('揭晓时需要按题序朗读答案');
    const spokenEnd = place(answerVoice);
    next = Math.max(spokenEnd, reveal + revealFrames) + ([...q.answer].length === 5 ? 18 : 24);
    return { ...q, start, voice, countdown, reveal, answerVoice, end: next };
  });
  let frames = next + 90;
  if (lines[cues.length]?.kind === 'closing') frames = Math.max(frames, place(next + 3) + 8);
  if (cues.length !== lines.length) throw Error('存在未排入时间轴的台词');
  for (const [i, s] of scenes.entries()) {
    const spoken = cues.find((c) => c.kind === 'answer' && c.question === i + 1);
    if (!spoken || spoken.start < s.reveal + chimeFrames || spoken.start !== s.answerVoice)
      throw Error('答案朗读与揭晓提示音重叠');
  }
  return { scenes, cues, frames };
}
