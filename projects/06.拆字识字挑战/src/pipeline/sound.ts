import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { renameSync, rmSync, writeFileSync } from 'node:fs';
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
/** 给最长释义和偏慢声线留出空间；超长录音报错，不裁掉释义。 */
export const maxClipSec = 30;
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
      '-protocol_whitelist',
      'pipe',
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
  if (decoded.length % 2 !== 0) throw Error('语音采样数据不完整');
  const data = new Int16Array(decoded.length / 2);
  for (let i = 0; i < data.length; i++) data[i] = decoded.readInt16LE(i * 2);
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
    if (s.answerVoice < Math.max(s.reveal + chimeFrames, s.answerShown) || s.answerVoice !== s.reveal + answerLeadFrames)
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
        if (hitsVoice(index)) throw Error('倒数提示音侵入了人声采样区');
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
  const wav = Buffer.allocUnsafe(44 + track.byteLength);
  wav.write('RIFF', 0);
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20); // PCM
  wav.writeUInt16LE(1, 22); // 单声道
  wav.writeUInt32LE(rate, 24);
  wav.writeUInt32LE(rate * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(track.byteLength, 40);
  for (let i = 0; i < track.length; i++) wav.writeInt16LE(track[i], 44 + i * 2);
  const tmp = `${file}.${randomUUID()}.tmp`;
  try {
    writeFileSync(tmp, wav);
    renameSync(tmp, file);
  } finally {
    rmSync(tmp, { force: true });
  }
  return times;
}
