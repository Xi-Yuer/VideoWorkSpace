import { existsSync } from 'node:fs';
import { settings, configure, refreshSettings } from './settings';
import {
  db,
  list,
  create,
  editable,
  get,
  lifecycle,
  persist,
  assertUnique,
  validate,
  hash,
  exclusions,
} from '../pipeline/content';
import { ai } from '../providers/poetry';
import { imageCredential, previewLine } from '../providers/cloud';
import { script, take, verse, workKey, valid, blank, check, type Question, type Episode } from '../model';
import {
  picture,
  upload,
  imageFile,
  imagePlan,
  speechPlan,
  speech,
  prepare,
  voiceSource,
} from '../pipeline/assets';
import { batchRun, coverPath, renderCover } from '../pipeline/export';
import { assertEpisodeBudget, budgetAdjustment, cost } from '../pipeline/paid';
import { assertBudget } from '../pipeline/budget';
import { parseQuality } from '../quality';
import type { Movie } from '../timeline';
let busy = '';
export const productionStatus = () => busy;
export function cleanError(err: unknown) {
  let msg = err instanceof Error ? err.message : '操作失败';
  for (const [k, v] of Object.entries(process.env))
    if (k.endsWith('_KEY') && v) msg = msg.replaceAll(v, '***');
  return msg.replace(/https?:\/\/\S+/g, '[服务地址]').slice(0, 450);
}
export function state() {
  refreshSettings();
  return {
    settings: settings(),
    episodes: list().map((r) => {
      const cover = coverPath(r.episode);
      return { ...r, cost: cost(r.episode.id), cover: existsSync('public/' + cover) ? cover : '' };
    }),
    library: db
      .prepare('SELECT * FROM library ORDER BY star DESC,rowid DESC')
      .all()
      .map((r) => ({ q: JSON.parse(String(r.body)) as Question, star: !!r.star })),
    blocked: db
      .prepare('SELECT * FROM blocked')
      .all()
      .map((r) => ({ key: String(r.k), reason: String(r.reason) })),
    images: db
      .prepare('SELECT * FROM assets ORDER BY rowid DESC')
      .all()
      .map((r) => ({ path: String(r.path), k: String(r.k), meta: JSON.parse(String(r.meta)) })),
    styles: db
      .prepare('SELECT style FROM styles ORDER BY rowid DESC')
      .all()
      .map((r) => String(r.style)),
    outputs: db
      .prepare('SELECT id,dir FROM exports ORDER BY rowid DESC')
      .all()
      .map((r) => ({ id: String(r.id), dir: String(r.dir) })),
    used: [...exclusions('').used],
    pending: db
      .prepare("SELECT * FROM charges WHERE status='pending'")
      .all()
      .map((r) => ({ id: String(r.id), key: String(r.k), cost: Number(r.cost) })),
  };
}
export type State = ReturnType<typeof state>;
function frozen(id: string): Movie | undefined {
  const r = db.prepare('SELECT body FROM frozen WHERE id=?').get(id);
  return r ? JSON.parse(String(r.body)) : undefined;
}
function quoteFor(e: Episode, kind: string, i: number) {
  if (kind === 'voice') {
    check(e);
    const plans = [
      ...new Map(
        script(e).map((text, j) => {
          const a = speechPlan(text, voiceSource(), undefined, take(e, j));
          return [a.file, a] as const;
        }),
      ).values(),
    ];
    return {
      count: plans.filter((a) => !existsSync('public/' + a.file)).length,
      total: plans.reduce((sum, a) => sum + a.price, 0),
      reuse: plans.filter((a) => existsSync('public/' + a.file)).length,
    };
  }
  if (kind === 'fill-images') {
    validate(e);
    e.items.forEach((q, j) => {
      if (!valid(q)) throw Error('请先补全第 ' + (j + 1) + ' 题诗句');
      if (!q.image && q.imageLocked) throw Error('请先解锁第 ' + (j + 1) + ' 题题图');
    });
    assertUnique(e);
  }
  const qs = kind === 'fill-images' ? e.items.filter((q) => !q.image) : [e.items[i]];
  const plans = qs.map((q) => imagePlan(e, q, kind === 'redraw')).filter((a) => !a.cached);
  if (plans.length) imageCredential('volcengine');
  return {
    count: plans.length,
    total: plans.reduce((sum, a) => sum + a.price, 0),
    reuse: qs.length - plans.length,
  };
}
async function action(op: string, b: any) {
  refreshSettings();
  if (op === 'settings') return configure(b.edits);
  if (op === 'new') return create(b.copy);
  if (op === 'resolve') {
    db.prepare("UPDATE charges SET status='confirmed' WHERE k=? AND status='pending'").run(b.key);
    return;
  }
  if (op === 'style') {
    if (typeof b.style !== 'string' || !b.style.trim() || b.style.length > 1500)
      throw Error('画风描述不合法');
    db.prepare('INSERT OR IGNORE INTO styles VALUES(?)').run(b.style);
    return;
  }
  if (op === 'star') {
    db.prepare('UPDATE library SET star=1-star WHERE k=?').run(b.key);
    return;
  }
  if (op === 'unblock') {
    db.prepare('DELETE FROM blocked WHERE k=?').run(b.key);
    return;
  }
  if (op === 'sample') {
    if (b.provider !== voiceSource()) throw Error('本栏目使用火山豆包配音');
    return speech({ id: 'sample', limit: 10 }, previewLine, voiceSource(), b.speaker);
  }
  if (op === 'batch') {
    if (!Array.isArray(b.ids) || !b.ids.every((id: unknown) => typeof id === 'string'))
      throw Error('批次期号不合法');
    const batch = b.ids.length === 1 ? 'workbench' : 'batch-' + hash(b.ids).slice(0, 10);
    return batchRun(b.ids, batch, parseQuality(b.quality), false, !!b.stills, !!b.retry, !!b.force, false);
  }
  if (op === 'save' || op === 'approve') return persist(b.episode, op === 'approve');
  const { episode: e, archived, trash } = get(b.id);
  if (e.revision !== b.revision) throw Error('版本已变化，请重新打开');
  if (['trash', 'restore', 'purge', 'revise', 'archive'].includes(op)) {
    if (op === 'archive') {
      check(e, true);
      assertUnique(e);
      const m = frozen(e.id);
      if (!m || m.episode.revision !== e.revision) throw Error('请先在审核后合成完整预览，再归档');
    }
    return lifecycle(op, b.id, b.revision);
  }
  if (trash) throw Error('请先恢复本期');
  if (op === 'saved-preview') {
    const m = frozen(e.id);
    return m && (archived || m.episode.revision === e.revision) ? { ...m, episode: e } : null;
  }
  if (op === 'preview' && archived) return { ...frozen(e.id), episode: e };
  if (op === 'quote') {
    const plan = quoteFor(e, b.kind, b.i);
    assertBudget(plan.total);
    if (b.kind === 'voice') assertEpisodeBudget(e, plan.total);
    else {
      const adjustment = budgetAdjustment(e, plan.total);
      if (adjustment && adjustment.raiseTo <= 10000) return { ...plan, ...adjustment };
      if (adjustment) throw Error('预计费用超过单期预算最高上限 ¥10000');
    }
    return plan;
  }
  if (op === 'play') return speech(e, script(e)[b.i], voiceSource(), undefined, take(e, b.i));
  editable(e.id, e.revision);
  const q = e.items[b.i];
  switch (op) {
    case 'retake': {
      const j = Number(b.i);
      if (j === 0) e.openingTake++;
      else if (j === e.items.length + 1) e.closingTake++;
      else e.items[j - 1].voiceTake++;
      const file = await speech(e, script(e)[j], voiceSource(), undefined, take(e, j));
      return { episode: persist(e), file };
    }
    case 'preview': {
      const movie = await prepare(e, voiceSource());
      editable(e.id, e.revision);
      db.prepare('INSERT OR REPLACE INTO frozen VALUES(?,?)').run(e.id, JSON.stringify(movie));
      return movie;
    }
    case 'ai':
      return persist(await ai(e, b.mode, b.i));
    case 'logo':
      e.logo = imageFile(upload(b.data), true);
      break;
    case 'discard': {
      if (!valid(q) || q.locked || q.imageLocked || (b.whole && (!q.author || !q.title)))
        throw Error('请先核对诗句和锁定状态');
      const key = b.whole ? workKey(q) : verse(q);
      if (b.whole && e.items.some((a) => a !== q && workKey(a) === key && (a.locked || a.imageLocked)))
        throw Error('同一作品还有已锁定的题');

      e.items = e.items.map((a, j) => (a === q || (b.whole && workKey(a) === key) ? blank(j) : a));
      return persist(e, false, { key, reason: String(b.reason).slice(0, 150) });
    }
    case 'image-upload':
    case 'image':
    case 'redraw':
    case 'fill-images': {
      if (op !== 'fill-images' && q.imageLocked) throw Error('请先解锁题图');
      if (op !== 'image-upload') {
        const quote = quoteFor(e, op, b.i);
        assertBudget(quote.total);
        if (quote.total !== b.total) throw Error('预计费用有变化，请重新确认');
        if (b.raiseTo !== undefined) {
          const adjustment = budgetAdjustment(e, quote.total);
          if (!adjustment || adjustment.raiseTo !== b.raiseTo || b.raiseTo > 10000)
            throw Error('本期预算有变化，请重新确认');
          e.limit = adjustment.raiseTo;
          persist(e);
        }
        assertEpisodeBudget(e, quote.total);
      }
      const qs = op === 'fill-images' ? e.items.filter((a) => !a.image) : [q];
      for (const a of qs) {
        if (!valid(a)) throw Error('请先填写诗句');
        try {
          a.image = await picture(e, a, op === 'redraw', op === 'image-upload' ? b.data : undefined);
        } catch (err) {
          throw Error('第 ' + (e.items.indexOf(a) + 1) + ' 题生成失败，已保存的图片会保留。' + cleanError(err));
        }
        a.imageOK = false;
        persist(e);
      }
      if (op === 'fill-images') {
        try {
          await renderCover(e);
        } catch (err) {
          throw Error('题图已保存，封面生成失败。可单独重试生成封面。' + cleanError(err));
        }
      }
      return e;
    }
    default:
      throw Error('未知操作');
  }
  return persist(e);
}
export async function dispatch(op: string, b: any) {
  if (busy) throw Error('制作台正在处理其他操作，请稍后重试');
  busy = op;
  try {
    return await action(op, b);
  } finally {
    busy = '';
  }
}
