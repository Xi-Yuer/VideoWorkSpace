import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import type { Episode } from './content';
import { chimeFrames, fps, timeline, type Line, type Theme } from '../timeline';
export const rate = 48000;
/** Reject implausibly large source files; never cut a clip to a preset scene length. */
export const maxClipSec = 60;
const samples = rate / fps;
export function pcm(input: Buffer): Int16Array {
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
export function mix(episode: Episode, clips: Int16Array[], theme: Theme, file: string, lines: Line[]) {
  const times = timeline(
    episode,
    clips.map((clip) => Math.ceil(clip.length / samples)),
    lines,
  );
  const dataBytes = times.frames * samples * 2;
  const wav = Buffer.alloc(44 + dataBytes);
  wav.write('RIFF', 0);
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20); // Linear PCM
  wav.writeUInt16LE(1, 22); // Mono
  wav.writeUInt32LE(rate, 24);
  wav.writeUInt32LE(rate * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(dataBytes, 40);
  const track = new Int16Array(wav.buffer, wav.byteOffset + 44, times.frames * samples);
  for (const [i, cue] of times.cues.entries()) track.set(clips[i], cue.start * samples);
  function effect(start: number, end: number, voice: (sec: number) => number) {
    if (times.cues.some((cue) => cue.start < end && start < cue.end))
      throw Error('提示音与口播重叠');
    const length = (end - start) * samples;
    for (let j = 0; j < length; j++) {
      const envelope = Math.min(1, j / 120, (length - 1 - j) / 240);
      track[start * samples + j] = Math.round(Math.max(-32768, Math.min(32767, voice(j / rate) * envelope)));
    }
  }
  for (const s of times.scenes) {
    for (let f = s.countdown; f < s.reveal;) {
      const digits = Math.ceil((s.reveal - f) / fps);
      const next = s.reveal - (digits - 1) * fps;
      effect(f, Math.min(f + 5, next), (sec) => {
        const angle = 2 * Math.PI * (digits === 1 ? 880 : 660) * sec;
        return 25000 * theme.tickGain * (Math.sin(angle) + 0.17 * Math.sin(angle * 2.01)) * Math.exp(-30 * sec);
      });
      f = next;
    }
    effect(s.reveal, s.reveal + chimeFrames, (sec) => {
      const tone = (frequency: number, delay: number, decay: number) => {
        const t = sec - delay;
        return t < 0 ? 0 : Math.sin(2 * Math.PI * frequency * t) * Math.exp(-decay * t) * Math.min(1, t * 240);
      };
      return 18000 * theme.tickGain * (tone(740, 0, 13) + 0.56 * tone(1109, 0.055, 15));
    });
  }
  writeFileSync(file, wav);
  return times;
}
