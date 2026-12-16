import { envPath, inherited } from '../environment';
import { answerEnd } from '../timeline';
import { rememberScript } from '../pipeline/saved-script';
import { randomUUID } from 'node:crypto';
import {
  readdirSync,
  statSync,
  existsSync,
  mkdirSync,
  rmSync,
  writeFileSync,
  renameSync,
} from 'node:fs';
import { parseEnv } from 'node:util';
import type { Entry } from '../lexicon';
import { citations, json, read, save, validId, load, validate, hash } from '../pipeline/content';
import { planAssets, prepare, reserve, spent, quote, budget } from '../pipeline/assets';
import {
  artPublic,
  deleteArt,
  generateArt,
  loadArt,
  resolveArtFile,
  salvageArt,
  saveArtPrompt,
  selectArt,
  reuseArt,
  selectedArt,
  themePrompt,
} from '../pipeline/art';
import { acquireLock, releaseLock } from '../pipeline/lock';
import {
  writeScript,
  rewriteLine,
  parseLines,
  scriptEstimate,
  type Script,
} from '../providers/deepseek';
import {
  vocabEstimate,
  vocabulary,
  replaceOneWord,
  type Candidate,
} from '../providers/vocabulary';
import { deliver, cleanup } from '../pipeline/export';
import { defaultQuality, parseQuality, profiles } from '../quality';
import {
  generate,
  models,
  previewLine,
  speakers,
  validSpeakerId,
  voiceCatalog,
  voiceSpeaker,
  type Source,
} from '../providers/cloud';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

type Production = { label: string; since: string };
let production: Production | null = null;
let queue = Promise.resolve();

const settings = [
  'IMAGE_PROVIDER',
  'VOICE_PROVIDER',
  'VOICE_SPEAKER',
  'BUDGET_CNY',
  'DEEPSEEK_MODEL',
  'DASHSCOPE_WORKSPACE_ID',
  'ARK_IMAGE_MODEL',
  'VOLC_IMAGE_CNY',
  'VOLC_TTS_PER_10K_CNY',
];
const secrets = ['DEEPSEEK_API_KEY', 'DASHSCOPE_API_KEY', 'ARK_API_KEY', 'VOLC_SPEECH_API_KEY'];
function refresh() {
  const file = envPath();
  const conf = parseEnv(existsSync(file) ? read(file) : '');
  for (const k of [...settings, ...secrets]) {
    if (!inherited.has(k)) {
      if (conf[k] !== undefined) process.env[k] = conf[k];
      else delete process.env[k];
    }
  }
}
export function configure(changes: Record<string, string>) {
  const file = envPath();
  let content = existsSync(file) ? read(file) : read('.env.example');
  for (const [k, v] of Object.entries(changes)) {
    if (
      ![...settings, ...secrets].includes(k) ||
      typeof v !== 'string' ||
      v.length > 512 ||
      !/^[a-zA-Z0-9_./+=:-]*$/.test(v) // model ids like doubao-seedream-5-5-261028
    )
      throw Error('配置格式不正确');
    if (secrets.includes(k) && !v) continue;
    if (inherited.has(k) && v !== process.env[k]) throw Error(k + ' 已由系统环境指定，请在终端更改');
    if (k.endsWith('_PROVIDER') && !['bailian', 'volcengine', 'local'].includes(v))
      throw Error('未知素材来源');
    if (k === 'VOICE_SPEAKER' && v) {
      const provider = (changes.VOICE_PROVIDER || process.env.VOICE_PROVIDER || 'local') as Source;
      const src = ['local', 'bailian', 'volcengine'].includes(provider) ? provider : 'local';
      if (!validSpeakerId(src, v)) throw Error('未知音色，请从列表选择或填写控制台中的 voice_type');
    }
    if (k === 'DEEPSEEK_MODEL' && !['deepseek-flash', 'deepseek-v4-pro'].includes(v))
      throw Error('未知模型');
    if (
      k.endsWith('_CNY') &&
      ((!v && k === 'BUDGET_CNY') || (v && !(Number.isFinite(Number(v)) && Number(v) > 0)))
    )
      throw Error('请填写正数金额');
    const re = new RegExp('^[ \\t]*(?:export[ \\t]+)?' + k + '[ \\t]*=.*$', 'gm');
    content = re.test(content) ? content.replace(re, k + '=' + v) : content + '\n' + k + '=' + v + '\n';
  }
  const tmp = file + '.' + randomUUID();
  writeFileSync(tmp, content, { mode: 0o600, flag: 'wx' });
  renameSync(tmp, file);
  return state();
}
const files = (dir: string) =>
  readdirSync(dir)
    .filter((s) => s.endsWith('.json') && validId(s.slice(0, -5)))
    .sort();
