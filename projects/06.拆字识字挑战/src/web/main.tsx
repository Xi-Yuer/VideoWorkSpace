import { useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Player, type PlayerRef } from '@remotion/player';
import {
  Archive, ArrowDown, ArrowLeft, ArrowUp, Check, ChevronLeft, ChevronRight, Clapperboard, Feather,
  FileText, Layers, LoaderCircle, MonitorPlay, Play, Plus, RefreshCw, Save, Settings2, Sparkles, Trash2, Volume2, X,
} from 'lucide-react';
import { character, clue, han, layouts, meaningLimit, questionCount, text, type Character, type Layout } from '../character';
import { Quiz } from '../components/Quiz';
import type { Episode } from '../pipeline/content';
import { defaultQuality, profiles, type Quality } from '../quality';
import { fps, timeline, type GlyphParts, type Movie, type Theme } from '../timeline';
import { closingLimit, hostLine, hostLines, openingLimit } from '../script';
import {
  Feedback, Modal, SettingsPanel, providers,
  type Notice, type Settings, type SettingsPatch,
} from './WorkshopPanels';
import { CoverPicker } from './CoverPicker';
import './style.css';

type ThemeOption = { id: string; theme: Theme; bg: string };
type StudioState = { episodes: Episode[]; themes: ThemeOption[]; settings: Settings; nextId: string };
type Draft = Omit<Episode, 'items'> & { create: boolean; slots: (Character | null)[] };
type Prepared = { key: string; movie: Movie; offline: boolean };
type Restored = { preview: Prepared | null };
type SuggestResponse = { items: Character[]; rejected: Record<string, number>; summary: string };
type Generation = 'random' | 'topic' | 'replace' | 'fill';
type ExportResult = { dir: string; status: string; video: string; cover: string };
type Page = 'episodes' | 'editor';
const steps = [['questions', '题单与主题'], ['script', '主持台词'], ['production', '预览与导出']] as const;
type Step = (typeof steps)[number][0];

const seriesTitle = '拆字识字挑战';
const reviewLabel = { draft: '草稿', checked: '已核' } as const;
const blankQuestion = (): Character => ({ answer: '', layout: 'lr', parts: ['', ''], pinyin: '', meaning: '', source: '' });
const asDraft = ({ items, ...episode }: Episode): Draft => ({ ...episode, create: false, slots: items.slice() });
const order = (index: number) => String(index + 1).padStart(2, '0');
const episodeNumber = (id: string) => id.match(/-(\d+)$/)?.[1];
const issue = (id: string) => (episodeNumber(id) ? `第 ${episodeNumber(id)} 期` : id);
const failure = (error: unknown) => error instanceof Error ? error.message : '操作未完成，请重试';
const activeParts = (item: Character) => Array.from({ length: layouts[item.layout].count }, (_, index) => item.parts[index] ?? '');
const knownItem = (item: Character) => {
  const words = item.words?.map((word) => word.trim()).filter(Boolean);
  return character({ ...item, parts: activeParts(item), words: words?.length ? words : undefined });
};

