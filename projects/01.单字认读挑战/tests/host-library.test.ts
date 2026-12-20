import test from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, rmSync, symlinkSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { load, save } from '../src/pipeline/content';
import { pastScripts, reuseHost, restoreProgress } from '../src/web/session';
import { parseLines, writeScript, rewriteLine } from '../src/providers/deepseek';

test('往期可跨期搭配，恢复时保留本期五题，不发请求；AI 重写避开近期重复', async () => {
  const root = process.cwd(), dir = mkdtempSync(join(tmpdir(), 'host-library-'));
  const original = globalThis.fetch, env = { ...process.env };
  try {
    cpSync('content', join(dir, 'content'), { recursive: true });
    for (const folder of ['themes','node_modules']) symlinkSync(join(root,folder), join(dir,folder), 'dir');
    process.chdir(dir);
    const id = 'read-001', p = load(id);
    const opening = '你能一眼认出几个？', closing = '刚才在哪儿停了一下？';
    const other = { opening: '准备好了吗？', closing: '最后一题有把握吗？' };
    save('local/host-history.json', [[opening,closing],[opening,closing],[other.opening,other.closing],
      ['先看' + p.questions[0].word + '。', closing]]);
    let calls = 0;
    globalThis.fetch = async () => {
      calls++;
      const content = JSON.stringify(calls === 1
        ? { opening: '单独认认看，卡在哪一题？', closing: '刚才哪一题让你犹豫了？' }
        : { opening: '先别组词，你认得出来吗？' });
      return Response.json({ choices: [{ finish_reason: 'stop', message: { content } }] });
    };
    assert.equal(pastScripts(id).length, 2);
    assert.equal(restoreProgress(id).draft, undefined);
    const copy = { opening, closing: other.closing };
    const d = reuseHost(id, copy, false);
    assert.deepEqual(d.script.lines, parseLines(p, JSON.stringify(copy)));
    assert.deepEqual(restoreProgress(id).draft?.script, d.script);
    assert.equal(restoreProgress(id).prepared, undefined);
    assert.equal(pastScripts(id).length, 3);
    assert.throws(() => reuseHost(id, { opening, closing: opening }, false), /重复/);
    assert.throws(() => reuseHost(id, { opening: '先看' + p.questions[0].word, closing }, false), /泄露/);
    assert.equal(calls, 0);
    assert.ok(!existsSync('local/spend.json'));
    process.env.DEEPSEEK_API_KEY = 'mock';
    process.env.DEEPSEEK_MODEL = 'deepseek-flash';
    const ai = await writeScript(p, false, () => {}, true);
    assert.equal(ai.familiar, false);
    const line = await rewriteLine(p, 'opening', closing, () => {});
    assert.equal(line.familiar, false);
    assert.equal(line.script.lines.at(-1)?.text, closing);
    assert.equal(calls, 2);
  } finally {
    globalThis.fetch = original;
    process.chdir(root);
    for (const k in process.env) if (!(k in env)) delete process.env[k];
    Object.assign(process.env, env);
    rmSync(dir, { recursive: true, force: true });
  }
});