export function state() {
  refresh();
  const cfg = Object.fromEntries(settings.map((k) => [k, process.env[k] ?? '']));
  cfg.BUDGET_CNY ||= '1';
  cfg.DEEPSEEK_MODEL ||= 'deepseek-flash';
  cfg.IMAGE_PROVIDER ||= 'local';
  cfg.VOICE_PROVIDER ||= 'local';
  const voice = (['local', 'bailian', 'volcengine'].includes(cfg.VOICE_PROVIDER)
    ? cfg.VOICE_PROVIDER
    : 'local') as Source;
  cfg.VOICE_SPEAKER = voiceSpeaker(voice);
  const focuses = new Map<string, string>(
    existsSync('content/vocabulary/words.json')
      ? json('content/vocabulary/words.json').map((x: { word: string; focus: string }) => [x.word, x.focus])
      : [],
  );
  const episodes = files('content/episodes').map((file) => {
    const p = load(file.slice(0, -5));
    return {
      id: p.raw.id,
      theme: p.themeId,
      review: p.raw.review,
      targets: p.questions.map(q => q.targetIndex),
      words: p.questions.map((q) => q.word),
      pinyin: p.questions.map((q) => q.pinyin.join(' ')),
      cost: scriptEstimate(p),
      entries: p.raw.items.map((i) => i.entry ?? null),
      focuses: p.raw.items.map((i) => i.focus ?? focuses.get(i.word) ?? ''),
      meanings: p.questions.map((q) => q.meaning ?? ''),
    };
  });
  const themes = readdirSync('themes')
    .filter((id) => validId(id) && existsSync('themes/' + id + '/theme.json'))
    .map((id) => ({ id, ...json('themes/' + id + '/theme.json') }));
  return {
    cfg,
    keys: Object.fromEntries(secrets.map((k) => [k, Boolean(process.env[k])])),
    episodes,
    themes,
    spent: spent(),
    vocabCost: vocabEstimate(),
    citations: citations(),
    quality: { default: defaultQuality, profiles },
    production,
    voices: voiceCatalog,
    voiceDefaults: speakers,
  };
}
export function saveEpisode(
  id: string,
  words: string[],
  theme: string,
  create: boolean,
  meanings?: string[],
  selection?: string | (string | null)[],
  entries?: (Entry | null)[],
  targets?: number[],
) {
  if (
    !validId(id) ||
    !Array.isArray(words) ||
    words.length !== 5 ||
    !words.every((w) => typeof w === 'string' && /^\p{Script=Han}{2,4}$/u.test(w))
  )
    throw Error('请填入五个二至四字词');
  const file = 'content/episodes/' + id + '.json';
  if (create && existsSync(file)) throw Error('期号已存在，请刷新页面');
  if (create && !/^read-\d{3,6}$/.test(id)) throw Error('请使用数字期号');
  const old = create ? null : load(id).raw;
  if (old?.review === 'archived') throw Error('已归档期不可修改');
  if (!validId(theme) || !existsSync('themes/' + theme + '/theme.json')) throw Error('主题不存在');
  if (
    meanings !== undefined &&
    (!Array.isArray(meanings) ||
      meanings.length !== 5 ||
      meanings.some((m) => typeof m !== 'string' || !m.trim()))
  )
    throw Error('请填齐五条释义，或用 AI 补释义');
  if (entries !== undefined && (!Array.isArray(entries) || entries.length !== 5 || entries.some((e) => !e)))
    throw Error('请填齐五个词条或用 AI 补全');
  const sources = Array.isArray(selection) ? selection : words.map(() => selection);
  if (targets && (!Array.isArray(targets) || targets.length !== 5)) throw Error('请为五题选择目标字');
  if (sources.length !== 5 || sources.some((id) => id != null && (typeof id !== 'string' || !/^[a-f0-9-]{36}$/.test(id))))
    throw Error('选词记录无效');
  type Draw = { mode: string; model: string; items?: Candidate[]; item?: Candidate };
  const records = new Map<string, Draw>();
  const items = words.map((word, i) => {
    const key = sources[i];
    if (key && !records.has(key)) records.set(key, json('local/vocabulary/' + key + '.json'));
    const record = key ? records.get(key) : undefined;
    const previous = old?.items.find((x) => x.word === word);
    const gen = record?.item?.word === word ? record.item : record?.items?.find((v) => v.word === word);
    const targetIndex = targets?.[i] ?? previous?.targetIndex ?? gen?.targetIndex;
    if (targetIndex === undefined || !Number.isInteger(targetIndex) || ![...word][targetIndex])
      throw Error(word + ' 请选择目标字');
    const target = [...word][targetIndex];
    const meaning = meanings?.[i]?.trim() ?? previous?.meaning ?? gen?.meaning;
    const source = record?.model + ' / ' + key;
    const entry = entries?.[i] ?? previous?.entry ?? gen?.entry;
    const sameEntry = (other?: Entry) => JSON.stringify(entry) === JSON.stringify(other);
    if (previous && previous.targetIndex === targetIndex && previous.meaning === meaning && sameEntry(previous.entry))
      return { ...previous, id: old!.items[i].id };
    return {
      ...previous,
      id: old?.items[i]?.id ?? 'q' + (i + 1),
      word, target, targetIndex,
      meaning,
      entry,
      focus: gen?.target === target ? gen.focus : previous?.target === target ? previous.focus : undefined,
      difficulty: previous?.difficulty ?? gen?.difficulty ?? i + 1,
      source:
        previous?.source ??
        (gen && record?.mode !== 'define' ? source : '工作台自拟词单'),
      meaningSource:
        gen && gen.meaning === meaning && sameEntry(gen.entry)
          ? source
          : '工作台编辑',
    };
  });
  const unchanged = old && JSON.stringify(items) === JSON.stringify(old.items);
  const raw = {
    ...old,
    id,
    title: old?.title ?? '单字认读挑战 第' + id.slice(5) + '期',
    audience: old?.audience ?? '大众',
    theme,
    review: unchanged ? old.review : ('draft' as const),
    items,
  };
  if (!unchanged && 'reviewNote' in raw) delete raw.reviewNote;
  validate(raw, id);
  if (old && old.theme !== theme) {
    const board = loadArt(id, theme);
    if (board.items.length) saveArtPrompt(id, theme, board.prompt);
  }
  save(file, raw);
  return state();
}

