import { randomUUID } from 'node:crypto';
import { inherited } from '../environment';
export type Source = 'local' | 'bailian' | 'volcengine';
export const models = {
  local: { image: 'imagegen-preview', voice: 'say-Tingting-135' },
  bailian: { image: 'qwen-image-2.0', voice: 'qwen3-tts-flash' },
  volcengine: { image: 'doubao-seedream-5-5-261028', voice: 'seed-tts-2.0' },
};
type CloudSource = Exclude<Source, 'local'>;
export type ImageCapability = {
  provider: CloudSource;
  model: string;
  aspect: '9:16';
  size: string;
  reference: boolean;
  nativeNegative: boolean;
  imagePriceCny?: number;
};
// Documented fixed model IDs and custom resolutions:
// https://help.aliyun.com/en/model-studio/qwen-image-api
// https://help.aliyun.com/en/model-studio/qwen-image-edit-api
// https://docs.volcengine.com/docs/ark/image-generation-api
export const imageCapabilities = [
  { provider: 'bailian', model: 'qwen-image-2.0-2026-03-03', aspect: '9:16', size: '1440*2560', reference: true, nativeNegative: true, imagePriceCny: 0.2 },
  { provider: 'bailian', model: 'qwen-image-2.0-pro-2026-06-22', aspect: '9:16', size: '1440*2560', reference: true, nativeNegative: true, imagePriceCny: 0.5 },
  { provider: 'volcengine', model: 'doubao-seedream-5-5-261028', aspect: '9:16', size: '1728x3072', reference: true, nativeNegative: false },
  { provider: 'volcengine', model: 'doubao-seedream-4-0-250828', aspect: '9:16', size: '1728x3072', reference: true, nativeNegative: false },
] as const satisfies readonly ImageCapability[];

export function fixedImageModel(provider: CloudSource): string {
  return provider === 'bailian'
    ? env.DASHSCOPE_IMAGE_MODEL?.trim() || 'qwen-image-2.0-2026-03-03'
    : imageModel(provider);
}

export function imageCapability(provider: CloudSource, model: string): ImageCapability {
  const capability = imageCapabilities.find((entry) => entry.provider === provider && entry.model === model);
  if (!capability) throw Error('插画不支持该供应商模型：请选择能力表中的固定版本');
  return capability;
}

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
export const previewLine = '看一幅画，你能猜出哪句诗？';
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

// A rejection of the submission itself is distinct from a later asset-download error.
export class SubmissionHttpError extends Error {
  constructor(readonly status: number, message = '生成服务 HTTP ' + status) {
    super(message);
  }
}

function authError(status: number, key: 'ARK_API_KEY' | 'VOLC_SPEECH_API_KEY', code?: string, requestId?: string) {
  const service = key === 'ARK_API_KEY' ? '火山方舟生图' : '火山豆包配音';
  const where = inherited.has(key) ? '启动制作台的终端环境' : '模型设置（.env）';
  return new SubmissionHttpError(status, [
    service + ' HTTP ' + status + (status === 401 ? '，鉴权失败。' : '，访问被拒绝。'),
    '请核对' + where + '中的 ' + key + ' 及对应服务权限。',
    code && '错误码 ' + code,
    requestId && '请求编号 ' + requestId,
  ].filter(Boolean).join(' '));
}

type ImageTrace = ReturnType<typeof imageTrace>;
function imageTrace(kind: 'background' | 'illustration', provider: CloudSource, model: string) {
  const credential = provider === 'volcengine' ? 'ARK_API_KEY' : 'DASHSCOPE_API_KEY';
  return {
    traceId: randomUUID(), kind, provider, model: model === env[credential]?.trim() ? '<redacted>' : model,
    credential, credentialSource: inherited.has(credential) ? 'terminal' : '.env',
    credentialSet: Boolean(env[credential]?.trim()),
  };
}

// Best-effort diagnostics for Ark's error envelope; never log the raw response body.
async function arkError(res: Response) {
  const reader = res.body?.getReader();
  if (!reader) return {};
  const timeout = setTimeout(() => { void reader.cancel().catch(() => {}); }, 1000);
  try {
    const decoder = new TextDecoder();
    let text = '', size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 8192) return {};
      text += decoder.decode(value, { stream: true });
    }
    const data = JSON.parse(text + decoder.decode())?.error;
    const message = typeof data?.message === 'string' ? data.message : '';
    return {
      code: data?.code, type: data?.type,
      param: ['sequential_image_generation', 'response_format', 'watermark', 'size', 'model', 'prompt', 'image']
        .find(name => name === data?.param || new RegExp('\\b' + name + '\\b', 'i').test(message)),
      requestId: data?.request_id ?? /\bRequest id:\s*([A-Za-z0-9._:-]{8,128})\b/i.exec(message)?.[1],
      // Only emit a recognized authentication sentence, without echoed headers, prompts or URLs.
      message: res.status === 401 || res.status === 403 ?
        /^The API key (?:doesn't exist|does not exist|is invalid|is missing|is expired|is not valid|in the request is missing or invalid)\./i.exec(message)?.[0]
        : undefined,
    };
  } catch {
    return {};
  } finally {
    clearTimeout(timeout);
    void reader.cancel().catch(() => {});
  }
}

