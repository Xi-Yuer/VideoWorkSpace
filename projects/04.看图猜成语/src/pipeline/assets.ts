import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { generate, models, voiceSpeaker, type Source } from '../providers/cloud';
import { buildLines, silentMovie, type Movie, type Theme } from '../timeline';
import { selectedArt } from './art';
import { assertBudget, budget as remainingBudget, quote, reserve } from './budget';
import { hash, json, read, validId, validateSpeech, type Episode, type Question } from './content';
import { markUsage, selectedIllustration } from './illustrations';
import { mix, pcm, rate } from './sound';

// The imported background gallery still uses these names for its own requests.
export { reserve };
export function budget(): number;
export function budget(amount: number): void;
export function budget(amount?: number) {
  return amount === undefined ? remainingBudget() : assertBudget(amount);
}
export type Assets = { files: { provider: Source; path: string; model: string; text: string; key: string }[] };

function isFile(path: string) {
  try { return statSync(path).isFile(); } catch { return false; }
}

function atomic(path: string, data: Buffer) {
  if (isFile(path) && hash(readFileSync(path)) === hash(data)) return;
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.${randomUUID()}.tmp`;
  try {
    writeFileSync(tmp, data, { flag: 'wx' });
    renameSync(tmp, path);
  } finally { rmSync(tmp, { force: true }); }
}

function provider(offline: boolean): Source {
  const value = offline ? 'local' : process.env.VOICE_PROVIDER?.trim() || 'local';
  if (value !== 'local' && value !== 'bailian' && value !== 'volcengine') throw Error('语音来源不合法');
  return value;
}

export function voiceConfig(offline: boolean, requested?: string, override?: Source) {
  const source = offline ? 'local' : override ?? provider(false);
  return { provider: source, speaker: voiceSpeaker(source, requested?.trim() || undefined), model: models[source].voice };
}

function voicePlan(text: string, config: ReturnType<typeof voiceConfig>) {
  const { provider, speaker, model } = config;
  const key = hash(JSON.stringify(['idiom-voice-v1', provider, model, speaker, text]));
  const path = `.cache/voice-${key}.audio`;
  const pending = `local/voice-requests/${key}.pending`;
  const cached = isFile(path);
  return { ...config, text, key, path, pending, cached, cny: cached ? 0 : quote(provider, 'voice', text) };
}

type VoicePlan = ReturnType<typeof voicePlan>;
function voiceProblem(plan: VoicePlan) {
  if (plan.cached || plan.provider === 'local') return '';
  if (existsSync(plan.pending)) return '上次请求状态未知，请核对语音账单：' + plan.pending;
  const credential = plan.provider === 'bailian' ? 'DASHSCOPE_API_KEY' : 'VOLC_SPEECH_API_KEY';
  return process.env[credential]?.trim() ? '' : '请配置 ' + credential + ' 或使用 --offline';
}

async function voiceClip(plan: VoicePlan) {
  const decode = (bytes: Buffer) => ({ clip: pcm(bytes), sha256: hash(bytes) });
  if (isFile(plan.path)) return decode(readFileSync(plan.path));
  const problem = voiceProblem({ ...plan, cached: false });
  if (problem) throw Error(problem);
  if (plan.provider === 'local') {
    mkdirSync('.cache', { recursive: true });
    const dir = mkdtempSync('.cache/say-');
    const file = `${dir}/voice.aiff`;
    try {
      const input = `${dir}/line.txt`;
      writeFileSync(input, plan.text + '\n', 'utf8');
      execFileSync('say', ['-v', plan.speaker, '-r', '135', '-o', file,
        '--file-format=AIFF', '-f', input]);
      const bytes = readFileSync(file);
      const material = decode(bytes);
      atomic(plan.path, bytes);
      return material;
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }
  assertBudget(plan.cny);
  mkdirSync(dirname(plan.pending), { recursive: true });
  const request = randomUUID();
  try {
    writeFileSync(plan.pending, JSON.stringify({
      request, provider: plan.provider, model: plan.model, cny: plan.cny, time: new Date().toISOString(),
    }), { flag: 'wx' });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST')
      throw Error('上次请求状态未知，请核对语音账单：' + plan.pending);
    throw error;
  }
  try { reserve(plan.cny, request); }
  catch (error) {
    rmSync(plan.pending, { force: true });
    throw error;
  }
  try {
    const bytes = await generate(plan.provider, 'voice', plan.text, plan.speaker);
    const material = decode(bytes);
    atomic(plan.path, bytes);
    renameSync(plan.pending, `local/voice-requests/${request}.receipt.json`);
    return material;
  } catch (error) {
    const detail = (error as Error).message?.match(/HTTP \d{3}|语音无声或时长异常/)?.[0];
    throw Error('语音未交付，请核对服务账单' + (detail ? `（${detail}）` : '') + '：' + plan.pending);
  }
}

const demoAnswers: Record<string, readonly string[]> = {
  'idiom-001': ['鸡飞狗跳', '对牛弹琴', '井底之蛙', '掩耳盗铃', '画蛇添足'],
  'idiom-002': ['守株待兔', '闻鸡起舞', '刻舟求剑', '杯弓蛇影', '滥竽充数'],
};

function fixture(episode: Episode, q: Question) {
  if (!validId(episode.id) || !validId(q.id)) throw Error('期号或题号不合法');
  const index = /^q([1-5])$/.exec(q.id)?.[1];
  if (!index || demoAnswers[episode.id]?.[Number(index) - 1] !== q.idiom) return undefined;
  return [
    `public/fixtures/${episode.id}/${q.id}.png`,
    `content/fixtures/${episode.id}/${q.id}.png`,
  ].find(isFile);
}

export function demoPictures(episode: Episode) {
  return Object.fromEntries(episode.items.flatMap(q => {
    const file = fixture(episode, q);
    return file?.startsWith('public/') ? [[q.id, { idiom: q.idiom, file }]] : [];
  }));
}

function picture(episode: Episode, q: Question, offline: boolean, workbench = false) {
  if (workbench || !offline) {
    const item = selectedIllustration(episode, q);
    if (item) return { file: item.file, id: item.id, checked: item.checked, source: item.source,
      provider: item.provider, model: item.model, styleId: item.styleId, created: item.created };
    if (!offline && !workbench) return undefined;
  }
  const file = fixture(episode, q);
  return file ? { file, source: 'fixture' as const, checked: false } : undefined;
}

function background(episode: Episode, offline: boolean) {
  if (!validId(episode.id) || !validId(episode.theme)) throw Error('期号或主题不合法');
  const item = offline ? null : selectedArt(episode.id, episode.theme);
  return item ? { file: item.path, id: item.id, source: item.provider, model: item.model, created: item.created } :
    { file: `themes/${episode.theme}/preview.png`, source: 'theme-preview' };
}

export function workbenchAssetKey(episode: Episode, offline: boolean) {
  const media = [background(episode, false), ...episode.items.map(q => picture(episode, q, offline, true))];
  return media.map(item => item && { ...item, sha256: isFile(item.file) ? hash(readFileSync(item.file)) : null });
}

function copyPicture(file: string, prefix: string) {
  const bytes = readFileSync(file);
  const sha256 = hash(bytes);
  // Preserve a content-addressed snapshot for prepared props and later reuse.
  const path = file.startsWith('public/generated/') ? file : `public/generated/${prefix}-${sha256}.png`;
  if (path !== file) atomic(path, bytes);
  return { path: path.slice('public/'.length), sha256 };
}

function plans(episode: Episode, offline: boolean, speaker?: string, workbench = false) {
  const lines = buildLines(episode);
  const voice = voiceConfig(offline, speaker);
  const speech = lines.map((line) => voicePlan(line.text, voice));
  const pictures = episode.items.map(q => picture(episode, q, offline, workbench));
  return { lines, voice, speech, pictures, background: background(episode, offline && !workbench) };
}

export function quoteAssets(episode: Episode, offline: boolean, speaker?: string, workbench = false) {
  const job = plans(episode, offline, speaker, workbench);
  const requests = [...new Map(job.speech.map((line) => [line.key, line])).values()];
  return {
    cny: requests.reduce((sum, line) => sum + line.cny, 0),
    missing: episode.items.filter((_, i) => !job.pictures[i]).map((q) => q.id),
    unchecked: episode.items.filter((_, i) => job.pictures[i] && !job.pictures[i]?.checked).map((q) => q.id),
    missingBackground: !isFile(job.background.file),
    problems: [...new Set(requests.map(voiceProblem).filter(Boolean))],
    voice: job.voice,
    requests: requests.map(({ key, cny }) => ({ key, cny })),
  };
}

export function silentPreview(episode: Episode): Movie {
  const bg = background(episode, false);
  const images = episode.items.map((q) => {
    const item = picture(episode, q, false) ?? picture(episode, q, true);
    return item ? copyPicture(item.file, 'fixture').path : '';
  });
  return silentMovie(episode, json<Theme>(`themes/${episode.theme}/theme.json`),
    isFile(bg.file) ? copyPicture(bg.file, 'background').path : '', images);
}

export async function previewVoice(text: string, offline: boolean, speaker?: string, source?: Source): Promise<string> {
  const plan = voicePlan(validateSpeech(text, '试听台词', 90, []), voiceConfig(offline, speaker, source));
  const { clip, sha256 } = await voiceClip(plan);
  const path = `generated/voice-${plan.key}-${sha256.slice(0, 16)}.wav`;
  if (!isFile('public/' + path)) {
    const header = Buffer.alloc(44);
    const pcm = Buffer.from(clip.buffer, clip.byteOffset, clip.byteLength);
    header.write('RIFF', 0);
    header.writeUInt32LE(36 + pcm.length, 4);
    header.write('WAVEfmt ', 8);
    header.writeUInt32LE(16, 16);
    header.writeUInt16LE(1, 20);
    header.writeUInt16LE(1, 22);
    header.writeUInt32LE(rate, 24);
    header.writeUInt32LE(rate * 2, 28);
    header.writeUInt16LE(2, 32);
    header.writeUInt16LE(16, 34);
    header.write('data', 36);
    header.writeUInt32LE(pcm.length, 40);
    atomic('public/' + path, Buffer.concat([header, pcm]));
  }
  return path;
}

export async function prepare(episode: Episode, offline: boolean, speaker?: string, workbench = false) {
  const job = plans(episode, offline, speaker, workbench);
  const missing = episode.items.filter((_, i) => !job.pictures[i]).map((q) => q.id);
  if ((!offline || workbench) && missing.length) throw Error('题图缺失或所选图不适用，请先选择或导入：' + missing.join('、'));
  const requests = [...new Map(job.speech.map((line) => [line.key, line])).values()];
  for (const plan of requests) {
    const problem = voiceProblem(plan);
    if (problem) throw Error(problem);
  }
  assertBudget(requests.reduce((sum, plan) => sum + plan.cny, 0));
  const theme = json<Theme>(`themes/${episode.theme}/theme.json`);
  const bg = isFile(job.background.file)
    ? { ...job.background, ...copyPicture(job.background.file, 'background') } : undefined;
  const illustrations = job.pictures.map((item, i) => ({
    question: episode.items[i].id,
    ...(item ? { ...item, ...copyPicture(item.file, 'fixture') } : { path: '', checked: false, source: 'missing' as const }),
  }));
  const clips = new Map<string, Awaited<ReturnType<typeof voiceClip>>>();
  for (const plan of requests) clips.set(plan.key, await voiceClip(plan));
  const script = { ...job.voice, lines: job.lines };
  const materials = {
    background: bg ?? null, illustrations,
    voice: job.speech.map((plan, i) => ({
      kind: job.lines[i].kind, question: job.lines[i].question, key: plan.key,
      ...job.voice, sha256: clips.get(plan.key)!.sha256,
    })),
  };
  const preview = offline || episode.review !== 'checked' || !bg || illustrations.some((item) => !item.checked);
  const key = hash(JSON.stringify([
    episode, materials, script, theme, preview,
    ...['src/timeline.ts', 'src/pipeline/assets.ts', 'src/pipeline/sound.ts'].map(read),
  ]));
  const audio = `generated/mix-${key}.wav`;
  mkdirSync('public/generated', { recursive: true });
  const temporary = `public/${audio}.${randomUUID()}.tmp`;
  try {
    const timing = mix(episode, job.speech.map((plan) => clips.get(plan.key)!.clip), theme, temporary, job.lines);
    renameSync(temporary, 'public/' + audio);
    for (const item of job.pictures) if (item && 'id' in item && item.id) markUsage(item.id, episode.id);
    const movie: Movie = { ...timing, theme, bg: bg?.path ?? '', audio, images: illustrations.map((x) => x.path), episode };
    return { key, movie, materials, script, preview };
  } finally { rmSync(temporary, { force: true }); }
}