function episodeNum(id: string) {
  const m = id.match(/^read-(\d+)$/);
  return m ? Number(m[1]) : NaN;
}
function formatEpisodeId(n: number) {
  return 'read-' + String(n).padStart(3, '0');
}
function relocateDir(from: string, to: string) {
  if (!existsSync(from) || from === to) return;
  if (!existsSync(to)) {
    renameSync(from, to);
    return;
  }
  // Old export folders remain versioned and are never moved when draft numbers change.
  rmSync(from, { recursive: true, force: true });
}
function relocateEpisode(from: string, to: string) {
  if (from === to) return;
  if (!validId(from) || !validId(to)) throw Error('期号不合法');
  const src = 'content/episodes/' + from + '.json';
  if (!existsSync(src)) throw Error('期文件不存在 ' + from);
  if (existsSync('content/episodes/' + to + '.json')) throw Error('目标期号已存在 ' + to);
  const raw = json(src);
  raw.id = to;
  raw.title = '单字认读挑战 第' + to.slice(5) + '期';
  save('content/episodes/' + to + '.json', raw);
  rmSync(src, { force: true });
  for (const base of ['local/art/', 'local/scripts/']) {
    relocateDir(base + from, base + to);
  }
}
function rewriteBatches(map: Map<string, string>) {
  if (!existsSync('content/batches')) return;
  for (const name of readdirSync('content/batches').filter((f) => f.endsWith('.json'))) {
    const path = 'content/batches/' + name;
    const batch = json(path);
    if (!Array.isArray(batch.episodes)) continue;
    batch.episodes = [
      ...new Set(
        batch.episodes
          .map((id: string) => map.get(id) ?? id)
          .filter((id: string) => id && existsSync('content/episodes/' + id + '.json')),
      ),
    ];
    save(path, batch);
  }
}
function renumberDrafts() {
  const list = files('content/episodes')
    .map((file) => {
      const id = file.slice(0, -5);
      return { id, review: json('content/episodes/' + file).review as string, num: episodeNum(id) };
    })
    .filter((e) => Number.isFinite(e.num))
    .sort((a, b) => a.num - b.num);
  const archived = new Set(list.filter((e) => e.review === 'archived').map((e) => e.num));
  const map = new Map<string, string>();
  for (const e of list.filter((e) => e.review === 'archived')) map.set(e.id, e.id);
  const plan: { from: string; to: string }[] = [];
  let n = 1;
  for (const e of list.filter((e) => e.review !== 'archived')) {
    while (archived.has(n)) n++;
    const to = formatEpisodeId(n);
    map.set(e.id, to);
    if (e.id !== to) plan.push({ from: e.id, to });
    n++;
  }
  const temps = plan.map(({ from, to }, i) => {
    const tmp = 'read-tmp-' + i + '-' + randomUUID().replace(/-/g, '').slice(0, 8);
    relocateEpisode(from, tmp);
    return { tmp, to };
  });
  for (const { tmp, to } of temps) relocateEpisode(tmp, to);
  return map;
}
export function archiveEpisode(id: string) {
  if (!validId(id)) throw Error('期号不合法');
  const p = load(id);
  if (p.raw.review === 'archived') return state();
  save('content/episodes/' + id + '.json', { ...p.raw, review: 'archived' });
  return state();
}
export function deleteEpisode(id: string) {
  if (!validId(id)) throw Error('期号不合法');
  const p = load(id);
  if (p.raw.review === 'archived') throw Error('已归档期不可删除，以免打乱期号');
  salvageArt(id);
  rmSync('content/episodes/' + id + '.json', { force: true });
  for (const base of ['local/art/', 'local/scripts/']) {
    if (base === 'local/art/' && id === 'library') continue;
    rmSync(base + id, { recursive: true, force: true });
  }
  const map = renumberDrafts();
  map.set(id, '');
  rewriteBatches(map);
  return state();
}
export async function previewVoice(speaker?: string) {
  refresh();
  const provider = (['local', 'bailian', 'volcengine'].includes(process.env.VOICE_PROVIDER || '')
    ? process.env.VOICE_PROVIDER
    : 'local') as Source;
  const id = voiceSpeaker(provider, typeof speaker === 'string' ? speaker : undefined);
  if (!validSpeakerId(provider, id)) throw Error('请选择有效音色');
  mkdirSync('.cache', { recursive: true });
  const key = hash([provider, id, previewLine, models[provider].voice].join('\n'));
  const file = '.cache/voice-preview-' + key.slice(0, 24) + (provider === 'local' ? '.wav' : '.mp3');
  if (!existsSync(file)) {
    if (provider === 'local') {
      const aiff = file + '.aiff';
      execFileSync('say', ['-v', id, '-r', '135', '-o', aiff, '--file-format=AIFF', previewLine]);
      execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', aiff, file]);
      rmSync(aiff, { force: true });
    } else {
      const credential = provider === 'bailian' ? 'DASHSCOPE_API_KEY' : 'VOLC_SPEECH_API_KEY';
      if (!process.env[credential]) throw Error('请先配置 ' + credential);
      const price =
        provider === 'bailian'
          ? (0.8 * previewLine.length * 2) / 10000
          : (Number(process.env.VOLC_TTS_PER_10K_CNY) * previewLine.length * 2) / 10000;
      if (provider === 'volcengine' && !(Number.isFinite(price) && price > 0))
        throw Error('请配置火山引擎的正数单价');
      budget(price);
      reserve(price, 'voice-preview-' + key.slice(0, 12));
      try {
        writeFileSync(file, await generate(provider, 'voice', previewLine, id));
      } catch (e) {
        const tip = e instanceof Error ? e.message : '';
        throw Error(
          tip.includes('HTTP')
            ? tip + '。若提示未开通或无权限，请到火山/百炼控制台开通对应音色后再试。'
            : '试听失败：' + tip.slice(0, 120),
        );
      }
    }
  }
  const buf = readFileSync(file);
  const mime = provider === 'local' ? 'audio/wav' : 'audio/mpeg';
  return {
    speaker: id,
    provider,
    text: previewLine,
    audio: 'data:' + mime + ';base64,' + buf.toString('base64'),
  };
}
export async function suggest(topic: string, words?: string[], exclude?: string[], resume?: string) {
  refresh();
  return vocabulary(topic, words, exclude, resume);
}
export async function replaceWord(exclude?: string[], topic?: string) {
  refresh();
  return replaceOneWord(exclude ?? [], topic ?? '');
}
export async function rewriteCue(
  id: string,
  kind: 'opening' | 'closing',
  keep: string,
  token: string,
) {
  refresh();
  const p = load(id);
  const draft = drafts.get(token);
  if (!draft || draft.id !== id || draft.stamp !== hash(JSON.stringify(p.raw)))
    throw Error('稿件已过期或题单有变，请重新打开本期');
  const result = await rewriteLine(p, kind, keep, reserve);
  if (draft.script.model !== 'demo') draft.script = result.script;
  return { text: result.text, familiar: result.familiar, script: draft.script };
}
export function artBoard(id: string, theme: string) {
  refresh();
  if (!validId(id)) throw Error('期号不合法');
  return artPublic(id, loadArt(id, theme));
}
export async function artAction(
  action: string,
  id: string,
  theme: string,
  body: { prompt?: string; item?: string; variation?: boolean },
) {
  refresh();
  if (!validId(id) || !validId(theme)) throw Error('期号或主题不合法');
  if (action === 'list') return artBoard(id, theme);
  if (action === 'prompt') return saveArtPrompt(id, theme, body.prompt ?? '');
  if (action === 'generate') return generateArt(id, theme, body.prompt, body.variation === true);
  if (action === 'reuse' && body.item) return reuseArt(id, theme, body.item);
  if (action === 'select') {
    return selectArt(id, theme, body.item ?? '');
  }
  if (action === 'delete') {
    if (!body.item) throw Error('请指定配图');
    return deleteArt(id, theme, body.item);
  }
  if (action === 'default-prompt') return { prompt: themePrompt(theme) };
  throw Error('未知配图操作');
}
export { resolveArtFile };
const drafts = new Map<string, { id: string; stamp: string; script: Script }>();
type Preview = {
  p: ReturnType<typeof load>;
  a: Parameters<typeof deliver>[1];
  data: Awaited<ReturnType<typeof prepare>>;
};
const previews = new Map<string, Preview>();
function remember<T>(map: Map<string, T>, data: T) {
  const key = randomUUID();
  map.set(key, data);
  if (map.size > 20) map.delete(map.keys().next().value!);
  return key;
}
// Read only local snapshots. Restoring a tab must never schedule generation.
function newest(dir: string, pattern: RegExp) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter(name => pattern.test(name))
    .map(name => ({ path: dir + '/' + name, time: statSync(dir + '/' + name).mtimeMs }))
    .sort((a,b) => b.time - a.time);
}

