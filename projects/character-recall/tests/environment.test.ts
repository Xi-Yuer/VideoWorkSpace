import test from 'node:test';
import assert from 'node:assert/strict';
import { realpathSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { configure, state } from '../src/web/session';
import { envPath, loadEnvironment } from '../src/environment';

test('workspace configuration, live updates, sibling isolation and standalone mode', () => {
  const cwd = process.cwd();
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'video-env-')));
  const project = join(root, 'projects', 'sample');
  const before = { ...process.env };
  try {
    mkdirSync(join(root, 'tools'));
    writeFileSync(join(root, 'tools/new_series.py'), '');
    mkdirSync(join(project, 'content/episodes'), { recursive: true });
    mkdirSync(join(project, 'themes'));
    process.chdir(project);
    writeFileSync('.env', 'CHROME_PATH=child\nBUDGET_CNY=2\n');
    assert.equal(envPath(), join(root, '.env'));
    delete process.env.CHROME_PATH;
    loadEnvironment();
    assert.equal(process.env.CHROME_PATH, undefined);
    writeFileSync(envPath(), 'CHROME_PATH=shared\nBUDGET_CNY=3\nWORKBENCH_PORT=5000\n');
    process.env.WORKBENCH_PORT = '5001';
    loadEnvironment();
    assert.equal(process.env.CHROME_PATH, 'shared');
    assert.equal(process.env.WORKBENCH_PORT, '5001');
    if (!('BUDGET_CNY' in before)) {
      assert.equal(state().cfg.BUDGET_CNY, '3');
      configure({ BUDGET_CNY: '4' });
      assert.match(readFileSync(envPath(), 'utf8'), /BUDGET_CNY=4/);
      assert.match(readFileSync('.env', 'utf8'), /BUDGET_CNY=2/);
      writeFileSync(envPath(), 'BUDGET_CNY=5\n');
      assert.equal(state().cfg.BUDGET_CNY, '5');
    }
    rmSync(join(root, 'tools/new_series.py'));
    assert.equal(envPath(), join(project, '.env'));
  } finally {
    process.chdir(cwd);
    for (const key of Object.keys(process.env)) if (!(key in before)) delete process.env[key];
    Object.assign(process.env, before);
    rmSync(root, { recursive: true, force: true });
  }
});
