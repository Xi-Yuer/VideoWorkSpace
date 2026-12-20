import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import {
  answerLeadFrames,
  chimeFrames,
  chimeSec,
  fps,
  timeline,
  type Line,
  type Theme,
  type Question,
} from '../timeline';
export const rate = 48000;
/** 单句口播上限；开场/收尾加长后需高于 8 秒 */
export const maxClipSec = 16;
const samples = rate / fps;
const chimeSamples = Math.round(chimeSec * rate);
const tickSamples = Math.round(0.16 * rate);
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
  const mixAt = (index: number, sample: number) => {
    if (index < 0 || index >= track.length) return;
    const next = track[index] + sample;
    track[index] = next < -32768 ? -32768 : next > 32767 ? 32767 : next;
  };
  // Voice first. Effects only add; they never replace samples.
  for (const [i, cue] of times.cues.entries()) track.set(clips[i], cue.start * samples);
  const ranges = times.cues.map((c, i) => ({
    start: c.start * samples,
    end: c.start * samples + clips[i].length,
  }));
  const hitsVoice = (index: number) => ranges.some((r) => index >= r.start && index < r.end);

  for (const s of times.scenes) {
    if (s.answerVoice < s.reveal + chimeFrames || s.answerVoice !== s.reveal + answerLeadFrames)
      throw Error('揭晓提示音与答案朗读时序不一致');
    for (let j = 0; j < chimeSamples; j++) {
      const index = s.reveal * samples + j;
      if (hitsVoice(index)) throw Error('揭晓提示音侵入了人声采样区');
      const sec = j / rate;
      mixAt(
        index,
        Math.round(
          17500 *
            theme.tickGain *
            (1 - Math.exp(-280 * sec)) *
            Math.exp(-10 * sec) *
            (Math.sin(2 * Math.PI * 784 * sec) + 0.45 * Math.sin(2 * Math.PI * 1175 * sec)),
        ),
      );
    }
    for (let tick = 0; tick < (s.reveal - s.countdown) / fps; tick++) {
      for (let j = 0; j < tickSamples; j++) {
        const index = (s.countdown + tick * fps) * samples + j;
        // Countdown ticks may kiss the prompt tail; keep additive and never assign.
        const sec = j / rate,
          angle = 2 * Math.PI * (tick === (s.reveal - s.countdown) / fps - 1 ? 880 : 660) * sec;
        mixAt(
          index,
          Math.round(
            25000 * theme.tickGain * (Math.sin(angle) + 0.17 * Math.sin(angle * 2.01)) * Math.exp(-30 * sec),
          ),
        );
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