function matchingScript(p: Preview['p']) {
  for (const { path } of newest('local/scripts/' + p.raw.id, /^[a-z0-9-]+\.json$/)) {
    try {
      const script: Script = json(path);
      if (script.episode !== p.raw.id || script.lines.length !== p.questions.length + 2) continue;
      const lines = parseLines(p, JSON.stringify({
        opening: script.lines[0].text, closing: script.lines.at(-1)?.text,
      }));
      if (JSON.stringify(lines) === JSON.stringify(script.lines)) return script;
    } catch {
      // Older or incomplete drafts must not hide a usable earlier version.
    }
  }
}

export function restoreProgress(id: string) {
  const p = load(id);
  const script = matchingScript(p);
  const editable = script && (script.model === 'offline' ? { ...script, model: 'demo' } : script);
  const draft = editable && {
    script: editable,
    token: remember(drafts, { id, stamp: hash(JSON.stringify(p.raw)), script: editable }),
  };
  const art = selectedArt(id, p.themeId);
  const bg = 'generated/' + hash(readFileSync(art?.path ?? p.path + '/preview.png')) + '.png';
  for (const { path } of newest('.cache', /^[a-f0-9]{64}\.json$/)) {
    try {
      const record = json(path);
      const movie: Preview['data']['movie'] = record.movie;
      const key = path.slice('.cache/'.length, -5);
      if (!movie || movie.issue !== (id.match(/\d+$/)?.[0] ?? id) ||
          movie.theme.name !== p.theme.name || movie.scenes.length !== p.questions.length ||
          !movie.scenes.every((s,i) => {
            const q = p.questions[i];
            return s.word === q.word && s.meaning === q.meaning &&
              JSON.stringify(s.entry) === JSON.stringify(q.entry) &&
              JSON.stringify(s.citation) === JSON.stringify(q.citation) &&
              JSON.stringify(s.pinyin) === JSON.stringify(q.pinyin) && s.target === q.target && s.targetIndex === q.targetIndex;
          })) continue;
      if (movie.sound !== 'generated/' + key + '.wav' || !/^generated\/[a-f0-9]{64}\.png$/.test(movie.bg) ||
          movie.bg !== bg ||
          !existsSync('public/' + movie.bg) || !existsSync('public/' + movie.sound)) continue;
      if (record.model && script && ['demo', 'offline'].includes(record.model) !==
          ['demo', 'offline'].includes(script.model)) continue;
      // The same recording may have older cached previews with a longer answer hold.
      const words = movie.cues.filter(c => c.kind === 'word');
      if (words.length !== movie.scenes.length || movie.scenes.some((s, i) =>
        s.voice !== words[i].start || s.end !== answerEnd(s.voice, words[i].end))) continue;
      const lines = movie.cues.map(({ start, end, ...line }) => line);
      if (!script || JSON.stringify(lines) !== JSON.stringify(script.lines)) continue;
      const a: Preview['a'] = {
        script, image: record.image ?? 'cached', voice: record.voice ?? 'cached',
        preview: p.raw.review !== 'checked' || !record.voice || record.voice === 'local' || record.image === 'local',
      };
      const data = { movie, propsFile: path, key, materials: record.materials ?? [] };
      return { draft, prepared: { preview: remember(previews, { p, a, data }), movie } };
    } catch {
      // Ignore unreadable legacy cache entries, keeping the editable script.
    }
  }
  return { draft };
}