async function api<T>(route: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  const response = await fetch(`/api/${route}`, {
    ...(body === undefined ? { cache: 'no-store' as const } : {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
    signal,
  });
  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw Error(`制作台未返回有效数据（HTTP ${response.status}）`);
  }
  if (!response.ok) {
    const error = payload && typeof payload === 'object' && 'error' in payload ? payload.error : null;
    throw Error(typeof error === 'string' && error ? error : `请求失败（HTTP ${response.status}）`);
  }
  return payload as T;
}

function draftEpisode(draft: Draft): Episode {
  const answers = new Set<string>();
  const clues = new Set<string>();
  const items = draft.slots.map((item, index) => {
    try {
      if (!item) throw Error('尚未填题');
      const clean = knownItem(item);
      if (answers.has(clean.answer)) throw Error('同一期不能重复答案字');
      if (clues.has(clue(clean))) throw Error('与前面的题目部件和排列完全相同');
      answers.add(clean.answer);
      clues.add(clue(clean));
      return clean;
    } catch (error) {
      throw Error(`第 ${index + 1} 题：${failure(error)}`);
    }
  });
  const reviewNote = draft.reviewNote?.trim() ? text(draft.reviewNote, 240, '校对说明') : undefined;
  if (draft.review === 'checked') {
    if (!reviewNote) throw Error('标记已核前须填写校对说明');
    if (items.some(({ source }) => /待核|待补|未核/.test(source))) throw Error('请先核对各题出处、拆分、读音和释义');
  }
  const opening = hostLine(draft.opening, 'opening');
  const closing = hostLine(draft.closing, 'closing');
  return {
    id: draft.id, title: text(draft.title, 36, '标题'), theme: draft.theme, review: draft.review,
    ...(reviewNote ? { reviewNote } : {}),
    ...(opening ? { opening } : {}), ...(closing ? { closing } : {}), items,
  };
}

function hasConflict(slots: Draft['slots'], item: Character, skip = -1) {
  return slots.some((other, index) => {
    if (!other || index === skip) return false;
    try { if (han(other.answer) === item.answer) return true; } catch { /* an incomplete answer */ }
    try {
      const parts = activeParts(other).map(han);
      return clue({ ...other, parts }) === clue(item);
    } catch { return false; }
  });
}

const snapshot = (episode: Episode) => JSON.stringify([
  episode.id, episode.title, episode.theme, episode.review, episode.reviewNote ?? '',
  episode.opening ?? '', episode.closing ?? '',
  episode.items.map(({ answer, parts, layout, pinyin, meaning, source, words }) => [answer, parts, layout, pinyin, meaning, source, words]),
]);
const previewId = (version: string, offline: boolean) => `${version}:${offline}`;
const outputUrl = (value: string) => /^\/outputs\/workbench\/[a-z][a-z0-9-]*\/v\d+\/(video\.mp4|cover\.jpg)$/.test(value);

function App() {
  const [data, setData] = useState<StudioState | null>(null);
  const [loadError, setLoadError] = useState('');
  const [retry, setRetry] = useState(0);
  const [page, setPage] = useState<Page>('episodes');
  const [step, setStep] = useState<Step>('questions');
  const [selected, setSelected] = useState('');
  const [toDelete, setToDelete] = useState<Episode | null>(null);
  const [coverRevision, setCoverRevision] = useState(0);
  const [selectedCover, setSelectedCover] = useState<{ key: string; url: string } | null>(null);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [focus, setFocus] = useState(0);
  const [busy, setBusy] = useState('');
  const [busyScope, setBusyScope] = useState<'main' | 'production'>('main');
  const activeRequest = useRef(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [productionNotice, setProductionNotice] = useState<Notice | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [topicOpen, setTopicOpen] = useState(false);
  const [topic, setTopic] = useState('');
  const [offline, setOffline] = useState(true);
  const [previewView, setPreviewView] = useState<'single' | 'full'>('single');
  const [previews, setPreviews] = useState<Record<string, Prepared>>({});
  const previewRevision = useRef(0);
  const [quality, setQuality] = useState<Quality>(defaultQuality);
  const [exports, setExports] = useState<Record<string, ExportResult>>({});
  const [covers, setCovers] = useState<Record<string, string>>({});
  const player = useRef<PlayerRef>(null);
  const previewColumn = useRef<HTMLElement>(null);

  const saved = data?.episodes.find(({ id }) => id === selected);
  const draft = drafts[selected] ?? (saved ? asDraft(saved) : null);
  const dirty = Boolean(drafts[selected]);
  const archived = saved?.archived === true;
  const theme = data?.themes.find(({ id }) => id === draft?.theme);
  const coverKey = JSON.stringify([selected, theme?.id]);
  const mockBackground = selectedCover?.key === coverKey ? selectedCover.url : theme?.bg;
  const version = saved ? snapshot(saved) : '';
  const modeKey = previewId(version, offline);
  const otherModeKey = previewId(version, !offline);
  const prepared = !dirty && saved ? previews[modeKey] : undefined;
  const otherMode = !dirty && saved ? previews[otherModeKey] : undefined;
  const resultKey = prepared ? JSON.stringify([selected, prepared.key, quality]) : '';
  const result = resultKey ? exports[resultKey] : undefined;
  const coverOutputKey = JSON.stringify([version, mockBackground, quality, coverRevision]);
  const coverOutput = !dirty && covers[coverOutputKey];
  const active = draft?.slots[focus] ?? null;
  const previewSlots = drafts[selected]?.slots ?? saved?.items;
  const missing = draft?.slots.filter((item) => item === null).length ?? questionCount;
  const workingCount = draft?.slots.filter((item) => {
    if (!item) return false;
    try { knownItem(item); return true; } catch { return false; }
  }).length ?? 0;
  const [glyphs, setGlyphs] = useState<Record<string, GlyphParts | null>>({});
  const glyphQuestions = useMemo(() => {
    const questions: Character[] = [];
    for (const slot of previewSlots ?? []) {
      if (!slot) continue;
      try { questions.push(knownItem(slot)); } catch { /* incomplete questions have no stroke groups yet */ }
    }
    return questions;
  }, [previewSlots]);
  const glyphRequestKey = JSON.stringify(glyphQuestions.map(({ answer, parts, layout }) => [answer, parts, layout]));

  useEffect(() => {
    if (page !== 'editor' || !glyphQuestions.length) return;
    const missing = glyphQuestions.filter((item) => !(JSON.stringify([item.answer, item.parts, item.layout]) in glyphs));
    if (!missing.length) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      api<{ glyphs: { key: string; glyph: GlyphParts | null }[] }>('glyphs', { questions: missing }, controller.signal)
        .then(({ glyphs: received }) => {
          setGlyphs((previous) => {
            const next = { ...previous };
            for (const item of received) next[item.key] = item.glyph;
            return next;
          });
        })
        .catch(() => { /* the preview keeps the font-based combination if stroke groups cannot be loaded */ });
    }, 180);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [page, glyphRequestKey, glyphQuestions, glyphs]);

  const mock = useMemo<Movie | null>(() => {
    if (!active || !theme) return null;
    try {
      const item = knownItem(active);
      let questions = [item];
      if (previewSlots?.length === questionCount) {
        try {
          questions = previewSlots.map((slot) => slot ? knownItem(slot) : item);
        } catch { /* use single-question mode if another slot is still being edited */ }
      }
      const lines = hostLines(questions, draft.opening, draft.closing);
      const times = timeline(questions, lines.map(({ text }) => Math.max(fps, [...text].length * 6)), undefined, lines);
      const scenes = times.scenes.map((scene) => ({
        ...scene,
        glyph: glyphs[JSON.stringify([scene.answer, scene.parts, scene.layout])] ?? null,
      }));
      return { ...times, scenes, sound: '', bg: mockBackground ?? '', theme: theme.theme, issue: selected.match(/\d+$/)?.[0] ?? selected };
    } catch { return null; }
  }, [active, selected, theme, mockBackground, previewSlots, glyphs, draft?.opening, draft?.closing]);
  const mockScene = mock?.scenes[mock.scenes.length === questionCount ? focus : 0];

  useEffect(() => {
    if (page !== 'editor' || !saved || !theme) return;
    const controller = new AbortController();
    const query = `art?id=${encodeURIComponent(saved.id)}&theme=${encodeURIComponent(theme.id)}`;
    api<{ selectedUrl?: string }>(query, undefined, controller.signal).then(({ selectedUrl }) => {
      if (controller.signal.aborted) return;
      setSelectedCover(selectedUrl?.startsWith('/art/') ? { key: coverKey, url: selectedUrl } : null);
    }).catch(() => { if (!controller.signal.aborted) setSelectedCover(null); });
    return () => controller.abort();
  }, [page, saved?.id, theme?.id, coverKey, coverRevision]);

  useEffect(() => {
    const controller = new AbortController();
    api<StudioState>('state', undefined, controller.signal).then(setData).catch((error: unknown) => {
      if (!controller.signal.aborted) setLoadError(failure(error));
    });
    return () => controller.abort();
  }, [retry]);

  useEffect(() => {
    if (page !== 'editor' || !version || !selected || dirty) return;
    const controller = new AbortController();
    const revision = previewRevision.current;
    api<Restored>(`preview?id=${encodeURIComponent(selected)}&offline=${offline}`, undefined, controller.signal).then(({ preview }) => {
      if (controller.signal.aborted || revision !== previewRevision.current) return;
      setPreviews((previous) => {
        const next = { ...previous };
        if (!preview || preview.offline !== offline) delete next[modeKey];
        if (preview) next[previewId(version, preview.offline)] = preview;
        else delete next[otherModeKey];
        return next;
      });
    }).catch(() => { /* restoring an earlier preview is optional */ });
    return () => controller.abort();
  }, [page, selected, version, dirty, offline, modeKey, otherModeKey, coverRevision]);

  const hasDrafts = Object.keys(drafts).length > 0;
  useEffect(() => {
    if (!hasDrafts) return;
    function beforeUnload(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = '';
    }
    window.addEventListener('beforeunload', beforeUnload);
    return () => window.removeEventListener('beforeunload', beforeUnload);
  }, [hasDrafts]);

  async function perform(label: string, operation: () => Promise<void>, scope: 'main' | 'production' = 'main') {
    if (activeRequest.current) return false;
    activeRequest.current = true;
    setBusy(label);
    setBusyScope(scope);
    const inform = scope === 'production' ? setProductionNotice : setNotice;
    inform(null);
    try {
      await operation();
      return true;
    } catch (error) {
      inform({ kind: 'error', text: failure(error) });
      return false;
    } finally {
      activeRequest.current = false;
      setBusy('');
    }
  }

  function navigate(next: Page) {
    if (activeRequest.current) return;
    setNotice(null);
    setProductionNotice(null);
    setPage(next);
  }

  function openEpisode(id: string) {
    setSelected(id);
    setFocus(0);
    setStep('questions');
    setPreviewView('single');
    navigate('editor');
  }

  const newDraft = Object.values(drafts).find(({ create }) => create);
  function createEpisode() {
    if (!data || activeRequest.current) return;
    if (newDraft && newDraft.id === data.nextId) {
      openEpisode(newDraft.id);
      return;
    }
    const begin = (state: StudioState) => {
      const id = state.nextId;
      setDrafts((previous) => ({ ...previous, [id]: {
        id, create: true, title: `${seriesTitle} · ${issue(id)}`, theme: state.themes[0]?.id ?? 'ink-paper',
        review: 'draft', slots: Array.from({ length: questionCount }, () => null),
      } }));
      setSelected(id);
      setFocus(0);
      setStep('questions');
      setPreviewView('single');
      setNotice(null);
      setPage('editor');
    };
    if (newDraft) {
      void perform('更新期号…', async () => {
        const latest = await api<StudioState>('state');
        setData(latest);
        const id = latest.nextId;
        const title = newDraft.title === `${seriesTitle} · ${issue(newDraft.id)}`
          ? `${seriesTitle} · ${issue(id)}` : newDraft.title;
        setDrafts((previous) => {
          const next = { ...previous };
          delete next[newDraft.id];
          return { ...next, [id]: { ...newDraft, id, title } };
        });
        openEpisode(id);
      });
    } else if (!data.episodes.some(({ id }) => id === data.nextId)) {
      begin(data);
    } else {
      void perform('更新期号…', async () => {
        const fresh = await api<StudioState>('state');
        setData(fresh);
        begin(fresh);
      });
    }
  }

  function changeDraft(next: Draft, contentChanged = false) {
    if (archived) return;
    const edited = contentChanged ? { ...next, review: 'draft' as const } : next;
    setDrafts((previous) => ({ ...previous, [next.id]: edited }));
    setNotice(null);
    setProductionNotice(null);
  }

  function editQuestion(patch: Partial<Character>) {
    if (!draft) return;
    const slots = draft.slots.slice();
    slots[focus] = { ...(slots[focus] ?? blankQuestion()), ...patch };
    changeDraft({ ...draft, slots }, true);
  }

  function move(offset: number) {
    const target = focus + offset;
    if (!draft || !active || target < 0 || target >= questionCount) return;
    const slots = draft.slots.slice();
    [slots[focus], slots[target]] = [slots[target], slots[focus]];
    changeDraft({ ...draft, slots }, true);
    setFocus(target);
  }

  function clearSlot() {
    if (!draft || !active) return;
    changeDraft({ ...draft, slots: draft.slots.map((item, index) => index === focus ? null : item) }, true);
  }

  function selectReview(review: Episode['review']) {
    if (!draft || draft.review === review) return;
    if (review === 'checked' && saved?.review === 'checked') {
      try {
        const normalized = draftEpisode({ ...draft, review: 'draft' });
        if (JSON.stringify(normalized.items) !== JSON.stringify(saved.items)) {
          setNotice({ kind: 'error', text: '已核题目有变动。请先保存为草稿，重新校对后再标记为已核。' });
          return;
        }
      } catch {
        setNotice({ kind: 'error', text: '已核题目有变动。请填完五题并先保存为草稿。' });
        return;
      }
    }
    changeDraft({ ...draft, review });
  }

  async function persistDraft(current: Draft) {
    const episode = draftEpisode(current);
    const { episode: next } = await api<{ episode: Episode }>('save', { episode, create: current.create });
    setData((previous) => previous && ({
      ...previous,
      episodes: [...previous.episodes.filter(({ id }) => id !== next.id), next],
    }));
    setDrafts((previous) => {
      if (previous[current.id] !== current) return previous;
      const remaining = { ...previous };
      delete remaining[current.id];
      return remaining;
    });
    setSelected(next.id);
    return next;
  }

  function save() {
    if (!draft || archived) return;
    const current = draft;
    void perform('保存题单…', async () => {
      const next = await persistDraft(current);
      setNotice({ kind: 'note', text: `${issue(next.id)}已保存 · ${reviewLabel[next.review]}` });
    });
  }

  function manageEpisode(episode: Episode, action: 'archive' | 'unarchive' | 'delete') {
    const operation = { archive: '归档', unarchive: '取消归档', delete: '删除' }[action];
    if (action === 'archive' && drafts[episode.id]) {
      setNotice({ kind: 'error', text: '请先保存当前题单，再归档。' });
      return;
    }
    void perform(`${operation}中…`, async () => {
      const next = await api<StudioState & { unupdated?: string[]; renamed?: Record<string, string> }>('episode', {
        id: episode.id, action, ...(action === 'delete' ? { confirm: episode.id } : {}),
      });
      setData(next);
      if (action === 'delete') {
        setToDelete(null);
        const renamed = next.renamed ?? {};
        setDrafts((previous) => {
          const copy: Record<string, Draft> = {};
          for (const [id, draft] of Object.entries(previous)) {
            if (id === episode.id) continue;
            const target = draft.create ? next.nextId : renamed[id] ?? id;
            const title = draft.title === `${seriesTitle} · ${issue(id)}`
              ? `${seriesTitle} · ${issue(target)}` : draft.title;
            copy[target] = { ...draft, id: target, title };
          }
          return copy;
        });
        if (renamed[selected]) setSelected(renamed[selected]);
        else if (selected === episode.id) {
          setSelected('');
          setPage('episodes');
        }
      }
      setNotice({ kind: 'note', text: `${issue(episode.id)}已${operation}。` +
        (next.unupdated?.length ? `未能更新批次 ${next.unupdated.join('、')}，该期仍会从本机队列排除。` : '') });
    });
  }

  function coverChanged() {
    previewRevision.current += 1;
    setPreviews((previous) => {
      const next = { ...previous };
      delete next[modeKey];
      delete next[otherModeKey];
      return next;
    });
    setPreviewView('single');
    setCoverRevision((value) => value + 1);
    setProductionNotice(null);
  }

  function exportCover() {
    if (!saved || dirty) return;
    void perform('生成题面封面…', async () => {
      const { cover } = await api<{ cover: string }>('cover', { id: saved.id, quality });
      if (!/^\/outputs\/covers\/[a-z][a-z0-9-]*\/[a-f0-9]{64}\.jpg$/.test(cover)) throw Error('未收到封面文件');
      setCovers((previous) => ({ ...previous, [coverOutputKey]: cover }));
      setNotice({ kind: 'note', text: '已生成未揭晓的首题封面。' });
    });
  }

  function renewNewId() {
    if (!draft?.create) return;
    void perform('获取最新期号…', async () => {
      const latest = await api<StudioState>('state');
      setData(latest);
      if (latest.nextId !== draft.id) {
        const title = draft.title === `${seriesTitle} · ${issue(draft.id)}` ? `${seriesTitle} · ${issue(latest.nextId)}` : draft.title;
        setDrafts((previous) => {
          const next = { ...previous };
          delete next[draft.id];
          return { ...next, [latest.nextId]: { ...draft, id: latest.nextId, title } };
        });
        setSelected(latest.nextId);
      }
      setNotice({ kind: 'note', text: `当前期号：${latest.nextId}。已保留题单。` });
    });
  }

  async function generateQuestions(kind: Generation, subject = '') {
    if (!draft || archived || !data?.settings.deepseekReady) return;
    const targets = kind === 'replace' ? [focus]
      : kind === 'fill' ? draft.slots.flatMap((item, index) => item === null ? [index] : [])
        : draft.slots.map((_, index) => index);
    if (!targets.length) return;
    const original = draft;
    await perform('AI 生成并填入题单…', async () => {
      const exclude = [...new Set(original.slots.flatMap((item) => {
        try { return item ? [han(item.answer)] : []; } catch { return []; }
      }))];
      const response = await api<SuggestResponse>('suggest', {
        topic: subject, count: targets.length, exclude,
        mode: kind === 'topic' ? 'topic' : 'random',
      });
      let slots = original.slots.slice();
      let filled = 0;
      const used = new Set<number>();
      const assign = (position: number, current: Draft['slots'], count: number) => {
        if (count + targets.length - position <= filled) return;
        if (position === targets.length) {
          slots = current;
          filled = count;
          return;
        }
        const index = targets[position];
        response.items.forEach((item, candidate) => {
          if (used.has(candidate) || hasConflict(current, item, index)) return;
          const next = current.slice();
          next[index] = item;
          used.add(candidate);
          assign(position + 1, next, count + 1);
          used.delete(candidate);
        });
        assign(position + 1, current, count);
      };
      assign(0, slots, 0);
      if (filled) {
        setDrafts((previous) => ({ ...previous, [original.id]: { ...original, slots, review: 'draft' } }));
        setFocus(targets[0]);
        setPreviewView('single');
        setProductionNotice(null);
      }
      if (kind === 'topic') setTopicOpen(false);
      const reasons = Object.entries(response.rejected).filter(([, count]) => count > 0)
        .map(([reason, count]) => `${reason} ${count} 题`).join('、');
      setNotice({
        kind: 'note',
        text: filled
          ? `已采纳并${kind === 'replace' ? '替换' : '填入'} ${filled} 题，请核对后保存。` +
            (filled < targets.length ? `还有 ${targets.length - filled} 题未填入，原内容已保留。` : '') +
            (reasons ? `筛除：${reasons}。` : '')
          : `本次没有可填入的新题，原题单已保留。${reasons ? `筛除：${reasons}。` : '可再次生成或手工填写。'}`,
      });
    });
  }

  function generateHost(kind: 'both' | 'opening' | 'closing') {
    if (!draft || archived || !data?.settings.deepseekReady) return;
    const original = draft;
    const label = kind === 'opening' ? '开场白' : kind === 'closing' ? '结束语' : '开场白和结束语';
    void perform(`AI 生成${label}…`, async () => {
      const questions = original.slots.map((item, index) => {
        try {
          if (!item) throw Error('尚未填题');
          return knownItem(item);
        } catch (error) {
          throw Error(`第 ${index + 1} 题：${failure(error)}`);
        }
      });
      const response = await api<{ opening?: string; closing?: string }>('host', {
        kind, questions, opening: original.opening ?? '', closing: original.closing ?? '',
      });
      setDrafts((previous) => {
        const current = previous[original.id] ?? original;
        return {
          ...previous,
          [original.id]: {
            ...current,
            ...(response.opening ? { opening: response.opening } : {}),
            ...(response.closing ? { closing: response.closing } : {}),
          },
        };
      });
      setNotice({ kind: 'note', text: `已生成${label}，请核对后保存。` });
    });
  }

  function saveSettings(patch: SettingsPatch) {
    void perform('保存模型设置…', async () => {
      const { settings } = await api<{ settings: Settings }>('settings', patch);
      previewRevision.current += 1;
      setData((previous) => previous && ({ ...previous, settings }));
      setPreviews({});
      setProductionNotice(null);
      setSettingsOpen(false);
      setNotice({ kind: 'note', text: '模型设置已保存；有声预览请重新合成。' });
    });
  }

  function openSettings() {
    setSettingsOpen(true);
    void perform('更新模型配置与累计用量…', async () => {
      const { settings } = await api<StudioState>('state');
      setData((previous) => previous && ({ ...previous, settings }));
    });
  }

  function synthesize() {
    if (!draft || (archived && !saved)) return;
    const current = draft;
    const needsSave = !saved || dirty;
    void perform(needsSave && !archived ? '保存题单并合成有声预览…' : '合成有声预览…', async () => {
      const episode = needsSave && !archived ? await persistDraft(current) : saved;
      if (!episode) throw Error('请先保存题单');
      previewRevision.current += 1;
      const response = await api<Omit<Prepared, 'offline'>>('preview', { id: episode.id, offline });
      const key = previewId(snapshot(episode), offline);
      setPreviews((previous) => ({ ...previous, [key]: { ...response, offline } }));
      setPreviewView('full');
      setProductionNotice({ kind: 'note', text: '有声预览已就绪。点击预览播放器播放，检查声音与画面。' });
      previewColumn.current?.scrollIntoView({ block: 'nearest' });
    }, 'production');
  }

  function exportMovie() {
    if (!saved || !prepared || dirty) return;
    void perform(`正在导出 ${profiles[quality].label}…`, async () => {
      try {
        const output = await api<ExportResult>('export', { id: saved.id, key: prepared.key, quality });
        setExports((previous) => ({ ...previous, [resultKey]: output }));
        setProductionNotice({ kind: 'note', text: output.status === 'reused' ? '已复用相同版本的导出文件。' : '导出已完成。' });
      } catch (error) {
        if (failure(error).includes('重新合成预览')) {
          setPreviews((previous) => {
            if (previous[modeKey]?.key !== prepared.key) return previous;
            const next = { ...previous };
            delete next[modeKey];
            return next;
          });
        }
        throw error;
      }
    }, 'production');
  }

  function jump(frame: number, play = false) {
    if (!player.current) return;
    player.current.pause();
    player.current.seekTo(frame);
    if (play) player.current.play();
  }

  const locked = Boolean(busy);
  const settings = data?.settings;
  const isFull = previewView === 'full';
  const editorNotice = !topicOpen && !settingsOpen && !toDelete ? notice : null;

  return (
    <>
      <header className="topbar">
        <div className="topbar-inner">
          <button type="button" className="brand" onClick={() => navigate('episodes')} disabled={locked}>
            <span className="seal" aria-hidden="true">拆</span>
            <strong>{seriesTitle}</strong><span className="brand-divider" /><span className="brand-sub">视频制作台</span>
          </button>
          <nav className="main-nav" aria-label="制作台导航">
            <button type="button" aria-current="page" onClick={() => navigate('episodes')} disabled={!data || locked}><Layers /> 期列表</button>
            <button type="button" className="button secondary small-button" disabled={!data || locked} onClick={openSettings}><Settings2 /> 模型设置</button>
          </nav>
        </div>
      </header>
      {!data ? (
        <main className="page-shell">
          <div className="panel empty">
            {loadError ? <>
              <h1>无法读取制作台</h1>
              <Feedback notice={{ kind: 'error', text: loadError }} />
              <button type="button" className="button secondary" onClick={() => { setLoadError(''); setRetry((value) => value + 1); }}>重试</button>
            </> : <p role="status"><LoaderCircle className="spin" /> 正在读取期列表…</p>}
          </div>
        </main>
      ) : page === 'episodes' ? (
        <main className="page-shell">
          <section className="hero">
            <div className="hero-copy"><span className="eyebrow"><Feather /> 栏目 · 第六系列</span><h1>拆字识字挑战</h1><p>拆开看部件，合起来认汉字。每期五题，从题单到成片。</p></div>
            <div className="hero-mark" aria-hidden="true">合</div>
          </section>
          <div className="section-heading row">
            <div><h2>全部期数</h2><p>{data.episodes.length} 期已保存{newDraft ? ' · 1 期未保存' : ''}</p></div>
            <button type="button" className="button primary" disabled={locked} onClick={createEpisode}><Plus /> {newDraft ? '继续新一期' : '新建一期'}</button>
          </div>
          <Feedback notice={editorNotice} />
          {busy && <div className="feedback note" role="status"><LoaderCircle className="spin" /> {busy}</div>}
          {data.episodes.length || newDraft ? (
            <ul className="episode-list">
              {newDraft && <li><button type="button" className="episode-row" disabled={locked} onClick={() => openEpisode(newDraft.id)}>
                <span className="episode-icon"><FileText /></span><span className="episode-title"><strong>{newDraft.title || seriesTitle}</strong><small>{issue(newDraft.id)} · {newDraft.id}</small></span><span className="chip warm">未保存</span><ChevronRight />
              </button></li>}
              {[...data.episodes].sort((a, b) => b.id.localeCompare(a.id, undefined, { numeric: true })).map((episode) => (
                <li key={episode.id} className="episode-item"><button type="button" className="episode-row" disabled={locked} onClick={() => openEpisode(episode.id)}>
                  <span className="episode-icon"><FileText /></span>
                  <span className="episode-title"><strong>{episode.title}</strong><small>{issue(episode.id)} · {episode.id} · {data.themes.find(({ id }) => id === episode.theme)?.theme.name ?? episode.theme}</small></span>
                  {drafts[episode.id] && <span className="chip warm">有未保存改动</span>}
                  {episode.archived && <span className="chip">已归档</span>}
                  <span className={`chip ${episode.review === 'checked' ? 'good' : ''}`}>{reviewLabel[episode.review]}</span>
                  <ChevronRight />
                </button>
                <div className="episode-actions">
                  <button className="text-button" type="button" disabled={locked} onClick={() => manageEpisode(episode, episode.archived ? 'unarchive' : 'archive')}><Archive />{episode.archived ? '取消归档' : '归档'}</button>
                  <button className="text-button danger" type="button" disabled={locked} onClick={() => { setNotice(null); setToDelete(episode); }}><Trash2 />删除</button>
                </div></li>
              ))}
            </ul>
          ) : <div className="panel empty"><FileText /><h3>还没有已保存的期</h3><p>新建一期，填写五道题，或用 AI 生成并直接填入。</p></div>}
        </main>
      ) : draft ? (
        <main className="editor-shell">
          <div className="editor-heading row">
            <div><button type="button" className="text-button back" disabled={locked} onClick={() => navigate('episodes')}><ArrowLeft /> 返回期列表</button>
              <div className="heading-line"><h1>{issue(draft.id)}</h1><span className={`chip ${draft.review === 'checked' ? 'good' : ''}`}>{reviewLabel[draft.review]}</span>{archived && <span className="chip">已归档</span>}{dirty && <span className="chip warm">未保存</span>}</div>
              <p>{draft.id} · 每期 {questionCount} 题</p>
            </div>
            <div className="inline-actions episode-heading-actions">
              {saved && <button className="button secondary small-button" type="button" disabled={locked} onClick={() => manageEpisode(saved, archived ? 'unarchive' : 'archive')}><Archive />{archived ? '取消归档' : '归档'}</button>}
              {saved && <button className="text-button danger" type="button" disabled={locked} onClick={() => { setNotice(null); setToDelete(saved); }}><Trash2 />删除</button>}
            </div>
          </div>
          <div className="edit-grid">
            <div className="editor-column">
              <nav className="work-steps panel" aria-label="本期制作步骤">
                {steps.map(([id, label], index) => <button key={id} type="button" aria-current={step === id ? 'step' : undefined}
                  disabled={locked} onClick={() => { setStep(id); setPreviewView(id === 'production' && prepared ? 'full' : 'single'); }}>
                  <span>{index + 1}</span>{label}
                </button>)}
              </nav>
              {busy && busyScope === 'main' && !topicOpen && !settingsOpen && <div className="feedback note" role="status"><LoaderCircle className="spin" /> {busy}</div>}
              <Feedback notice={editorNotice} />
              {step === 'questions' && <>
              {archived && <p className="feedback note">该期已归档，仍可预览和导出。取消归档后可编辑。</p>}
              <fieldset disabled={locked} className="editor-fields">
                <section className="panel panel-body">
                  <div className="row section-line">
                    <h2>本期题单</h2>
                    <button className="text-button" type="button" disabled={!dirty || archived} onClick={save}><Save /> 保存题单</button>
                  </div>
                  {draft.create && editorNotice?.kind === 'error' && <button type="button" className="text-button" onClick={renewNewId}>获取最新期号</button>}
                  <div className="question-actions question-entry">
                    <button type="button" className="button primary small-button" disabled={archived || !data.settings.deepseekReady} onClick={() => void generateQuestions('random')}><Sparkles /> AI 随机五题</button>
                    <button type="button" className="text-button" disabled={archived || !data.settings.deepseekReady} onClick={() => { setNotice(null); setTopicOpen(true); }}>按主题挑选</button>
                  </div>
                  <p className="hint question-hint">{workingCount} / {questionCount} 题字段完整。AI 生成有拆字难度、能组成两个常用词的字，并直接采纳填入题单。随机五题和按主题挑选会更新本期五题，生成后仍需保存。</p>
                  {!data.settings.deepseekReady && <p className="hint">DeepSeek 尚未配置，可在模型设置中配置，或手工填写题目。</p>}
                  <div className="slot-grid" role="group" aria-label="选择编辑题位">
                    {draft.slots.map((item, index) => (
                      <button key={index} type="button" className="slot" aria-pressed={focus === index} aria-label={`第 ${index + 1} 题${item?.answer ? `：${item.answer}` : '：未填答案'}`} onClick={() => { setFocus(index); setPreviewView('single'); }}>
                        <small>{order(index)}</small><strong>{item?.answer.trim() || '—'}</strong><span>{item?.pinyin || (item?.answer ? '待填拼音' : '待选题')}</span>
                      </button>
                    ))}
                  </div>
                  <div className="row question-toolbar">
                    <h3>字条 <small>{focus + 1} / {questionCount}</small></h3>
                    <div className="inline-actions">
                      <button type="button" className="text-button" disabled={archived || !data.settings.deepseekReady} onClick={() => void generateQuestions('replace')}><RefreshCw /> {active ? '换这个字' : '生成单题'}</button>
                      <button type="button" className="icon-button" disabled={archived || !active || focus === 0} onClick={() => move(-1)} aria-label="当前题前移" title="当前题前移"><ArrowUp /></button>
                      <button type="button" className="icon-button" disabled={archived || !active || focus === questionCount - 1} onClick={() => move(1)} aria-label="当前题后移" title="当前题后移"><ArrowDown /></button>
                      <button type="button" className="icon-button danger" disabled={archived || !active} onClick={clearSlot} aria-label="清空当前题" title="清空当前题"><X /></button>
                    </div>
                  </div>
                  <fieldset disabled={archived} className="entry-card">
                    <div className="entry-title">{active?.answer || '待填写'} <small>{active?.pinyin}</small></div>
                    <QuestionForm item={active ?? blankQuestion()} onChange={editQuestion} />
                  </fieldset>
                  <div className="question-actions">
                    <button type="button" className="button secondary small-button" disabled={archived || missing === 0 || !data.settings.deepseekReady} onClick={() => void generateQuestions('fill')}><Plus /> AI 补题{missing > 0 ? `（缺 ${missing}）` : ''}</button>
                  </div>
                </section>
                <section className="panel panel-body">
                  <div className="panel-heading"><h2>主题与封面</h2></div>
                  <fieldset disabled={archived}>
                    <label className="field"><span>标题</span><input value={draft.title} onChange={(event) => changeDraft({ ...draft, title: event.target.value })} /></label>
                    <div className="theme-grid" role="group" aria-label="画面主题">
                      {data.themes.map((option) => (
                        <button type="button" key={option.id} className="theme-option" aria-pressed={draft.theme === option.id} onClick={() => { if (draft.theme !== option.id) changeDraft({ ...draft, theme: option.id }); }}>
                          <img alt="" src={option.bg} /><span>{option.theme.name}{draft.theme === option.id && <Check />}</span>
                        </button>
                      ))}
                    </div>
                  </fieldset>
                  {saved && theme ? <CoverPicker key={coverKey} id={saved.id} theme={theme.id} disabled={locked || archived} onChange={coverChanged} />
                    : <p className="hint">首次保存题单后，可以选择或生成封面背景。</p>}
                  {saved && <div className="question-actions">
                    <button className="button secondary small-button" type="button" disabled={dirty || locked} onClick={exportCover}>生成题面封面</button>
                    {coverOutput && <a className="text-button" href={coverOutput} download>下载 JPG 封面</a>}
                  </div>}
                </section>
                <section className="panel panel-body">
                  <fieldset disabled={archived}>
                  <div className="panel-heading"><h2>内容校对</h2></div>
                  <div className="segmented" role="group" aria-label="题单校对状态">
                    {(['draft', 'checked'] as const).map((value) => <button key={value} type="button" aria-pressed={draft.review === value} onClick={() => selectReview(value)}>{reviewLabel[value]}</button>)}
                  </div>
                  <p className="hint">AI 生成的题目会直接填入题单，仍保持草稿。请核对每题拆分、读音、释义和出处；题目修改后回到草稿。</p>
                  <label className="field"><span>校对说明{draft.review === 'checked' ? '（必填）' : '（选填）'}</span><input value={draft.reviewNote ?? ''} placeholder="记录核对范围和依据" onChange={(event) => changeDraft({ ...draft, reviewNote: event.target.value })} /></label>
                  </fieldset>
                </section>
              </fieldset>
              <div className="step-actions">
                <button className="button primary" type="button" disabled={locked} onClick={() => setStep('script')}>下一步：主持台词 <ChevronRight /></button>
              </div>
              </>}
              {step === 'script' && <section className="panel panel-body">
                <div className="panel-heading">
                  <h2>本期主持台词</h2>
                  <div className="inline-actions">
                    <button className="text-button" type="button" disabled={!dirty || archived || locked} onClick={save}><Save /> 保存题单</button>
                    <button className="button primary small-button" type="button" disabled={locked || archived || !data.settings.deepseekReady} onClick={() => generateHost('both')}><Sparkles /> AI 生成开场白和结束语</button>
                  </div>
                </div>
                <p className="hint">开场白显示在开场画面，结束语显示在结尾画面，并在对应位置朗读。建议开场白不超过 {openingLimit} 字，结束语不超过 {closingLimit} 字，并使用简短的中文句子和中文标点。留空时使用原来的固定文字，且不朗读这两句。生成会调用 DeepSeek。</p>
                <fieldset disabled={locked || archived} style={{ border: 0, padding: 0, margin: 0 }}>
                  <label className="field">
                    <span>开场白 <small>{[...(draft.opening ?? '')].length} / {openingLimit}</small></span>
                    <div className="host-line">
                      <input value={draft.opening ?? ''} placeholder="看部件，猜汉字" onChange={(event) => changeDraft({ ...draft, opening: event.target.value })} />
                      <button className="button secondary small-button" type="button" disabled={!data.settings.deepseekReady} onClick={() => generateHost('opening')}><RefreshCw /> 换开场白</button>
                    </div>
                  </label>
                  <label className="field">
                    <span>结束语 <small>{[...(draft.closing ?? '')].length} / {closingLimit}</small></span>
                    <div className="host-line">
                      <input value={draft.closing ?? ''} placeholder="你答对了几题？" onChange={(event) => changeDraft({ ...draft, closing: event.target.value })} />
                      <button className="button secondary small-button" type="button" disabled={!data.settings.deepseekReady} onClick={() => generateHost('closing')}><RefreshCw /> 换结束语</button>
                    </div>
                  </label>
                </fieldset>
                <p className="hint">倒数时没有答案口播。完整字出现后，按题序朗读答案和释义。修改题单后答案台词会同步更新。</p>
                <ol className="script-lines">{draft.slots.map((item, index) => <li key={index}><span>第 {index + 1} 题</span>{item?.answer && item.meaning ? `${item.answer}。${item.meaning}` : '补全本题后生成'}</li>)}</ol>
                <div className="step-actions">
                  <button className="button secondary" type="button" disabled={locked} onClick={() => setStep('questions')}><ChevronLeft /> 上一步：题单与主题</button>
                  <button className="button primary" type="button" disabled={locked} onClick={() => { setStep('production'); setPreviewView(prepared ? 'full' : 'single'); }}>下一步：预览与导出 <ChevronRight /></button>
                </div>
              </section>}
              {step === 'production' && <section className="panel panel-body production-panel">
                <div className="panel-heading">
                  <h2>合成与导出</h2>
                  <button className="text-button" type="button" disabled={!dirty || archived || locked} onClick={save}><Save /> 保存题单</button>
                </div>
                {busy && busyScope === 'production' && <div className="feedback note" role="status"><LoaderCircle className="spin" /> {busy}</div>}
                <Feedback notice={productionNotice} />
                <fieldset disabled={locked}>
                  <div className="field"><span>合成方式</span>
                    <div className="segmented" role="group" aria-label="有声预览合成方式">
                      <button type="button" aria-pressed={offline} onClick={() => { if (!offline) { setOffline(true); setProductionNotice(null); } }}>本机预览</button>
                      <button type="button" aria-pressed={!offline} onClick={() => { if (offline) { setOffline(false); setProductionNotice(null); } }}>使用模型设置</button>
                    </div>
                  </div>
                  <p className="hint">{offline ? '使用已选背景与本机配音，不调用云服务。' : `使用已选背景 · 语音：${providers[data.settings.voiceProvider]}。云端配音按实际配置计费。`}</p>
                  {dirty && !archived && <p className="hint">当前修改会在合成有声预览时自动保存。题目尚未填完整时，会提示需要补全的内容。</p>}
                  {!prepared && otherMode && <p className="hint">另一种合成方式已有预览，可切换方式使用。</p>}
                  <div className="production-actions">
                    <button type="button" className="button primary" disabled={archived && !saved} onClick={synthesize}><Volume2 /> {prepared ? '重新合成' : '合成有声预览'}</button>
                    {prepared && <button type="button" className="button secondary" onClick={() => {
                      setPreviewView('full');
                      previewColumn.current?.scrollIntoView({ block: 'nearest' });
                    }}><Play /> 查看有声预览</button>}
                  </div>
                  <div className="export-row">
                    <label className="field"><span>输出画质</span><select value={quality} onChange={(event) => setQuality(event.target.value as Quality)}>
                      {(Object.keys(profiles) as Quality[]).map((id) => <option key={id} value={id}>{profiles[id].label} · {profiles[id].width} × {profiles[id].height}</option>)}
                    </select></label>
                    <button type="button" className="button secondary" disabled={!prepared} onClick={exportMovie}><Clapperboard /> 导出 MP4</button>
                  </div>
                  {saved?.review === 'draft' && <p className="hint">草稿导出仅供样片核对，不代表内容已核。</p>}
                  {result && <div className="export-result"><strong>{result.status === 'reused' ? '已复用' : '已导出'} · {profiles[quality].label}</strong>
                    <dl><dt>目录</dt><dd>{result.dir}</dd>
                      <dt>视频</dt><dd>{outputUrl(result.video) ? <a href={result.video} download>下载视频</a> : result.video}</dd>
                      <dt>封面</dt><dd>{outputUrl(result.cover) ? <a href={result.cover} download>下载封面</a> : result.cover}</dd></dl>
                  </div>}
                </fieldset>
                <div className="step-actions">
                  <button className="button secondary" type="button" disabled={locked} onClick={() => setStep('script')}><ChevronLeft /> 上一步：主持台词</button>
                </div>
              </section>}
            </div>
            <aside ref={previewColumn} className="preview-column" aria-label="画面预览">
              <div className="row preview-title"><h2><MonitorPlay /> 画面预览</h2><span className="chip">9 : 16</span></div>
              <div className="segmented preview-switch" role="group" aria-label="回放方式">
                <button type="button" aria-pressed={!isFull} onClick={() => setPreviewView('single')}>单题回放</button>
                <button type="button" aria-pressed={isFull} onClick={() => setPreviewView('full')}>整期有声</button>
              </div>
              <div className="screen">
                {isFull && prepared ? (
                  <Player key={prepared.key} component={Quiz} inputProps={{ movie: prepared.movie }} fps={fps}
                    durationInFrames={prepared.movie.frames} compositionWidth={1080} compositionHeight={1920}
                    controls spaceKeyToPlayOrPause={false} style={{ width: '100%', height: '100%' }} />
                ) : !isFull && mock && mockScene ? (
                  <Player key={`${selected}:${focus}`} ref={player} component={Quiz} inputProps={{ movie: mock }} fps={fps}
                    durationInFrames={mock.frames} compositionWidth={1080} compositionHeight={1920}
                    initialFrame={mockScene.countdown} inFrame={mockScene.countdown} outFrame={mockScene.end - 1}
                    controls spaceKeyToPlayOrPause={false} style={{ width: '100%', height: '100%' }} />
                ) : (
                  <div className="poster" style={{ backgroundImage: mockBackground ? `url("${mockBackground}")` : undefined }}>
                    <span className="poster-copy"><strong>{seriesTitle}</strong><span>{isFull ? '尚未合成此方式的有声预览' : `补全第 ${focus + 1} 题后可回放`}</span></span>
                  </div>
                )}
              </div>
              {!isFull && mockScene && <div className="preview-jumps">
                <button type="button" className="text-button" onClick={() => jump(mockScene.countdown)}>看题面</button>
                <button type="button" className="text-button" onClick={() => jump(Math.max(mockScene.countdown, mockScene.reveal - 6), true)}>看揭晓</button>
                <button type="button" className="text-button" onClick={() => jump(mockScene.answerShown)}>看答案</button>
                <button type="button" className="text-button" onClick={() => jump(mockScene.countdown, true)}>重播</button>
              </div>}
              <p className="preview-spec">{isFull ? '整期有声预览' : `第 ${focus + 1} 题 · 无声版式预览`} · 1080 × 1920 · {fps} fps</p>
            </aside>
          </div>
        </main>
      ) : null}
      {topicOpen && (
        <Modal title="按主题挑选" onClose={() => { setTopicOpen(false); setNotice(null); }} busy={locked}>
          <form onSubmit={(event) => { event.preventDefault(); void generateQuestions('topic', topic.trim()); }}>
            <p>填写主题后，AI 会生成五道题，直接采纳并填入本期题单。</p>
            <label className="field"><span>生成主题</span>
              <input autoFocus value={topic} maxLength={80} placeholder="例如：描写动作或心情的汉字" onChange={(event) => setTopic(event.target.value)} disabled={locked} />
            </label>
            {[...topic.trim()].length > 40 && <p className="hint">生成主题最多 40 字。</p>}
            {busy && <div className="feedback note" role="status"><LoaderCircle className="spin" /> {busy}</div>}
            <Feedback notice={notice} />
            <div className="question-actions">
              <button type="button" className="button secondary" disabled={locked} onClick={() => { setTopicOpen(false); setNotice(null); }}>取消</button>
              <button type="submit" className="button primary" disabled={locked || !topic.trim() || [...topic.trim()].length > 40}><Sparkles /> 生成并填入五题</button>
            </div>
          </form>
        </Modal>
      )}
      {toDelete && <Modal title={`删除${issue(toDelete.id)}？`} onClose={() => setToDelete(null)} busy={locked}>
        <p>该期会从制作台和批次清单移除，未归档的期会重新编号，空出的期号可供新建使用。已导出的成片、封面和生成记录仍会保留。删除后，未归档期的未保存修改会随新期号保留。</p>
        <Feedback notice={notice} />
        <div className="question-actions">
          <button type="button" className="button secondary" disabled={locked} onClick={() => setToDelete(null)}>取消</button>
          <button type="button" className="button secondary danger" disabled={locked} onClick={() => manageEpisode(toDelete, 'delete')}><Trash2 /> 确认删除</button>
        </div>
      </Modal>}
      {settingsOpen && settings && (
        <Modal title="模型设置" busy={locked} onClose={() => { setSettingsOpen(false); setNotice(null); }}>
          {busy && <div className="feedback note" role="status"><LoaderCircle className="spin" /> {busy}</div>}
          <SettingsPanel settings={settings} busy={locked} notice={notice} onSave={saveSettings} />
        </Modal>
      )}
    </>
  );
}

function QuestionForm({ item, onChange }: { item: Character; onChange: (patch: Partial<Character>) => void }) {
  return (
    <div className="form-grid question-form">
      <label className="field"><span>答案汉字</span><input value={item.answer} placeholder="如：明" autoComplete="off" onChange={(event) => onChange({ answer: event.target.value })} /></label>
      <label className="field"><span>部件结构</span><select value={item.layout} onChange={(event) => onChange({ layout: event.target.value as Layout })}>
        {Object.entries(layouts).map(([id, value]) => <option key={id} value={id}>{value.label} · {value.count} 部件</option>)}
      </select></label>
      <div className="field span-all"><span>按结构顺序填写部件</span>
        <div className="part-fields">
          {activeParts(item).map((part, index) => <input key={index} value={part} aria-label={`第 ${index + 1} 个部件`} placeholder={`部件 ${index + 1}`} autoComplete="off" onChange={(event) => {
            const parts = [...item.parts];
            parts[index] = event.target.value;
            onChange({ parts });
          }} />)}
        </div>
      </div>
      <label className="field"><span>拼音</span><input value={item.pinyin} placeholder="如：míng" onChange={(event) => onChange({ pinyin: event.target.value })} /></label>
      <label className="field"><span>释义 <small>{[...item.meaning].length} / {meaningLimit}</small></span><input value={item.meaning} placeholder="填写简短的中文释义" onChange={(event) => onChange({ meaning: event.target.value })} /></label>
      <div className="field span-all"><span>常用组词 <small>只在揭晓后显示</small></span>
        <div className="part-fields">
          {[0, 1].map((index) => <input key={index} value={item.words?.[index] ?? ''}
            aria-label={`组词 ${index + 1}`} placeholder={index === 0 ? '如：明亮' : '如：明天'}
            onChange={(event) => {
              const words = [item.words?.[0] ?? '', item.words?.[1] ?? ''];
              words[index] = event.target.value;
              onChange({ words });
            }} />)}
        </div>
      </div>
      <label className="field span-all"><span>出处或待核说明</span><input value={item.source} placeholder="填写出处；未核对时如实备注" onChange={(event) => onChange({ source: event.target.value })} /></label>
    </div>
  );
}

const root = document.getElementById('root');
if (!root) throw Error('制作台缺少挂载节点');
createRoot(root).render(<App />);
