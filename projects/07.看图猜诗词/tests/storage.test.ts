import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
test('草稿删除释放占用、导出历史保留、显示期号重排、内部 ID 保留、旧写入被拦截', async () => {
  const cwd = process.cwd(),
    dir = mkdtempSync(join(tmpdir(), 'poetry-test-'));
  try {
    process.chdir(dir);
    for (const path of ['content/episodes', 'public/brand']) mkdirSync(path, { recursive: true });
    writeFileSync('public/brand/xiaoshan-zhishi.png', 'fixture');
    const { create, persist, lifecycle, get, mark, exclusions, db } = await import('../src/pipeline/content');
    const a = create(),
      b = create();
    Object.assign(a.items[0], { first: '孤舟蓑笠翁', second: '独钓寒江雪' });
    const stale = structuredClone(a);
    persist(a);
    assert.throws(() => persist(stale), /过期/);
    assert.ok(exclusions(b.id).used.has('孤舟蓑笠翁'));
    lifecycle('trash', a.id, a.revision);
    assert.ok(!exclusions(b.id).used.has('孤舟蓑笠翁'));
    assert.equal(get(b.id).episode.number, '001');
    assert.equal(get(b.id).episode.title, '看图猜诗词 · 第001期');
    assert.throws(() => persist(b), /过期/);
    lifecycle('restore', a.id, get(a.id).episode.revision);
    assert.equal(get(b.id).episode.number, '002');
    mark(a);
    lifecycle('trash', a.id, get(a.id).episode.revision);
    lifecycle('purge', a.id, get(a.id).episode.revision);
    assert.ok(exclusions(b.id).used.has('孤舟蓑笠翁'));
    const c = create();
    assert.equal(c.id, 'poetry-003');
    assert.equal(c.number, '002');
    db.prepare('INSERT INTO versions VALUES(?,?)').run(c.id, JSON.stringify(c));
    db.prepare('UPDATE issues SET archived=1 WHERE id=?').run(c.id);
    assert.throws(() => lifecycle('trash', c.id, c.revision), /不能删除/);
    lifecycle('revise', c.id, c.revision);
    assert.throws(() => lifecycle('trash', c.id, get(c.id).episode.revision), /不能删除/);
    lifecycle('trash', b.id, get(b.id).episode.revision);
    assert.equal(get(c.id).episode.number, '002');
    assert.equal(create().number, '001');
    db.prepare('UPDATE issues SET trash=1 WHERE id=?').run(c.id);
    assert.throws(() => lifecycle('purge', c.id, get(c.id).episode.revision), /不能删除/);
    db.close();
  } finally {
    process.chdir(cwd);
    rmSync(dir, { recursive: true, force: true });
  }
});