// Only the two host lines are reusable. The episode's questions always come from parseLines.
export function pastScripts(id: string) {
  const p = load(id);
  const rows: { opening: string; closing: string; source: string }[] = [];
  const seen = new Set<string>();
  function add(opening: string, closing: string, source: string) {
    const key = JSON.stringify({ opening, closing });
    if (seen.has(key)) return;
    try {
      parseLines(p, key);
      seen.add(key);
      rows.push({ opening, closing, source });
    } catch {
      // Older copies may exceed today's limits or give away a current answer.
    }
  }
  const root = 'local/scripts';
  if (existsSync(root)) {
    const records = readdirSync(root, { withFileTypes: true })
      .filter(entry => entry.isDirectory() && validId(entry.name))
      .flatMap(entry => newest(root + '/' + entry.name, /^[a-z0-9-]+\.json$/))
      .sort((a, b) => b.time - a.time);
    for (const { path } of records) {
      try {
        const script: Script = json(path);
        const first = script.lines[0], last = script.lines.at(-1);
        if (first?.kind === 'opening' && last?.kind === 'closing')
          add(first.text, last.text, script.episode);
      } catch { /* Skip incomplete local files. */ }
    }
  }
  if (existsSync('local/host-history.json')) {
    const history: string[][] = json('local/host-history.json');
    for (const pair of history.reverse()) if (pair.length === 2) add(pair[0], pair[1], '近期记录');
  }
  return rows;
}

