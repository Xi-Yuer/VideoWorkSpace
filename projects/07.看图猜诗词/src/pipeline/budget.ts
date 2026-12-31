import { closeSync, existsSync, mkdirSync, openSync, rmSync } from 'node:fs';
import { imageCapability, type Source } from '../providers/cloud';
import { json, save } from './content';

const ledger = 'local/spend.json';
type Ledger = { reserved: number; last?: string; reservations?: Record<string, number> };

function spending(): Ledger {
  const data = (existsSync(ledger) ? json(ledger) : { reserved: 0 }) as Ledger;
  if (
    !data || !Number.isFinite(data.reserved) || data.reserved < 0 ||
    (data.reservations && Object.values(data.reservations).some((amount) => !Number.isFinite(amount) || amount <= 0))
  ) throw Error('费用账本不合法，请检查 ' + ledger);
  return data;
}

export function spent(): number {
  return spending().reserved;
}

export function budget(): number {
  const limit = Number(process.env.BUDGET_CNY?.trim() || 1);
  if (!Number.isFinite(limit) || limit < 0) throw Error('请配置有效的 BUDGET_CNY');
  return Math.max(0, limit - spent());
}

export function assertBudget(amount: number): void {
  if (!Number.isFinite(amount) || amount < 0) throw Error('费用金额不合法');
  if (amount > 0 && amount > budget() + 1e-9) throw Error('超出本机累计预算，请核对 ' + ledger);
}

function withLedgerLock(update: () => void): void {
  mkdirSync('local', { recursive: true });
  const lock = ledger + '.lock';
  let fd;
  try {
    fd = openSync(lock, 'wx');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST')
      throw Error('费用账本正在使用；若进程已退出，请核对后清理 ' + lock);
    throw error;
  }
  try {
    update();
  } finally {
    closeSync(fd);
    rmSync(lock, { force: true });
  }
}

export function reserve(amount: number, key: string): void {
  if (!Number.isFinite(amount) || amount < 0 || !/^[a-zA-Z0-9_-]{1,128}$/.test(key))
    throw Error('费用金额或请求编号不合法');
  if (amount === 0) return;
  withLedgerLock(() => {
    const data = spending();
    const recorded = data.reservations && Object.hasOwn(data.reservations, key) ? data.reservations[key] : undefined;
    if (recorded !== undefined) {
      if (recorded !== amount) throw Error('同一请求的费用金额不一致');
      return;
    }
    assertBudget(amount);
    save(ledger, {
      reserved: data.reserved + amount, last: key, reservations: { ...data.reservations, [key]: amount },
    });
  });
}

/** Release only a specific submission that the provider definitively rejected. */
export function releaseReservation(key: string, amount: number): void {
  withLedgerLock(() => {
    const data = spending();
    const reservations = { ...data.reservations };
    if (!Object.hasOwn(reservations, key)) return;
    if (reservations[key] !== amount) throw Error('同一请求的费用金额不一致');
    delete reservations[key];
    save(ledger, {
      ...data,
      reserved: Math.max(0, data.reserved - amount),
      last: data.last === key ? Object.keys(reservations).at(-1) : data.last,
      reservations,
    });
  });
}

/** image: per image; voice: estimated cost for the number of characters. */
export function quote(provider: Source, kind: 'image' | 'voice', size?: number | string | { model: string }): number {
  if (provider === 'local') return 0;
  if (provider !== 'bailian' && provider !== 'volcengine') throw Error('未知素材供应商');
  const voice = kind === 'voice';
  const units = voice ? (typeof size === 'string' ? [...size].length : typeof size === 'number' ? size : 0) : 1;
  if (!Number.isSafeInteger(units) || units < 0) throw Error('费用估算字数不合法');
  const key = voice ? 'VOLC_TTS_PER_10K_CNY' : 'VOLC_IMAGE_CNY';
  const capability = !voice && typeof size === 'object' ? imageCapability(provider, size.model) : undefined;
  const price = provider === 'bailian' ? (voice ? 0.8 : capability?.imagePriceCny ?? 0.2) : Number(process.env[key]);
  if (!Number.isFinite(price) || price <= 0) throw Error('请配置正数单价 ' + key);
  return voice ? (price * units * 2) / 10000 : price;
}
