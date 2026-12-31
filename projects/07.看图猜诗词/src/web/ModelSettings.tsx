import React, { useEffect, useRef, useState } from 'react';
import { Save, Volume2, X } from 'lucide-react';
import type { WorkbenchSettings } from './settings';

export function ModelSettings({
  data,
  close,
  save,
  preview,
}: {
  data: WorkbenchSettings;
  close: () => void;

  save: (edits: Record<string, string>) => Promise<void>;
  preview: (provider: string, speaker: string) => Promise<string>;
}) {
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [audio, setAudio] = useState('');
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  const value = (key: string) => edits[key] ?? data.cfg[key] ?? '';
  const voice = data.voice;
  const voices = data.voiceCatalog[voice];
  const speaker = value('VOICE_SPEAKER');
  const known = voices.some(([id]) => id === speaker);
  const locked = (key: string) => data.locked.includes(key);
  function field(label: string, key: string, options?: readonly (readonly string[])[]) {
    const update = (next: string) => {
      if (key === 'VOICE_SPEAKER') setAudio('');
      setEdits((old) => ({ ...old, [key]: next }));
    };
    return (
      <label className="setting">
        {label}
        {locked(key) && '（终端配置）'}
        {options ? (
          <select value={value(key)} disabled={locked(key)} onChange={(e) => update(e.target.value)}>
            {options.map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        ) : (
          <input
            value={value(key)}
            type={key.endsWith('_KEY') ? 'password' : 'text'}
            disabled={locked(key)}
            placeholder={data.keys[key] ? '已配置，留空保留' : key}
            autoComplete="off"
            onChange={(e) => update(e.target.value)}
          />
        )}
      </label>
    );
  }
  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (e) {
      setError(e instanceof Error ? e.message : '操作未完成');
    } finally {
      setBusy(false);
    }
  }
  return (
    <dialog
      ref={dialog}
      className="modal model-settings"
      aria-labelledby="model-title"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void run(() => save(edits));
        }}
      >
        <div className="row">
          <h2 id="model-title">模型设置</h2>
          <button type="button" className="icon" aria-label="关闭" onClick={close} disabled={busy}>
            <X />
          </button>
        </div>
        <p>工作区内共用根目录 .env；独立运行时写入本项目。已保存的密钥不回传页面。</p>
        <fieldset disabled={busy}>
          <h3>选题与主持台词</h3>
          {field('DeepSeek 模型', 'DEEPSEEK_MODEL', [
            ['deepseek-flash', 'DeepSeek Flash'],
            ['deepseek-v4-pro', 'DeepSeek V4 Pro'],
          ])}
          {field('DeepSeek API Key', 'DEEPSEEK_API_KEY')}
          <h3>背景与声音</h3>
          <div className="pair">
            <p>题图与封面底图 · 火山引擎方舟</p>
            <p>配音 · 火山引擎豆包语音</p>
          </div>
          <div className="voice-row">
            {field(
              '音色',
              'VOICE_SPEAKER',
              known ? voices : [[speaker, speaker ? `${speaker}（自定义）` : '输入音色 ID'], ...voices],
            )}
            <button
              type="button"
              className="small"
              disabled={!speaker}
              onClick={() =>
                void run(async () => {
                  setAudio('');
                  setAudio(await preview(voice, speaker));
                })
              }
            >
              <Volume2 />
              试听
            </button>
          </div>
          <label className="setting">
            控制台音色 ID（可选）
            <input
              value={known ? '' : speaker}
              placeholder="列表没有时粘贴 voice_type"
              autoComplete="off"
              disabled={locked('VOICE_SPEAKER')}
              onChange={(e) => {
                setAudio('');
                const next = e.target.value.trim() || data.voiceDefaults[voice];
                setEdits((old) => ({ ...old, VOICE_SPEAKER: next }));
              }}
            />
          </label>
          {audio && <audio key={audio} src={audio} controls autoPlay />}
          <p>试听使用当前所选音色和已保存的凭据；云端试听计入本机预算。</p>
          <h3>服务凭据</h3>
          <details open>
            <summary>火山引擎 · 方舟图片与豆包语音</summary>
            <p>生图和配音分别填写对应服务的密钥，直接粘贴密钥原文，无需 Bearer 前缀。</p>
            {field('方舟生图 API Key（ARK_API_KEY）', 'ARK_API_KEY')}
            {field('题图模型 ID', 'ARK_IMAGE_MODEL')}
            {field('图片单价（元 / 张）', 'VOLC_IMAGE_CNY')}
            {field('豆包语音 API Key（VOLC_SPEECH_API_KEY）', 'VOLC_SPEECH_API_KEY')}
            {field('语音单价（元 / 万字符）', 'VOLC_TTS_PER_10K_CNY')}
          </details>
          {field('本机累计预估上限（元）', 'BUDGET_CNY')}
          <p>累计预留 ¥{data.spent.toFixed(4)}，实际费用以平台账单为准。</p>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <button className="primary wide" type="submit">
            <Save />
            保存设置
          </button>
        </fieldset>
      </form>
    </dialog>
  );
}
