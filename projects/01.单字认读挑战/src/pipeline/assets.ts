import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync, mkdirSync, renameSync } from 'node:fs';
import { hash, read, save, json, type Project } from './content';
import { generate, imageModel, models, voiceSpeaker, type Source } from '../providers/cloud';
import { pcm, mix } from './sound';
import { localScript } from '../providers/deepseek';
import { openingLimit, closingLimit, type Script } from '../script';
import type { Movie } from '../timeline';

const env = process.env;
function source(s = 'local'): Source {
  if (s === 'local' || s === 'bailian' || s === 'volcengine') return s;
  throw Error('来源需为 local / bailian / volcengine');
}
const ledger = 'local/spend.json';
export function spent(): number {
  return existsSync(ledger) ? json(ledger).reserved : 0;
}
export function planAssets(
  p: Project,
  offline: boolean,
  script: Script = localScript(p),
  chosenImage?: { path: string; provider: Source; model: string; prompt: string } | null,
  imagePrompt?: string,
) {
  const image = chosenImage?.provider ?? source(offline ? 'local' : env.IMAGE_PROVIDER),
    voice = source(offline ? 'local' : env.VOICE_PROVIDER);
  function asset(kind: 'image' | 'voice', provider: Source, text: string, fixed?: string) {
    const pic = kind === 'image';
    const model =
      fixed && chosenImage ? chosenImage.model : pic ? imageModel(provider) : models[provider].voice;
    if (fixed && !existsSync(fixed)) throw Error('所选配图缺失，请重新选择');
    const localImage =
      fixed && existsSync(fixed) ? fixed : pic && provider === 'local' ? p.path + '/preview.png' : null;
    const key = hash(
      JSON.stringify([
        model,
        pic ? 'portrait-4k' : voiceSpeaker(provider),
        localImage ? hash(readFileSync(localImage)) : text,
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
      if (existsSync(path + '.pending')) throw Error('上次请求状态未知，请先核对账单 ' + path + '.pending');
    }
    return {
      kind,
      provider,
      text,
      model,
      key,
      path,
      price,
      cached,
    };
  }
  const files = [
    asset(
      'image',
      image,
      chosenImage?.prompt ?? imagePrompt ?? read(p.path + '/prompt.txt').trim(),
      chosenImage?.path,
    ),
    ...script.lines.map((line) => asset('voice', voice, line.text)),
  ];
  return {
    files,
    script,
    preview: image === 'local' || voice === 'local' || p.raw.review !== 'checked',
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
  if (!cost) return;
  const limit = Number(env.BUDGET_CNY || 1);
  if (!Number.isFinite(limit) || spent() + cost > limit + 1e-9)
    throw Error('超出本机累计预算，请核对 local/spend.json');
}
export function reserve(price: number, key: string) {
  budget(price);
  save(ledger, { reserved: spent() + price, last: key });
}
export function narrationEstimate(a: Assets) {
  if (a.voice === 'local') return 0;
  const price = a.voice === 'bailian' ? 0.8 : Number(env.VOLC_TTS_PER_10K_CNY);
  if (!Number.isFinite(price) || price <= 0) throw Error('请配置火山引擎的正数单价');
  return (price * 2 * (openingLimit + closingLimit)) / 10000;
}
async function materialize(f: Assets['files'][number]) {
  if (!existsSync(f.path)) {
    const tmp = f.path + '.tmp';
    if (f.provider === 'local') {
      execFileSync('say', [
        '-v',
        voiceSpeaker('local'),
        '-r',
        '135',
        '-o',
        tmp,
        '--file-format=AIFF',
        f.text,
      ]);
    } else {
      budget(f.price);
      const pending = f.path + '.pending';
      writeFileSync(pending, JSON.stringify({ model: f.model, time: new Date().toISOString() }), {
        flag: 'wx',
      });
      reserve(f.price, f.key);
      let data: Buffer;
      try {
        data = await generate(f.provider, f.kind, f.text);
      } catch (e) {
        throw Error(
          '生成未完成，请核对服务状态 ' +
            (e instanceof Error && /HTTP \d+/.test(e.message) ? e.message.match(/HTTP \d+/)?.[0] : '') +
            ' ' +
            pending,
        );
      }
      writeFileSync(tmp, data);
      renameSync(tmp, f.path);
      renameSync(pending, f.path + '.receipt');
      return;
    }
    renameSync(tmp, f.path);
  }
}
export async function prepare(p: Project, assets: Assets) {
  mkdirSync('public/generated', { recursive: true });
  mkdirSync('.cache', { recursive: true });
  budget(quote(assets.files));
  const [bg, ...voice] = assets.files;
  const clips = [];
  for (const f of voice) {
    await materialize(f);
    clips.push(pcm(readFileSync(f.path)));
  }
  await materialize(bg);
  const picture = readFileSync(bg.path);
  const bgName = 'generated/' + hash(picture) + '.png';
  if (!existsSync('public/' + bgName)) {
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', bg.path, '-frames:v', '1', 'public/' + bgName]);
  }
  const materials = assets.files.map((f) => ({
    model: f.model,
    key: f.key,
    sha256: hash(readFileSync(f.path)),
  }));
  const key = hash(
    JSON.stringify([
      materials,
      assets.script.model,
      assets.script.lines,
      p.theme,
      p.raw,
      p.questions.map((q) => q.citation),
      read('src/timeline.ts'),
      read('src/pipeline/sound.ts'),
    ]),
  );
  const sound = 'generated/' + key + '.wav';
  const sequence = mix(p.questions, clips, p.theme, 'public/' + sound, assets.script.lines);
  const movie: Movie = {
    ...sequence,
    bg: bgName,
    sound,
    theme: p.theme,
    issue: p.raw.id.match(/\d+$/)?.[0] ?? p.raw.id,
  };
  const propsFile = '.cache/' + key + '.json';
  save(propsFile, { movie, materials, voice: assets.voice, image: assets.image, model: assets.script.model });
  return { movie, propsFile, materials, key };
}
