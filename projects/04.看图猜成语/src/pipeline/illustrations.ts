import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { crc32 } from 'node:zlib';
import { fixedImageModel, imageCapability, imageCredential, prepareImageRequest, validateImageRequest, type ImageRequest, type Source } from '../providers/cloud';
import { assertBudget, quote, reserve } from './budget';
import { hash, json, save, validId, type Episode, type Question } from './content';

export type Style = {
  id: string;
  name: string;
  positive: string;
  negative: string;
  provider: Source;
  model: string;
  size: string;
  reference?: string;
};

export type Illustration = {
  id: string;
  idiom: string;
  styleId: string;
  file: string;
  checked: boolean;
  source: 'upload' | 'generated';
  created: string;
  episode: string;
  question: string;
  provider: Source;
  model: string;
  cost: number;
  width: number;
  height: number;
  sha256: string;
  inputHash?: string;
  prompt?: string;
  negative?: string;
  reference?: string;
  variation?: true;
};

type ImageAnswer = Pick<Question, 'id' | 'idiom'>;
type ImageQuestion = ImageAnswer & Pick<Question, 'imagePrompt' | 'requiredElements' | 'excludedElements'>;

const initialStyle = 'guofeng-v1';
const styles = 'content/styles';
const storage = 'local/illustrations';
const records = storage + '/items';
const maxImage = 32 * 1024 * 1024;
const maxReference = 10 * 1024 * 1024;
const digest = /^[a-f0-9]{64}$/;
const pictureId = /^[a-f0-9]{32}$/;
const pngSignature = Buffer.from('89504e470d0a1a0a', 'hex');
const pictureFile = (sha: string) => 'public/generated/illustration-' + sha + '.png';
const referenceFile = (sha: string) => storage + '/references/' + sha + '.png';

function provider(value: unknown): Source {
  if (value === 'local' || value === 'bailian' || value === 'volcengine') return value;
  throw Error('插画来源需为 local / bailian / volcengine');
}

function field(value: unknown, label: string, max: number): string {
  if (typeof value !== 'string' || !value.trim() || [...value.trim()].length > max)
    throw Error(label + '需为 1–' + max + ' 个字符');
  return value.trim();
}

function checkedStyle(data: Record<string, unknown>, id: string): Style {
  const source = provider(data.provider);
  const model = field(data.model, '模型', 128);
  const size = source === 'local' && model === 'upload-only' ? '4:3'
    : source === 'local' ? undefined : imageCapability(source, model).size;
  if (!size) throw Error('本地画风不支持模型生成，请上传插画');
  if (data.size !== undefined && data.size !== size) throw Error('画风的固定 4:3 尺寸与模型不匹配');
  const reference = data.reference;
  if (reference !== undefined && (typeof reference !== 'string' || !digest.test(reference)))
    throw Error('请先上传本地参考图');
  if (reference && source !== 'local' && !imageCapability(source, model).reference)
    throw Error('所选模型不支持风格参考图');
  return {
    id, name: field(data.name, '画风名称', 100),
    positive: field(data.positive, '画风正向词', 1000),
    negative: field(data.negative, '画风负向词', source === 'bailian' ? 500 : 1000),
    provider: source, model, size, ...(reference ? { reference } : {}),
  };
}

export function getStyle(id = initialStyle): Style {
  if (!validId(id)) throw Error('画风编号不合法');
  const file = styles + '/' + id + '.json';
  if (!existsSync(file)) throw Error('画风不存在：' + id);
  const raw = json(file);
  if (raw?.id !== id) throw Error('画风文件编号不匹配：' + id);
  return checkedStyle(raw, id);
}

export function listStyles(): Style[] {
  const files = existsSync(styles) ? readdirSync(styles) : [];
  const ids = files.filter((file) => file.endsWith('.json')).map((file) => file.slice(0, -5)).filter(validId);
  return [getStyle(), ...ids.filter((id) => id !== initialStyle).sort().map(getStyle)];
}

