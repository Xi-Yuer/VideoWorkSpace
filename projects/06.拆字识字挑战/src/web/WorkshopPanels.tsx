import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Settings2, X } from 'lucide-react';

export type Provider = 'local' | 'bailian' | 'volcengine';
export type Settings = {
  deepseekModel: string;
  deepseekReady: boolean;
  imageProvider: Provider;
  voiceProvider: Provider;
  speaker: string;
  speakers: Record<Provider, [string, string][]>;
  budget: string;
  spent: number;
  ready: Record<string, boolean>;
  volcImagePrice?: string;
  volcVoicePrice?: string;
};
export type SettingsPatch = Partial<Pick<Settings,
  'deepseekModel' | 'imageProvider' | 'voiceProvider' | 'speaker' | 'budget' | 'volcImagePrice' | 'volcVoicePrice'
> & Record<'deepseekKey' | 'bailianKey' | 'arkKey' | 'volcKey', string>>;
export type Notice = { kind: 'error' | 'note'; text: string };
export const providers: Record<Provider, string> = {
  local: '本机',
  bailian: '阿里云百炼',
  volcengine: '火山引擎',
};

export function Feedback({ notice }: { notice: Notice | null }) {
  if (!notice) return null;
  return <div className={`feedback ${notice.kind}`} role={notice.kind === 'error' ? 'alert' : 'status'}>{notice.text}</div>;
}

export function Modal({ title, children, onClose, busy, wide = false }: {
  title: string;
  children: ReactNode;
  onClose: () => void;
  busy: boolean;
  wide?: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    element.showModal();
    return () => element.close();
  }, []);

  return (
    <dialog
      ref={dialog}
      className={`dialog ${wide ? 'dialog-wide' : ''}`}
      aria-label={title}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onClose();
      }}
    >
      <div className="dialog-heading row">
        <h2>{title}</h2>
        <button type="button" className="icon-button" disabled={busy} onClick={onClose} aria-label="关闭"><X /></button>
      </div>
      {children}
    </dialog>
  );
}

