import { randomUUID } from 'node:crypto';
export type Source = 'local' | 'bailian' | 'volcengine';
export const models = {
  local: { image: 'imagegen-preview', voice: 'say-Tingting-135' },
  bailian: { image: 'qwen-image-2.0', voice: 'qwen3-tts-flash' },
  volcengine: { image: 'doubao-seedream-5-5-261028', voice: 'seed-tts-2.0' },
};
export const speakers = { local: 'Tingting', bailian: 'Cherry', volcengine: 'zh_female_vv_uranus_bigtts' };
/** Curated voices for the workbench dropdown; more exist in the provider console. */
export const voiceCatalog: Record<Source, [string, string][]> = {
  local: [['Tingting', '婷婷（本机）']],
  bailian: [
    ['Cherry', 'Cherry 女声'],
    ['Serena', 'Serena 女声'],
    ['Chelsie', 'Chelsie 女声'],
    ['Ethan', 'Ethan 男声'],
  ],
  volcengine: [
    ['zh_female_vv_uranus_bigtts', 'Vivi 2.0'],
    ['zh_female_xiaohe_uranus_bigtts', '小何 2.0'],
    ['zh_female_qingxinnvsheng_uranus_bigtts', '清新女声 2.0'],
    ['zh_female_shuangkuaisisi_uranus_bigtts', '爽快思思 2.0'],
    ['zh_female_tianmeixiaoyuan_uranus_bigtts', '甜美小源 2.0'],
    ['zh_female_cancan_uranus_bigtts', '知性灿灿 2.0'],
    ['zh_female_wenroumama_uranus_bigtts', '温柔妈妈 2.0'],
    ['zh_female_kefunvsheng_uranus_bigtts', '暖阳女声 2.0'],
    ['zh_female_yingyujiaoxue_uranus_bigtts', 'Tina 老师 2.0'],
    ['zh_male_m191_uranus_bigtts', '云舟 2.0'],
    ['zh_male_taocheng_uranus_bigtts', '小天 2.0'],
    ['zh_male_ruyaqingnian_uranus_bigtts', '儒雅青年 2.0'],
    ['zh_male_jieshuoxiaoming_uranus_bigtts', '解说小明 2.0'],
  ],
};
export const previewLine = '五句飞花令，正接反接都来！';
const env = process.env;

export function imageModel(provider: Source) {
  if (provider === 'volcengine' && env.ARK_IMAGE_MODEL?.trim()) return env.ARK_IMAGE_MODEL.trim();
  return models[provider].image;
}

export function validSpeakerId(provider: Source, id: string) {
  if (voiceCatalog[provider].some(([v]) => v === id)) return true;
  if (provider === 'local') return id === 'Tingting';
  if (provider === 'bailian') return /^(Cherry|Serena|Chelsie|Ethan)$/.test(id);
  return /^zh_(female|male)_[a-z0-9]+_[a-z0-9]+_bigtts$/.test(id);
}

export function voiceSpeaker(provider: Source, override?: string) {
  const picked = (override ?? env.VOICE_SPEAKER)?.trim();
  if (picked && validSpeakerId(provider, picked)) return picked;
  return speakers[provider];
}

async function post(url: string, payload: object, headers: Record<string, string>) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(150000),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    let tip = '';
    try {
      const msg = JSON.parse(detail)?.error?.message;
      if (typeof msg === 'string' && msg.trim()) tip = msg.replace(/\s+/g, ' ').slice(0, 160);
    } catch {
      /* 非 JSON 正文不回传，避免泄露 */
    }
    throw Error('生成服务 HTTP ' + res.status + (tip ? ' ' + tip : ''));
  }
  return res;
}
async function download(url?: string) {
  if (!url || !url.startsWith('https://')) throw Error('生成服务未返回素材地址');
  const r = await fetch(url, { signal: AbortSignal.timeout(90000) });
  if (!r.ok) throw Error('素材下载失败 HTTP ' + r.status);
  return Buffer.from(await r.arrayBuffer());
}
export function speechStream(text: string) {
  const pieces: Buffer[] = [];
  let done = false;
  for (const line of text.trim().split(/\r?\n/)) {
    if (!line.trim()) continue;
    const obj = JSON.parse(line);
    if (obj.code === 20000000) done = true;
    else if (obj.code !== 0) throw Error('火山语音错误 ' + Number(obj.code));
    if (obj.data) pieces.push(Buffer.from(obj.data, 'base64'));
  }
  if (!done || !pieces.length) throw Error('火山语音返回不完整');
  return Buffer.concat(pieces);
}
export async function generate(
  provider: Exclude<Source, 'local'>,
  kind: 'image' | 'voice',
  text: string,
  speaker?: string,
  imageModelOverride?: string,
) {
  const image = kind === 'image';
  const model = image ? imageModelOverride?.trim() || imageModel(provider) : models[provider].voice;
  if (provider === 'bailian') {
    const id = env.DASHSCOPE_WORKSPACE_ID;
    if (id && !/^[a-zA-Z0-9-]+$/.test(id)) throw Error('百炼工作空间编号不合法');
    const host = id ? id + '.cn-beijing.maas.aliyuncs.com' : 'dashscope.aliyuncs.com';
    const body = image
      ? {
          model,
          input: { messages: [{ role: 'user', content: [{ text }] }] },
          parameters: { size: '1536*2688', n: 1 },
        }
      : {
          model,
          input: { text, voice: voiceSpeaker('bailian', speaker), language_type: 'Chinese' },
        };
    const res = await post(
      'https://' + host + '/api/v1/services/aigc/multimodal-generation/generation',
      body,
      { Authorization: 'Bearer ' + env.DASHSCOPE_API_KEY },
    );
    const { output } = await res.json();
    return download(image ? output?.choices?.[0]?.message?.content?.[0]?.image : output?.audio?.url);
  }
  if (image) {
    const res = await post(
      'https://ark.cn-beijing.volces.com/api/v3/images/generations',
      {
        model,
        prompt: text,
        size: '2160x3840',
        response_format: 'url',
        watermark: false,
      },
      { Authorization: 'Bearer ' + env.ARK_API_KEY },
    );
    return download((await res.json()).data?.[0]?.url);
  }
  const res = await post(
    'https://openspeech.bytedance.com/api/v3/tts/unidirectional',
    {
      user: { uid: 'poetry-relay' },
      req_params: {
        text,
        speaker: voiceSpeaker('volcengine', speaker),
        audio_params: { format: 'mp3', sample_rate: 24000 },
      },
    },
    { 'X-Api-Key': env.VOLC_SPEECH_API_KEY!, 'X-Api-Resource-Id': model, 'X-Api-Request-Id': randomUUID() },
  );
  return speechStream(await res.text());
}