export function createStyle(input: unknown): Style {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw Error('画风格式不合法');
  const data = input as Record<string, unknown>;
  const base = data.id !== undefined ? getStyle(field(data.id, '画风编号', 128)) : getStyle();
  const source = provider(data.provider ?? (data.id !== undefined ? base.provider : process.env.IMAGE_PROVIDER?.trim() || base.provider));
  const model = data.model ?? (source === base.provider && data.id !== undefined
    ? base.model
    : source === 'local' ? 'upload-only' : fixedImageModel(source));
  const style = checkedStyle({
    name: data.name ?? base.name, positive: data.positive ?? base.positive, negative: data.negative ?? base.negative,
    provider: source, model, reference: data.reference === null || data.reference === '' ? undefined
      : data.reference ?? (data.id !== undefined ? base.reference : undefined),
  }, 'style-' + randomUUID().replace(/-/g, ''));
  if (style.reference) readReference(style.reference);
  save(styles + '/' + style.id + '.json', style);
  return style;
}

function imageFormat(bytes: Buffer): string {
  if (bytes.subarray(0, 8).equals(pngSignature)) {
    // ffmpeg may recover PNGs without IEND; require every chunk and its checksum.
    let data = false;
    for (let i = 8; i + 12 <= bytes.length;) {
      const length = bytes.readUInt32BE(i);
      const end = i + 12 + length;
      if (end > bytes.length) break;
      const type = bytes.toString('ascii', i + 4, i + 8);
      if (i === 8 && (type !== 'IHDR' || length !== 13)) break;
      if (type === 'acTL') throw Error('请上传单张静态图片');
      if (crc32(bytes.subarray(i + 4, end - 4)) !== bytes.readUInt32BE(end - 4)) break;
      if (type === 'IDAT') data = true;
      if (type === 'IEND') {
        if (length === 0 && data && end === bytes.length) return 'png_pipe';
        break;
      }
      i = end;
    }
  } else if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes.readUInt16BE(bytes.length - 2) === 0xffd9) {
    return 'jpeg_pipe';
  } else if (bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP'
    && bytes.readUInt32LE(4) + 8 === bytes.length) {
    for (let i = 12; i + 8 <= bytes.length;) {
      const type = bytes.toString('ascii', i, i + 4);
      if (type === 'ANIM' || type === 'ANMF') throw Error('请上传单张静态图片');
      const length = bytes.readUInt32LE(i + 4);
      i += 8 + length + (length % 2);
      if (i === bytes.length) return 'webp_pipe';
    }
  }
  throw Error('图片格式不支持或文件不完整（仅收静态 PNG、JPEG、WebP）');
}

function decodePicture(bytes: Buffer, requireRatio: boolean) {
  if (!Buffer.isBuffer(bytes) || bytes.length < 12 || bytes.length > maxImage) throw Error('图片文件大小不合法');
  const format = imageFormat(bytes);
  let png: Buffer;
  try {
    png = execFileSync('ffmpeg', [
      '-nostdin', '-v', 'error', '-xerror', '-err_detect', 'crccheck+bitstream+buffer+explode',
      '-max_pixels', '17000000', '-f', format, '-i', 'pipe:0',
      '-vf', 'setsar=1', '-c:v', 'png', '-f', 'image2pipe', 'pipe:1',
    ], { input: bytes, maxBuffer: maxImage, timeout: 30000, stdio: ['pipe', 'pipe', 'pipe'] });
  } catch {
    throw Error('图片无法完整解码');
  }
  if (png.length < 33 || !png.subarray(0, 8).equals(pngSignature)) throw Error('图片无法完整解码');
  try { imageFormat(png); } catch { throw Error('图片无法完整解码为单张静态图片'); }
  const width = png.readUInt32BE(16);
  const height = png.readUInt32BE(20);
  if (requireRatio && width * 3 !== height * 4) throw Error('插画实际像素必须为横向 4:3');
  return { png, width, height };
}

