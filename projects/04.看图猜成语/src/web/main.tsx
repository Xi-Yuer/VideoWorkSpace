import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Player, type PlayerRef } from '@remotion/player';
import { Archive, Feather, ListChecks, Play, Plus, Settings2, Trash2 } from 'lucide-react';
import { Quiz } from '../components/Quiz';
import { geometry, lowerBackgroundWash } from '../components/geometry';
import { coverFrame, type Movie } from '../timeline';
import type { Episode, Question } from '../pipeline/content';
import type { Illustration, Style } from '../pipeline/illustrations';
import { BackgroundPicker, type BackgroundAction, type Backgrounds } from './BackgroundPicker';
import { ContentReview } from './ContentReview';
import { ModelSettings, providerName } from './ModelSettings';
import type { HostCopy, HostDraft, HostMode, VoiceMode } from './host';
import type { WorkbenchSettings } from './settings';
import './style.css';

type State = { episodes: Episode[]; drafts: string[]; styles: Style[]; config: WorkbenchSettings;
  demos: Record<string, Record<string, { idiom: string; file: string }>> };
type Preview = { token: string; movie: Movie; reused: boolean };
type Result = { dir: string; status: string };
type ImageFailure = { id: string; error: string };
type Peek = 'countdown' | 'reveal' | 'revealDone' | 'cover';
const difficulty: Question['difficulty'][] = ['简单', '简单', '中等', '中等', '挑战'];
const stage = ['题单与插画', '主持台词', '预览与导出'];
const modeNames: Record<HostMode, string> = { sample: '示例稿', ai: 'AI 主持稿', reused: '往期台词', current: '本期台词' };
const media = (s?: string) => s && '/' + s.replace(/^\/?(public\/)?/, '');
const lastEpisodeKey = 'idiom-workbench-episode';
const rememberEpisode = (id?: string) => {
  try {
    if (id) localStorage.setItem(lastEpisodeKey, id);
    else localStorage.removeItem(lastEpisodeKey);
  } catch { /* Private mode still keeps saved files on disk. */ }
};
const rememberedEpisode = () => {
  try { return localStorage.getItem(lastEpisodeKey) ?? ''; }
  catch { return ''; }
};
const canvasY = (top: number) => `${top / 19.2}%`;
const issue = (id: string) => `第 ${id.match(/\d+$/)?.[0] ?? id} 期`;
const scriptInputs = (e?: Episode) => JSON.stringify([e?.opening, e?.closing, e?.items.map(q =>
  [q.id, q.idiom, q.pinyin, q.clue, q.hint, q.narration, q.shortMeaning])]);