export function SettingsPanel({ settings, busy, notice, onSave }: {
  settings: Settings;
  busy: boolean;
  notice: Notice | null;
  onSave: (patch: SettingsPatch) => void;
}) {
  const [changes, setChanges] = useState<SettingsPatch>({});
  const [customSpeaker, setCustomSpeaker] = useState(false);
  const live = { ...settings, ...changes };
  const voiceOptions = settings.speakers[live.voiceProvider] ?? [];
  const listedSpeaker = voiceOptions.some(([id]) => id === live.speaker);
  const allowCustom = live.voiceProvider === 'volcengine';
  const showCustom = allowCustom && (customSpeaker || (!!live.speaker && !listedSpeaker));
  const budgetInvalid = changes.budget !== undefined &&
    (!changes.budget.trim() || !Number.isFinite(Number(changes.budget)) || Number(changes.budget) < 0);
  const deepseekModels = ['deepseek-flash', 'deepseek-v4-pro'];
  const bailian = live.imageProvider === 'bailian' || live.voiceProvider === 'bailian';
  const imageReady = live.imageProvider === 'local' || (live.imageProvider === 'bailian'
    ? settings.ready.bailian || live.bailianKey : settings.ready.ark || live.arkKey);
  const voiceReady = live.voiceProvider === 'local' || (live.voiceProvider === 'bailian'
    ? settings.ready.bailian || live.bailianKey : settings.ready.volc || live.volcKey);
  const keyField = (field: 'deepseekKey' | 'bailianKey' | 'arkKey' | 'volcKey', label: string) => (
    <label className="field">
      <span>{label}</span>
      <input type="password" autoComplete="new-password" value={live[field] ?? ''}
        placeholder="留空保留现值" onChange={(event) => setChanges({ ...changes, [field]: event.target.value })} />
    </label>
  );

  return (
    <form className="settings-form" onSubmit={(event) => {
      event.preventDefault();
      if (!busy && !budgetInvalid) onSave(changes);
    }}>
      <p>设置与工作区内其他栏目共享。密钥只保存在本机，不会回显；系统环境变量优先。</p>
      <fieldset disabled={busy}>
        <h3>字题生成</h3>
        <label className="field">
          <span>DeepSeek 模型 <span className={`chip ${settings.deepseekReady ? 'good' : ''}`}>{settings.deepseekReady ? '已配置' : '未配置'}</span></span>
          <select value={live.deepseekModel} onChange={(event) => setChanges({ ...changes, deepseekModel: event.target.value })}>
            {!deepseekModels.includes(live.deepseekModel) && <option value={live.deepseekModel}>{live.deepseekModel}（当前配置）</option>}
            {deepseekModels.map((model) => <option key={model} value={model}>{model}</option>)}
          </select>
        </label>
        {keyField('deepseekKey', 'DeepSeek 密钥')}
        <h3>预览素材</h3>
        <div className="form-grid">
          <label className="field">
            <span>背景来源 {!imageReady && <small>未配置凭据</small>}</span>
            <select value={live.imageProvider} onChange={(event) => setChanges({ ...changes, imageProvider: event.target.value as Provider })}>
              {Object.entries(providers).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
            </select>
          </label>
          <label className="field">
            <span>语音来源 {!voiceReady && <small>未配置凭据</small>}</span>
            <select value={live.voiceProvider} onChange={(event) => {
              const voiceProvider = event.target.value as Provider;
              setCustomSpeaker(false);
              setChanges({ ...changes, voiceProvider, speaker: settings.speakers[voiceProvider]?.[0]?.[0] ?? '' });
            }}>
              {Object.entries(providers).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
            </select>
          </label>
          <label className="field">
            <span>音色</span>
            <select value={showCustom ? '__custom' : live.speaker} onChange={(event) => {
              if (event.target.value === '__custom') {
                setCustomSpeaker(true);
                setChanges({ ...changes, speaker: '' });
              } else {
                setCustomSpeaker(false);
                setChanges({ ...changes, speaker: event.target.value });
              }
            }}>
              {!showCustom && !listedSpeaker && <option value="">默认音色</option>}
              {voiceOptions.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
              {allowCustom && <option value="__custom">自定义音色</option>}
            </select>
          </label>
          {showCustom && (
            <label className="field">
              <span>音色 ID</span>
              <input required value={live.speaker} placeholder="填写火山引擎音色 ID" onChange={(event) => setChanges({ ...changes, speaker: event.target.value })} />
            </label>
          )}
          {bailian && keyField('bailianKey', '百炼密钥')}
          {live.imageProvider === 'volcengine' && keyField('arkKey', '火山引擎图片密钥')}
          {live.voiceProvider === 'volcengine' && keyField('volcKey', '火山引擎语音密钥')}
        </div>
        <h3>用量预算</h3>
        <label className="field">
          <span>累计预算（元）<small>已预留 ¥{settings.spent.toFixed(2)}</small></span>
          <input type="number" min="0" step="any" aria-invalid={budgetInvalid} value={live.budget} onChange={(event) => setChanges({ ...changes, budget: event.target.value })} />
        </label>
        {budgetInvalid && <p className="hint">累计预算须为非负数；设为 0 会停用新的计费请求。</p>}
        {(live.imageProvider === 'volcengine' || live.voiceProvider === 'volcengine') && <div className="form-grid prices">
          {live.imageProvider === 'volcengine' && <label className="field">
            <span>火山引擎图片单价（元／张）</span>
            <input type="number" min="0" step="any" value={live.volcImagePrice ?? ''} onChange={(event) => setChanges({ ...changes, volcImagePrice: event.target.value })} />
          </label>}
          {live.voiceProvider === 'volcengine' && <label className="field">
            <span>火山引擎语音单价（元／万字符）</span>
            <input type="number" min="0" step="any" value={live.volcVoicePrice ?? ''} onChange={(event) => setChanges({ ...changes, volcVoicePrice: event.target.value })} />
          </label>}
        </div>}
        <Feedback notice={notice} />
        <button type="submit" className="button primary" disabled={budgetInvalid || !Object.keys(changes).length}><Settings2 /> 保存模型设置</button>
      </fieldset>
    </form>
  );
}
