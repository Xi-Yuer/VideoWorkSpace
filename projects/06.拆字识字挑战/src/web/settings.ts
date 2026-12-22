import { randomUUID } from 'node:crypto';
import { existsSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { envPath, inherited } from '../environment';
import { read } from '../pipeline/content';
import { spent } from '../pipeline/assets';
import { selectionModel } from '../providers/characters';
import { validSpeakerId, voiceCatalog, voiceSpeaker, type Source } from '../providers/cloud';

const fields = {
  deepseekModel: 'DEEPSEEK_MODEL',
  deepseekKey: 'DEEPSEEK_API_KEY',
  imageProvider: 'IMAGE_PROVIDER',
  voiceProvider: 'VOICE_PROVIDER',
  speaker: 'VOICE_SPEAKER',
  bailianKey: 'DASHSCOPE_API_KEY',
  arkKey: 'ARK_API_KEY',
  volcKey: 'VOLC_SPEECH_API_KEY',
  budget: 'BUDGET_CNY',
  volcImagePrice: 'VOLC_IMAGE_CNY',
  volcVoicePrice: 'VOLC_TTS_PER_10K_CNY',
} as const;
const secretKeys = ['DEEPSEEK_API_KEY', 'DASHSCOPE_API_KEY', 'ARK_API_KEY', 'VOLC_SPEECH_API_KEY'];
const envKeys = [...Object.values(fields), 'DASHSCOPE_WORKSPACE_ID', 'ARK_IMAGE_MODEL'];
const provider = (s?: string): s is Source => s === 'local' || s === 'bailian' || s === 'volcengine';

export function refreshSettings() {
  const file = envPath();
  const configured = parseEnv(existsSync(file) ? read(file) : '');
  for (const key of envKeys) {
    if (inherited.has(key)) continue;
    if (configured[key] === undefined) delete process.env[key];
    else process.env[key] = configured[key];
  }
}

export function settings() {
  const env = process.env;
  const imageProvider = provider(env.IMAGE_PROVIDER) ? env.IMAGE_PROVIDER : 'local';
  const voiceProvider = provider(env.VOICE_PROVIDER) ? env.VOICE_PROVIDER : 'local';
  return {
    imageProvider, voiceProvider,
    deepseekModel: env.DEEPSEEK_MODEL || 'deepseek-flash',
    deepseekReady: !!env.DEEPSEEK_API_KEY?.trim(),
    speaker: voiceSpeaker(voiceProvider), speakers: voiceCatalog,
    budget: env.BUDGET_CNY || '1', spent: spent(),
    volcImagePrice: env.VOLC_IMAGE_CNY ?? '', volcVoicePrice: env.VOLC_TTS_PER_10K_CNY ?? '',
    ready: {
      bailian: !!env.DASHSCOPE_API_KEY?.trim(),
      ark: !!env.ARK_API_KEY?.trim(),
      volc: !!env.VOLC_SPEECH_API_KEY?.trim(),
    },
  };
}

export function configure(body: Record<string, unknown>) {
  const file = envPath();
  const changes = new Map<string, string>();
  const voice = body.voiceProvider ?? settings().voiceProvider;
  if (typeof voice !== 'string' || !provider(voice)) throw Error('未知配音来源');
  for (const [field, raw] of Object.entries(body)) {
    if (!Object.hasOwn(fields, field) || typeof raw !== 'string') throw Error('模型配置格式不正确');
    const key = fields[field as keyof typeof fields];
    const value = raw.trim();
    if (!/^[a-zA-Z0-9_./+=:-]{0,512}$/.test(value)) throw Error(`${key} 格式不正确`);
    if ((secretKeys.includes(key) || key.startsWith('VOLC_')) && !value) continue;
    if (inherited.has(key)) {
      if (value !== process.env[key]) throw Error(`${key} 由系统环境指定，请在终端更改`);
      continue;
    }
    if (key.endsWith('_PROVIDER') && !provider(value)) throw Error('未知素材来源');
    if (key === 'DEEPSEEK_MODEL') selectionModel(value);
    if (key === 'VOICE_SPEAKER' && value && !validSpeakerId(voice, value)) throw Error('选择的音色不属于当前配音来源');
    if (key.endsWith('_CNY') && (!value || !Number.isFinite(Number(value)) ||
      (key === 'BUDGET_CNY' ? Number(value) < 0 : Number(value) <= 0)))
      throw Error(key === 'BUDGET_CNY' ? '预算须为非负数' : `${key} 须为正数`);
    changes.set(key, value);
  }
  if (changes.size) {
    let updated = existsSync(file) ? read(file) : '';
    for (const [key, value] of changes) {
      const line = new RegExp(`^[ \\t]*(?:export[ \\t]+)?${key}[ \\t]*=.*$`, 'gm');
      updated = line.test(updated) ? updated.replace(line, () => `${key}=${value}`) : `${updated.trimEnd()}\n${key}=${value}\n`;
    }
    const tmp = file + '.' + randomUUID() + '.tmp';
    try {
      writeFileSync(tmp, updated, { mode: 0o600, flag: 'wx' });
      renameSync(tmp, file);
    } finally {
      rmSync(tmp, { force: true });
    }
  }
  refreshSettings();
  return settings();
}
