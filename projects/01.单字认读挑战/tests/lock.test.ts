import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { acquireLock, releaseLock, lockPath } from '../src/pipeline/lock';

test('空锁与死亡 PID 可回收，存活外进程互斥', () => {
  const cwd = process.cwd();
  const dir = mkdtempSync(join(tmpdir(), 'dict-lock-'));
  try {
    process.chdir(dir);
    mkdirSync(lockPath, { recursive: true });
    acquireLock();
    assert.equal(readFileSync(lockPath + '/pid', 'utf8'), String(process.pid));
    releaseLock();
    assert.equal(existsSync(lockPath), false);

    mkdirSync(lockPath, { recursive: true });
    writeFileSync(lockPath + '/pid', '2147483646');
    acquireLock();
    releaseLock();

    mkdirSync(lockPath, { recursive: true });
    writeFileSync(lockPath + '/pid', '1');
    assert.throws(() => acquireLock(), /已有生产进程/);
    rmSync(lockPath, { recursive: true, force: true });
  } finally {
    process.chdir(cwd);
    rmSync(dir, { recursive: true, force: true });
  }
});
