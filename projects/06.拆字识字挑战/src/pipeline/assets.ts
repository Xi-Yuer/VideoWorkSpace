import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync, mkdirSync, renameSync, readdirSync, rmSync } from 'node:fs';
import { hash, read, save, json, type Project } from './content';
import { text as cleanText } from '../character';
import { generate, imageModel, models, voiceSpeaker, type Source } from '../providers/cloud';
import { pcm, mix } from './sound';
import { closingLimit, localScript, openingLimit, type Script } from '../script';
import { timeline, type Movie } from '../timeline';
import { withGlyphs } from './glyphs';

const env = process.env;
function source(s = 'local'): Source {
  if (s === 'local' || s === 'bailian' || s === 'volcengine') return s;
  throw Error('来源需为 local / bailian / volcengine');
}
const ledger = 'local/spend.json';
export function spent(): number {
  const total: unknown = existsSync(ledger) ? json(ledger).reserved : 0;
  if (typeof total !== 'number' || !Number.isFinite(total) || total < 0)
    throw Error('费用账本格式错误，请核对 local/spend.json');
  return total;
}
export function planAssets(
  p: Project,
  offline: boolean,
  script: Script = localScript(p),
  chosenImage?: { path: string; provider: Source; model: string; prompt: string } | null,
  imagePrompt?: string,
) {
  if (script.episode !== p.raw.id) throw Error('台词与期号不符');
  for (const line of script.lines) {
    if (line.kind === 'opening') {
      const opening = cleanText(line.text, openingLimit, '开场台词').normalize('NFKC');
      if (p.questions.some(({ answer }) => opening.includes(answer))) throw Error('开场台词不能提前读出答案');
    } else if (line.kind === 'closing') {
      cleanText(line.text, closingLimit, '收尾台词');
    }
  }
  timeline(p.questions, script.lines.map(() => 1), p.theme.strokeSpeed, script.lines);
  const image = chosenImage?.provider ?? source(offline ? 'local' : env.IMAGE_PROVIDER),
    voice = source(offline ? 'local' : env.VOICE_PROVIDER);
  function asset(kind: 'image' | 'voice', provider: Source, text: string, fixed?: string) {
    const pic = kind === 'image';
    const model =
      fixed && chosenImage ? chosenImage.model : pic ? imageModel(provider) : models[provider].voice;
    if (fixed && !existsSync(fixed)) throw Error('所选配图缺失，请重新选择');
    const localImage =
      fixed && existsSync(fixed) ? fixed : pic && provider === 'local' ? p.path + '/preview.png' : null;
    const speaker = pic ? undefined : voiceSpeaker(provider);
    const key = hash(
      JSON.stringify([
        kind,
        provider,
        model,
        pic ? 'portrait-4k' : speaker,
        provider === 'bailian' && !localImage ? env.DASHSCOPE_WORKSPACE_ID ?? '' : '',
        text,
        localImage ? hash(readFileSync(localImage)) : null,
      ]),
    );
    const path = localImage ?? '.cache/' + key + (pic ? '.image' : '.audio');
    const price =
      fixed || provider === 'local'
        ? 0
        : provider === 'bailian'
          ? pic
            ? 0.2
            : (0.8 * text.length * 2) / 10000
          : pic
            ? Number(env.VOLC_IMAGE_CNY)
            : (Number(env.VOLC_TTS_PER_10K_CNY) * text.length * 2) / 10000;
    const cached = existsSync(path);
    const credential =
      provider === 'bailian' ? 'DASHSCOPE_API_KEY' : pic ? 'ARK_API_KEY' : 'VOLC_SPEECH_API_KEY';
    if (provider !== 'local' && !fixed && !cached) {
      if (!env[credential]) throw Error('请在本机配置 ' + credential + ' 或使用 --offline');
      if (!Number.isFinite(price) || price <= 0) throw Error('请配置火山引擎的正数单价');
    }
    return {
      kind,
      provider,
      text,
      model,
      speaker,
      key,
      path,
      fixed: !!localImage,
      price,
      cached,
    };
  }
  const files = [
    asset(
      'image',
      image,
      chosenImage?.prompt ?? (!offline ? imagePrompt : undefined) ??
        (image === 'local' ? '' : read(p.path + '/prompt.txt').trim()),
      chosenImage?.path,
    ),
    ...script.lines.map((line) => asset('voice', voice, line.text)),
  ];
  return {
    files,
    script,
    preview: p.raw.review !== 'checked',
    image,
    voice,
  };
}
export type Assets = ReturnType<typeof planAssets>;
export function quote(files: Assets['files']) {
  return [...new Map(files.map((f) => [f.key, f])).values()].reduce(
    (sum, f) => sum + (existsSync(f.path) ? 0 : f.price),
    0,
  );
}
export function budget(cost: number) {
  if (!Number.isFinite(cost) || cost < 0) throw Error('预计费用无效');
  if (!cost) return;
  const limit = Number(env.BUDGET_CNY || 1);
  if (!Number.isFinite(limit) || spent() + cost > limit + 1e-9)
    throw Error('超出本机累计预算，请核对 local/spend.json');
}
function recordReserve(price: number, key: string) {
  if (price === 0) return;
  budget(price);
  save(ledger, { reserved: spent() + price, last: key });
}