function writePicture(path: string, bytes: Buffer, sha: string): void {
  if (existsSync(path) && hash(readFileSync(path)) === sha) return;
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.${randomUUID()}.tmp`;
  try {
    writeFileSync(tmp, bytes, { flag: 'wx' });
    renameSync(tmp, path);
  } finally {
    rmSync(tmp, { force: true });
  }
}

export function uploadReference(buffer: Buffer): string {
  if (buffer.length > maxReference) throw Error('参考图超过 10 MB');
  const { png } = decodePicture(buffer, false);
  if (png.length > maxReference) throw Error('参考图转换后超过 10 MB');
  const id = hash(png);
  writePicture(referenceFile(id), png, id);
  return id;
}

function readReference(id: string): Buffer {
  const file = referenceFile(id);
  if (!existsSync(file)) throw Error('风格参考图不存在，请重新上传并保存新画风版本');
  const bytes = readFileSync(file);
  if (hash(bytes) !== id) throw Error('风格参考图内容受损');
  return bytes;
}

function illustration(id: string): Illustration | undefined {
  if (!pictureId.test(id)) return undefined;
  const path = records + '/' + id + '.json';
  if (!existsSync(path)) return undefined;
  const item = json(path) as Illustration;
  if (item?.id !== id || !digest.test(item.sha256) || item.file !== pictureFile(item.sha256)) return undefined;
  return existsSync(item.file) ? item : undefined;
}

function intact(item: Illustration): boolean {
  return existsSync(item.file) && hash(readFileSync(item.file)) === item.sha256;
}

export function listIllustrations(idiom?: string): Illustration[] {
  return (existsSync(records) ? readdirSync(records) : []).filter((file) => file.endsWith('.json'))
    .map((file) => illustration(file.slice(0, -5)))
    .filter((item): item is Illustration => !!item && (idiom === undefined || item.idiom === idiom))
    .sort((a, b) => b.created.localeCompare(a.created) || a.id.localeCompare(b.id));
}

export function selectedIllustration(e: Episode, q: Question): Illustration | undefined {
  const item = q.imageId ? illustration(q.imageId) : undefined;
  return item?.idiom === q.idiom && item.styleId === (e.styleId ?? initialStyle) && intact(item) ? item : undefined;
}

function checkItem(e: Episode, q: ImageAnswer) {
  if (!validId(e.id) || !validId(q.id)) throw Error('期号或题目编号不合法');
  field(q.idiom, '成语', 32);
  return getStyle(e.styleId);
}

function request(e: Episode, q: ImageQuestion) {
  const style = checkItem(e, q);
  if (style.provider === 'local') throw Error('本地画风不支持生成插画，请上传该题图片');
  const reference = style.reference ? readReference(style.reference) : undefined;
  const prompt = [
    '画风：' + style.positive,
    '节目题面描述：' + field(q.imagePrompt, '插画描述', 4000),
    q.requiredElements.length ? '必须清晰表现：' + q.requiredElements.join('、') : '',
    '输出横向 4:3 单幅插画，主角与关键动作、物件均留在画面安全区内。只通过画面表现线索，不出现任何文字或答案标记。',
    reference ? '参考图只用于统一笔触、色彩和质感，故事与构图以本题要求为准。' : '',
  ].filter(Boolean).join('\n');
  const negative = [style.negative, q.excludedElements.length ? '本题还需排除：' + q.excludedElements.join('、') : '']
    .filter(Boolean).join('\n');
  const input: ImageRequest = { provider: style.provider, model: style.model, size: style.size, prompt, negative, reference };
  validateImageRequest(input);
  const key = hash(JSON.stringify([
    'illustration-v1', q.idiom, style.id, input.provider, input.model, input.size, input.prompt, input.negative, style.reference,
  ]));
  return { style, input, key };
}

const pendingPath = (key: string) => storage + '/requests/' + key + '.pending';

function cachedImage(idiom: string, key: string): Illustration | undefined {
  return listIllustrations(idiom).reverse()
    .sort((a, b) => Number(!!a.variation) - Number(!!b.variation))
    .find((item) => item.source === 'generated' && item.inputHash === key && intact(item));
}

function paidPlan(e: Episode, q: ImageQuestion, variation: boolean) {
  const plan = request(e, q);
  const cached = variation ? undefined : cachedImage(q.idiom, plan.key);
  const pending = pendingPath(plan.key);
  if (!cached && existsSync(pending)) throw Error('上次插画请求状态未知，请核对服务账单：' + pending);
  return { ...plan, cached, pending, cost: cached ? 0 : quote(plan.style.provider, 'image', { model: plan.style.model }) };
}

export function quoteIllustration(e: Episode, q: ImageQuestion, variation = false, checkCredentials = false): number {
  if (!checkCredentials && checkItem(e, q).provider === 'local') return 0;
  const plan = paidPlan(e, q, variation);
  if (!plan.cached && checkCredentials) imageCredential(plan.input.provider);
  return plan.cost;
}

function store(e: Episode, q: ImageAnswer, style: Style, buffer: Buffer, generation?: {
  key: string; input: ImageRequest; cost: number; id: string; variation: boolean;
}): Illustration {
  const { png, width, height } = decodePicture(buffer, true);
  const sha256 = hash(png);
  const file = pictureFile(sha256);
  writePicture(file, png, sha256);
  const item: Illustration = {
    id: generation?.id ?? randomUUID().replace(/-/g, ''), idiom: q.idiom, styleId: style.id,
    file, checked: false, source: generation ? 'generated' : 'upload', created: new Date().toISOString(),
    episode: e.id, question: q.id, provider: generation ? style.provider : 'local', model: generation ? style.model : 'upload',
    cost: generation?.cost ?? 0, width, height, sha256,
    ...(style.reference ? { reference: style.reference } : {}),
    ...(generation ? { inputHash: generation.key, prompt: generation.input.prompt, negative: generation.input.negative } : {}),
    ...(generation?.variation ? { variation: true } : {}),
  };
  save(records + '/' + item.id + '.json', item);
  return item;
}

export async function generateIllustration(e: Episode, q: ImageQuestion, variation = false): Promise<Illustration> {
  const plan = paidPlan(e, q, variation);
  if (plan.cached) return plan.cached;
  const run = prepareImageRequest(plan.input);
  assertBudget(plan.cost);
  const id = randomUUID().replace(/-/g, '');
  mkdirSync(dirname(plan.pending), { recursive: true });
  try {
    writeFileSync(plan.pending, JSON.stringify({
      id, provider: plan.style.provider, model: plan.style.model, cost: plan.cost, time: new Date().toISOString(),
    }), { flag: 'wx' });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST')
      throw Error('已有相同插画请求或其状态未知，请核对：' + plan.pending);
    throw error;
  }
  try {
    // Another process may have completed the ordinary request before this lock was acquired.
    const cached = variation ? undefined : cachedImage(q.idiom, plan.key);
    if (cached) {
      rmSync(plan.pending, { force: true });
      return cached;
    }
    reserve(plan.cost, id);
  } catch (error) {
    rmSync(plan.pending, { force: true });
    throw error;
  }
  let item: Illustration;
  try {
    item = store(e, q, plan.style, await run(), { id, variation, ...plan });
  } catch (error) {
    const detail = error instanceof Error ? error.message : '';
    const safeCause = detail.match(/HTTP \d{3}|图片无法完整解码|插画实际像素必须为横向 4:3|图片格式不支持或文件不完整/)?.[0];
    throw Error('插画未交付，扣费状态待确认' + (safeCause ? '（' + safeCause + '）' : '') + '：' + plan.pending);
  }
  renameSync(plan.pending, `${storage}/requests/${id}.receipt.json`);
  return item;
}

export function uploadIllustration(e: Episode, q: ImageAnswer, buffer: Buffer): Illustration {
  return store(e, q, checkItem(e, q), buffer);
}

export function markIllustration(id: string, checked: boolean): Illustration {
  const item = illustration(id);
  if (!item || !intact(item)) throw Error('要审核的插画不存在或文件受损');
  if (typeof checked !== 'boolean') throw Error('请指定是否已完成插画人工审核');
  const updated = { ...item, checked };
  save(records + '/' + id + '.json', updated);
  return updated;
}

export function markUsage(id: string, episode: string): void {
  if (!validId(episode)) throw Error('期号不合法');
  const item = illustration(id);
  if (!item || !intact(item)) throw Error('所选插画不存在或文件受损');
  const file = `${storage}/usage/${id}/${episode}.json`;
  if (!existsSync(file)) save(file, { id, episode, created: new Date().toISOString() });
}
