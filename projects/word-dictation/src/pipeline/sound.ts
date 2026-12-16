import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { fps, timeline, type Line, type Theme, type Question } from '../timeline';
export const rate = 48000;
/** 单句口播上限；开场/收尾加长后需高于 8 秒 */
export const maxClipSec = 16;
const samples = rate / fps;
export function pcm(input: Buffer) {
  const decoded = execFileSync(
    'ffmpeg',
    [
      '-loglevel',
      'error',
      '-xerror',
      '-i',
      'pipe:0',
      '-ac',
      '1',
      '-ar',
      String(rate),
      '-f',
      's16le',
      'pipe:1',
    ],
    { input, maxBuffer: 8e6 },
  );
  const data = new Int16Array(decoded.buffer, decoded.byteOffset, decoded.length / 2);
  let peak = 0;
  for (const x of data) peak = Math.max(peak, Math.abs(x));
  if (peak < 100 || data.length < rate * 0.15 || data.length > rate * maxClipSec)
    throw Error('语音无声或时长异常');
  let a = 0,
    b = data.length;
  while (a < b && Math.abs(data[a]) < peak * 0.004) a++;
  while (b > a && Math.abs(data[b - 1]) < peak * 0.004) b--;
  return data.slice(Math.max(a - 1200, 0), b + 1800).map((x) => Math.round((x * 24500) / peak));
}
export function mix(questions: Question[], clips: Int16Array[], theme: Theme, file: string, lines: Line[]) {
  const times = timeline(
    questions,
    clips.map((clip) => Math.ceil(clip.length / samples)),
    theme.strokeSpeed,
    lines,
  );
  const track = new Int16Array(times.frames * samples);
  let seed = 239;
  const noise = () => (seed = Math.imul(seed, 16807) >>> 0) / 2147483648 - 1;
  for (const [i, cue] of times.cues.entries()) track.set(clips[i], cue.start * samples);
  for (const s of times.scenes) {
    for (let tick = 0; tick < 3; tick++) {
      for (let j = 0; j < rate * 0.16; j++) {
        const sec = j / rate,
          angle = 2 * Math.PI * (tick === 2 ? 880 : 660) * sec;
        track[(s.countdown + tick * fps) * samples + j] = Math.round(
          25000 * theme.tickGain * (Math.sin(angle) + 0.17 * Math.sin(angle * 2.01)) * Math.exp(-30 * sec),
        );
      }
    }
    for (const letter of s.letters) {
      let begin = letter.start;
      for (const end of letter.ends) {
        // Keep a quiet lift between strokes, especially in dense characters.
        const frames = end - begin;
        const n = Math.floor(frames * samples * 0.65);
        const pressure = Math.min(1, 0.6 + frames * 0.06);
        const gain = 30000 * theme.brushGain * pressure * (begin === letter.start ? 1.12 : 1);
        let low = 0,
          high = 0,
          soft = 0;
        for (let j = 0; j < n; j++) {
          const v = noise();
          low += 0.12 * (v - low);
          high += 0.55 * (v - high);
          soft += 0.38 * (high - low - soft);
          track[begin * samples + j] = Math.round(
            gain * soft * Math.sin((Math.PI * j) / n),
          );
        }
        begin = end;
      }
    }
  }
  const wav = execFileSync(
    'ffmpeg',
    ['-v', 'error', '-f', 's16le', '-ar', String(rate), '-ac', '1', '-i', 'pipe:0', '-f', 'wav', 'pipe:1'],
    { input: Buffer.from(track.buffer), maxBuffer: 32e6 },
  );
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.writeUInt32LE(track.byteLength, wav.indexOf('data') + 4);
  writeFileSync(file, wav);
  return times;
}
