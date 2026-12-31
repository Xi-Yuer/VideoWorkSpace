import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import {
  fixedImageModel,
  imageCapability,
  prepareImageRequest,
  generate,
  voiceSpeaker,
  models,
  type Source,
} from '../providers/cloud';
import { db, hash, validate } from './content';
import { negative, prompt, verse, valid, script, take, check, type Episode, type Question } from '../model';
import { mix, pcm } from './sound';
import { paid } from './paid';
import { quote } from './budget';
import type { Movie } from '../timeline';
mkdirSync('public/generated', { recursive: true });
export function upload(data: string) {
  if (!/^data:image\/(png|jpeg|webp);base64,/.test(data)) throw Error('请上传 PNG、JPEG 或 WebP');
  return Buffer.from(data.split(',')[1], 'base64');
}
export function imageFile(buf: Buffer, logo = false) {
  if (!['89504e47', '52494646'].includes(buf.subarray(0, 4).toString('hex')) && buf.readUInt16BE() !== 0xffd8)
    throw Error('不支持的图片格式');
  const png = execFileSync(
    'ffmpeg',
    [
      '-loglevel',
      'error',
      '-protocol_whitelist',
      'pipe',
      '-i',
      'pipe:0',
      '-frames:v',
      '1',
      ...(logo ? ['-vf', 'scale=600:-1'] : []),
      '-c:v',
      'png',
      '-f',
      'image2pipe',
      'pipe:1',
    ],
    { input: buf, maxBuffer: 72e6 },
  );
  const w = png.readUInt32BE(16),
    h = png.readUInt32BE(20);
  if (!logo && (Math.abs(w / h - 9 / 16) > 0.015 || w < 720))
    throw Error('请使用至少 720 像素宽的 9:16 竖图');
  const path = 'generated/' + (logo ? 'logo' : 'image') + '-' + hash(png) + '.png';
  writeFileSync('public/' + path, png);
  return path;
}
export function imagePlan(e: Episode, q: Question, force = false) {
  if (!valid(q) || !e.style.trim()) throw Error('请先补全原句和画风');
  const provider = 'volcengine';
  const model = fixedImageModel(provider),
    cap = imageCapability(provider, model);
  const input = {
    provider: cap.provider,
    model,
    size: cap.size,
    prompt: prompt(e, q),
    negative: negative + '、' + q.avoid,
  };
  const signature = hash(input);
  const cached = !force && db
    .prepare("SELECT path FROM assets WHERE json_extract(meta,'$.signature')=? ORDER BY rowid DESC")
    .all(signature)
    .find((r) => existsSync('public/' + r.path));
  return {
    input,
    signature,
    cached: cached ? String(cached.path) : '',
    price: cached ? 0 : quote(provider, 'image', { model }),
  };
}
export async function picture(e: Episode, q: Question, force: boolean, data?: string) {
  let path: string,
    meta: Record<string, unknown> = {
      style: e.style,
      author: q.author,
      title: q.title,
      source: '本地上传',
      created: new Date().toISOString(),
    };
  if (data) path = imageFile(upload(data));
  else {
    const { input, signature, cached, price } = imagePlan(e, q, force);
    if (cached) return cached;
    const fn = prepareImageRequest(input);
    const raw = await paid(e, 'image', price, fn);
    mkdirSync('local/originals', { recursive: true });
    writeFileSync('local/originals/' + hash(raw), raw);
    path = imageFile(raw);
    meta = { ...meta, ...input, signature, source: input.provider, raw: hash(raw) };
  }
  db.prepare('INSERT OR IGNORE INTO assets VALUES(?,?,?)').run(path, verse(q), JSON.stringify(meta));
  return path;
}
export function voiceSource() {
  return 'volcengine' as const;
}
export function speechPlan(text: string, p: Source, speaker?: string, version = 0) {
  const voice = voiceSpeaker(p, speaker),
    file = 'generated/voice-' + hash([text, p, models[p].voice, voice, version]) + '.wav';
  return { voice, file, price: existsSync('public/' + file) ? 0 : quote(p, 'voice', text) };
}
function localVoice(text: string) {
  const dir = mkdtempSync('local/say-');
  try {
    writeFileSync(dir + '/line.txt', text + '\n');
    execFileSync('say', [
      '-v',
      'Tingting',
      '-r',
      '135',
      '-o',
      dir + '/voice.aiff',
      '--file-format=AIFF',
      '-f',
      dir + '/line.txt',
    ]);
    return readFileSync(dir + '/voice.aiff');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
export async function speech(
  e: Pick<Episode, 'id' | 'limit'>,
  text: string,
  p: Source,
  speaker?: string,
  version = 0,
) {
  if (!text.trim() || text.length > 300) throw Error('每段朗读需为 1～300 字');
  const { voice, file, price } = speechPlan(text, p, speaker, version);
  if (existsSync('public/' + file)) return file;
  if (p !== 'local' && !process.env[p === 'bailian' ? 'DASHSCOPE_API_KEY' : 'VOLC_SPEECH_API_KEY']?.trim())
    throw Error('请先配置豆包语音密钥 VOLC_SPEECH_API_KEY');
  const raw =
    p === 'local' ? localVoice(text) : await paid(e, 'voice', price, () => generate(p, 'voice', text, voice));
  // WAV 头里的长度只能在可定位的文件上写回；写到管道会留下 0xFFFFFFFF，随后按 WAV 解码会报损坏。
  const dir = mkdtempSync('local/wav-');
  try {
    const out = dir + '/voice.wav';
    execFileSync(
      'ffmpeg',
      ['-v', 'error', '-i', 'pipe:0', '-ac', '1', '-ar', '48000', '-f', 'wav', out],
      { input: raw, maxBuffer: 8e6 },
    );
    const wav = readFileSync(out);
    pcm(wav);
    writeFileSync('public/' + file, wav);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  return file;
}
export async function prepare(e: Episode, p: Source): Promise<Movie> {
  validate(e);
  check(e);
  const lines = script(e),
    files: string[] = [];
  for (const [i, line] of lines.entries()) files.push(await speech(e, line, p, undefined, take(e, i)));
  const clips = files.map((f) =>
    pcm(readFileSync('public/' + f)).map((x) => Math.round((x * e.volume) / 100)),
  );
  const audio = 'generated/mix-' + hash([files, e.items.map((q) => q.seconds), e.tick, e.volume]) + '.wav';
  const times = mix(e, clips, { tickGain: e.tick / 100 }, 'public/' + audio, lines);
  return { episode: e, audio, ...times };
}
