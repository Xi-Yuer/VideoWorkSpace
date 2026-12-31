import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync, readdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  blank,
  fresh,
  defaultTitle,
  valid,
  lines,
  verse,
  workKey,
  check,
  positions,
  type Episode,
  type Question,
} from '../model';
export type { Episode } from '../model';
export const read = (f: string) => readFileSync(f, 'utf8');
export const json = (f: string) => JSON.parse(read(f));
export const hash = (x: unknown) =>
  createHash('sha256')
    .update(Buffer.isBuffer(x) ? x : JSON.stringify(x))
    .digest('hex');
export function save(f: string, x: unknown) {
  mkdirSync(dirname(f), { recursive: true });
  const tmp = f + '.' + randomUUID();
  writeFileSync(tmp, JSON.stringify(x, null, 2) + '\n');
  renameSync(tmp, f);
}
mkdirSync('local', { recursive: true });
export const db = new DatabaseSync('local/poetry.sqlite');
db.exec(`PRAGMA busy_timeout=4000;
CREATE TABLE IF NOT EXISTS issues(id TEXT PRIMARY KEY, body TEXT, archived INTEGER DEFAULT 0, trash INTEGER DEFAULT 0,updated TEXT);
CREATE TABLE IF NOT EXISTS library(k TEXT PRIMARY KEY,body TEXT,star INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS blocked(k TEXT PRIMARY KEY,reason TEXT);
CREATE TABLE IF NOT EXISTS history(line TEXT,id TEXT,PRIMARY KEY(line,id));
CREATE TABLE IF NOT EXISTS assets(path TEXT PRIMARY KEY,k TEXT,meta TEXT);
CREATE TABLE IF NOT EXISTS exports(dir TEXT PRIMARY KEY,id TEXT,signature TEXT);
CREATE TABLE IF NOT EXISTS frozen(id TEXT PRIMARY KEY,body TEXT);
CREATE TABLE IF NOT EXISTS versions(id TEXT,body TEXT);
CREATE TABLE IF NOT EXISTS archive_media(id TEXT,revision INTEGER,movie TEXT,PRIMARY KEY(id,revision));
CREATE TABLE IF NOT EXISTS charges(k TEXT PRIMARY KEY,id TEXT,cost REAL,status TEXT);
CREATE TABLE IF NOT EXISTS styles(style TEXT PRIMARY KEY);
CREATE TABLE IF NOT EXISTS sequence(n INTEGER);
INSERT INTO sequence SELECT 0 WHERE NOT EXISTS(SELECT 1 FROM sequence);`);
export function tx<T>(fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const r = fn();
    db.exec('COMMIT');
    return r;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}