const initialQuestion = (index: number): Question => ({
  id: `q${index + 1}`, idiom: '', pinyin: [], difficulty: difficulty[index], shortMeaning: '', meaning: '',
  example: '', source: '', sourceNote: '', clue: '', subjects: '', actions: '', setting: '', layers: '',
  imagePrompt: '', requiredElements: [], excludedElements: [], confusable: [], narration: '', hint: '',
});
const fields = [
  ['shortMeaning','短释义（只供口播）'], ['meaning','完整释义（视频展示）'], ['example','原创例句'],
  ['source','出处或核对来源'], ['sourceNote','核对说明（未核实请注明待核）'],
  ['clue','核心线索'], ['subjects','人物、动物与物体'], ['actions','动作与表情'],
  ['setting','场景'], ['layers','前景、中景、远景'],
] as const;
const lists = [['requiredElements','必须出现'], ['excludedElements','禁止出现'], ['confusable','易误猜成语（可留空）']] as const;
function EntryList({ label, entries, change }: { label: string; entries: string[]; change: (entries: string[]) => void }) {
  const [input, setInput] = useState<string>();
  return <label className="setting">{label}<input value={input ?? entries.join('、')} onBlur={()=>setInput(undefined)}
    onChange={event=>{
      const raw = event.target.value;
      setInput(raw);
      const next = raw.split(/[、，,；;]/).map(part=>part.trim()).filter(Boolean);
      if (JSON.stringify(next) !== JSON.stringify(entries)) change(next);
    }}/></label>;
}
const statusNames: Record<string,string> = { draft: '草稿', checked: '已核', archived: '已归档', success: '成功', reused: '已复用', failed: '失败', skipped: '跳过' };
const readFile = (file: File) => new Promise<string>((resolve, reject) => {
  if (file.size > 10 * 1024 * 1024) { reject(Error('图片不可超过 10 MB')); return; }
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
  reader.onerror = () => reject(Error('读取图片失败'));
  reader.readAsDataURL(file);
});
async function api<T = any>(route: string, body?: unknown): Promise<T> {
  const response = await fetch('/api/' + route, body === undefined ? undefined : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const value = await response.json();
  if (!response.ok) throw Error(value?.error || '请求未完成');
  return value;
}

function App() {
  const [state, setState] = useState<State>();
  const [episode, setEpisode] = useState<Episode>();
  const [snapshot, setSnapshot] = useState('');
  const [tab, setTab] = useState(0);
  const [index, setIndex] = useState(0);
  const [topic, setTopic] = useState('');
  const [gallery, setGallery] = useState<Illustration[]>([]);
  const [reviewNote, setReviewNote] = useState('');
  const [backgrounds, setBackgrounds] = useState<Backgrounds>();
  const [bgPrompt, setBgPrompt] = useState('');
  const [styleForm, setStyleForm] = useState<Partial<Style>>();
  const [host, setHost] = useState<HostDraft>();
  const [hostDirty, setHostDirty] = useState(false);
  const [past, setPast] = useState<{ id: string; opening: string; closing: string }[]>();
  const [pastChoice, setPastChoice] = useState({ opening: '', closing: '' });
  const [modelSettings, setModelSettings] = useState(false);
  const [search, setSearch] = useState('');
  const [history, setHistory] = useState<{idiom:string;episode:string}[]>();
  const [discarded, setDiscarded] = useState<string[]>();
  const [busy, setBusy] = useState('');
  const [production, setProduction] = useState<string|null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [quality, setQuality] = useState<'1080p'|'4k'>('4k');
  const [preview, setPreview] = useState<Preview>();
  const [quick, setQuick] = useState<Movie>();
  const [output, setOutput] = useState<Result>();
  const [batchId, setBatchId] = useState('workbench-batch');
  const [batchOffline, setBatchOffline] = useState(true);
  const [batchQuality, setBatchQuality] = useState<'1080p'|'4k'>('4k');
  const [batchEpisodes, setBatchEpisodes] = useState<string[]>([]);
  const [batchRows,setBatchRows] = useState<{id:string;status:string;dir?:string;error?:string}[]>([]);
  const [audio,setAudio] = useState<{ field: string; file: string }>();
  const productionTools = useRef<HTMLDialogElement>(null);
  const player = useRef<PlayerRef>(null);
  const stopAt = useRef<number|null>(null);
  const pendingSeek = useRef<{ index: number; mode: Peek } | null>(null);
  const questionEditor = useRef<HTMLDivElement>(null);
  const disabled = Boolean(busy || episode?.review === 'archived');
  const dirty = Boolean(episode && JSON.stringify(episode) !== snapshot);
  const q = episode?.items[index] ?? initialQuestion(index);
  const currentStyle = state?.styles.find(s => s.id === episode?.styleId) ?? state?.styles[0];
  const selected = gallery.find(img => img.id === q.imageId);
  const demo = (item?: Question) => {
    const row = episode && item && state?.demos[episode.id]?.[item.id];
    return row && row.idiom === item?.idiom ? row.file : undefined;
  };
  const imageKey = currentStyle?.provider === 'bailian' ? 'DASHSCOPE_API_KEY' : 'ARK_API_KEY';
  const voiceLabel = state ? `${providerName(state.config.voice)} · ${
    state.config.voiceCatalog[state.config.voice].find(([id]) => id === state.config.cfg.VOICE_SPEAKER)?.[1] ??
      state.config.cfg.VOICE_SPEAKER}` : '模型设置声线';
  const view = preview?.movie ?? quick;

  const refresh = async () => { const s = await api<State>('state'); setState(s); return s; };
  const refreshGallery = async () => setGallery(await api<Illustration[]>('illustrations', {}));
  useEffect(() => {
    void refresh().then(async s => {
      const last = rememberedEpisode();
      const found = (last && s.episodes.find(e => e.id === last))
        ?? (s.drafts.length ? s.episodes.find(e => e.id === s.drafts[0]) : undefined);
      if (found) await open(found, s.drafts.includes(found.id));
    }).catch(e => setError(e.message));
  }, []);
  useEffect(() => {
    if (!episode || episode.review === 'archived' || (!dirty && !hostDirty && snapshot !== '')) return;
    const body = JSON.stringify({ episode, ...(host ? { host } : {}) });
    const timer = setTimeout(() => {
      void api('draft-save', JSON.parse(body)).catch(() => {});
    }, 300);
    const flush = () => {
      void fetch('/api/draft-save', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: true,
      }).catch(() => {});
    };
    window.addEventListener('pagehide', flush);
    return () => { clearTimeout(timer); window.removeEventListener('pagehide', flush); };
  }, [episode, host, dirty, hostDirty, snapshot]);
  useEffect(() => {
    let active = true;
    const poll = () => {
      if (document.visibilityState === 'hidden') return;
      void api<{label:string|null}>('production').then(({label})=>{if(active)setProduction(label);}).catch(()=>{});
    };
    poll();
    const timer = setInterval(poll, 2500);
    return () => { active = false; clearInterval(timer); };
  }, []);
  useEffect(() => {
    if (!episode) return;
    let active = true;
    setBackgrounds(undefined); setBgPrompt('');
    void api<Backgrounds>('backgrounds', { id: episode.id, theme: episode.theme, inherit: snapshot === '' })
      .then(data => { if (active) { setBackgrounds(data); setBgPrompt(data.prompt); } })
      .catch(e => { if (active) setError(e.message); });
    return () => { active = false; };
  }, [episode?.id, episode?.theme]);
  function work(label: string, fn: () => Promise<void>) {
    setBusy(label); setError(''); setNotice('');
    void fn().catch(e => setError(e.message)).finally(() => setBusy(''));
  }
  function clearPreview() {
    stopAt.current = null; pendingSeek.current = null;
    setQuick(undefined); setPreview(undefined); setOutput(undefined);
  }
  function setDraft(e: Episode) {
    clearPreview();
    if (scriptInputs(e) !== scriptInputs(episode)) { setHost(undefined); setHostDirty(false); setAudio(undefined); }
    setEpisode({ ...e, review: e.review === 'archived' ? 'archived' : 'draft', reviewNote: '' });
  }
  function update(patch: Partial<Episode>, retainReview = false) {
    if (!episode) return;
    if (retainReview) setEpisode({ ...episode, ...patch });
    else setDraft({ ...episode, ...patch });
  }
  function replace(i: number, patch: Partial<Question>) {
    if (!episode) return;
    const items = Array.from({length: 5}, (_, j) => episode.items[j] ?? initialQuestion(j));
    const before = items[i];
    items[i] = { ...before, ...patch };
    if (patch.idiom !== undefined && before.idiom !== patch.idiom) {
      if (patch.synonyms === undefined) delete items[i].synonyms;
      if (patch.antonyms === undefined) delete items[i].antonyms;
    }
    if ((patch.idiom !== undefined && before.idiom !== patch.idiom) ||
        (patch.imagePrompt !== undefined && before.imagePrompt !== patch.imagePrompt) ||
        (patch.requiredElements !== undefined && patch.requiredElements.join('\n') !== before.requiredElements.join('\n')) ||
        (patch.excludedElements !== undefined && patch.excludedElements.join('\n') !== before.excludedElements.join('\n'))) {
      delete items[i].imageId;
    }
    update({ items });
  }
  async function open(e: Episode, isNew = false) {
    setEpisode(e); setSnapshot(isNew ? '' : JSON.stringify(e)); setTab(0); setIndex(0);
    setReviewNote(e.reviewNote ?? '');
    setTopic(''); setStyleForm(undefined); setHost(undefined); setHostDirty(false); setAudio(undefined); clearPreview();
    rememberEpisode(e.id);
    const [images, progress] = await Promise.all([
      api<Illustration[]>('illustrations', {}),
      api<{draft: HostDraft | null; preview: Preview | null; output: Result | null}>('host-progress', { id: e.id }),
    ]);
    setGallery(images);
    if (progress?.draft) setHost(progress.draft);
    if (progress?.preview) setPreview(progress.preview);
    if (progress?.output) { setOutput(progress.output); setTab(2); }
  }
  async function saveNow() {
    const saved = await api<Episode>('save', { episode });
    setEpisode(saved); setSnapshot(JSON.stringify(saved)); rememberEpisode(saved.id); await refresh(); return saved;
  }
  function modelGenerateEpisode(theme?: string) {
    work(theme ? 'DeepSeek 定向选题…' : 'DeepSeek 选题…', async () => {
      setDraft(await api<Episode>('draft', { episode, topic: theme }));
      setNotice('AI 结果已载入草稿。可直接补齐或修改，再保存本期。');
    });
  }
  function modelGenerate(selection: number, fill: boolean) {
    work(fill ? '补全本题…' : '替换本题…', async () => {
      const drafted = await api<Question>('question', { episode, index: selection, idiom: fill ? q.idiom : undefined });
      replace(selection, { ...drafted, id: q.id, imageId: undefined });
      setNotice('AI 结果已载入本题。可直接编辑，无需重新生成整题。');
    });
  }
  function rewriteStoryboard() {
    if (q.imageId && !confirm('改写后的提示词若有变化，会取消当前选图；历史版本仍保留。继续？')) return;
    work('按成语典故或典型情境改写分镜…', async () => {
      const scene = await api<Pick<Question, 'clue' | 'subjects' | 'actions' | 'setting' | 'layers' | 'imagePrompt' |
        'requiredElements' | 'excludedElements' | 'hint'>>('storyboard', { episode, index });
      replace(index, scene);
      setNotice('AI 分镜已载入，尚未生图。可直接修改描述，再生成题图。');
      document.getElementById('question-storyboard')?.setAttribute('open', '');
      document.getElementById('question-image-prompt')?.scrollIntoView({ block: 'center' });
    });
  }
  function chooseImage(img: Illustration) {
    const item = episode?.items[index];
    if (!episode || img.idiom !== item?.idiom || img.styleId !== currentStyle?.id || img.id === item.imageId) return;
    const items = episode.items.map((row, i) => i === index ? { ...row, imageId: img.id } : row);
    setDraft({ ...episode, styleId: img.styleId, items });
  }
  function applyStyle(styleId: string) {
    if (!episode || styleId === currentStyle?.id) return;
    update({ styleId, items: episode.items.map(item => ({ ...item, imageId: undefined })) });
  }

  function saveReview(review: 'checked'|'draft') {
    work('保存内容审核…', async () => {
      const saved = await api<Episode>('content-review', { episode, review, note: reviewNote });
      setEpisode(saved); setSnapshot(JSON.stringify(saved)); setReviewNote(saved.reviewNote ?? '');
      clearPreview(); await refresh();
      setNotice(review === 'checked' ? '已保存内容审核结论' : '已保存为待核');
    });
  }
  function generateImage(variation = false) {
    work('生成这道题的插画…', async () => {
      const request = { episode, question: q.id, variation };
      const { cny } = await api<{ cny: number }>('image-quote', request);
      if (cny > 0 && !window.confirm(`预计新增 ${Number(cny).toFixed(2)} 元，生成这张题图？`)) return;
      const img = await api<Illustration>('image-generate', request);
      chooseImage(img); await refreshGallery();
      setNotice(`第 ${index + 1} 题已选用${img.checked ? '已核' : '待核'}题图。保存本期即可保留选择。`);
    });
  }
  function fillImages() {
    work('补齐未选用的题图…', async () => {
      const { cny, count, failures } = await api<{ cny: number; count: number; failures: ImageFailure[] }>('fill-quote', { episode });
      if (count === 0) {
        if (failures.length) setError(failures.map(f => `${f.id}：${f.error}`).join('；'));
        else setNotice('五道题都已选图，无需再生成。');
        return;
      }
      if (cny > 0 && !confirm(`为 ${count} 道题补图，预计新增 ¥${cny.toFixed(2)}，继续？`)) return;
      const result = await api<{ episode: Episode; failures: ImageFailure[] }>('fill-images', { episode });
      const added = result.episode.items.filter((item, i) => item.imageId &&
        episode?.items[i]?.imageId !== item.imageId).length;
      if (added > 0) {
        setDraft(result.episode); await refreshGallery();
        setNotice(`已为 ${added} 道题选图，请核验后保存本期。`);
      }
      if (result.failures.length) setError(result.failures.map(f => `${f.id}：${f.error}`).join('；'));
    });
  }
  function backgroundAction(action: BackgroundAction, picture?: string, variation = false) {
    if (!episode) return;
    work('处理封面背景…', async () => {
      if (action === 'generate' && state?.config.image !== 'local' &&
          !confirm(`生成背景${backgrounds?.price ? `，预计 ¥${backgrounds.price}` : ''}？`)) return;
      if (action === 'delete' && !confirm('从本期移出这张背景？图库副本保留。')) return;
      const request = { action, picture, variation, id: episode.id, theme: episode.theme, prompt: bgPrompt };
      if (action === 'default-prompt') { setBgPrompt((await api<{prompt:string}>('background', request)).prompt); return; }
      const updated = await api<Backgrounds>('background', request);
      if (updated.selected !== backgrounds?.selected) clearPreview();
      setBackgrounds(updated); setBgPrompt(updated.prompt);
    });
  }
  function generateHost(mode: HostMode) {
    if (!episode) return;
    work(mode === 'ai' ? '生成主持稿…' : '读取主持稿…', async () => {
      const e = dirty ? await saveNow() : episode;
      const draft = await api<HostDraft>('host-draft', { id: e.id, mode, ...pastChoice,
        ...(mode==='reused' && host ? {copy:host.copy, voiceMode:host.voiceMode} : {}),
      });
      setHost(draft); setHostDirty(false); setAudio(undefined); setPast(undefined); clearPreview(); setTab(1);
    });
  }
  function openPast() {
    if (!episode) return;
    work('读取往期台词…', async () => {
      if (dirty) await saveNow();
      setPast(await api('past-scripts', { id: episode.id }));
      setPastChoice({ opening:'', closing:'' });
    });
  }
  function editHost(copy: HostCopy) {
    if (!host) return;
    setHost({ ...host, copy }); setHostDirty(true); setAudio(undefined); clearPreview();
  }
  function changeVoice(voiceMode: VoiceMode) {
    if (!host || host.voiceMode === voiceMode) return;
    setHost({ ...host, voiceMode }); setHostDirty(true); setAudio(undefined); clearPreview();
  }
  function synthesize() {
    if (!episode || !host) return;
    work('合成配音并预览…', async () => {
      const e = dirty ? await saveNow() : episode;
      const request = { id: e.id, copy: host.copy, mode: host.mode, voiceMode: host.voiceMode };
      const quote = await api<{ missing: string[]; problems: string[]; cny: number; token: string }>('quote', request);
      if (quote.missing.length) throw Error('请先选择或导入题图：' + quote.missing.join('、'));
      if (quote.problems.length) throw Error(quote.problems.join('；'));
      if (quote.cny > 0 && !confirm(`合成配音预计新增 ¥${quote.cny.toFixed(4)}，继续？`)) return;
      const result = await api<Preview>('preview', { ...request, quote: quote.token });
      setAudio(undefined); setPreview(result);
      setHostDirty(false); setTab(2);
      setNotice(result.reused ? '已恢复本期预览' : '配音已合成，可按台词定位预览');
    });
  }
  useEffect(() => {
    const active = player.current;
    if (!active) return;
    const stop = ({ detail }: { detail: { frame: number } }) => {
      if (stopAt.current !== null && detail.frame >= stopAt.current) {
        stopAt.current = null; active.pause();
      }
    };
    active.addEventListener('frameupdate', stop);
    return () => active.removeEventListener('frameupdate', stop);
  }, [view]);
  function seek(movie: Movie, i: number, mode: Peek) {
    const scene = movie.scenes[i];
    if (!scene) return;
    stopAt.current = mode === 'reveal' ? Math.min(scene.transition - 1, scene.meaning + 24) : null;
    const at = mode === 'cover' ? coverFrame(movie) : mode === 'revealDone'
      ? Math.min(scene.transition - 1, scene.meaning + 16) : scene[mode];
    player.current?.seekTo(at);
    if (mode === 'reveal') player.current?.play();
    else player.current?.pause();
  }
  useLayoutEffect(() => {
    if (view && pendingSeek.current) {
      const { index, mode } = pendingSeek.current;
      pendingSeek.current = null;
      seek(view, index, mode);
    }
  }, [view]);
  function selectQuestion(i: number) {
    setIndex(i);
    if (view) seek(view, i, 'countdown');
  }
  function quickSeek(i: number, mode: Peek) {
    if (view?.scenes[i]) { seek(view, i, mode); return; }
    work('生成无声画面预览…', async () => {
      const movie = await api<Movie>('silent', { episode });
      pendingSeek.current = { index: i, mode };
      setQuick(movie);
    });
  }
  const text = (name: string, value: string, onChange: (v:string) => void, multiline = false) =>
    <label className="setting" key={name}>{name}{multiline ? <textarea value={value || ''} onChange={e => onChange(e.target.value)} />
      : <input value={value ?? ''} onChange={e => onChange(e.target.value)} />}</label>;
  const btn = (label: string, fn: () => void, primary = false, off = false) =>
    <button type="button" className={primary ? 'primary' : 'small'} onClick={fn} disabled={Boolean(busy || off)}>{label}</button>;
  const outputLinks = (dir: string) => <div className="tools wrap">
    <a className="download" href={media(`${dir}/video.mp4`)} download>下载本期 MP4</a>
    <a className="small" href={media(`${dir}/cover.jpg`)} download>下载封面</a>
    <a className="small" href={media(`${dir}/caption.txt`)} download>发布文案</a>
  </div>;
  const messages = <div aria-live="polite">
    {busy && <div className="note">{busy}</div>}{error && <div className="error">{error}</div>}
    {notice && <div className="note">{notice}</div>}
    {!busy && production && <div className="note">后台正在「{production}」，新的合成或导出会排队。</div>}
  </div>;

  return <>
    <header><div className="bar">
      <div className="brand"><span className="seal"><Feather aria-hidden="true"/></span>看图猜成语 <i/><span className="muted">视频制作台</span></div>
      <div className="tools">
        <button type="button" className="small" disabled={Boolean(busy) || !state} onClick={() => setModelSettings(true)}>
          <Settings2 aria-hidden="true"/>模型设置
        </button>
        <button type="button" className="small" disabled={Boolean(busy)} onClick={() => productionTools.current?.showModal()}>
          <ListChecks aria-hidden="true"/>制作工具
        </button>
      </div>
    </div></header>
    {!episode ? <main className="episode-home">
      <div className="row">
        <h1>期列表 <small>共 {state?.episodes.length ?? 0} 期</small></h1>
        <button type="button" className="primary" disabled={Boolean(busy)}
          onClick={() => work('新建期…', async () => open(await api('new', {}), true))}><Plus aria-hidden="true"/>新建一期</button>
      </div>
      {messages}
      <ul className="episode-list">{[...(state?.episodes ?? [])].reverse().map(e => <li key={e.id}>
        <button type="button" className="episode-main" title={e.title} disabled={Boolean(busy)}
          onClick={() => work('读取本期素材…', () => open(e, state?.drafts.includes(e.id)))}>
          <b>{issue(e.id)}</b>
          <span className={'status ' + e.review}>{state?.drafts.includes(e.id) ? '未保存' : statusNames[e.review]}</span>
          <em>{e.items.map(q => q.idiom).filter(Boolean).join('、') || '（空题单）'}</em>
        </button>
        {e.review !== 'archived' && <div className="episode-actions">
          <button type="button" className="plain" disabled={Boolean(busy)} onClick={() => {
            if (confirm('归档后锁定题单，确认归档？'))
              work('归档…', async () => { await api('archive', {id:e.id}); await refresh(); });
          }}><Archive aria-hidden="true"/>归档</button>
          <button type="button" className="plain danger" disabled={Boolean(busy)} onClick={() => {
            if (confirm(`删除 ${e.id} 的题单？既有成片和素材仍会保留。`))
              work('删除题单…', async () => {
                await api('delete', {id:e.id});
                if (rememberedEpisode() === e.id) rememberEpisode();
                setBatchEpisodes(ids => ids.filter(id => id !== e.id));
                await refresh();
              });
          }}><Trash2 aria-hidden="true"/>删除</button>
        </div>}
      </li>)}</ul>
      {state && !state.episodes.length && <p>还没有期，先新建一期。</p>}
    </main> : <main>
      <section>
        <div className="row toolbar"><button type="button" className="plain" disabled={Boolean(busy)} onClick={() => {
          if ((!dirty && !hostDirty && reviewNote === (episode.reviewNote ?? '')) ||
              confirm('未保存的修改将丢失，返回期列表？')) { rememberEpisode(); setEpisode(undefined); setError(''); setNotice(''); }
        }}>‹ 全部期数</button><span className="status">{episode.id} · {dirty ? '未保存' : statusNames[episode.review]}</span></div>
        <div className="panel">
          <nav>{stage.map((label,i) => <button key={label} type="button" className={tab===i?'on':''} disabled={Boolean(busy)}
            onClick={() => { setTab(i); if (i !== 1) setAudio(undefined); }}><b>{i+1}</b>{label}</button>)}</nav>
          <fieldset>
          {messages}
          {tab === 0 && <>
            <div className="row gap">
              <h3>期题与选题</h3>
              <div className="tools wrap">
                {btn('逐题插画',()=>document.getElementById('question-images')?.scrollIntoView())}
                {btn('封面与背景',()=>document.getElementById('background-picker')?.scrollIntoView())}
                {btn('内容审核',()=>document.getElementById('content-review')?.scrollIntoView())}
              </div>
            </div>
            <fieldset disabled={disabled} className="inner-fields">
              <div className="pair">{text('视频标题',episode.title,title=>update({title}))}{text('主题选题关键词',topic,setTopic)}</div>
              <div className="tools wrap">
                {btn('AI 随机五题', () => modelGenerateEpisode())}
                {btn('按主题生成', () => modelGenerateEpisode(topic), false, !topic.trim())}
                <label className="quality">背景主题 <select value={episode.theme} onChange={e => update({theme:e.target.value as Episode['theme']})}>
                  <option value="ink-paper">浅色水墨</option><option value="dark-scroll">暗金书卷</option>
                </select></label>
              </div>
            </fieldset>
              <div className="picture-strip">{difficulty.map((d,i)=> {
                const item = episode.items[i], img = gallery.find(p => p.id===item?.imageId);
                const file = img?.file ?? demo(item);
                return <button key={i} type="button" className={i===index?'picked':''} aria-pressed={i===index}
                  disabled={Boolean(busy)} onClick={()=>selectQuestion(i)}>
                  {file ? <img src={media(file)} alt={`第 ${i+1} 题${img ? '选图' : '示例图'}`} /> : <span className="missing-pic">待选题图</span>}
                  <span>{item?.idiom || `第 ${i+1} 题`} · {d}{!img && file ? ' · 示例图' : ''}</span>
                </button>;
              })}</div>
            <fieldset disabled={disabled} className="inner-fields">
              <div className="pair" ref={questionEditor}>
                {text('成语标准写法',q.idiom,idiom=>replace(index,{idiom}))}
                {text('带声调拼音（空格分隔）',q.pinyin.join(' '),pinyin=>replace(index,{pinyin:pinyin.split(/\s/)}))}
              </div>
              <div className="tools wrap">{btn('AI 补全本题',()=>modelGenerate(index,true),false,!q.idiom)}
                {btn('AI 换一题',()=>modelGenerate(index,false))}
                {btn('丢弃这个成语',()=>work('记录丢弃的成语…', async () => {
                  if (!q.idiom.trim()) throw Error('请先填写要丢弃的成语');
                  if (!confirm(`丢弃「${q.idiom}」？之后生成新成语时会把这个成语交给 AI，要求不再生成。`)) return;
                  const list = await api<string[]>('discard', { idiom: q.idiom });
                  setDiscarded(list);
                  replace(index, { ...initialQuestion(index), id: q.id });
                  setNotice(`已丢弃「${q.idiom}」。后续生成会避开它，可用「AI 换一题」补上新题。`);
                }),false,!q.idiom.trim())}</div>
              <details id="question-storyboard"><summary>释义、出处与分镜</summary>
                <div className="pair">{fields.map(([key,label])=>text(label,q[key],v=>replace(index,{[key]:v}),true))}</div>
                <div className="pair">{([['synonyms','近义词'], ['antonyms','反义词']] as const).map(([key,label]) =>
                  text(`${label}（用顿号分隔，没有就留空）`,(q[key] ?? []).join('、'),v=>replace(index,{[key]:v.split(/[、，,;\n；]/)})))}</div>
                <div className="pair">{lists.map(([key,label])=><EntryList key={`${episode.id}:${index}:${key}`} label={label}
                  entries={q[key]} change={value=>replace(index,{[key]:value})}/>)}</div>
                <div id="question-image-prompt">{text('本题生图描述（只写画面内容）',q.imagePrompt,v=>replace(index,{imagePrompt:v}),true)}</div>
              </details>
              <h3 id="question-images">第 {index + 1} 题 · 插画</h3>
              <label className="setting">本期画风版本<select value={currentStyle?.id||''} onChange={e=>{
                  if (episode.items.some(q=>q.imageId) && !confirm('切换风格会取消当前五张题图的选择，历史版本仍保留。继续？')) return;
                  applyStyle(e.target.value);
                }}>{state?.styles.map(s=><option key={s.id} value={s.id}>{s.name} · {providerName(s.provider)} · {s.model}</option>)}</select></label>
              <details><summary>管理画风版本</summary>
                <p>同一期锁定一个画风版本。新版本不会改动历史版本的题图。</p>
                {!styleForm && btn('从当前风格创建新版本',()=>setStyleForm({...currentStyle,name:(currentStyle?.name||'国风绘本')+' · 新版'}))}
                {styleForm && <>
                  {text('版本名称',styleForm.name||'',name=>setStyleForm({...styleForm,name}))}
                  <label className="setting">固定插画模型<select value={styleForm.model || ''} onChange={e=>{
                    const target=state?.config.imageCapabilities.find(c=>c.model===e.target.value);
                    setStyleForm({...styleForm,...(target ?? {provider:'local',model:'upload-only',size:'4:3',reference:undefined}),
                      reference:target?.reference?styleForm.reference:undefined});
                  }}>
                    <option value="upload-only">本机上传（不生图）</option>
                    {state?.config.imageCapabilities.map(c=><option key={c.model} value={c.model}>{c.provider} · {c.model} · {c.size}</option>)}
                  </select></label>
                  {text('固定风格提示词',styleForm.positive||'',positive=>setStyleForm({...styleForm,positive}),true)}
                  {text('固定负面提示词',styleForm.negative||'',negative=>setStyleForm({...styleForm,negative}),true)}
                  {text('已上传参考图编号',styleForm.reference||'',reference=>setStyleForm({...styleForm,reference}))}
                  <label className="file-button">上传参考图<input type="file" accept="image/png,image/jpeg,image/webp" onChange={e=>{
                    const input=e.currentTarget,file=input.files?.[0];input.value='';if(!file)return;
                    work('保存参考图…', async()=> {const {id}=await api('reference',{data:await readFile(file)});setStyleForm({...styleForm,reference:id});});
                  }}/></label>
                  {btn('保存并应用新版本',()=>{
                    if (episode.items.some(item=>item.imageId) && !confirm('应用新版本会清空本期选图，历史图仍保留。继续？')) return;
                    work('保存画风版本…',async()=>{
                      const style = await api<Style>('style',{style:{...styleForm,id:undefined}});
                      await refresh(); applyStyle(style.id); setStyleForm(undefined);
                      setNotice('已应用新画风版本，可先生成一张代表图。');
                    });
                  },true)}
                </>}
              </details>
              <div className="tools wrap">
                {btn('AI 改写生图提示词',rewriteStoryboard,false,!q.idiom.trim())}
                {currentStyle?.provider === 'local' ? <p>本机画风仅支持上传或复用，不调用生图 API。</p> : <>
                  {btn('生成题图',()=>generateImage(),true,!q.idiom || !q.imagePrompt.trim())}
                  {selected && btn('重新生成题图',()=>generateImage(true),false,!q.imagePrompt.trim())}
                  {btn('补齐未选题图',fillImages,false,episode.items.length !== 5 || episode.items.some(item=>!item.idiom))}
                </>}
                <label className="file-button">上传题图<input type="file" accept="image/png,image/jpeg,image/webp"
                  disabled={!q.idiom} onChange={e=>{
                  const input=e.currentTarget, file=input.files?.[0]; input.value=''; if (!file) return;
                  work('导入这道题的插画…',async()=>{
                    const img = await api<Illustration>('image-upload',{episode,question:q.id,data:await readFile(file)});
                    chooseImage(img); await refreshGallery(); setNotice('已选用上传的题图，请核验后保存本期。');
                  });
                }}/></label>
                {selected&&btn(selected.checked?'撤销题图核验':'标记无字且线索准确',()=>work('记录题图核验…',async()=>{
                  await api('image-review',{id:selected.id,checked:!selected.checked}); clearPreview(); await refreshGallery();
                }))}
              </div>
              {currentStyle && currentStyle.provider !== 'local' && !state?.config.keys[imageKey] &&
                <div className="tools wrap"><p>新生成题图需要 {providerName(currentStyle.provider)} 的 API Key。</p>
                  {btn('配置题图 API',()=>setModelSettings(true))}</div>}
              <div className="picture-strip versions">{gallery.filter(p=>p.idiom===q.idiom&&p.styleId===currentStyle?.id).map((img,i)=>
                <button className={img.id===q.imageId?'picked':''} key={img.id} type="button" onClick={()=>chooseImage(img)}>
                  <img src={media(img.file)} alt={'历史版本 ' + (i+1)}/><span>版本 {i+1} · {img.checked?'已核':'待核'}</span>
                </button>)}</div>
              <BackgroundPicker key={episode.id + episode.theme} theme={episode.theme} data={backgrounds}
                local={!state || state.config.image === 'local'} prompt={bgPrompt} setPrompt={setBgPrompt} act={backgroundAction} />
            </fieldset>
            <ContentReview episode={episode} images={gallery} disabled={disabled}
              edit={i=>{selectQuestion(i);questionEditor.current?.scrollIntoView();}}
              note={reviewNote} changeNote={setReviewNote} save={saveReview} />
            <div className="tools wrap">
              {host ? btn('查看主持稿',()=>setTab(1),true) : <>
                {btn('试用示例稿',()=>generateHost('sample'))}
                {btn('选用往期台词',()=>openPast())}
                {btn('生成主持稿',()=>generateHost('ai'),true)}
              </>}
            </div>
          </>}
          {tab === 1 && <>
            <h3>{host ? modeNames[host.mode] : '主持台词'}</h3>
            <fieldset disabled={Boolean(busy)} className="inner-fields">
              <div className="tools wrap">
                {btn(host?.mode === 'ai' ? '重新生成主持稿' : '生成主持稿',()=>generateHost('ai'),!host)}
                {btn('试用示例稿',()=>generateHost('sample'))}
                {btn('使用本期台词',()=>generateHost('current'))}
                {btn('选用往期台词',openPast)}
              </div>
              {!host && <p>先保存完整题单，再试用示例稿、生成主持稿或选用往期台词。</p>}
              {host && <>
              <div className="tools wrap voice-choice">
                <label className="quality">本期配音方式<select value={host.voiceMode} onChange={e=>changeVoice(e.target.value as VoiceMode)}>
                  <option value="local">本机试听 · 婷婷</option>
                  <option value="configured">模型设置 · {voiceLabel}</option>
                </select></label>
                {btn('调整模型设置',()=>setModelSettings(true))}
              </div>
              <p>切换配音方式不改主持稿。确认台词后再合成；未改的语音会复用。{!episode.useHints && '题中提示已关闭。'}{!episode.readMeaning && '短释义朗读已关闭。'}</p>
              <div className="tools wrap">
                {btn('保存主持稿',()=>work('保存主持稿…',async()=>{
                  if (dirty) await saveNow();
                  setHost(await api('host-save',{id:episode.id,copy:host.copy,mode:host.mode,voiceMode:host.voiceMode}));
                  setHostDirty(false);setNotice('主持稿已保存');
                }),false,!hostDirty)}
                {preview && btn('查看预览与导出',()=>{setAudio(undefined);setTab(2);},true)}
                {btn(preview ? '重新合成配音' : '合成配音并预览',synthesize,!preview)}
              </div>
              {([
                ['开场','opening',host.copy.opening,(v:string)=>editHost({...host.copy,opening:v})],
                ...host.copy.items.flatMap((item,i)=>(['hint','narration','shortMeaning'] as const).map(field=>[
                  `第 ${i+1} 题 · ${field==='hint'?'提示':field==='narration'?'成语':'短释义'}`, `q:${item.id}:${field}`,item[field],
                  (v:string)=>editHost({...host.copy,items:host.copy.items.map((row,j)=>j===i?{...row,[field]:v}:row)}),
                ]),
                ),
                ['收尾','closing',host.copy.closing,(v:string)=>editHost({...host.copy,closing:v})],
              ] as [string,string,string,(v:string)=>void][]).map(([label,field,value,change])=>
                <div key={field} className="cue-editor">
                  {text(label,value,change,true)}
                  {(field.endsWith(':hint') && !episode.useHints || field.endsWith(':shortMeaning') && !episode.readMeaning) &&
                    <small className="muted">此句不进入当前时间轴，可在「预览与导出」开启。</small>}
                  <div className="tools wrap">
                    {btn('试听',()=>work('合成本句…',async()=>{
                      setAudio(undefined);
                      const {file}=await api<{file:string}>('voice',{id:episode.id,text:value,mode:host.mode,voiceMode:host.voiceMode});
                      setAudio({field,file});
                    }),false,!value?.trim())}
                    {btn('AI 重写',()=>work('重写台词…',async()=>{
                      if (dirty) await saveNow();
                      setHost(await api('script',{id:episode.id,copy:host.copy,field,mode:host.mode,voiceMode:host.voiceMode}));
                      setHostDirty(false); setAudio(undefined); clearPreview();
                    }))}
                  </div>
                  {audio?.field === field && <audio key={audio.file} src={media(audio.file)} controls autoPlay />}
                </div>)}
              </>}
            </fieldset>
          </>}
          {tab === 2 && <>
            <h3>音画时间轴 {host && <span className="badge">{modeNames[host.mode]}</span>}</h3>
            <div className="tools wrap">
              <label className="quality">作答时间（秒）<input type="number" min="1" max="30" step="0.1" value={episode.countdownSeconds} disabled={disabled}
                onChange={e=>update({countdownSeconds:Number(e.target.value)})}/></label>
              <label><input type="checkbox" checked={episode.readMeaning} disabled={disabled} onChange={e=>update({readMeaning:e.target.checked})}/>朗读释义</label>
              <label><input type="checkbox" checked={episode.useHints} disabled={disabled} onChange={e=>update({useHints:e.target.checked})}/>播放题中提示</label>
            </div>
            <div className="tools wrap">
              <label className="quality">导出画质<select value={quality} onChange={e=>setQuality(e.target.value as typeof quality)}>
                <option value="4k">4K 竖屏</option><option value="1080p">1080p</option>
              </select></label>
              {preview
                ? btn('导出 MP4',()=>work('导出并检查成片…',async()=>{
                  setOutput(await api('export',{id:episode.id,quality,token:preview.token}));
                }),true,dirty)
                : host ? <>
                  {btn('合成配音并预览',synthesize,true)}
                  {btn('返回确认主持台词',()=>setTab(1))}
                </> : btn('前往主持台词',()=>setTab(1),true)}
            </div>
            {!preview && !output && <p>{host ? '本期暂无可用的音画预览。可在此按当前题图、配音和倒数设置重新合成。'
              : '确认主持台词并合成配音后，才能查看准确的音画时间轴和导出。'}</p>}
            {preview && <div className="track">
              <p>完整时长 {(preview.movie.frames/30).toFixed(2)} 秒。点击片段定位播放，导出沿用同一配音和时间轴。</p>
              {preview.movie.cues.map((cue,i)=><button type="button" key={i} onClick={()=>{
                stopAt.current=null;
                if (cue.question) setIndex(cue.question-1);
                player.current?.seekTo(cue.start);player.current?.play();
              }}><time>{(cue.start/30).toFixed(1)}s</time>
                <span>{cue.kind==='opening'?'开场':cue.kind==='closing'?'收尾':`第 ${cue.question} 题`}</span>
                <strong>{cue.text}</strong><Play /></button>)}
            </div>}
            {output && <div className="track"><p>{statusNames[output.status]} · {output.dir}</p>{outputLinks(output.dir)}</div>}
            <fieldset disabled={disabled} className="inner-fields">
              {text('发布文案',episode.caption,caption=>update({caption}),true)}
            </fieldset>
          </>}
          <footer>
            <span className="muted">{episode.review==='archived'?'题单已锁定':dirty?'有未保存修改':'已保存'}</span>
            {btn('保存本期',()=>work('保存题单…',async()=>{await saveNow();setNotice('已保存');}),true,disabled||!dirty)}
          </footer>
          </fieldset>
        </div>
      </section>
      <aside className="sticky-preview">
        <div className="row"><h2>竖屏预览</h2><span className="ratio">9:16</span></div>
        <div className="screen">
          {view ? <Player ref={player} component={Quiz} inputProps={{movie:view}} durationInFrames={view.frames}
            fps={30} compositionWidth={1080} compositionHeight={1920} style={{width:'100%',height:'100%'}} controls
            numberOfSharedAudioTags={6} /> : <div className="poster" style={{
              backgroundImage:`${lowerBackgroundWash(episode.theme === 'dark-scroll')}, url(${backgrounds?.items.find(p=>p.id===backgrounds.selected)?.url ?? `/themes/${episode.theme}/preview.png`})`,
              color:episode.theme==='dark-scroll'?'#f4e3bf':'#29352e',
            }}>
            <img className="poster-logo" src="/brand/xiaoshan-zhishi.png" alt="小山芝士"/><span className="poster-issue">第 {episode.id.split('-').at(-1)} 期</span>
            <h4>看图猜成语 <em>成<br/>语</em></h4>
            {selected || demo(q) ? <img className="poster-art" style={{top: canvasY(geometry.illustration.top)}}
              src={media(selected?.file ?? demo(q))} alt={selected ? '谜面插画' : '谜面示例插画'}/> :
              <div className="poster-art missing-pic" style={{top: canvasY(geometry.illustration.top)}}>题图预览</div>}
            <div className="guess-tiles" style={{top: canvasY(geometry.slots.top)}}>□ □ □ □</div>
            <div className="circle" style={{top: canvasY(geometry.timer.top)}}>{Math.ceil(episode.countdownSeconds)}</div>
          </div>}
        </div>
        <div className="tools wrap quick-tools">{btn('看题面',()=>quickSeek(index,'countdown'))}
          {btn('播放揭晓',()=>quickSeek(index,'reveal'))}{btn('看答案',()=>quickSeek(index,'revealDone'))}
          {btn('看封面',()=>{setIndex(0);quickSeek(0,'cover');})}</div>
        <p>预览和出片共用同一套帧表。正式生成前请先核对题图和朗读。</p>
      </aside>
    </main>}
    <dialog ref={productionTools} className="modal catalog production-tools" aria-labelledby="production-tools-title">
      <div className="row"><h2 id="production-tools-title">制作工具</h2>
        <form method="dialog"><button className="small">关闭</button></form>
      </div>
      {messages}
      <section>
        <h3>历史成语</h3>
        <div className="tools wrap">
          {btn('读取历史', () => work('读取历史…', async () => setHistory(await api('history', {}))))}
          {text('搜索',search,setSearch)}
        </div>
        {history && <div className="history-list">{history.filter(h => `${h.idiom} ${h.episode}`.includes(search.trim())).map(h =>
          <span key={h.episode+h.idiom}>{h.idiom} · {issue(h.episode)}</span>)}</div>}
      </section>
      <section>
        <h3>已丢弃的成语</h3>
        <div className="tools wrap">
          {btn('读取丢弃记录', () => work('读取丢弃记录…', async () => setDiscarded(await api('discarded', {}))))}
        </div>
        {discarded && <div className="history-list">{discarded.length
          ? discarded.map(idiom => <span key={idiom}>{idiom}</span>)
          : <span>还没有丢弃的成语。</span>}</div>}
      </section>
      <section>
        <h3>批量导出</h3>
        <div className="history-list">{state?.episodes.map(e => <label key={e.id}><input type="checkbox" checked={batchEpisodes.includes(e.id)}
          onChange={event => setBatchEpisodes(ids => event.target.checked ? [...ids,e.id] : ids.filter(id => id!==e.id))}/>{issue(e.id)}</label>)}</div>
        <div className="tools wrap">{text('批次号',batchId,setBatchId)}
          <label className="quality">画质 <select value={batchQuality} onChange={e => setBatchQuality(e.target.value as typeof batchQuality)}><option>4k</option><option>1080p</option></select></label>
          <label><input type="checkbox" checked={batchOffline} onChange={e => setBatchOffline(e.target.checked)}/>离线预览</label>
          {[false,true].map(retry => <React.Fragment key={String(retry)}>{btn(retry ? '重试失败期' : '批量导出', () => work('批量处理…', async () => {
            const result = await api('batch', { id:batchId, episodes:batchEpisodes, quality:batchQuality, offline:batchOffline, retry });
            setBatchRows(result.rows); setNotice(`批次报告：${result.report}`);
          }), !retry, !batchEpisodes.length)}</React.Fragment>)}
        </div>
        {batchRows.map(row => <div className="row" key={row.id}><p>{row.id} · {statusNames[row.status]} {row.error}</p>{row.dir && outputLinks(row.dir)}</div>)}
      </section>
      {state && <p>共享模型配置：DeepSeek {state.config.deepseek ? state.config.model : '未配置'}，图片 {state.config.image}，语音 {state.config.voice}，预算上限 {state.config.cfg.BUDGET_CNY} 元。</p>}
    </dialog>
    {state && modelSettings && <ModelSettings data={state.config} style={episode ? currentStyle : undefined} close={()=>setModelSettings(false)}
      save={async changes=>{
        const config=await api<WorkbenchSettings>('settings',{changes});
        if (host?.voiceMode !== 'local' && (config.voice!==state.config.voice || config.cfg.VOICE_SPEAKER!==state.config.cfg.VOICE_SPEAKER)) {
          clearPreview(); setAudio(undefined);
        }
        setState(current => current && { ...current, config }); setModelSettings(false); setNotice('共享模型设置已保存。');
      }} preview={async (provider,speaker)=>media((await api<{file:string}>('voice-preview',{provider,speaker})).file)!}/>}
    {past && <dialog className="modal past-picker" aria-label="选用往期台词"
      ref={el=>{ if (el && !el.open) el.showModal(); }}
      onCancel={e=>{e.preventDefault();if(!busy)setPast(undefined);}}>
      <div className="row"><h2>选用往期台词</h2>{btn('关闭',()=>setPast(undefined))}</div>
      <p>开场和收尾可从不同期选用，本期答案和释义不变。</p>
      {!past.length && <p>暂无往期台词。</p>}
      {(['opening','closing'] as const).map(field=><label className="setting" key={field}>{field==='opening'?'开场':'收尾'}
        <select value={pastChoice[field]} onChange={e=>setPastChoice({...pastChoice,[field]:e.target.value})}>
          <option value="">请选择</option>{past.map(row=><option key={row.id} value={row.id}>{issue(row.id)} · {row[field]}</option>)}
        </select></label>)}
      {messages}
      {btn('确认选用',()=>generateHost('reused'),true,!pastChoice.opening||!pastChoice.closing)}
    </dialog>}
  </>;
}

createRoot(document.getElementById('root')!).render(<App/>);