async function imageFetch(url: string, init: RequestInit, stage: 'submit' | 'download', trace?: ImageTrace) {
  if (!trace) return fetch(url, init);
  const started = Date.now();
  const entry = { time: new Date(started).toISOString(), ...trace, stage };
  console.info('[cloud-image] start', entry);
  try {
    const res = await fetch(url, init);
    const elapsedMs = Date.now() - started;
    const details = !res.ok && stage === 'submit' && trace.provider === 'volcengine' ? await arkError(res) : {};
    const safeId = (id: unknown, pattern: RegExp) => typeof id === 'string' && pattern.test(id) &&
      ![env.ARK_API_KEY, env.DASHSCOPE_API_KEY, env.VOLC_SPEECH_API_KEY, env.DEEPSEEK_API_KEY,
        new Headers(init.headers).get('authorization')?.replace(/^Bearer\s+/i, '')]
        .some(secret => secret?.trim() && id.includes(secret.trim())) ? id : undefined;
    const requestId = ['x-tt-logid', 'x-request-id', 'x-acs-request-id']
      .map(name => res.headers.get(name)).concat(details.requestId)
      .map(id => safeId(id, /^[A-Za-z0-9._:-]{8,128}$/)).find(Boolean);
    const codePattern = /^[A-Za-z][A-Za-z0-9._]{0,79}$/;
    const result = {
      ...entry, status: res.status, requestId, elapsedMs,
      providerCode: safeId(details.code, codePattern),
      providerType: safeId(details.type, codePattern),
      providerMessage: details.message,
    };
    if (res.ok) console.info('[cloud-image] response', result);
    else console.warn('[cloud-image] response', result);
    if (stage === 'submit' && trace.provider === 'volcengine' && [401, 403].includes(res.status))
      throw authError(res.status, 'ARK_API_KEY', result.providerCode, requestId);
    if (stage === 'submit' && trace.provider === 'volcengine' && res.status === 400) {
      throw new SubmissionHttpError(400, [
        '火山方舟生图 HTTP 400，请求被拒绝。',
        result.providerCode && '错误码 ' + result.providerCode,
        details.param && '涉及参数 ' + details.param,
        requestId && '请求编号 ' + requestId,
      ].filter(Boolean).join(' '));
    }
    return res;
  } catch (error) {
    if (error instanceof SubmissionHttpError) throw error;
    console.warn('[cloud-image] network', {
      ...entry, elapsedMs: Date.now() - started,
      reason: error instanceof Error && error.name === 'TimeoutError' ? 'timeout' : 'connection',
    });
    throw error;
  }
}

async function post(url: string, payload: object, headers: Record<string, string>, trace?: ImageTrace) {
  const res = await imageFetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(150000),
    redirect: 'error',
  }, 'submit', trace).catch((error) => {
    if (error instanceof SubmissionHttpError) throw error;
    throw Error('生成服务连接中断或超时');
  });
  if (headers['X-Api-Key'] && [401, 403].includes(res.status)) {
    const id = res.headers.get('x-tt-logid') || res.headers.get('x-request-id');
    throw authError(res.status, 'VOLC_SPEECH_API_KEY', undefined,
      id && /^[A-Za-z0-9._:-]{8,128}$/.test(id) && !id.includes(headers['X-Api-Key']) ? id : undefined);
  }
  if (!res.ok) throw new SubmissionHttpError(res.status);
  return res;
}
async function responseJson(res: Response) {
  return res.json().catch(() => { throw Error('生成服务返回的内容不是有效 JSON'); });
}
async function download(url: unknown, trace?: ImageTrace) {
  if (typeof url !== 'string' || !URL.canParse(url) || new URL(url).protocol !== 'https:')
    throw Error('生成服务未返回 HTTPS 素材地址');
  const r = await imageFetch(url, { signal: AbortSignal.timeout(90000), redirect: 'error' }, 'download', trace)
    .catch(() => { throw Error('素材下载连接中断或超时'); });
  if (!r.ok) throw Error('素材下载失败 HTTP ' + r.status);
  return Buffer.from(await r.arrayBuffer().catch(() => { throw Error('素材下载中断'); }));
}

