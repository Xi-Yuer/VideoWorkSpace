import { randomUUID } from 'node:crypto';
import { db, tx } from './content';
import { reserve, releaseReservation } from './budget';
import { SubmissionHttpError } from '../providers/cloud';
import type { Episode } from '../model';
export function cost(id: string) {
  return Number(db.prepare('SELECT coalesce(sum(cost),0) n FROM charges WHERE id=?').get(id)!.n);
}
type BudgetOwner = Pick<Episode, 'id' | 'limit'>;
export function budgetAdjustment(e: BudgetOwner, amount: number) {
  if (!amount) return;
  const used = cost(e.id);
  const total = used + amount;
  if (total <= e.limit + 1e-9) return;
  return { used, raiseTo: Math.ceil((total - 1e-9) * 100) / 100 };
}
export function assertEpisodeBudget(e: BudgetOwner, amount: number) {
  const adjustment = budgetAdjustment(e, amount);
  if (adjustment)
    throw Error(
      '超出单期预算。已预留 ¥' + adjustment.used.toFixed(4) + '，本次预计 ¥' + amount.toFixed(4) +
      '，上限 ¥' + e.limit + '。请在制作工具中将本期预算调至至少 ¥' + adjustment.raiseTo.toFixed(2) + '。',
    );
}
export async function paid<T>(
  e: BudgetOwner,
  kind: string,
  amount: number,
  fn: () => Promise<T>,
) {
  const k = kind + '-' + randomUUID();
  tx(() => {
    if (db.prepare("SELECT k FROM charges WHERE id=? AND status='pending'").get(e.id))
      throw Error('上次请求状态未确认，请核对费用记录');
    assertEpisodeBudget(e, amount);
    reserve(amount, k);
    db.prepare("INSERT INTO charges VALUES(?,?,?,'pending')").run(k, e.id, amount);
  });
  try {
    const result = await fn();
    db.prepare("UPDATE charges SET status='done' WHERE k=?").run(k);
    return result;
  } catch (err) {
    if (err instanceof SubmissionHttpError && [400, 401, 403, 404, 422].includes(err.status)) {
      releaseReservation(k, amount);
      db.prepare('DELETE FROM charges WHERE k=?').run(k);
      throw err;
    }
    throw Error(
      '服务状态未确认，请先核对账单与制作工具中的待确认记录。' +
        (err instanceof SubmissionHttpError ? err.message : ''),
    );
  }
}
