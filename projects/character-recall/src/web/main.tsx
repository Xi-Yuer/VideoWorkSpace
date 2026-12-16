import { drawFive } from '../question-mix';
import { EntryEditor } from './EntryEditor';
import { Dictionary } from '../components/Dictionary';
import { validEntry, type Entry, type Citation } from '../lexicon';
import React, { useState, useEffect, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import { Player, type PlayerRef } from '@remotion/player';
import {
  Feather,
  Settings2,
  Plus,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Check,
  PenLine,
  Layers,
  Clapperboard,
  Play,
  Download,
  RefreshCcw,
  X,
  LoaderCircle,
  FileText,
  Volume2,
  MonitorPlay,
  Save,
  ArrowRight,
  SlidersHorizontal,
  SquarePlay,
  Trash2,
  ImagePlus,
  Dices,
  Sparkles,
  List,
  Archive,
} from 'lucide-react';
import { pinyin } from 'pinyin-pro';
import type { Movie, Theme } from '../timeline';
import { openingLimit, closingLimit, type Script } from '../script';
import { Quiz } from '../components/Quiz';
import { Picker, artIdea, type Selection } from './Picker';
import { defaultQuality, profiles, type Quality } from '../quality';
import './style.css';

type Review = 'draft' | 'checked' | 'archived';
type Episode = {
  id: string;
  theme: string;
  review: Review;
  targets: number[];
  words: string[];
  meanings: string[];
  entries: (Entry | null)[];
  focuses: string[];
  pinyin: string[];
  cost: number;
};
const reviewLabel: Record<Review, string> = {
  draft: '草稿',
  checked: '已核',
  archived: '已归档',
};
type Production = { label: string; since: string };
type Config = {
  cfg: Record<string, string>;
  keys: Record<string, boolean>;
  episodes: Episode[];
  themes: (Theme & { id: string })[];
  spent: number;
  vocabCost: number;
  citations: Record<string, Citation[]>;
  quality: { default: Quality; profiles: typeof profiles };
  production: Production | null;
  voices: Record<string, [string, string][]>;
  voiceDefaults: Record<string, string>;
};
type ArtItem = {
  id: string;
  prompt: string;
  model: string;
  provider: string;
  created: string;
  url: string;
  episode: string;
};
type Art = {
  prompt: string;
  selected: string | null;
  items: ArtItem[];
  library: ArtItem[];
  reused: boolean;
  price: number;
};
type Copy = { opening: string; closing: string };
type PastScript = Copy & { source: string };
type Draft = { familiar?: boolean; script: Script; token: string };
type Prepared = { preview: string; movie: Movie };
const providers = [
  ['local', '本机预览'],
  ['bailian', '阿里云百炼'],
  ['volcengine', '火山引擎'],
];
const pad = (n: number) => String(n).padStart(2, '0');
const time = (n: number) => Math.floor(n / 1800) + ':' + pad(Math.floor(n / 30) % 60);
const num = (id: string) => id.match(/\d+$/)?.[0] ?? id;
async function api<T>(route: string, body?: unknown): Promise<T> {
  const res = await fetch(
    '/api/' + route,
    body
      ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
      : {},
  );
  const data = await res.json();
  if (!res.ok) throw Error(data.error || '操作失败');
  return data;
}

function Settings({
  data,
  close,
  onSave,
}: {
  data: Config;
  close: () => void;
  onSave: (s: Config) => void;
}) {
  const [edits, set] = useState<Record<string, string>>({});
  const [error, fail] = useState('');
  const [hearing, setHearing] = useState(false);
  const audio = useRef<HTMLAudioElement | null>(null);
  const value = (key: string) => edits[key] ?? data.cfg[key] ?? '';
  function field(label: string, key: string, options?: string[][]) {
    const update = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
      const next = { ...edits, [key]: e.target.value };
      if (key === 'VOICE_PROVIDER') {
        const fallback = data.voiceDefaults?.[e.target.value] ?? data.voices?.[e.target.value]?.[0]?.[0];
        if (fallback) next.VOICE_SPEAKER = fallback;
      }
      set(next);
    };
    return (
      <label className="setting">
        {label}
        {options ? (
          <select value={value(key)} onChange={update}>
            {options.map(([v, t]) => (
              <option key={v} value={v}>
                {t}
              </option>
            ))}
          </select>
        ) : (
          <input
            value={value(key)}
            type={key.endsWith('_KEY') ? 'password' : 'text'}
            onChange={update}
            placeholder={data.keys[key] ? '已配置，留空保留' : key}
            autoComplete="off"
          />
        )}
      </label>
    );
  }
  const choose = (name: string) => ['IMAGE_PROVIDER', 'VOICE_PROVIDER'].some((k) => value(k) === name);
  const voiceProvider = value('VOICE_PROVIDER');
  const voiceList = data.voices?.[voiceProvider] ?? [['Tingting', '婷婷（本机）']];
  const speakerValue = value('VOICE_SPEAKER');
  const speakerInList = voiceList.some(([id]) => id === speakerValue);
  async function hear() {
    setHearing(true);
    fail('');
    try {
      const r = await api<{ audio: string; text: string }>('voice-preview', {
        speaker: speakerValue,
      });
      audio.current?.pause();
      const el = new Audio(r.audio);
      audio.current = el;
      await el.play();
    } catch (e) {
      fail(String(e).replace(/^Error:\s*/, ''));
    } finally {
      setHearing(false);
    }
  }
  return (
    <div
      className="overlay"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <form
        className="modal"
        onSubmit={async (e) => {
          e.preventDefault();
          try {
            onSave(await api<Config>('settings', edits));
          } catch (e) {
            fail(String(e));
          }
        }}
      >
        <div className="row">
          <h2>模型设置</h2>
          <button type="button" className="icon" onClick={close} aria-label="关闭">
            <X />
          </button>
        </div>
        <p>设置写入项目根目录 .env，工作区内各栏目共用。已保存的密钥不会回传页面。</p>
        <h3>选词、释义与主持台词</h3>
        {field('DeepSeek 模型', 'DEEPSEEK_MODEL', [
          ['deepseek-flash', 'DeepSeek Flash'],
          ['deepseek-v4-pro', 'DeepSeek V4 Pro'],
        ])}
        {field('DeepSeek API Key', 'DEEPSEEK_API_KEY')}
        <h3>背景与声音</h3>
        <div className="pair">
          {field('背景生成', 'IMAGE_PROVIDER', providers)}
          {field('语音合成', 'VOICE_PROVIDER', providers)}
        </div>
        <div className="voice-row">
          {field('音色', 'VOICE_SPEAKER', speakerInList ? voiceList : [[speakerValue, speakerValue + '（自定义）'], ...voiceList])}
          <button type="button" className="small" disabled={hearing || !speakerValue} onClick={hear}>
            {hearing ? <LoaderCircle className="spin" /> : <Volume2 />}
            试听
          </button>
        </div>
        {voiceProvider !== 'local' && (
          <label className="setting">
            控制台音色 ID（可选）
            <input
              value={speakerInList ? '' : speakerValue}
              onChange={(e) => set({ ...edits, VOICE_SPEAKER: e.target.value.trim() || voiceList[0][0] })}
              placeholder="列表没有时粘贴 voice_type"
              autoComplete="off"
            />
          </label>
        )}
        <p>
          火山音色很多，常用已列入表；更多需在
          <a href="https://console.volcengine.com/speech/new/setting/activate" target="_blank" rel="noreferrer">
            豆包语音开通管理
          </a>
          开通「语音合成 2.0」及对应音色。试听会合成一句短开场，计入本机预算。
        </p>
        {choose('bailian') && (
          <>
            {field('百炼北京区 API Key', 'DASHSCOPE_API_KEY')}
            {field('工作空间 ID（选填）', 'DASHSCOPE_WORKSPACE_ID')}
          </>
        )}
        {value('IMAGE_PROVIDER') === 'volcengine' && (
          <>
            {field('方舟 API Key', 'ARK_API_KEY')}
            {field('图片模型 ID（可改）', 'ARK_IMAGE_MODEL')}
            {field('图片单价（元 / 张）', 'VOLC_IMAGE_CNY')}
          </>
        )}
        {value('VOICE_PROVIDER') === 'volcengine' && (
          <>
            {field('豆包语音 API Key', 'VOLC_SPEECH_API_KEY')}
            {field('语音单价（元 / 万字符）', 'VOLC_TTS_PER_10K_CNY')}
          </>
        )}
        {field('本机累计预估上限（元）', 'BUDGET_CNY')}
        <p>累计预留 ¥{data.spent.toFixed(4)}，实际费用以平台账单为准。</p>
        {error && <p className="error">{error}</p>}
        <button className="primary wide" type="submit">
          <Save />
          保存设置
        </button>
      </form>
    </div>
  );
}