function dashscopeHost() {
  const id = env.DASHSCOPE_WORKSPACE_ID?.trim();
  if (id && !/^[a-zA-Z0-9-]+$/.test(id)) throw Error('百炼工作空间编号不合法');
  return id ? id + '.cn-beijing.maas.aliyuncs.com' : 'dashscope.aliyuncs.com';
}

export type ImageRequest = {
  provider: CloudSource;
  model: string;
  size: string;
  prompt: string;
  negative: string;
  reference?: Buffer;
};

export function validateImageRequest(input: ImageRequest): void {
  const capability = imageCapability(input.provider, input.model);
  if (input.size !== capability.size) throw Error('模型不支持该 9:16 插画尺寸');
  if (input.reference && !capability.reference) throw Error('所选模型不支持风格参考图');
  if (input.reference && input.reference.length > 10 * 1024 * 1024) throw Error('参考图超过 10 MB');
  if (capability.nativeNegative && [...input.negative].length > 500) throw Error('百炼负向提示词超过 500 字符');
}

export function imageCredential(provider: CloudSource) {
  const keyName = provider === 'bailian' ? 'DASHSCOPE_API_KEY' : 'ARK_API_KEY';
  const token = env[keyName]?.trim();
  if (!token) throw Error('请在本机配置 ' + keyName);
  return token;
}

/** Validate configuration before reserving; the returned function makes exactly one paid submission. */
export function prepareImageRequest(input: ImageRequest): () => Promise<Buffer> {
  validateImageRequest(input);
  const { provider, model, size, prompt, negative, reference } = input;
  const token = imageCredential(provider);
  const data = reference ? 'data:image/png;base64,' + reference.toString('base64') : undefined;
  const headers = { Authorization: 'Bearer ' + token };
  const trace = imageTrace('illustration', provider, model);
  if (provider === 'bailian') {
    const url = 'https://' + dashscopeHost() + '/api/v1/services/aigc/multimodal-generation/generation';
    const content = data ? [{ image: data }, { text: prompt }] : [{ text: prompt }];
    const body = {
      model, input: { messages: [{ role: 'user', content }] },
      parameters: { size, n: 1, negative_prompt: negative, watermark: false, prompt_extend: false },
    };
    return async () => {
      const { output } = await responseJson(await post(url, body, headers, trace));
      const result = output?.choices?.[0]?.message?.content;
      return download(Array.isArray(result) ? result.find((item) => typeof item?.image === 'string')?.image : undefined, trace);
    };
  }
  const body = {
    model, size, prompt: prompt + '\n画面必须排除：' + negative,
    ...(data ? { image: data } : {}),
    // Seedream 5.5 rejects the group-image option even when disabled. 4.0 defaults to single-image mode.
    response_format: 'b64_json', watermark: false,
  };
  return async () => {
    const result = (await responseJson(await post('https://ark.cn-beijing.volces.com/api/v3/images/generations', body, headers, trace)))?.data?.[0];
    if (typeof result?.b64_json === 'string' && /^[A-Za-z0-9+/]+={0,2}$/.test(result.b64_json))
      return Buffer.from(result.b64_json, 'base64');
    return download(result?.url, trace);
  };
}

export function speechStream(text: string) {
  const pieces: Buffer[] = [];
  let done = false;
  for (const line of text.trim().split(/\r?\n/)) {
    if (!line.trim()) continue;
    let obj;
    try { obj = JSON.parse(line); } catch { throw Error('火山语音返回的内容不是有效 JSON'); }
    if (!obj || typeof obj !== 'object') throw Error('火山语音返回格式不合法');
    if (obj.code === 20000000) done = true;
    else if (obj.code !== 0) throw Error('火山语音错误 ' + Number(obj.code));
    if (typeof obj.data === 'string') pieces.push(Buffer.from(obj.data, 'base64'));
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
  const trace = image ? imageTrace('background', provider, model) : undefined;
  if (provider === 'bailian') {
    const host = dashscopeHost();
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
      trace,
    );
    const { output } = await responseJson(res);
    return download(image ? output?.choices?.[0]?.message?.content?.[0]?.image : output?.audio?.url, trace);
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
      trace,
    );
    return download((await responseJson(res)).data?.[0]?.url, trace);
  }
  const res = await post(
    'https://openspeech.bytedance.com/api/v3/tts/unidirectional',
    {
      user: { uid: 'character-recall' },
      req_params: {
        text,
        speaker: voiceSpeaker('volcengine', speaker),
        audio_params: { format: 'mp3', sample_rate: 24000 },
      },
    },
    { 'X-Api-Key': env.VOLC_SPEECH_API_KEY!.trim(), 'X-Api-Resource-Id': model, 'X-Api-Request-Id': randomUUID() },
  );
  return speechStream(await res.text());
}