export function reserve(price: number, key: string) {
  if (price > 0) assertCloudReady();
  recordReserve(price, key);
}

export class CloudStateUnknown extends Error {
  constructor(path: string, reason = '') {
    super(`上次计费请求状态未知，请核对账单与素材：${path}${reason ? `（${reason}）` : ''}`);
  }
}

export function pendingCharge(entries: readonly string[], hasMaterial: (name: string) => boolean) {
  return entries.find((name) =>
    /^[a-f0-9]{64}\.(?:image|audio)\.pending$/.test(name) && !hasMaterial(name.slice(0, -'.pending'.length)),
  );
}

export function assertCloudReady() {
  if (!existsSync('.cache')) return;
  // A crash after the atomic material publish does not require another request.
  const marker = pendingCharge(readdirSync('.cache'), (name) => existsSync('.cache/' + name));
  if (marker) throw new CloudStateUnknown('.cache/' + marker);
}

async function materialize(f: Assets['files'][number]) {
  if (existsSync(f.path)) return;
  if (f.fixed) throw Error(`本地背景文件缺失：${f.path}`);
  const tmp = f.path + '.' + randomUUID() + '.tmp';
  try {
    if (f.provider === 'local') {
      if (f.kind === 'image') throw Error('本地背景文件缺失');
      execFileSync('say', [
        '-v',
        f.speaker!,
        '-r',
        '135',
        '-o',
        tmp,
        '--file-format=AIFF',
      ], { input: f.text });
      renameSync(tmp, f.path);
    } else {
      assertCloudReady();
      budget(f.price);
      const pending = f.path + '.pending';
      writeFileSync(pending, JSON.stringify({ model: f.model, price: f.price, time: new Date().toISOString() }), {
        flag: 'wx',
      });
      try {
        recordReserve(f.price, f.key);
      } catch (error) {
        rmSync(pending);
        throw error;
      }
      try {
        const data = await generate(f.provider, f.kind, f.text, f.speaker, f.model);
        if (!data.length) throw Error('素材为空');
        writeFileSync(tmp, data);
        renameSync(tmp, f.path);
      } catch (e) {
        throw new CloudStateUnknown(pending, e instanceof Error ? e.message.match(/HTTP \d+/)?.[0] : undefined);
      }
      renameSync(pending, f.path + '.receipt');
    }
  } finally {
    rmSync(tmp, { force: true });
  }
}

function currentMaterials(assets: Assets) {
  return assets.files.map((f) => ({
    model: f.model,
    key: f.key,
    sha256: hash(readFileSync(f.path)),
  }));
}

function materialKey(p: Project, assets: Assets, materials: ReturnType<typeof currentMaterials>) {
  const { archived: _archived, ...episode } = p.raw;
  return hash(JSON.stringify([
    materials,
    assets.script.model,
    assets.script.lines,
    assets.image,
    assets.voice,
    assets.preview,
    p.themeId,
    p.theme,
    episode,
    p.questions,
    read('src/timeline.ts'),
    read('src/pipeline/sound.ts'),
    read('src/components/Quiz.tsx'),
    read('src/pipeline/glyphs.ts'),
    existsSync('data/glyphs/decomposition.json') ? read('data/glyphs/decomposition.json') : '',
  ]));
}

/** Recompute the same preparation key from current inputs without creating assets or invoking programs. */
export function cachedAssetKey(p: Project, assets: Assets) {
  return assets.files.every((f) => existsSync(f.path)) ? materialKey(p, assets, currentMaterials(assets)) : null;
}

export async function prepare(p: Project, assets: Assets) {
  mkdirSync('public/generated', { recursive: true });
  mkdirSync('.cache', { recursive: true });
  budget(quote(assets.files));
  if (assets.files.some((f) => f.price > 0 && !existsSync(f.path))) assertCloudReady();
  const [bg, ...voice] = assets.files;
  const clips = [];
  for (const f of voice) {
    await materialize(f);
    try {
      clips.push(pcm(readFileSync(f.path)));
    } catch {
      throw Error(`语音素材无声、无法解码或超长，请检查 ${f.path}`);
    }
  }
  await materialize(bg);
  const picture = readFileSync(bg.path);
  const bgName = 'generated/' + hash(picture) + '.png';
  if (!existsSync('public/' + bgName)) {
    const tmp = `public/${bgName}.${randomUUID()}.png`;
    try {
      execFileSync('ffmpeg', ['-v', 'error', '-xerror', '-protocol_whitelist', 'file,pipe', '-i', bg.path, '-frames:v', '1', tmp]);
      renameSync(tmp, 'public/' + bgName);
    } finally {
      rmSync(tmp, { force: true });
    }
  }
  const materials = currentMaterials(assets);
  const key = materialKey(p, assets, materials);
  const sound = 'generated/' + key + '.wav';
  const sequence = mix(p.questions, clips, p.theme, 'public/' + sound, assets.script.lines);
  const movie: Movie = withGlyphs({
    ...sequence,
    bg: bgName,
    sound,
    theme: p.theme,
    issue: p.raw.id.match(/\d+$/)?.[0] ?? p.raw.id,
  });
  const propsFile = '.cache/' + key + '.json';
  save(propsFile, { movie, materials, voice: assets.voice, image: assets.image, model: assets.script.model });
  return { movie, propsFile, materials, key };
}