export function reuseHost(id: string, copy: unknown, demo: boolean) {
  const p = load(id);
  const script: Script = {
    episode: id, model: demo ? 'demo' : 'reused', created: new Date().toISOString(),
    lines: parseLines(p, JSON.stringify(copy)),
  };
  save('local/scripts/' + id + '/' + randomUUID() + '.json', script);
  const token = remember(drafts, { id, script, stamp: hash(JSON.stringify(p.raw)) });
  return { token, script };
}

export async function draft(id: string, demo: boolean) {
  refresh();
  const p = load(id);
  let script: Script;
  let familiar = false;
  if (demo) {
    const sample = {
      opening: '这几个字，拆开以后你还认识吗？',
      closing: '不用等组词，你读出了几个？',
    };
    script = {
      model: 'demo',
      created: new Date().toISOString(),
      episode: id,
      lines: parseLines(p, JSON.stringify(sample)),
    };
  } else {
    budget(scriptEstimate(p));
    ({ script, familiar } = await writeScript(p, false, reserve, true));
  }
  const token = remember(drafts, { id, script, stamp: hash(JSON.stringify(p.raw)) });
  return { token, script, familiar };
}
export async function preview(token: string, copy: unknown) {
  refresh();
  const draft = drafts.get(token);
  if (!draft) throw Error('本次编辑已过期，请重新生成');
  const p = load(draft.id);
  if (draft.stamp !== hash(JSON.stringify(p.raw))) throw Error('题单已修改，请重新生成台词');
  const offline = draft.script.model === 'demo';
  const script = { ...draft.script, model: offline ? 'offline' : draft.script.model,
    lines: parseLines(p, JSON.stringify(copy)) };
  const scriptPath = 'local/scripts/' + p.raw.id + '/' + randomUUID() + '.json';
  save(scriptPath, script);
  const chosen = selectedArt(p.raw.id, p.themeId) ?? {
    provider: 'local' as const,
    model: 'imagegen-preview',
    path: p.path + '/preview.png',
    prompt: themePrompt(p.themeId),
  };
  const a = planAssets(p, offline, script, chosen);
  const estimate = quote(a.files);
  const data = await prepare(p, a);
  rememberScript(p, script);
  const preview = remember(previews, { p, a, data });
  return { preview, movie: data.movie, estimate, scriptPath };
}
export async function publishLocal(key: string, quality = defaultQuality) {
  const session = previews.get(key);
  if (!session) throw Error('预览已过期，请重新合成');
  const { p, a, data } = session;
  if (JSON.stringify(load(p.raw.id).raw) !== JSON.stringify(p.raw)) throw Error('题单已更新，请重新合成');
  try {
    const result = await deliver(p, a, data, 'workbench', parseQuality(quality));
    return { ...result, link: '/' + result.dir + '/video.mp4' };
  } finally {
    cleanup();
  }
}
export function locked<T>(job: () => Promise<T>, label = '制作') {
  const run = queue.then(async () => {
    acquireLock();
    production = { label, since: new Date().toISOString() };
    try {
      return await job();
    } finally {
      production = null;
      releaseLock();
    }
  });
  queue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}