export function remember(q: Question, update = false) {
  if (!valid(q)) return;
  const row = { ...q, locked: false, imageLocked: false, imageOK: false };
  db.prepare('INSERT OR IGNORE INTO library(k,body) VALUES(?,?)').run(verse(q), JSON.stringify(row));
  if (update) db.prepare('UPDATE library SET body=? WHERE k=?').run(JSON.stringify(row), verse(q));
}
export function list() {
  return db
    .prepare('SELECT *, archived OR id IN (SELECT id FROM versions) AS protected FROM issues ORDER BY rowid DESC')
    .all()
    .map((r) => ({
      episode: JSON.parse(String(r.body)) as Episode,
      archived: !!r.archived,
      protected: !!r.protected,
      trash: !!r.trash,
      updated: String(r.updated),
    }));
}
export function get(id: string) {
  const r = list().find((r) => r.episode.id === id);
  if (!r) throw Error('未找到期号');
  return r;
}
export function editable(id: string, revision: number) {
  const r = get(id);
  if (r.archived || r.trash || r.episode.revision !== revision)
    throw Error('本期已锁定或版本过期，请重新打开');
  return r.episode;
}
export function insert(e: Episode) {
  db.prepare('INSERT INTO issues(id,body,updated) VALUES(?,?,?)').run(
    e.id,
    JSON.stringify(e),
    new Date().toISOString(),
  );
  db.prepare('UPDATE sequence SET n=max(n,?)').run(Number(e.id.slice(7)));
  e.items.forEach((q) => remember(q));
  return e;
}
// Keep storage IDs stable for charges, exports, and history. Only drafts move into gaps.
function renumber() {
  const rows = list().reverse();
  const reserved = new Set(rows.filter((r) => r.protected).map(({ episode: e }) => Number(e.number ?? e.id.slice(7))));
  let next = 1;
  for (const { episode: e, protected: fixed, trash } of rows) {
    const old = e.number ?? e.id.slice(7);
    while (reserved.has(next)) next++;
    const number = fixed || trash ? old : String(next++).padStart(3, '0');
    if (e.number === number) continue;
    if (old !== number) {
      if (e.title === defaultTitle(old)) e.title = defaultTitle(number);
      e.revision++;
    }
    e.number = number;
    db.prepare('UPDATE issues SET body=? WHERE id=?').run(JSON.stringify(e), e.id);
  }
}
tx(() => {
  if (!db.prepare('SELECT n FROM sequence WHERE n>0').get()) {
    for (const f of readdirSync('content/episodes').filter((f) => /^poetry-\d+\.json$/.test(f))) {
      const raw = json('content/episodes/' + f);
      if (f !== raw.id + '.json') throw Error('期号与文件名不符');
      insert({
        ...fresh(raw.id),
        ...raw,
        items: raw.items.map((q: Question, i: number) => ({ ...blank(i), ...q })),
      });
    }
  }
  renumber();
});
export function create(copy?: string) {
  return tx(() => {
    const n = Number(db.prepare('SELECT n FROM sequence').get()!.n) + 1;
    const e = fresh('poetry-' + String(n).padStart(3, '0'));
    if (copy) {
      const a = get(copy).episode;
      for (const key of [
        'style',
        'blog',
        'logo',
        'logoWidth',
        'logoX',
        'logoY',
        'opacity',
        'volume',
        'tick',
        'credit',
        'explanation',
        'limit',
      ] as const)
        Object.assign(e, { [key]: a[key] });
    }
    insert(e);
    renumber();
    return get(e.id).episode;
  });
}
export function exclusions(id: string) {
  const used = new Set(
    db
      .prepare('SELECT line FROM history WHERE id<>?')
      .all(id)
      .map((r) => String(r.line)),
  );
  const recent = new Set<string>();
  for (const r of list().filter((x) => !x.trash && x.episode.id !== id)) {
    for (const q of r.episode.items.filter(valid)) {
      lines(q).forEach((l) => used.add(l));
      if (recent.size < 50) recent.add(workKey(q));
    }
  }
  const blocked = new Set(
    db
      .prepare('SELECT k FROM blocked')
      .all()
      .map((r) => String(r.k)),
  );
  return { used, recent, blocked };
}
export function blockedVerse(blocked: Set<string>, q: Question) {
  return (
    blocked.has(workKey(q)) ||
    blocked.has(verse(q)) ||
    blocked.has(lines(q).reverse().join('，')) ||
    lines(q).some((l) => blocked.has(l))
  );
}
export function assertUnique(e: Episode) {
  const { used, blocked } = exclusions(e.id);
  for (const q of e.items.filter(valid)) {
    if (lines(q).some((l) => used.has(l))) throw Error('其他期已使用：' + verse(q));
    if (blockedVerse(blocked, q)) throw Error('诗句或全诗已丢弃：' + verse(q));
    lines(q).forEach((l) => used.add(l));
  }
}
function shape(sample: object, input: object) {
  for (const [k, v] of Object.entries(sample)) {
    const value = (input as Record<string, unknown>)[k];
    if (
      typeof v !== typeof value ||
      (Array.isArray(v) && !Array.isArray(value)) ||
      (typeof v === 'number' && !Number.isFinite(value)) ||
      (typeof value === 'string' && value.length > 5000)
    )
      throw Error('字段不合法 ' + k);
  }
}
export function validate(e: Episode) {
  shape(fresh(''), e);
  if (
    e.items.length < 1 ||
    e.items.length > 10 ||
    !Number.isInteger(e.cover) ||
    !e.items[e.cover] ||
    e.limit <= 0 ||
    e.limit > 10000 ||
    !e.skip.every((s) => typeof s === 'string')
  )
    throw Error('题量、封面或预算不合法');
  if (
    e.logoWidth < 70 ||
    e.logoWidth > 220 ||
    e.logoX < 0 ||
    e.logoX + e.logoWidth > 1080 ||
    e.logoY < 0 ||
    e.logoY > 1650 ||
    e.volume < 20 ||
    e.volume > 100 ||
    e.tick < 0 ||
    e.tick > 60 ||
    e.opacity < 0 ||
    e.opacity > 100
  )
    throw Error('品牌或声音参数超出范围');
  if (
    !/^(brand\/xiaoshan-zhishi|generated\/logo-[a-f0-9]{64})\.png$/.test(e.logo) ||
    !existsSync('public/' + e.logo)
  )
    throw Error('Logo 无效');
  for (const q of e.items) {
    shape(blank(0), q);
    if (
      !positions.includes(q.layout) ||
      !Number.isInteger(q.seconds) ||
      q.seconds < 3 ||
      q.seconds > 15 ||
      q.hints.length > 2 ||
      !q.hints.every(Number.isInteger) ||
      !/^#[a-f\d]{6}$/i.test(q.color)
    )
      throw Error('提示或排版参数无效');
    if (
      q.offset < -80 ||
      q.offset > 80 ||
      q.size < 58 ||
      q.size > 112 ||
      q.gap < 0 ||
      q.gap > 24 ||
      q.spacing < 6 ||
      q.spacing > 44 ||
      q.zoom < 100 ||
      q.zoom > 160 ||
      q.shade < 0 ||
      q.shade > 90 ||
      [q.x, q.y].some((v) => v < 0 || v > 100)
    )
      throw Error('排版参数超出范围');
    if (
      q.image &&
      (!/^generated\/image-[a-f0-9]{64}\.png$/.test(q.image) ||
        !existsSync('public/' + q.image) ||
        !db.prepare('SELECT path FROM assets WHERE path=?').get(q.image))
    )
      throw Error('题图缺失');
  }
}
export function persist(e: Episode, approve = false, discard?: { key: string; reason: string }) {
  tx(() => {
    const old = editable(e.id, e.revision);
    e.number = old.number;
    validate(e);
    e.items.forEach((q, i) => {
      q.id = 'q' + (i + 1);
      const before = old.items[i];
      if (before?.imageLocked && before.image !== q.image) throw Error('请先解锁题图');
      if (!before || before.image !== q.image || verse(before) !== verse(q) || old.style !== e.style)
        q.imageOK = false;
    });
    if (discard) db.prepare('INSERT OR REPLACE INTO blocked VALUES(?,?)').run(discard.key, discard.reason);
    e.review = 'draft';
    if (approve) {
      e.review = 'checked';
      check(e, true);
      assertUnique(e);
    }
    e.revision++;
    db.prepare('UPDATE issues SET body=?,updated=? WHERE id=?').run(
      JSON.stringify(e),
      new Date().toISOString(),
      e.id,
    );
    e.items.forEach((q) => remember(q, true));
  });
  save('local/snapshots/' + e.id + '.json', e);
  return e;
}
export function mark(e: Episode) {
  for (const q of e.items)
    for (const l of lines(q)) db.prepare('INSERT OR IGNORE INTO history VALUES(?,?)').run(l, e.id);
}
export function lifecycle(action: string, id: string, revision: number) {
  tx(() => {
    const r = get(id),
      e = r.episode;
    if (e.revision !== revision) throw Error('版本已变，请刷新');
    if (r.protected && (action === 'trash' || action === 'purge'))
      throw Error('已归档的期次不能删除');
    if (action === 'archive' && !r.trash && !r.archived) {
      check(e, true);
      assertUnique(e);
      mark(e);
      db.prepare('INSERT INTO versions VALUES(?,?)').run(id, JSON.stringify(e));
      db.prepare('INSERT INTO archive_media SELECT id,?,body FROM frozen WHERE id=?').run(revision, id);
      r.archived = true;
    } else if (action === 'revise' && r.archived && !r.trash) {
      r.archived = false;
      e.review = 'draft';
    } else if (action === 'trash' && !r.trash) r.trash = true;
    else if (action === 'restore' && r.trash) {
      r.trash = false;
    } else if (action === 'purge' && r.trash) {
      db.prepare('DELETE FROM issues WHERE id=?').run(id);
      return;
    } else throw Error('当前状态不支持该操作');
    e.revision++;
    db.prepare('UPDATE issues SET archived=?,trash=?,body=? WHERE id=?').run(
      +r.archived,
      +r.trash,
      JSON.stringify(e),
      id,
    );
    if (action === 'trash' || action === 'restore') renumber();
  });
}
