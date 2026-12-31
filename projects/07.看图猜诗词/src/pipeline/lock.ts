import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';

export const lockPath = 'local/run.lock';

function alive(pid: number) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM';
  }
}

/** Exclusive production lock shared by workbench and CLI. Reclaims dead PIDs. */
export function acquireLock() {
  mkdirSync('local', { recursive: true });
  try {
    mkdirSync(lockPath);
  } catch {
    const raw = existsSync(lockPath + '/pid') ? Number(readFileSync(lockPath + '/pid', 'utf8')) : NaN;
    if (Number.isInteger(raw) && raw > 0 && alive(raw) && raw !== process.pid)
      throw Error('已有生产进程，请稍后再试或检查 local/run.lock');
    // shortcut: empty/stale lock from crash; upgrade if lock needs payload beyond pid
    rmSync(lockPath, { recursive: true, force: true });
    mkdirSync(lockPath);
  }
  writeFileSync(lockPath + '/pid', String(process.pid));
}

export function releaseLock() {
  rmSync(lockPath, { recursive: true, force: true });
}
