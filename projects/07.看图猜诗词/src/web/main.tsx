import React, { useState, useRef, useEffect, useMemo, useLayoutEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { Feather, Settings2, Plus, Archive, Trash2, ListChecks } from 'lucide-react';
import { Player, type PlayerRef } from '@remotion/player';
import { Quiz } from '../components/Quiz';
import { silent, coverFrame, type Movie } from '../timeline';
import {
  blank,
  chars,
  lines,
  verse,
  valid,
  styles,
  workKey,
  positions,
  script,
  prompt,
  negative,
  hintPositions,
  type Episode,
  type Question,
} from '../model';
import { ModelSettings } from './ModelSettings';
import type { State } from './session';
import './style.css';
import './poetry.css';
const tabs = ['题单与插画', '主持台词', '预览与导出'];
async function api<T = void>(name: string, data?: unknown): Promise<T> {
  const res = await fetch(
    '/api/' + name,
    data === undefined
      ? {}
      : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) },
  );
  const body = await res.json();
  if (!res.ok) throw Error(body.error);
  return body;
}
function Modal({ title, close, children }: { title: string; close: () => void; children: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog ref={ref} className="modal shelf" onCancel={close}>
      <div className="row">
        <h2>{title}</h2>
        <button className="small" onClick={close}>
          关闭
        </button>
      </div>
      {children}
    </dialog>
  );
}
const field = (name: string, v: string, fn: (s: string) => void, rows = 0) => (
  <label className="setting">
    {name}
    {rows ? (
      <textarea rows={rows} value={v} onChange={(ev) => fn(ev.target.value)} />
    ) : (
      <input value={v} onChange={(ev) => fn(ev.target.value)} />
    )}
  </label>
);
const range = (name: string, v: number, set: (x: number) => void, min: number, max: number) => (
  <label className="setting">
    {name} · {v}
    <input type="range" min={min} max={max} value={v} onChange={(ev) => set(+ev.target.value)} />
  </label>
);
const toggle = (label: string, on: boolean, set: (x: boolean) => void) => (
  <label className="toggle">
    <input type="checkbox" checked={on} onChange={(ev) => set(ev.target.checked)} />
    {label}
  </label>
);
const links = (dir: string) => (
  <div key={dir} className="tools wrap">
    <b>{dir.split('/').at(-1)}</b>
    {['video.mp4', 'cover.jpg', 'caption.txt'].map((f, i) => (
      <a className="small" key={f} href={'/' + dir + '/' + f} download>
        {['下载 MP4', '下载封面', '发布文案'][i]}
      </a>
    ))}
  </div>
);
function App() {
  const [state, setState] = useState<State>(),
    [e, setEpisode] = useState<Episode>(),
    [index, setIndex] = useState(0),
    [tab, setTab] = useState(0),
    [dirty, setDirty] = useState(false),
    [busy, setBusy] = useState(''),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [modal, setModal] = useState(''),
    [search, setSearch] = useState(''),
    [filter, setFilter] = useState('全部'),
    [status, setStatus] = useState('全部'),
    [preview, setPreview] = useState<Movie>(),
    [audio, setAudio] = useState(''),
    [quality, setQuality] = useState('4k'),
    [stills, setStills] = useState(false),
    [batch, setBatch] = useState<string[]>([]),
    [large, setLarge] = useState(''),
    [force, setForce] = useState(false);
  const player = useRef<PlayerRef>(null);
  const row = state?.episodes.find((r) => r.episode.id === e?.id);
  const locked = !!row?.archived;
  const missing = e?.items.filter((item) => !item.image).length ?? 0;
  const movie = useMemo(() => preview || (e ? silent(e) : undefined), [e, preview]);
  const i = e ? Math.min(index, e.items.length - 1) : 0,
    q = e?.items[i];
  const refresh = async () => {
    const data = await api<State>('state');
    setState(data);
    return data;
  };
  async function run(label: string, job: () => Promise<unknown>) {
    if (busy) return;
    setBusy(label + '…');
    setError('');
    setNotice('');
    try {
      await job();
    } catch (err) {
      setError(err instanceof Error ? err.message : '操作失败');
      await refresh().catch(() => {});
    } finally {
      setBusy('');
    }
  }
  useEffect(() => {
    void run('加载题库', refresh);
  }, []);
  const ref = (a: Episode) => ({ id: a.id, revision: a.revision });
  function accept(a: Episode) {
    setEpisode(a);
    setDirty(false);
    setPreview(undefined);
    setAudio('');
  }
  async function open(a: Episode) {
    accept(a);
    setIndex(0);
    setTab(0);
    setModal('');
    setSearch('');
    await refresh();
    setPreview((await api<Movie>('saved-preview', ref(a))) || undefined);
  }
  function change(v: Partial<Episode>) {
    if (!e || locked || busy) return;
    setError('');
    setEpisode({ ...e, ...v, review: 'draft' });
    setDirty(true);
    setPreview(undefined);
    setAudio('');
    setNotice('');
  }
  function edit(v: Partial<Question>) {
    if (!e || !q) return;
    const next = { ...q, ...v };
    if ('first' in v || 'second' in v) {
      next.image = '';
      next.reading = '';
      next.hints = hintPositions({ ...next, hints: [] }, i);
      next.source = '';
      next.full = '';
      next.scene = '';
      next.context = '';
      next.story = '';
      next.explain = '';
      next.reason = '';
      next.avoid = '';
      next.tags = '';
      next.voiceTake = 0;
    }
    if (
      [
        'first',
        'second',
        'title',
        'author',
        'dynasty',
        'scene',
        'story',
        'context',
        'image',
        'avoid',
        'full',
      ].some((k) => k in v)
    )
      next.imageOK = false;
    change({ items: e.items.map((a, j) => (j === i ? next : a)) });
  }
  function replace(a: Question, skip = false) {
    if (!q || !e || q.locked || q.imageLocked) return;
    const next = {
      ...a,
      id: q.id,
      locked: false,
      imageOK: false,
      seconds: q.seconds,
      progressive: q.progressive,
      hints: valid(a) ? hintPositions(a, i) : [],
    };
    change({
      items: e.items.map((x, j) => (i === j ? next : x)),
      skip: skip ? [...e.skip, verse(q)] : e.skip,
    });
  }
  async function save(approve = false) {
    if (!e) throw Error('请先打开一期');
    if (!dirty && !approve) return e;
    const a = await api<Episode>(approve ? 'approve' : 'save', { episode: e });
    accept(a);
    await refresh();
    return a;
  }
  useEffect(() => {
    if (!dirty || !e) return;
    const timer = busy || error ? undefined : setTimeout(() => void run('自动保存', () => save()), 950);
    const warn = (ev: BeforeUnloadEvent) => {
      ev.preventDefault();
      ev.returnValue = true;
    };
    window.addEventListener('beforeunload', warn);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('beforeunload', warn);
    };
  }, [dirty, e, busy, error]);
  useLayoutEffect(() => {
    if (movie && movie.scenes[i]) {
      player.current?.pause();
      player.current?.seekTo(movie.scenes[i].countdown + 2);
    }
  }, [movie, i]);
  const btn = (label: string, fn: () => unknown, primary = false, off = false) => (
    <button
      type="button"
      className={primary ? 'primary' : 'small'}
      disabled={!!busy || off}
      onClick={() => fn()}
    >
      {label}
    </button>
  );
  const shelf = (name: string) => {
    setSearch('');
    setStatus('全部');
    setModal(name);
  };
  const action = (op: string, params: object = {}, label = '保存') =>
    run(label, async () => {
      const a = await save();
      try {
        const next = await api<Episode>(op, { ...ref(a), i, ...params });
        accept(next);
        await refresh();
        setNotice(
          label +
            '完成' +
            (op === 'ai'
              ? '，当前有效题目 ' +
                next.items.filter(valid).length +
                '/' +
                next.items.length +
                '。请核对原文与出处。'
              : ''),
        );
      } catch (err) {
        const updated = (await refresh()).episodes.find((r) => r.episode.id === a.id)?.episode;
        if (updated && updated.revision !== a.revision) accept(updated);
        throw err;
      }
    });
  const ask = (mode: string) => {
    if (confirm('将向 DeepSeek 提交选题资料，按模型计费。继续？')) void action('ai', { mode }, 'AI 生成');
  };
  function lifecycle(op: string, a: Episode, label: string) {
    if (
      !confirm(label + '第 ' + a.number + ' 期？' + (op === 'purge' ? '题单不可恢复，保留导出、素材及历史记录。' : ''))
    )
      return;
    void run(label, async () => {
      await api(op, ref(a));
      await refresh();
      setBatch(batch.filter((x) => x !== a.id));
    });
  }
  const media = (kind: string) =>
    run(kind === 'fill-images' ? '补齐题图并生成封面' : '准备素材', async () => {
      const a = await save(),
        info = { ...ref(a), kind, i };
      const plan = await api<{
        count: number;
        reuse: number;
        total: number;
        used?: number;
        raiseTo?: number;
      }>('quote', info);
      const adjustment = plan.raiseTo !== undefined && plan.used !== undefined
        ? '\n本期上限 ¥' + a.limit + '，已预留 ¥' + plan.used.toFixed(6) +
          '，还差 ¥' + (plan.used + plan.total - a.limit).toFixed(6) +
          '。\n将本期预算提高到 ¥' + plan.raiseTo.toFixed(2) + ' 并继续生成？取消将保留原预算。'
        : '继续？';
      if (
        !confirm(
          (kind === 'fill-images'
            ? '确认本期诗词与封面题（第 ' + (a.cover + 1) + ' 题）？\n' +
              a.items.map((item, j) => (j + 1) + '. ' + verse(item)).join('\n') +
              '\n保留已有题图，缺图由火山引擎补齐，封面在本机生成。\n'
            : '') +
          '新请求 ' +
            plan.count +
            ' 项，复用 ' +
            plan.reuse +
            ' 项，预计 ¥' +
            plan.total.toFixed(4) +
            '。' + adjustment,
        )
      )
        return;
      try {
        if (kind === 'voice') {
          setPreview(await api<Movie>('preview', info));
          setNotice('已合成，点击右侧播放试听');
        } else {
          accept(await api<Episode>(kind, { ...info, total: plan.total, raiseTo: plan.raiseTo }));
          if (kind === 'fill-images') setNotice('题图已齐，封面可下载。请逐题核验画面。');
        }
      } finally {
        const data = await refresh();
        const after = data.episodes.find((r) => r.episode.id === a.id)?.episode;
        if (after && after.revision !== a.revision) accept(after);
      }
    });
  const upload = (op: string) => (
    <label className="small file">
      {op === 'logo' ? '上传 Logo' : '上传题图'}
      <input
        hidden
        type="file"
        accept="image/jpeg,image/png,image/webp"
        onChange={(ev) => {
          const f = ev.target.files?.[0];
          ev.target.value = '';
          if (!f) return;
          if (f.size > 10 * 1024 * 1024) {
            setError('图片不能超过 10 MB');
            return;
          }
          const reader = new FileReader();
          reader.onload = () => void action(op, { data: reader.result }, '上传');
          reader.readAsDataURL(f);
        }}
      />
    </label>
  );
  function output(ids: string[], retry = false) {
    void run('导出视频', async () => {
      if (e) await save();
      if (!confirm('导出 ' + ids.length + ' 期，未缓存的语音可能产生费用。继续？')) return;
      const report = await api<{
        success: number;
        reused: number;
        failed: number;
        results: { id: string; error?: string }[];
      }>('batch', { ids, quality, stills, force, retry });
      await refresh();
      setNotice('成功 ' + report.success + '，复用 ' + report.reused + '，失败 ' + report.failed);
      setError(
        report.results
          .filter((r) => r.error)
          .map((r) => r.id + ' ' + r.error)
          .join('；'),
      );
    });
  }
  const options = (
    <div className="tools wrap">
      <select value={quality} onChange={(ev) => setQuality(ev.target.value)}>
        <option value="4k">4K 超高清</option>
        <option value="1080p">1080P 全高清</option>
      </select>
      {toggle('导出题面与答案图', stills, setStills)}
      {toggle('强制新版本', force, setForce)}
    </div>
  );
  const messages = (
    <div aria-live="polite">
      {busy && <div className="note">{busy}</div>}
      {error && <div className="error">{error}</div>}
      {notice && <div className="note">{notice}</div>}
    </div>
  );
  const searchBox = field('搜索', search, setSearch);
  const outputs = (id: string) => state?.outputs.filter((o) => o.id === id) || [];
  const seek = (f: number, play = false) => {
    player.current?.pause();
    player.current?.seekTo(f);
    if (play) player.current?.play();
  };
  const stage = movie?.scenes[i];
  const issueButtons = (r: State['episodes'][number]) => {
    const a = r.episode;
    return (
      <div className="episode-actions">
        {r.trash ? (
          <>
            {btn('恢复', () => lifecycle('restore', a, '恢复'))}
            {!r.protected && btn('永久删除', () => lifecycle('purge', a, '永久删除'))}
          </>
        ) : (
          <>
            {btn('复制配置', () => run('新建', async () => open(await api('new', { copy: a.id }))))}
            <button
              className="plain"
              onClick={() =>
                r.archived
                  ? lifecycle('revise', a, '保留归档快照并修订')
                  : lifecycle('archive', a, '归档并锁定')
              }
            >
              <Archive />
              {r.archived ? '修订' : '归档'}
            </button>
            {!r.protected && (
              <button className="plain danger" onClick={() => lifecycle('trash', a, '移入回收站')}>
                <Trash2 />
                删除
              </button>
            )}
          </>
        )}
      </div>
    );
  };
  return (
    <div aria-busy={!!busy}>
      <header>
        <div className="bar">
          <div className="brand">
            <span className="seal">
              <Feather />
            </span>
            看图猜诗词
            <i />
            <span className="muted">视频制作台</span>
          </div>
          <div className="tools wrap">
            {btn('诗词库', () => shelf('诗词库'))}
            {btn('图片库', () => shelf('图片库'))}
            <button className="small" onClick={() => setModal('模型设置')}>
              <Settings2 />
              模型设置
            </button>
            <button className="small" onClick={() => setModal('制作工具')}>
              <ListChecks />
              制作工具
            </button>
          </div>
        </div>
      </header>
      {!e || !q || !movie || !stage ? (
        <main className="episode-home">
          <div className="row">
            <h1>
              期列表 <small>共 {state?.episodes.filter((r) => !r.trash).length ?? 0} 期</small>
            </h1>
            <button
              className="primary"
              onClick={() => run('新建一期', async () => open(await api('new', {})))}
            >
              <Plus />
              新建一期
            </button>
          </div>
          {messages}
          <div className="tools wrap filters">
            {['全部', '制作中', '已导出', '已归档', '回收站'].map((k) => (
              <button key={k} className={filter === k ? 'primary' : 'small'} onClick={() => setFilter(k)}>
                {k}
              </button>
            ))}
            <input
              placeholder="搜索期号、标题、诗句"
              value={search}
              onChange={(ev) => setSearch(ev.target.value)}
            />
          </div>
          <ul className="episode-list">
            {state?.episodes.map((r) => {
              const a = r.episode,
                out = outputs(a.id),
                label = r.trash ? '回收站' : r.archived ? '已归档' : out.length ? '已导出' : '制作中';
              if (filter === '全部' ? r.trash : filter !== label) return null;
              const term = search.trim();
              const number = /^(?:第\s*)?(\d+)\s*期?$/.exec(term);
              if (number ? Number(a.number) !== Number(number[1]) : !JSON.stringify(a).includes(term))
                return null;
              return (
                <li key={a.id}>
                  <button
                    className="episode-main"
                    disabled={r.trash}
                    onClick={() => run('读取本期', () => open(a))}
                  >
                    {a.items[0].image && <img width="42" src={'/' + a.items[0].image} />}
                    <b>{r.trash ? '原第' : '第'} {a.number} 期</b>
                    <span className={'status ' + (r.archived ? 'archived' : a.review)}>{label}</span>
                    <em>
                      {a.title}
                      <small>
                        {a.items
                          .map((q) => q.first)
                          .filter(Boolean)
                          .join(' · ') || '空题单'}
                      </small>
                      <small>
                        {a.items.filter(valid).length}/{a.items.length} 题 ·{' '}
                        {a.items.filter((q) => q.image).length} 张图 · {r.updated.slice(0, 10)}
                      </small>
                    </em>
                  </button>
                  {issueButtons(r)}
                </li>
              );
            })}
          </ul>
        </main>
      ) : (
        <main>
          <section className="editor">
            <div className="row toolbar">
              <button
                className="plain"
                onClick={() =>
                  run('返回期列表', async () => {
                    await save();
                    setEpisode(undefined);
                    setPreview(undefined);
                    setSearch('');
                    await refresh();
                  })
                }
              >
                ‹ 全部期数
              </button>
              <span className="status">
                第 {e.number} 期 ·{' '}
                {locked ? '已归档' : dirty ? '未保存' : e.review === 'checked' ? '已核对' : '已保存 · 待核'} ·
                已预留 ¥{row?.cost.toFixed(3)} / ¥{e.limit}
              </span>
            </div>
            <div className="panel">
              <nav>
                {tabs.map((t, j) => (
                  <button
                    key={t}
                    className={tab === j ? 'on' : ''}
                    onClick={() => {
                      setTab(j);
                      setAudio('');
                    }}
                  >
                    <b>{j + 1}</b>
                    {t}
                  </button>
                ))}
              </nav>
              <fieldset>
                {messages}
                {tab === 0 && (
                  <>
                    <div className="row">
                      <h3>期题与选题</h3>
                      <div className="tools wrap">
                        {['逐题插画', '提示与排版', '内容审核'].map((s) => (
                          <button
                            key={s}
                            className="plain"
                            onClick={() => document.getElementById(s)?.scrollIntoView({ behavior: 'smooth' })}
                          >
                            {s}
                          </button>
                        ))}
                      </div>
                    </div>
                    <fieldset disabled={locked} className="inner-fields">
                      <div className="pair">
                        {field('视频标题', e.title, (title) => change({ title }))}
                        {field('主题选题关键词', e.topic, (topic) => change({ topic }))}
                      </div>
                      <div className="tools wrap">
                        <select
                          value={e.items.length}
                          onChange={(ev) => {
                            const n = +ev.target.value;
                            if (n < e.items.length && !confirm('移除末尾题目？原有候选仍保留。')) return;
                            if (e.items.slice(n).some((a) => a.locked || a.imageLocked)) {
                              setError('请先解锁将被移除的题目');
                              return;
                            }
                            change({
                              items: Array.from({ length: n }, (_, j) => e.items[j] || blank(j)),
                              cover: Math.min(e.cover, n - 1),
                            });
                            setIndex(Math.min(i, n - 1));
                          }}
                        >
                          {Array.from({ length: 10 }, (_, j) => (
                            <option key={j} value={j + 1}>
                              {j + 1} 题
                            </option>
                          ))}
                        </select>
                        {btn(e.topic ? '按主题出题' : 'AI 随机出题', () => ask('all'), true)}
                        {btn('保留并补齐', () => ask('fill'))}
                        {toggle('避开近期同诗', e.avoidRecent, (avoidRecent) => change({ avoidRecent }))}
                      </div>
                    </fieldset>
                    <div className="poem-slots">
                      {e.items.map((a, j) => (
                        <button key={j} className={j === i ? 'chosen' : ''} onClick={() => setIndex(j)}>
                          <small>
                            {a.locked ? '锁定 · ' : ''}第 {j + 1} 题
                          </small>
                          <b>{a.first || '待填写'}</b>
                          <small>{a.author || a.difficulty}</small>
                        </button>
                      ))}
                    </div>
                    <div className="tools wrap">
                      {btn(
                        missing ? '确认诗词，补齐 ' + missing + ' 张题图并生成封面' : '生成封面',
                        () => media('fill-images'),
                        true,
                        locked || !e.items.every(valid),
                      )}
                      {!e.items.every(valid) && <small>请先填完每题的五言或七言诗句</small>}
                      {!dirty && row?.cover && (
                        <a className="small" href={'/' + row.cover} download={'看图猜诗词-第' + e.number + '期-cover.jpg'}>
                          下载封面 JPG
                        </a>
                      )}
                    </div>
                    <fieldset disabled={locked} className="inner-fields">
                      <div className="tools wrap">
                        {toggle('锁定选题', q.locked, (locked) => edit({ locked }))}
                        {btn('换一道', () => ask('swap'), false, q.locked || q.imageLocked)}
                        {btn('从诗词库选', () => shelf('诗词库'), false, q.locked || q.imageLocked)}
                        {btn('补全诗句', () => ask('complete'), false, q.locked || q.imageLocked)}
                        {btn(
                          '本期跳过',
                          () => replace(blank(i), true),
                          false,
                          q.locked || q.imageLocked || !valid(q),
                        )}
                      </div>
                      <fieldset className="inner-fields" disabled={q.locked || q.imageLocked}>
                        <div className="tools wrap">
                          {btn('粘贴完整诗联', () => {
                            const raw = window.prompt('粘贴五言或七言诗联，使用逗号或换行分隔');
                            if (!raw) return;
                            const parts = raw
                              .trim()
                              .split(/[，,。！？、\n]+/)
                              .map((s) => s.trim())
                              .filter(Boolean);
                            if (
                              parts.length > 2 ||
                              !valid({ ...q, first: parts[0] || '', second: parts[1] || '' })
                            ) {
                              setError('请粘贴一至两句同长的五言或七言原文');
                              return;
                            }
                            replace({ ...blank(i), first: parts[0], second: parts[1] || '' });
                          })}
                        </div>
                        <div className="pair">
                          {field('上句 / 单句', q.first, (first) =>
                            edit({ first: first.replace(/[，。！？、\s]/g, '') }),
                          )}
                          {field('下句（单句留空）', q.second, (second) =>
                            edit({ second: second.replace(/[，。！？、\s]/g, '') }),
                          )}
                        </div>
                        <div className="trio">
                          {field('诗名', q.title, (title) => edit({ title }))}
                          {field('朝代', q.dynasty, (dynasty) => edit({ dynasty }))}
                          {field('作者', q.author, (author) => edit({ author }))}
                        </div>
                        {field('原诗全文', q.full, (full) => edit({ full }), 3)}
                        {field('出处、版本与定位', q.source, (source) => edit({ source }))}
                        <div className="tools wrap">
                          {[false, true].map((whole) => (
                            <button
                              className="plain danger"
                              key={String(whole)}
                              disabled={!valid(q)}
                              onClick={() => {
                                const reason = window.prompt(
                                  '丢弃' +
                                    (whole ? '整首作品' : '当前诗句') +
                                    '并长期避重，填写原因（可留空）',
                                );
                                if (reason !== null) void action('discard', { whole, reason }, '丢弃');
                              }}
                            >
                              {whole ? '丢弃整首诗' : '丢弃这道题'}
                            </button>
                          ))}
                        </div>
                      </fieldset>
                      <h3 id="逐题插画">逐题插画 · 9:16 全屏背景</h3>
                      <select
                        className="wide"
                        value={e.style}
                        onChange={(ev) =>
                          change({
                            style: ev.target.value,
                            items: e.items.map((a) => ({ ...a, imageOK: false })),
                          })
                        }
                      >
                        {[...new Set([...styles, ...(state?.styles || []), e.style])].map((s) => (
                          <option key={s}>{s}</option>
                        ))}
                      </select>
                      <details>
                        <summary>编辑画风版本</summary>
                        {field(
                          '本期画风',
                          e.style,
                          (style) => change({ style, items: e.items.map((a) => ({ ...a, imageOK: false })) }),
                          3,
                        )}
                        {btn('存为画风版本', () =>
                          run('保存画风', async () => {
                            await api('style', { style: e.style });
                            await refresh();
                          }),
                        )}
                      </details>
                      <div className="strip">
                        {e.items.map((a, j) => (
                          <button key={j} onClick={() => setIndex(j)} className={j === i ? 'chosen' : ''}>
                            {a.image ? <img src={'/' + a.image} /> : j + 1}
                            <small>{a.imageOK ? '已核' : a.image ? '待核' : '缺图'}</small>
                          </button>
                        ))}
                      </div>
                      {field('原诗语境与人物处境', q.context, (context) => edit({ context }), 2)}
                      {field('典故与依据（无则留空）', q.story, (story) => edit({ story }), 2)}
                      {field(
                        '画面策划 · 人物关系、动作、前中远景与留白',
                        q.scene,
                        (scene) => edit({ scene }),
                        5,
                      )}
                      {field('需排除的误导线索', q.avoid, (avoid) => edit({ avoid }))}
                      <details>
                        <summary>完整生图提示词</summary>
                        <p className="copy">
                          {prompt(e, q)}
                          {'\n排除：' + negative + '、' + q.avoid}
                        </p>
                      </details>
                      <div className="tools wrap">
                        {btn('重写画面策划', () => ask('scene'), false, q.locked || q.imageLocked)}
                        {btn(
                          q.image ? '重新生图' : '生成本题图片',
                          () => media(q.image ? 'redraw' : 'image'),
                          true,
                          q.imageLocked,
                        )}
                        {!q.imageLocked && upload('image-upload')}
                        {btn('历史版本', () => {
                          shelf('图片库');
                          setSearch(verse(q));
                        })}
                      </div>
                      {q.image && (
                        <div className="tools wrap">
                          {btn('查看原图', () => setLarge(q.image))}
                          {toggle('锁定题图', q.imageLocked, (imageLocked) => edit({ imageLocked }))}
                          {toggle('已核验画面、无文字且线索准确', q.imageOK, (imageOK) => edit({ imageOK }))}
                        </div>
                      )}
                      <h3 id="提示与排版">提示与排版</h3>
                      <p>依次点选一至两个字。再次点击取消，已选满时替换第二字。</p>
                      {[q.first, q.second].filter(Boolean).map((line, j) => (
                        <div className="glyphs" key={j}>
                          {[...line].map((c, k) => {
                            const x = k + j * [...q.first].length,
                              h = q.hints.indexOf(x);
                            return (
                              <button
                                key={k}
                                className={h >= 0 ? 'chosen' : ''}
                                onClick={() =>
                                  edit({
                                    hints:
                                      h >= 0 ? q.hints.filter((a) => a !== x) : [...q.hints.slice(0, 1), x],
                                  })
                                }
                              >
                                {c}
                                {h >= 0 && <small>{h + 1}</small>}
                              </button>
                            );
                          })}
                        </div>
                      ))}
                      <p>{q.reason}</p>
                      <div className="tools wrap">
                        {btn('首尾', () => edit({ hints: [0, chars(q).length - 1] }), false, !valid(q))}
                        {btn(
                          '各句首字',
                          () => edit({ hints: q.second ? [0, [...q.first].length] : [0] }),
                          false,
                          !valid(q),
                        )}
                        {btn('单字挑战', () => edit({ hints: [q.hints[0] ?? 0] }))}
                        {toggle('剩两秒追加第二字', q.progressive, (progressive) => edit({ progressive }))}
                      </div>
                      <div className="pair">
                        <select
                          value={q.layout}
                          onChange={(ev) => edit({ layout: ev.target.value, offset: 0 })}
                        >
                          {positions.map((s) => (
                            <option key={s}>{s}</option>
                          ))}
                        </select>
                        {range('倒计时（秒）', q.seconds, (seconds) => edit({ seconds }), 3, 15)}
                      </div>
                      <details>
                        <summary>文字、遮罩与图片微调</summary>
                        <div className="pair">
                          {range('上下位置', q.offset, (offset) => edit({ offset }), -80, 80)}
                          {range('字号', q.size, (size) => edit({ size }), 58, 112)}
                          {range('字距', q.gap, (gap) => edit({ gap }), 0, 24)}
                          {range('行距', q.spacing, (spacing) => edit({ spacing }), 6, 44)}
                          {range('遮罩', q.shade, (shade) => edit({ shade }), 0, 90)}
                          <label>
                            字色{' '}
                            <input
                              type="color"
                              value={q.color}
                              onChange={(ev) => edit({ color: ev.target.value })}
                            />
                          </label>
                          {range('缩放', q.zoom, (zoom) => edit({ zoom }), 100, 160)}
                          {range('左右焦点', q.x, (x) => edit({ x }), 0, 100)}
                          {range('上下焦点', q.y, (y) => edit({ y }), 0, 100)}
                        </div>
                      </details>
                      <details>
                        <summary>博客 Logo 与封面</summary>
                        {field('片尾博客名', e.blog, (blog) => change({ blog }))}
                        {upload('logo')}
                        {btn('恢复小山芝士', () => change({ logo: 'brand/xiaoshan-zhishi.png' }))}
                        <div className="pair">
                          {range(
                            'Logo 大小',
                            e.logoWidth,
                            (logoWidth) => change({ logoWidth, logoX: Math.min(e.logoX, 1080 - logoWidth) }),
                            70,
                            220,
                          )}
                          {range('透明度', e.opacity, (opacity) => change({ opacity }), 0, 100)}
                          {range('横坐标', e.logoX, (logoX) => change({ logoX }), 0, 1080 - e.logoWidth)}
                          {range('纵坐标', e.logoY, (logoY) => change({ logoY }), 0, 1650)}
                        </div>
                        封面取自{' '}
                        <select value={e.cover} onChange={(ev) => change({ cover: +ev.target.value })}>
                          {e.items.map((_, j) => (
                            <option key={j} value={j}>
                              第 {j + 1} 题
                            </option>
                          ))}
                        </select>
                      </details>
                      <h3 id="内容审核">内容审核</h3>
                      {field(
                        '全期校对依据与异文说明',
                        e.reviewNote,
                        (reviewNote) => change({ reviewNote }),
                        2,
                      )}
                      {btn('确认全期内容已核对', () => run('审核', () => save(true)))}
                    </fieldset>
                  </>
                )}
                {tab === 1 && (
                  <>
                    <h3>主持台词与配音</h3>
                    <fieldset className="inner-fields" disabled={locked}>
                      <div className="tools wrap">
                        {btn('AI 重写首尾', () => ask('host'))}
                        {btn('往期台词', () => shelf('往期台词'))}
                      </div>
                      {field('开场白', e.opening, (opening) => change({ opening }), 2)}
                      {field('收尾', e.closing, (closing) => change({ closing }), 2)}
                      {toggle('朗读朝代、作者与诗名', e.credit, (credit) => change({ credit }))}
                      {toggle('朗读诗意解读', e.explanation, (explanation) => change({ explanation }))}
                      <div className="pair">
                        {range('人声音量', e.volume, (volume) => change({ volume }), 20, 100)}
                        {range('倒计时与揭晓音量', e.tick, (tick) => change({ tick }), 0, 60)}
                      </div>
                      <select value={i} onChange={(ev) => setIndex(+ev.target.value)}>
                        {e.items.map((a, j) => (
                          <option key={j} value={j}>
                            第 {j + 1} 题 · {a.first}
                          </option>
                        ))}
                      </select>
                      {field('揭晓朗读（留空按原句读）', q.reading, (reading) => edit({ reading }))}
                      {field('本题诗意解读', q.explain, (explain) => edit({ explain }), 2)}
                    </fieldset>
                    <h3>逐段试听</h3>
                    <p>使用当前设置，云端未缓存的语音会计费。</p>
                    {script(e).map((line, j) => (
                      <div className="cue" key={j}>
                        <span>{j === 0 ? '开场' : j > e.items.length ? '收尾' : '第 ' + j + ' 题'}</span>
                        <p>{line}</p>
                        {btn('试听', () =>
                          run('合成语音', async () => {
                            const a = await save();
                            setAudio('/' + (await api<string>('play', { ...ref(a), i: j })));
                          }),
                        )}
                        {!locked &&
                          btn('重录', () => {
                            if (confirm('另存新配音，云端按字数计费。继续？'))
                              void run('重新配音', async () => {
                                const a = await save();
                                const result = await api<{ episode: Episode; file: string }>('retake', {
                                  ...ref(a),
                                  i: j,
                                });
                                accept(result.episode);
                                setAudio('/' + result.file);
                                await refresh();
                              });
                          })}
                      </div>
                    ))}
                    {audio && <audio src={audio} key={audio} autoPlay controls />}
                  </>
                )}
                {tab === 2 && (
                  <>
                    <h3>音画时间轴 · {(movie.frames / 30).toFixed(1)} 秒</h3>
                    <p>
                      {preview
                        ? '已合成，请核对逐句读音、尾音及揭晓时机。'
                        : '当前为无声排版预览，语音时长为估算。'}
                    </p>
                    {movie.scenes.map((s, j) => (
                      <div className="cue" key={j}>
                        <span>{(s.start / 30).toFixed(1)}s</span>
                        <p>{verse(e.items[j]) || '待填写'}</p>
                        {btn('题面', () => seek(s.countdown))}
                        {btn('揭晓', () => seek(s.reveal - 8, true))}
                        {btn('答案', () => seek(s.answer + 1))}
                      </div>
                    ))}
                    <div className="tools wrap">
                      {btn('查看封面', () => seek(coverFrame(movie)))}
                      {btn('查看片尾', () => seek(movie.outro))}
                      {btn('从头播放', () => seek(0, true))}
                    </div>
                    <h3>本地导出</h3>
                    {options}
                    <p>
                      已核图 {e.items.filter((a) => a.imageOK).length}/{e.items.length}
                      {e.review === 'checked' ? ' · 内容已核对' : ' · 内容待核'}
                    </p>
                    <div className="tools wrap">
                      {btn('导出本期', () => output([e.id]), true, !preview)}
                      {!locked &&
                        btn(
                          '归档本期',
                          () =>
                            run('归档', async () => {
                              if (!confirm('锁定本期题目与音画版本？')) return;
                              await api('archive', ref(e));
                              await open(
                                (await refresh()).episodes.find((a) => a.episode.id === e.id)!.episode,
                              );
                            }),
                          false,
                          !preview || e.review !== 'checked',
                        )}
                    </div>
                    {outputs(e.id).map((o) => links(o.dir))}
                  </>
                )}
                <footer>
                  {btn('保存本期', () => run('保存本期', () => save()), false, locked || !dirty)}
                  {tab > 0 && !locked && btn('合成预览', () => media('voice'), true)}
                  {tab < 2 &&
                    btn(
                      '下一步 · ' + tabs[tab + 1],
                      () =>
                        run('保存题单', async () => {
                          await save();
                          setTab(tab + 1);
                        }),
                      true,
                    )}
                </footer>
              </fieldset>
            </div>
          </section>
          <aside className="sticky-preview">
            <div className="row">
              <h2>竖屏预览</h2>
              <span className="ratio">{preview ? '已合成' : '无声'} · 9:16</span>
            </div>
            <div className="screen">
              <Player
                ref={player}
                component={Quiz}
                inputProps={{ movie, web: true }}
                durationInFrames={movie.frames}
                fps={30}
                compositionWidth={1080}
                compositionHeight={1920}
                style={{ width: '100%', height: '100%' }}
                controls
              />
            </div>
            <div className="tools wrap">
              {btn('看题面', () => seek(stage.countdown))}
              {btn('播放揭晓', () => seek(stage.reveal - 6, true))}
              {btn('看答案', () => seek(stage.answer + 2))}
            </div>
          </aside>
        </main>
      )}
      {state && modal === '模型设置' && (
        <ModelSettings
          data={state.settings}
          close={() => setModal('')}
          save={async (edits) => {
            await api('settings', { edits });
            await refresh();
            setPreview(undefined);
            setModal('');
          }}
          preview={async (provider, speaker) => '/' + (await api<string>('sample', { provider, speaker }))}
        />
      )}
      {state && modal && modal !== '模型设置' && (
        <Modal
          title={modal}
          close={() => {
            setModal('');
            setSearch('');
          }}
        >
          {messages}
          {modal === '制作工具' ? (
            <>
              <h3>预算与待确认请求</h3>
              <p>本栏目累计预留 ¥{state.settings.spent.toFixed(4)}，实际费用以服务账单为准。</p>
              {e && !locked && range('本期预算（元）', e.limit, (limit) => change({ limit }), 1, 100)}
              {state.pending.map((a) => (
                <div key={a.key}>
                  <p>
                    {a.id} · {a.key} · ¥{a.cost.toFixed(4)}
                  </p>
                  {btn('已核对账单，保留预留并解锁', () =>
                    run('核对', async () => {
                      await api('resolve', a);
                      await refresh();
                    }),
                  )}
                </div>
              ))}
              <h3>批量导出</h3>
              {options}
              {state.episodes
                .filter((r) => !r.trash)
                .map(({ episode: a }) => (
                  <div key={a.id}>
                    {toggle('第 ' + a.number + ' 期 · ' + a.title, batch.includes(a.id), (yes) =>
                      setBatch(yes ? [...batch, a.id] : batch.filter((x) => x !== a.id)),
                    )}
                  </div>
                ))}
              <footer>
                {btn('导出选中期', () => output(batch), true, !batch.length)}
                {btn('重跑失败项', () => output(batch, true), false, !batch.length)}
              </footer>
            </>
          ) : (
            <>
              {searchBox}
              {modal === '往期台词' &&
                state.episodes
                  .filter((r) => !r.trash && r.episode.id !== e?.id)
                  .map(({ episode: a }) => (
                    <div className="cue" key={a.id}>
                      <p>
                        {a.opening}
                        <br />
                        {a.closing}
                      </p>
                      {btn('使用', () => {
                        change({ opening: a.opening, closing: a.closing });
                        setModal('');
                      })}
                    </div>
                  ))}
              {modal === '诗词库' && (
                <>
                  <div className="tools wrap">
                    {['全部', '待选', '已用', '收藏', '已丢弃'].map((k) => (
                      <button
                        key={k}
                        className={k === status ? 'primary' : 'small'}
                        onClick={() => setStatus(k)}
                      >
                        {k}
                      </button>
                    ))}
                  </div>
                  {status === '已丢弃' &&
                    state.blocked
                      .filter((a) => a.key.includes(search))
                      .map((a) => (
                        <div key={a.key} className="cue">
                          <p>
                            {a.key} · {a.reason}
                          </p>
                          {btn('恢复候选', () =>
                            run('恢复', async () => {
                              await api('unblock', a);
                              await refresh();
                            }),
                          )}
                        </div>
                      ))}
                  {status !== '已丢弃' &&
                    state.library.map(({ q: a, star }) => {
                      const key = verse(a),
                        blocked = state.blocked.some((x) => x.key === key || x.key === workKey(a)),
                        used = lines(a).some((l) => state.used.includes(l));
                      if (
                        !JSON.stringify(a).includes(search) ||
                        blocked ||
                        (status === '已用' && !used) ||
                        (status === '待选' && used) ||
                        (status === '收藏' && !star)
                      )
                        return null;
                      return (
                        <div key={key} className="cue">
                          <p>
                            {key}
                            <br />
                            <small>
                              {a.author} · 《{a.title}》 · {used ? '已用' : '候选'}
                            </small>
                          </p>
                          {btn(star ? '取消收藏' : '收藏', () =>
                            run('收藏', async () => {
                              await api('star', { key });
                              await refresh();
                            }),
                          )}
                          {e &&
                            !locked &&
                            btn(
                              '选用',
                              () => {
                                replace(a);
                                setModal('');
                                setSearch('');
                              },
                              false,
                              used || q?.locked || q?.imageLocked,
                            )}
                        </div>
                      );
                    })}
                </>
              )}
              {modal === '图片库' && (
                <div className="gallery">
                  {state.images
                    .filter((a) => JSON.stringify(a).includes(search))
                    .map((a) => (
                      <div key={a.path}>
                        <button onClick={() => setLarge(a.path)}>
                          <img src={'/' + a.path} />
                        </button>
                        <p>
                          {a.k}
                          <br />
                          {a.meta.style} · {a.meta.source}
                        </p>
                        {e &&
                          !locked &&
                          !q?.imageLocked &&
                          btn('选用此图', () => {
                            edit({ image: a.path });
                            setModal('');
                            setSearch('');
                          })}
                        <a className="plain" href={'/' + a.path} download>
                          下载
                        </a>
                      </div>
                    ))}
                </div>
              )}
            </>
          )}
        </Modal>
      )}
      {large && (
        <Modal title="原图" close={() => setLarge('')}>
          <img src={'/' + large} className="large" />
        </Modal>
      )}
    </div>
  );
}
createRoot(document.getElementById('root')!).render(<App />);
