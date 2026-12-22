import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, readdirSync, renameSync, rmdirSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';

export const lockPath = 'local/run.lock';
let owner: string | undefined;
const code = (error: unknown) => (error as NodeJS.ErrnoException).code;

function alive(pid: number) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return code(error) !== 'ESRCH';
  }
}

/** Workbench and CLI publish a populated directory atomically before doing any production work. */
export function acquireLock() {
  if (owner) throw Error('本进程已有生产任务');
  mkdirSync('local', { recursive: true });
  const tmp = mkdtempSync('local/.run-lock-');
  const marker = `${process.pid}-${randomUUID()}`;
  try {
    writeFileSync(`${tmp}/${marker}`, '');
    while (true) {
      try {
        renameSync(tmp, lockPath);
        owner = marker;
        return;
      } catch (error) {
        if (!['EEXIST', 'ENOTEMPTY'].includes(code(error) ?? '')) throw error;
      }

      let markers: string[];
      try {
        markers = readdirSync(lockPath);
      } catch (error) {
        if (code(error) === 'ENOENT') continue;
        throw error;
      }
      if (!markers.length) continue;
      const match = /^([1-9]\d*)-[\da-f-]{36}$/.exec(markers[0]);
      if (markers.length !== 1 || !match || alive(Number(match[1])))
        throw Error('已有生产进程，请稍后再试或检查 local/run.lock');
      try {
        // Remove only the dead owner's unique marker, never a new owner's directory.
        unlinkSync(`${lockPath}/${markers[0]}`);
      } catch (error) {
        if (code(error) !== 'ENOENT') throw error;
      }
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

export function releaseLock() {
  if (!owner) return;
  const marker = owner;
  owner = undefined;
  try {
    unlinkSync(`${lockPath}/${marker}`);
  } catch (error) {
    if (code(error) === 'ENOENT') return;
    throw error;
  }
  try {
    rmdirSync(lockPath);
  } catch (error) {
    if (!['ENOENT', 'ENOTEMPTY', 'EEXIST'].includes(code(error) ?? '')) throw error;
  }
}
