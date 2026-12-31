import { script, type Episode } from './model';
export const fps = 30,
  chimeFrames = 12;
export type Theme = { tickGain: number };
export type Line = string;
export function timeline(e: Episode, durations: number[], lines = script(e)) {
  let t = 0;
  function say(i: number) {
    const start = t;
    t += durations[i];
    return { start, end: t, text: lines[i] };
  }
  const cues = [say(0)];
  t += 9;
  const scenes = e.items.map((q, i) => {
    const start = i === 0 ? 0 : t,
      countdown = t,
      reveal = t + q.seconds * fps,
      answer = reveal + 30;
    t = answer + 5;
    cues.push(say(i + 1));
    t += 24;
    return { start, countdown, reveal, answer, end: t };
  });
  const outro = t;
  cues.push(say(lines.length - 1));
  return { cues, scenes, outro, frames: Math.max(t + 16, outro + 90) };
}
export type Movie = ReturnType<typeof timeline> & { episode: Episode; audio?: string };
export function silent(e: Episode): Movie {
  return {
    episode: e,
    ...timeline(
      e,
      script(e).map((s) => Math.max(30, [...s].length * 6)),
    ),
  };
}
export const coverFrame = (m: Movie) => m.scenes[m.episode.cover].countdown + 3;