function blankEpisode(theme = 'ink-paper'): Episode {
  return {
    id: 'read-001',
    targets: Array(5).fill(0), words: Array(5).fill(''),
    meanings: Array(5).fill(''),
    entries: Array(5).fill(null),
    focuses: Array(5).fill(''),
    theme,
    pinyin: [],
    cost: 0.02,
    review: 'draft',
  };
}
function Workbench({ initial }: { initial: Config }) {
  const boot = initial.episodes[0] ?? blankEpisode();
  const [data, setData] = useState(initial),
    [episode, setEpisode] = useState(boot),
    [entries, setEntries] = useState(boot.entries),
    [focuses, setFocuses] = useState(boot.focuses),
    [meanings, setMeanings] = useState(boot.meanings),
    [selection, setSelection] = useState<(string | null)[]>(),
    [history, showHistory] = useState<{ word: string; target: string; hits: number; latest: string }[]>(),
    [filterWord, setFilterWord] = useState(''),
    [picker, openPicker] = useState(false),
    [pending, setPending] = useState<Selection>(),
    [stage, toggleAnswer] = useState(0),
    [targets,setTargets] = useState(boot.targets),
    [words, setWords] = useState(boot.words),
    [themeId, setTheme] = useState(boot.theme);
  const [step, go] = useState(0),
    [modal, settings] = useState(false),
    [view, setView] = useState<'home' | 'editor' | 'list'>('home'),
    [busy, setBusy] = useState(''),
    [error, fail] = useState(''),
    [note, info] = useState('');
  const [past, setPast] = useState<PastScript[]>(),
    [picked, setPicked] = useState<Copy>({ opening: '', closing: '' }),
    [pastError, setPastError] = useState('');
  const [draft, setDraft] = useState<Draft>(),
    [copy, edit] = useState<Copy>(),
    [prepared, ready] = useState<Prepared>(),
    [result, output] = useState('');
  const [focus, selectWord] = useState(0);
  const [art, setArt] = useState<Art>();
  const [prompt, setPrompt] = useState('');
  const [quality, setQuality] = useState<Quality>(data.quality?.default ?? defaultQuality);
  const [production, setProduction] = useState<Production | null>(data.production ?? null);
  const exportProfile = profiles[quality];
  const player = useRef<PlayerRef>(null);
  const theme = data.themes.find((t) => t.id === themeId)!;
  const demo = draft?.script.model === 'demo';
  const fresh = !data.episodes.some((e) => e.id === episode.id);
  const lockedEpisode = !fresh && episode.review === 'archived';
  const dirty =
    fresh ||
    JSON.stringify(entries) !== JSON.stringify(episode.entries) ||
    meanings.some((m, i) => m !== episode.meanings[i]) ||
    themeId !== episode.theme ||
    targets.some((t,i) => t !== episode.targets[i]) || words.some((w, i) => w !== episode.words[i]);
  const modelReady = data.keys.DEEPSEEK_API_KEY;
  const imageReady =
    data.cfg.IMAGE_PROVIDER === 'local' ||
    (data.cfg.IMAGE_PROVIDER === 'bailian' && data.keys.DASHSCOPE_API_KEY) ||
    (data.cfg.IMAGE_PROVIDER === 'volcengine' && data.keys.ARK_API_KEY);
  const selectedArt = art?.items.find((it) => it.id === art.selected);
  const pendingDraw = pending && drawFive(pending.items);
  const clear = () => {
    setPending(undefined);
    setDraft(undefined);
    edit(undefined);
    ready(undefined);
    output('');
    fail('');
    info('');
  };
  const loadSequence = useRef(0);
  async function loadArt(id: string, theme: string) {
    const seq = ++loadSequence.current;
    const board = await api<Art>('art', { action: 'list', id, theme });
    if (seq !== loadSequence.current) return;
    setArt(board);
    setPrompt(board.prompt);
  }
  const hasChanges = view !== 'home' && (dirty || (art && prompt !== art.prompt) ||
    (copy && draft && (copy.opening !== draft.script.lines[0].text || copy.closing !== draft.script.lines.at(-1)?.text)));
  function switchTo(e: Episode) {
    if (view === 'list' && e.id === episode.id) {
      setView('editor');
      window.scrollTo(0, 0);
      return;
    }
    if (
      hasChanges && !confirm('切换会放弃未保存的修改，继续吗？')
    )
      return;
    setView('editor');
    window.scrollTo(0, 0);
    clear();
    go(0);
    setEpisode(e);
    setTargets(e.targets);
    setWords(e.words);
    setMeanings(e.meanings);
    setEntries(e.entries);
    setFocuses(e.focuses);
    setSelection(undefined);
    toggleAnswer(0);
    setArt(undefined);
    setPrompt('');
    setTheme(e.theme);
    selectWord(0);
    task('正在读取本期进度', async () => {
      const progress = data.episodes.some(ep => ep.id === e.id)
        ? await api<{ draft?: Draft; prepared?: Prepared }>('progress', { id: e.id })
        : {};
      if (progress.draft) {
        const lines = progress.draft.script.lines;
        setDraft(progress.draft);
        edit({ opening: lines[0].text, closing: lines.at(-1)!.text });
      }
      ready(progress.prepared);
      if (progress.prepared) info('已恢复上次预览，可直接查看或导出。');
      else if (progress.draft) info('已恢复本期主持稿。');
      await loadArt(e.id, e.theme);
    });
  }
  function newEp() {
    const n = Math.max(0, ...data.episodes.map((e) => Number(num(e.id)) || 0)) + 1;
    const next: Episode = {
      id: 'read-' + String(n).padStart(3, '0'),
      targets: Array(5).fill(0), words: Array(5).fill(''),
      meanings: Array(5).fill(''),
      entries: Array(5).fill(null),
      focuses: Array(5).fill(''),
      theme: 'ink-paper',
      pinyin: [],
      cost: 0.02,
      review: 'draft',
    };
    switchTo(next);
  }
  function archiveCurrent(id: string) {
    if (id === episode.id && hasChanges) return fail('请先返回该期保存修改，再归档。');
    if (!confirm('归档后不可删除或改题单，期号将锁定。确认归档第 ' + num(id) + ' 期？')) return;
    task('归档中', async () => {
      const next = await api<Config>('episode', { action: 'archive', id });
      setData(next);
      if (id === episode.id) setView('home');
      info('第 ' + num(id) + ' 期已归档');
    });
  }
  function removeEpisode(id: string) {
    if (hasChanges && !confirm('删除会重新编号，当前未保存的修改将丢失，继续吗？')) return;
    if (!confirm('删除第 ' + num(id) + ' 期后，未归档期会重新编号。成片目录保留。继续？')) return;
    task('删除并重编号', async () => {
      const next = await api<Config>('episode', { action: 'delete', id });
      clear();
      go(0);
      setData(next);
      setView('home');
      info('已删除，未归档期已重新计数');
    });
  }
  useEffect(() => {
    let stop = false;
    async function poll() {
      try {
        const s = await fetch('/api/state').then((r) => r.json());
        if (!stop) setProduction(s.production ?? null);
      } catch {
        /* 轮询失败时保持上次状态 */
      }
    }
    void poll();
    const id = setInterval(poll, 2500);
    return () => {
      stop = true;
      clearInterval(id);
    };
  }, []);
  async function task(label: string, job: () => Promise<void>) {
    if (busy) return;
    const queued = production ? '排队中，等待「' + production.label + '」结束后继续 · ' : '';
    setBusy(queued + label);
    fail('');
    info('');
    try {
      await job();
    } catch (err) {
      fail((err as Error).message);
    } finally {
      setBusy('');
    }
  }
  async function save() {
    if (lockedEpisode) throw Error('已归档期不可修改');
    if (dirty) {
      const d = await api<Config>('save', {
        id: episode.id,
        theme: themeId,
        words, targets,
        meanings,
        entries,
        selection,
        create: fresh,
      });
      setData(d);
      setEpisode(d.episodes.find((e) => e.id === episode.id)!);
    }
    if (prompt.trim() && prompt !== art?.prompt) {
      setArt(await api<Art>('art', { action: 'prompt', id: episode.id, theme: themeId, prompt }));
    }
    info('题单与主题已保存');
  }
  function useSelection(batch: Selection) {
    if (batch.items.length !== 5) return;
    clear();
    openPicker(false);
    selectWord(0);
    setSelection(batch.items.map(item => item.sourceId ?? batch.id));
    setEntries(batch.items.map((x) => x.entry));
    setFocuses(batch.items.map((x) => x.focus));
    toggleAnswer(2);
    setTargets(batch.items.map(x => x.targetIndex));
    setWords(batch.items.map((x) => x.word));
    setMeanings(batch.items.map((x) => x.meaning));
    if (prompt === art?.prompt) setPrompt(artIdea(themeId, prompt, batch.scene));
    info('已填入五题和释义草稿，请核对读音和词义后保存。');
    void api<Config>('state')
      .then(setData)
      .catch(() => {});
  }
  function randomFive(resume?: string) {
    if (!modelReady) return settings(true);
    task('DeepSeek 正在挑选拆开难认的熟词并编写词条', async () => {
      const batch = await api<Selection>('vocabulary', {
        topic: '',
        exclude: excludeCurrent, resume,
      });
      const draw = drawFive(batch.items);
      if (draw.missing.length) {
        setPending(batch);
        return;
      }
      useSelection({ ...batch, items: draw.chosen });
    });
  }
  function define() {
    if (!modelReady) return settings(true);
    task('DeepSeek 正在补释义', async () => {
      const r = await api<Selection>('vocabulary', { words });
      clear();
      setSelection(words.map((word, i) =>
        meanings[i].trim() && entries[i] && validEntry(word, entries[i]) && selection?.[i] ? selection[i] : r.id,
      ));
      setMeanings(meanings.map((v, i) => v.trim() || r.items[i].meaning));
      setEntries(entries.map((v, i) => (v && validEntry(words[i], v) ? v : r.items[i].entry)));
      setFocuses(r.items.map((x,i) => x.targetIndex === targets[i] ? x.focus : ''));
      toggleAnswer(2);
      info('已补齐空白释义，原有内容保留。');
      setData(await api<Config>('state'));
    });
  }
  function replaceSlot(i: number) {
    if (!modelReady) return settings(true);
    task('正在换第 ' + (i + 1) + ' 个词', async () => {
      const exclude = excludeCurrent;
      const length = [...words[i]].length;
      const topic = length === 4 && entries[i]?.pos === '成语' ? '四字成语'
        : length === 3 ? '三字词' : length === 2 ? '双字词' : '';
      const r = await api<{ id: string; item: Selection['items'][0] }>('replace-word', { exclude, topic });
      clear();
      setSelection(words.map((_, k) => k === i ? r.id : selection?.[k] ?? null));
      setTargets(targets.map((t,k) => k === i ? r.item.targetIndex : t));
      setWords(words.map((w, k) => (k === i ? r.item.word : w)));
      setMeanings(meanings.map((m, k) => (k === i ? r.item.meaning : m)));
      setEntries(entries.map((e, k) => (k === i ? r.item.entry : e)));
      setFocuses(focuses.map((f, k) => (k === i ? r.item.focus : f)));
      selectWord(i);
      toggleAnswer(2);
      info('已换上「' + r.item.word + '」，请核对后保存。');
      setData(await api<Config>('state'));
    });
  }
  function rewriteCue(kind: 'opening' | 'closing') {
    if (!modelReady) return settings(true);
    if (!copy || !draft) return;
    const keep = kind === 'opening' ? copy.closing : copy.opening;
    task(kind === 'opening' ? '正在重写开场' : '正在重写收尾', async () => {
      const r = await api<{ familiar?: boolean; text: string; script: Script }>('rewrite-cue', {
        id: episode.id,
        kind,
        keep,
        token: draft.token,
      });
      if (r.text === copy[kind]) {
        info('这次生成的台词和原句相同，已保留原稿。也可以选用往期台词。');
        return;
      }
      setDraft({ ...draft, script: r.script });
      editCopy({ ...copy, [kind]: r.text });
      info(r.familiar ? familiarNote : kind === 'opening' ? '开场已重写，请预览确认。' : '收尾已重写，请预览确认。');
      setData(await api<Config>('state'));
    });
  }
  function makeArt(variation = false) {
    if (!imageReady) {
      settings(true);
      return;
    }
    task('正在生成配图', async () => {
      await save();
      const board = await api<Art>('art', {
        action: 'generate',
        id: episode.id,
        theme: themeId,
        prompt,
        variation,
      });
      setArt(board);
      setPrompt(board.prompt);
      setData(await api<Config>('state'));
      ready(undefined);
      output('');
      info(
        board.reused
          ? '已复用同款配图，未调用生图模型'
          : data.cfg.IMAGE_PROVIDER === 'local'
            ? '已使用本机主题图'
            : '已生成并选中新配图',
      );
    });
  }
  function pickArt(item: string, reuse = false) {
    task('切换配图', async () => {
      const board = await api<Art>('art', {
        action: reuse ? 'reuse' : 'select',
        id: episode.id,
        theme: themeId,
        item,
      });
      setArt(board);
      output('');
      if (reuse) {
        setPrompt(board.prompt);
        info('已复用配图和原提示词，无需再次生成。');
      }
      ready(undefined);
    });
  }
  function removeArt(item: string) {
    if (!confirm('删除这张候选配图？')) return;
    task('删除配图', async () => {
      const board = await api<Art>('art', { action: 'delete', id: episode.id, theme: themeId, item });
      setArt(board);
      output('');
      ready(undefined);
    });
  }
  function openPast() {
    task('读取往期台词', async () => {
      if (dirty) await save();
      const rows = await api<PastScript[]>('past-scripts', { id: episode.id });
      setPicked(copy ?? { opening: '', closing: '' });
      setPastError('');
      setPast(rows);
    });
  }
  async function applyPast() {
    if (copy?.opening === picked.opening && copy.closing === picked.closing) {
      setPast(undefined);
      return;
    }
    await task('保存选用的台词', async () => {
      try {
        const d = await api<Draft>('reuse-host', { id: episode.id, copy: picked, demo });
        setDraft(d);
        editCopy(picked);
        setPast(undefined);
        go(1);
        info('已保存选用的台词，中间五题沿用本期题单。');
        document.querySelector('.panel')?.scrollIntoView({ block: 'start' });
      } catch (e) {
        setPastError((e as Error).message);
      }
    });
  }
  const familiarNote = '台词与往期相似，可以直接采用，也可以从往期台词中另选。';
  function generate(demo: boolean) {
    if (!demo && !modelReady) {
      settings(true);
      return;
    }
    task(demo ? '载入示例稿' : 'DeepSeek 正在写稿', async () => {
      if (!lockedEpisode) await save();
      const d = await api<Draft>('draft', { id: episode.id, demo });
      const lines = d.script.lines;
      const next = { opening: lines[0].text, closing: lines.at(-1)!.text };
      edit(next);
      setDraft(d);
      if (copy?.opening !== next.opening || copy?.closing !== next.closing ||
          (draft?.script.model === 'demo') !== demo) {
        ready(undefined);
        output('');
      }
      go(1);
      info(d.familiar ? familiarNote : '');
    });
  }
  function voice() {
    task('合成配音，编排时间轴', async () => {
      const result = await api<Prepared>('preview', { token: draft!.token, copy });
      ready(result);
      if (draft) setDraft({ ...draft, script: {
        ...draft.script, lines: result.movie.cues.map(({ start, end, ...line }) => line),
      } });
      go(2);
      output('');
    });
  }
  function editCopy(newCopy: Copy) {
    edit(newCopy);
    ready(undefined);
    output('');
    fail('');
  }
  function exportMovie() {
    const tip =
      quality === '4k' ? '导出 4K MP4，约需十几分钟' : '导出 1080p MP4，约需几分钟';
    task(tip, async () => {
      const r = await api<{ link: string }>('export', { preview: prepared?.preview, quality });
      output(r.link);
    });
  }
  const currentArt = art?.items ?? [];
  const py = (i: number) =>
    !fresh && episode.words[i] === words[i] ? episode.pinyin[i] : pinyin(words[i] || '');
  const excludeCurrent = words.flatMap((w,i) => /^\p{Script=Han}{2,4}$/u.test(w) ? [w,[...w][targets[i]]] : []);
  const chars = [...words[focus]];
  const target = targets[focus];
  const side = !stage ? 38 : chars.length === 4 ? 19.7 : chars.length === 3 ? 26 : 31;
  const current = py(focus)?.split(' ') ?? [];
  const cues = prepared?.movie.cues ?? [];
  const draftFields = copy && (
    <>
      <label className="line">
        <span>开场</span>
        <textarea
          rows={2}
          value={copy.opening}
          maxLength={openingLimit}
          onChange={(e) => editCopy({ ...copy, opening: e.target.value })}
        />
        <small>
          {copy.opening.length}/{openingLimit}
        </small>
        <button
          type="button"
          className="plain cue-retry"
          disabled={!!busy || !modelReady}
          title="只重写开场"
          onClick={() => rewriteCue('opening')}
        >
          <RefreshCcw size={14} />
          换开场
        </button>
      </label>
      {words.map((word, i) => {
        return (
          <React.Fragment key={i}>
            <div className="spoken">
              <b>{pad(i + 1)}</b>
              <Volume2 />
              {[...word][targets[i]]}，{word}。
              <span>{py(i)}</span>
            </div>
          </React.Fragment>
        );
      })}
      <label className="line">
        <span>收尾</span>
        <textarea
          rows={3}
          value={copy.closing}
          maxLength={closingLimit}
          onChange={(e) => editCopy({ ...copy, closing: e.target.value })}
        />
        <small>
          {copy.closing.length}/{closingLimit}
        </small>
        <button
          type="button"
          className="plain cue-retry"
          disabled={!!busy || !modelReady}
          title="只重写收尾"
          onClick={() => rewriteCue('closing')}
        >
          <RefreshCcw size={14} />
          换收尾
        </button>
      </label>
    </>
  );
  return (
    <>
      <header>
        <div className="bar">
          <div className="brand">
            <span className="seal">
              <Feather size={23} />
            </span>
            单字认读挑战 <i /> <span className="muted">视频制作台</span>
          </div>
          <button className="small" disabled={!!busy} onClick={() => settings(true)}>
            <Settings2 />
            模型设置
          </button>
        </div>
      </header>
      {view !== 'editor' ? (
        <main className="episode-home">
          <div className="row">
            <h1>期列表 <small>共 {data.episodes.length} 期</small></h1>
            <button className="primary" disabled={!!busy} onClick={newEp}>
              <Plus />{view === 'list' && fresh ? '继续新一期' : '新建一期'}
            </button>
          </div>
          {busy && <div className="busy" role="status">{busy}…</div>}
          {error && <div className="error" role="alert">{error}</div>}
          {note && <div className="note" role="status">{note}</div>}
          <ul className="episode-list">
            {[...data.episodes].reverse().map((ep) => (
              <li key={ep.id} className={view === 'list' && ep.id === episode.id ? 'on' : ''}>
                <button
                  type="button"
                  className="episode-main"
                  disabled={!!busy}
                  onClick={() => switchTo(ep)}
                >
                  <b>第 {num(ep.id)} 期</b>
                  <span className={'status ' + ep.review}>{reviewLabel[ep.review]}</span>
                  <em>{ep.words.filter(Boolean).join('、') || '（空题单）'}</em>
                </button>
                {ep.review !== 'archived' && (
                  <div className="episode-actions">
                    <button type="button" className="plain" disabled={!!busy} onClick={() => archiveCurrent(ep.id)}>
                      <Archive />
                      归档
                    </button>
                    <button
                      type="button"
                      className="plain danger"
                      disabled={!!busy}
                      title="删除并重编号"
                      onClick={() => removeEpisode(ep.id)}
                    >
                      <Trash2 />
                      删除
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>
          {!data.episodes.length && <p>还没有期，先新建一期。</p>}
        </main>
      ) : (
      <main>
        <section className="editor">
          <div className="row toolbar">
            <div className="pick">
              <h1>
                第 {num(episode.id)} 期
                {!fresh && (
                  <span className={'status ' + episode.review}>{reviewLabel[episode.review]}</span>
                )}
              </h1>
              <ChevronDown size={20} />
              <select
                aria-label="选择期号"
                value={episode.id}
                disabled={!!busy}
                onChange={(e) => switchTo(data.episodes.find((ep) => ep.id === e.target.value)!)}
              >
                {fresh && <option value={episode.id}>新一期</option>}
                {data.episodes.map((ep) => (
                  <option key={ep.id} value={ep.id}>
                    第 {num(ep.id)} 期 · {reviewLabel[ep.review]} · {ep.words.join('、')}
                  </option>
                ))}
              </select>
            </div>
            <div className="tools">
              <button className="small" disabled={!!busy} onClick={() => {
                setView('list');
                fail('');
                info('');
                window.scrollTo(0, 0);
              }}>
                <List />
                期列表
              </button>
              <button className="small" disabled={!!busy || fresh} onClick={newEp}>
                <Plus />
                新建一期
              </button>
            </div>
          </div>
          <div className="panel">
            <nav>
              {['题单与主题', '主持台词', '预览与导出'].map((name, i) => (
                <button
                  key={name}
                  disabled={!!busy}
                  aria-current={step === i ? 'step' : undefined}
                  onClick={() => {
                    go(i);
                    fail('');
                    info('');
                  }}
                  className={step === i ? 'on' : ''}
                >
                  <b>{step !== i && [!dirty, !!draft, !!prepared][i] ? <Check size={14} /> : i + 1}</b>
                  {name}
                </button>
              ))}
            </nav>
            <fieldset disabled={!!busy}>
              {lockedEpisode && (
                <div className="note">本期已归档：题单锁定、不可删除；仍可写稿导出。</div>
              )}
              {step === 0 ? (
                <>
                  <div className="row">
                    <h2>本期题单</h2>
                    <button className="plain" onClick={() => task('保存中', save)}>
                      <Save />
                      保存题单
                    </button>
                  </div>
                  <div className="tools row">
                    <button className="primary" onClick={() => randomFive(pending?.id)}>
                      <Sparkles />
                      {pending ? '保留并补题' : 'AI 随机五题'}
                    </button>
                    <button
                      className="plain"
                      onClick={() => (modelReady ? openPicker(true) : settings(true))}
                    >
                      按主题挑选
                    </button>
                    <button className="plain" onClick={() => task('读取选词记录', async () => {
                      setFilterWord('');
                      showHistory(await api<NonNullable<typeof history>>('word-history'));
                    })}>
                      <List />
                      选词记录
                    </button>
                  </div>
                  <p className="estimate">
                    默认 2 个双字词、1 个三字词、2 个四字成语。每次生成或补题预留约 ¥
                    {data.vocabCost.toFixed(3)}。
                  </p>
                  {pending && pendingDraw && (
                    <div className="note" role="status">
                      <div>{pending.summary}</div>
                      <div>按默认比例还缺{pendingDraw.missing.join('、')}。原题单未变。</div>
                      {pending.items.length > 0 && <div>补题将保留 {(pending.items.length < 5 ? pending.items : pendingDraw.chosen).map(x => x.word).join('、')}</div>}
                      <div className="tools row">
                        {pendingDraw.available.length === 5 &&
                          <button className="plain" onClick={() => useSelection({...pending, items: pendingDraw.available})}>
                            使用现有五题（不限比例）
                          </button>}
                        <button className="plain" onClick={() => setPending(undefined)}>放弃这批</button>
                      </div>
                    </div>
                  )}
                  <div className="words">
                    {words.map((word, i) => (
                      <label key={i} className={focus === i ? 'selected' : ''}>
                        <div className="word-top">
                          <small>{pad(i + 1)}</small>
                          <button
                            type="button"
                            className="icon slot-retry"
                            disabled={!!busy || !modelReady || lockedEpisode}
                            title="只换这一个词"
                            aria-label={'换第' + (i + 1) + '个词'}
                            onClick={(e) => {
                              e.preventDefault();
                              selectWord(i);
                              replaceSlot(i);
                            }}
                          >
                            <RefreshCcw size={14} />
                          </button>
                        </div>
                        <input
                          aria-label={'第' + (i + 1) + '个词'}
                          maxLength={4} style={{fontSize: word.length > 2 ? 17 : undefined}}
                          value={word}
                          placeholder="填词"
                          onFocus={() => {
                            selectWord(i);
                            toggleAnswer(2);
                          }}
                          onChange={(e) => {
                            clear();
                            setSelection(selection?.map((id, k) => i === k ? null : id));
                            setEntries(entries.map((v, k) => (i === k ? null : v)));
                            setFocuses(focuses.map((v, k) => (i === k ? '' : v)));
                            setMeanings(meanings.map((m, k) => (k === i ? '' : m)));
                            setTargets(targets.map((t,k) => k === i ? 0 : t));
                            setWords(words.map((v, k) => (i === k ? e.target.value.trim() : v)));
                          }}
                        />
                        <span>{[...word][targets[i]]} {py(i)?.split(' ')[targets[i]] || '待填'}</span>
                      </label>
                    ))}
                  </div>
                  <div className="row">
                    <h2>
                      词条 <small>{focus + 1} / 5</small>
                    </h2>
                    <div className="row gap">
                      <button
                        className="plain"
                        onClick={() => replaceSlot(focus)}
                        disabled={!!busy || !modelReady || lockedEpisode}
                      >
                        <RefreshCcw />
                        换这个词
                      </button>
                      <button
                        className="plain"
                        onClick={define}
                        disabled={
                          words.some((w) => w.length < 2 || w.length > 4) ||
                          entries.every((v, i) => v && validEntry(words[i], v) && meanings[i].trim())
                        }
                      >
                        <Sparkles />
                        AI 补全词条
                      </button>
                    </div>
                  </div>
                  <div className="target-picker">目标字
                    {[...words[focus]].map((c,i) => <button key={i} type="button"
                      aria-pressed={i === target} disabled={lockedEpisode || !!busy}
                      onClick={() => { clear(); setTargets(targets.map((t,k) => k === focus ? i : t)); setFocuses(focuses.map((v,k) => k === focus ? "" : v)); toggleAnswer(0); }}>
                      {c}</button>)}
                  </div>
                  <EntryEditor
                    word={words[focus]}
                    py={py(focus)}
                    meaning={meanings[focus]}
                    entry={entries[focus]}
                    quotes={data.citations[words[focus]] ?? []}
                    focus={focuses[focus]}
                    update={(meaning, entry) => {
                      clear();
                      toggleAnswer(2);
                      setEntries(entries.map((v, i) => (i === focus ? entry : v)));
                      setMeanings(meanings.map((v, i) => (i === focus ? meaning : v)));
                    }}
                  />
                  <h2>画面主题</h2>
                  <div className="themes">
                    {data.themes.map((t) => (
                      <button
                        key={t.id}
                        className={'theme ' + (t.id === themeId ? 'active' : '')}
                        onClick={() => {
                          if (t.id !== themeId) {
                            clear();
                            setTheme(t.id);
                            task('切换主题', async () => {
                              await loadArt(episode.id, t.id);
                            });
                          }
                        }}
                      >
                        <img src={'/themes/' + t.id + '/preview.png'} />
                        <span>{t.name}</span>
                        {t.id === themeId && (
                          <b>
                            <Check size={16} />
                          </b>
                        )}
                      </button>
                    ))}
                  </div>
                  <div className="row">
                    <h2>封面与背景</h2>
                    <div className="row gap">
                      <button className="plain" onClick={() => setPrompt(artIdea(themeId, prompt))}>
                        <Dices />
                        换个灵感
                      </button>
                      <button
                        className="plain"
                        onClick={() =>
                          task('读取主题', async () =>
                            setPrompt(
                              (
                                await api<{ prompt: string }>('art', {
                                  action: 'default-prompt',
                                  id: episode.id,
                                  theme: themeId,
                                })
                              ).prompt,
                            ),
                          )
                        }
                      >
                        主题原稿
                      </button>
                    </div>
                  </div>
                  <label className="prompt">
                    <textarea
                      rows={4}
                      aria-label="配图提示词"
                      value={prompt}
                      maxLength={4000}
                      onChange={(e) => setPrompt(e.target.value)}
                      placeholder="竖屏背景画面描述，不要出现文字"
                    />
                  </label>
                  <div className="row art-tools">
                    <button className="small" onClick={() => makeArt()}>
                      <ImagePlus />
                      {data.cfg.IMAGE_PROVIDER === 'local'
                        ? '使用本机主题图'
                        : '生成配图' + (art?.price ? ' · ¥' + art.price : '')}
                    </button>
                    {data.cfg.IMAGE_PROVIDER !== 'local' &&
                      [...currentArt, ...(art?.library ?? [])].some(
                        (it) => it.prompt === prompt.trim(),
                      ) && (
                        <button className="plain" onClick={() => makeArt(true)}>
                          同提示词另生成 · ¥{art?.price}
                        </button>
                      )}
                  </div>
                  <p>封面取首题画面。选图即可复用，默认使用主题原图。</p>
                  <div className="art-grid">
                    <div className={'art-card' + (!selectedArt ? ' on' : '')}>
                      <button className="art-thumb" onClick={() => pickArt('')} aria-label="使用主题原图">
                        <img src={'/themes/' + themeId + '/preview.png'} />
                        {!selectedArt && (
                          <b>
                            <Check />
                          </b>
                        )}
                      </button>
                      <button className="plain" onClick={() => pickArt('')}>
                        主题原图
                      </button>
                    </div>
                    {[...currentArt, ...(art?.library ?? [])].map((it) => {
                      const reuse = it.episode !== episode.id;
                      return (
                        <div key={it.id} className={'art-card' + (it.id === art?.selected ? ' on' : '')}>
                          <button
                            className="art-thumb"
                            title={it.prompt}
                            onClick={() => pickArt(it.id, reuse)}
                          >
                            <img
                              loading="lazy"
                              src={it.url}
                              alt={(it.episode === 'library' ? '图库' : '第' + num(it.episode) + '期') + '配图'}
                            />
                            {it.id === art?.selected && (
                              <b>
                                <Check size={14} />
                              </b>
                            )}
                            {reuse && (
                              <small>{it.episode === 'library' ? '图库' : '第 ' + num(it.episode) + ' 期'}</small>
                            )}
                          </button>
                          <div className="art-actions">
                            <button className="plain" onClick={() => pickArt(it.id, reuse)}>
                              {reuse ? '复用' : '选用'}
                            </button>
                            <button className="plain" onClick={() => setPrompt(it.prompt)}>
                              提示词
                            </button>
                            {!reuse && (
                              <button
                                className="plain"
                                onClick={() => removeArt(it.id)}
                                aria-label="删除本期配图"
                              >
                                <Trash2 size={14} />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  <div className="model">
                    <span className={modelReady ? 'dot ok' : 'dot'} />
                    DeepSeek {modelReady ? '已配置' : '待配置'}
                    <span className="separator">·</span>
                    <span className={imageReady ? 'dot ok' : 'dot'} />
                    配图 {imageReady ? data.cfg.IMAGE_PROVIDER : '待配置'}
                    <button className="plain" onClick={() => settings(true)}>
                      设置
                      <ChevronRight />
                    </button>
                  </div>
                </>
              ) : (step === 1 && !draft) || (step === 2 && !prepared) ? (
                <section className="step-empty">
                  <h2>{step === 1 ? '主持台词' : '预览与导出'}</h2>
                  {step === 1 && !dirty && <button className="small" onClick={openPast}><List />选用往期台词</button>}
                  <p>{!draft
                    ? dirty ? '请先完成本期题单，再生成主持稿或试用示例稿。'
                      : prepared ? '本期预览只含题目朗读，没有开场和收尾。'
                      : '当前题单还没有可用的主持稿。可以生成或试用示例稿。'
                    : '主持稿已保留。当前版本还没有可用的预览，请确认台词后合成配音。'}</p>
                </section>
              ) : step === 1 ? (
                <>
                  <div className="row">
                    <h2>{demo ? '示例主持稿' : '主持稿'}</h2>
                    <button className="plain" onClick={() => generate(false)}>
                      <RefreshCcw />
                      重新生成
                    </button>
                  </div>
                  <p>可修改开场和收尾。中间五题各读一遍，不插入旁白。</p>
                  <button className="small past-link" onClick={openPast}><List />选用往期台词</button>
                  <div className="script">{draftFields}</div>
                  {prepared && <button className="plain" onClick={voice}>
                    <Volume2 />重新合成配音
                  </button>}
                </>
              ) : (
                <>
                  <div className="row">
                    <h2>音画时间轴</h2>
                    <span className="badge">{demo ? '示例稿' : draft?.script.model === 'reused' ? '往期台词' : draft?.script.model ?? '仅朗读'}</span>
                  </div>
                  <p>点击任意片段定位预览。导出沿用当前配音和时间轴。</p>
                  <div className="track">
                    {cues.map((c, i) => (
                      <button
                        key={i}
                        onClick={() => {
                          player.current?.seekTo(c.start);
                          player.current?.play();
                        }}
                      >
                        <time>{time(c.start)}</time>
                        <span>
                          {c.kind === 'word'
                            ? '第 ' + c.question + ' 题'
                            : c.kind === 'opening'
                              ? '开场'
                              : '收尾'}
                        </span>
                        <strong>{c.text}</strong>
                        <Play />
                      </button>
                    ))}
                  </div>
                  {result && (
                    <a
                      className="small"
                      href={result.replace('video.mp4', 'cover.jpg')}
                      download={episode.id + '.jpg'}
                    >
                      <Download />
                      下载封面
                    </a>
                  )}
                  {result && (
                    <a className="download" href={result} download={episode.id + '.mp4'}>
                      <Download />
                      下载本期 MP4
                    </a>
                  )}
                </>
              )}
              {step === 0 && <button className="plain past-link" onClick={openPast}>
                <List />选用往期台词{dirty ? '（先保存题单）' : ''}
              </button>}
              {error && (
                <div className="error" role="alert">
                  {error}
                </div>
              )}
              {note && <div className="note">{note}</div>}
              {!busy && production && (
                <div className="note">
                  后台正在「{production.label}」，新的导出/合成会自动排队，保存与选图可照常操作。
                </div>
              )}
              <footer>
                {busy ? (
                  <div className="busy">
                    <LoaderCircle className="spin" />
                    {busy}…
                  </div>
                ) : step === 0 && (draft || prepared) ? (
                  <>
                    <button className="secondary" onClick={() => generate(false)}>重新生成主持稿</button>
                    <button className="primary" onClick={() => go(draft ? 1 : 2)}>
                      {draft ? '查看主持稿' : '查看预览'}<ArrowRight />
                    </button>
                  </>
                ) : step === 2 && !prepared ? (
                  <button className="primary" onClick={() => go(draft || !dirty ? 1 : 0)}>
                    <ChevronLeft />{draft ? '确认主持台词' : dirty ? '编辑题单' : '前往主持台词'}
                  </button>
                ) : step === 1 && !draft && dirty ? (
                  <button className="primary" onClick={() => go(0)}><ChevronLeft />编辑题单</button>
                ) : step === 0 || (!draft && step === 1) ? (
                  <>
                    <button className="secondary" onClick={() => generate(true)}>
                      <FileText />
                      试用示例稿
                    </button>
                    <button className="primary" onClick={() => generate(false)}>
                      <PenLine />
                      生成主持稿
                      <ArrowRight />
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      className="plain"
                      onClick={() => {
                        go(step - 1);
                        fail('');
                      }}
                    >
                      <ChevronLeft />
                      上一步
                    </button>
                    {step === 1 && prepared ? (
                      <button className="primary" onClick={() => go(2)}>查看预览与导出<ArrowRight /></button>
                    ) : step === 1 ? (
                      <button className="primary" onClick={voice}>
                        <Volume2 />
                        合成配音并预览
                      </button>
                    ) : (
                      <div className="export-actions">
                        <label className="quality">
                          画质
                          <select
                            value={quality}
                            onChange={(e) => setQuality(e.target.value as Quality)}
                            disabled={!!busy}
                          >
                            {(Object.keys(profiles) as Quality[]).map((id) => (
                              <option key={id} value={id}>
                                {profiles[id].label}
                              </option>
                            ))}
                          </select>
                        </label>
                        <button className="primary" onClick={exportMovie}>
                          <Clapperboard />
                          导出 MP4
                        </button>
                      </div>
                    )}
                  </>
                )}
              </footer>
            </fieldset>
          </div>
        </section>
        <aside>
          <div className="row">
            <h2>
              <MonitorPlay />
              画面预览
            </h2>
            {prepared && step === 2 ? (
              <span className="ratio">9 : 16</span>
            ) : (
              <div className="switch">
                {['单字', '组词', '揭晓'].map((v, i) => (
                  <button
                    key={v}
                    className={stage === i ? 'active' : ''}
                    onClick={() => toggleAnswer(i)}
                  >
                    {v}
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="screen">
            {prepared && step === 2 ? (
              <Player
                ref={player}
                component={Quiz}
                inputProps={{ movie: prepared.movie }}
                durationInFrames={prepared.movie.frames}
                fps={30}
                compositionWidth={1080}
                compositionHeight={1920}
                controls
                style={{ width: '100%', height: '100%' }}
              />
            ) : (
              <div
                className="poster"
                style={{
                  backgroundImage:
                    'url(' + (selectedArt?.url || '/themes/' + theme.id + '/preview.png') + ')',
                  color: theme.title,
                }}
              >
                <img src="/brand/xiaoshan-zhishi.png" style={{position:"absolute",top:"4.45cqw",left:"3cqw",width:"12.2cqw"}} />
                <div>──　 第 {num(episode.id)} 期 　──</div>
                <h4>
                  单字认读挑战{' '}
                  <em>
                    认<br />字
                  </em>
                </h4>
                <div>{words.map((_, i) => (i <= focus ? '◆' : '◇')).join(' ')}</div>
                <div className="cells" style={{gap: chars.length > 2 ? '2.2cqw' : '5cqw'}}>
                  {(stage && chars.length ? chars.map((_,i) => i) : [target]).map(i => (
                    <div key={i} style={{color: theme.accent, width: side+'cqw'}}>
                      <div style={{height:'10cqw',fontSize: Math.min(10, side / ((current[i]?.length || 1) * .55))+'cqw'}}>
                        {stage === 2 && i === target ? current[i] : ''}
                      </div>
                      <div className="cell" style={{width:side+'cqw',height:side+'cqw', fontSize:side*.75+'cqw',
                        color:stage && i===target ? theme.red : theme.ink, backgroundColor:theme.paper,borderColor:theme.rule}}>
                        {chars[i] || '？'}
                      </div>
                    </div>
                  ))}
                </div>
                {stage === 2 ? (
                  entries[focus] && meanings[focus] ? (
                    <div className="dictionary-preview">
                      <Dictionary
                        t={theme}
                        word={words[focus]}
                        meaning={meanings[focus]}
                        entry={entries[focus]!}
                        citation={data.citations[words[focus]]?.[0]}
                      />
                    </div>
                  ) : (
                    meanings[focus] && (
                      <div className="gloss" style={{ backgroundColor: theme.timer, color: theme.text }}>
                        {meanings[focus]}
                      </div>
                    )
                  )
                ) : (
                  stage === 0 && <div className="circle" style={{ backgroundColor: theme.timer }}>
                    3
                  </div>
                )}
              </div>
            )}
          </div>
          <div className="spec">
            {prepared && step === 2 ? time(prepared.movie.frames) + '　·　' : '版式预览　·　'}
            预览 1080 × 1920　·　导出 {exportProfile.width} × {exportProfile.height}　·　30 fps
          </div>
        </aside>
      </main>
      )}
      {past && (
        <dialog className="modal past-modal" aria-label="选用往期台词"
          ref={el => { if (el && !el.open) el.showModal(); }}
          onCancel={e => { e.preventDefault(); if (!busy) setPast(undefined); }}>
          <div className="row">
            <h2>选用往期台词</h2>
            <button className="icon" aria-label="关闭" disabled={!!busy} onClick={() => setPast(undefined)}><X /></button>
          </div>
          <p>可跨期搭配开场和收尾。只替换主持台词，不调用模型或配音。</p>
          <div className="past-list">
            {!past.length && <p>暂无适合本期的往期台词。</p>}
            {past.map(({ opening, closing, source }) => (
              <article key={opening + '/' + closing}>
                <div className="row">
                  <small>{/^(read|dict)-\d+$/.test(source) ? '第 ' + num(source) + ' 期' : source}</small>
                  <button className="plain" disabled={!!busy} onClick={() => {
                    setPicked({ opening, closing }); setPastError('');
                  }}>选整组</button>
                </div>
                {(['opening','closing'] as const).map(kind => {
                  const text = kind === 'opening' ? opening : closing;
                  return <button key={kind} disabled={!!busy} aria-pressed={picked[kind] === text}
                    onClick={() => { setPicked({ ...picked, [kind]: text }); setPastError(''); }}>
                    <span>{kind === 'opening' ? '开场' : '收尾'}</span>{text}
                    {picked[kind] === text && <Check />}
                  </button>;
                })}
              </article>
            ))}
          </div>
          <div className="past-selection">
            <div>开场　{picked.opening || '请选择开场'}</div>
            <div>收尾　{picked.closing || '请选择收尾'}</div>
            {pastError && <div role="alert" className="error">{pastError}</div>}
          </div>
          <footer>
            <button className="plain" disabled={!!busy} onClick={() => setPast(undefined)}>取消</button>
            <button className="primary" disabled={!!busy || !picked.opening || !picked.closing}
              onClick={applyPast}>确认选用</button>
          </footer>
        </dialog>
      )}
      {history && (
        <div className="overlay">
          <section className="modal catalog" role="dialog" aria-modal="true" aria-label="选词记录">
            <div className="row">
              <h2>选词记录 · {history.length} 个词</h2>
              <button className="icon" onClick={() => showHistory(undefined)} aria-label="关闭"><X /></button>
            </div>
            <p>只统计已保存题单和已导出版本，同一期重复导出只算一次。未采用的候选不计入。</p>
            <input type="search" placeholder="查找词语" aria-label="查找词语" value={filterWord}
              onChange={(e) => setFilterWord(e.target.value)} />
            <div className="word-history">
              {history.filter((row) => row.word.includes(filterWord.trim())).map(({ word, target, hits, latest }) => (
                <div key={word + target}>
                  <strong>{target} · {word}</strong> · {hits} 期
                  <small>{new Date(latest).toLocaleDateString('zh-CN')}</small>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}
      {picker && (
        <Picker
          cost={data.vocabCost}
          request={(topic, resume) => api<Selection>('vocabulary', { topic, resume, exclude: excludeCurrent })}
          apply={useSelection}
          close={() => openPicker(false)}
        />
      )}
      {modal && (
        <Settings
          data={data}
          close={() => settings(false)}
          onSave={(s) => {
            setData(s);
            settings(false);
            info('模型设置已保存');
            fail('');
          }}
        />
      )}
    </>
  );
}

const root = createRoot(document.getElementById('root')!);
api<Config>('state')
  .then((data) => root.render(<Workbench initial={data} />))
  .catch((e) => root.render(<p className="error">{String(e)}</p>));
