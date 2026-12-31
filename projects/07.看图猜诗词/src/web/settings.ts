import { randomUUID } from 'node:crypto';
import { existsSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { envPath, inherited } from '../environment';
import { spent } from '../pipeline/budget';
import { voiceSource } from '../pipeline/assets';
import { read } from '../pipeline/content';
import { imageCapabilities, speakers, validSpeakerId, voiceCatalog, voiceSpeaker } from '../providers/cloud';

const publicKeys = [
  'DEEPSEEK_MODEL', 'VOICE_SPEAKER', 'BUDGET_CNY',
  'ARK_IMAGE_MODEL', 'VOLC_IMAGE_CNY', 'VOLC_TTS_PER_10K_CNY',
] as const;
const secretKeys = ['DEEPSEEK_API_KEY', 'ARK_API_KEY', 'VOLC_SPEECH_API_KEY'] as const;
const managedKeys = [...publicKeys, ...secretKeys] as readonly string[];

export function refreshSettings() {
  const file = envPath();
  const values = parseEnv(existsSync(file) ? read(file) : '');
  for (const key of managedKeys) {
    if (inherited.has(key)) continue;
    if (values[key] === undefined) delete process.env[key];
    else process.env[key] = values[key];
  }
}

export function settings() {
  const cfg = Object.fromEntries(publicKeys.map(key => [key, process.env[key] ?? '']));
  cfg.DEEPSEEK_MODEL ||= 'deepseek-flash';
  cfg.BUDGET_CNY ||= '1';
  const voice = voiceSource();
  cfg.VOICE_SPEAKER = voiceSpeaker(voice);
  const keys = Object.fromEntries(secretKeys.map(key => [key, Boolean(process.env[key]?.trim())]));
  return {
    cfg, keys, locked: managedKeys.filter(key => inherited.has(key)),
    spent: spent(), voiceDefaults: speakers, voiceCatalog, imageCapabilities,
    image: 'volcengine', voice, deepseek: keys.DEEPSEEK_API_KEY, model: cfg.DEEPSEEK_MODEL,
  };
}

export function configure(raw: unknown) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw Error('配置格式不正确');
  const changes = Object.entries(raw);
  if (!changes.length) return settings();
  const file = envPath();
  let content = existsSync(file) ? read(file) : read('.env.example');
  let updated = false;
  for (const [k, v] of changes) {
    if (!managedKeys.includes(k) || typeof v !== 'string' || v.length > 512 || !/^[a-zA-Z0-9_./+=:-]*$/.test(v))
      throw Error('配置格式不正确');
    if (!v && (secretKeys as readonly string[]).includes(k)) continue;
    if (inherited.has(k)) {
      if (v !== process.env[k]) throw Error(k + ' 已由系统环境指定，请在终端更改');
      continue;
    }
    if (k === 'VOICE_SPEAKER' && v && !validSpeakerId(voiceSource(), v))
      throw Error('未知音色，请从列表选择或填写控制台音色 ID');
    if (k === 'DEEPSEEK_MODEL' && !['deepseek-flash', 'deepseek-v4-pro'].includes(v)) throw Error('未知模型');
    if (k.endsWith('_CNY') && ((!v && k === 'BUDGET_CNY') || (v && !(Number.isFinite(Number(v)) && Number(v) > 0))))
      throw Error('请填写正数金额');
    const line = new RegExp('^[ \\t]*(?:export[ \\t]+)?' + k + '[ \\t]*=.*$', 'gm');
    content = line.test(content) ? content.replace(line, () => `${k}=${v}`) : `${content}\n${k}=${v}\n`;
    updated = true;
  }
  if (updated) {
    const temp = file + '.' + randomUUID();
    try {
      writeFileSync(temp, content, { mode: 0o600, flag: 'wx' });
      renameSync(temp, file);
    } finally { rmSync(temp, { force: true }); }
    refreshSettings();
  }
  return settings();
}

export type WorkbenchSettings = ReturnType<typeof settings>;
