import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('整期可从零张图报价，已有题图保留，缓存复用且重画仍计费', async () => {
  const cwd = process.cwd();
  const dir = mkdtempSync(join(tmpdir(), 'poetry-images-'));
  const env = process.env;
  const originalFetch = globalThis.fetch;
  try {
    process.chdir(dir);
    process.env = { ...env, IMAGE_PROVIDER: 'bailian', ARK_API_KEY: 'fixture',
      VOICE_PROVIDER: 'local', VOLC_SPEECH_API_KEY: 'speech-secret', VOLC_TTS_PER_10K_CNY: '1',
      ARK_IMAGE_MODEL: 'doubao-seedream-4-0-250828', VOLC_IMAGE_CNY: '0.2', BUDGET_CNY: '1' };
    for (const path of ['content/episodes', 'public/brand']) mkdirSync(path, { recursive: true });
    writeFileSync('public/brand/xiaoshan-zhishi.png', 'fixture');
    const { create, persist, db, hash } = await import('../src/pipeline/content');
    const { dispatch } = await import('../src/web/session');
    const { imagePlan, voiceSource, speech } = await import('../src/pipeline/assets');
    const e = create();
    e.items.length = 2;
    e.items[0].first = '孤舟蓑笠翁';
    e.items[1].first = '春眠不觉晓';
    persist(e);
    const estimate = () => dispatch('quote', { id: e.id, revision: e.revision, kind: 'fill-images' });
    assert.deepEqual(await estimate(), { count: 2, reuse: 0, total: 0.4 });
    db.prepare("INSERT INTO charges VALUES(?,?,?,'done')").run('deepseek-fixture', e.id, 4.714501);
    assert.deepEqual(await estimate(), { count: 2, reuse: 0, total: 0.4, used: 4.714501, raiseTo: 5.12 });
    const request = { id: e.id, revision: e.revision, total: 0.4 };
    await assert.rejects(dispatch('fill-images', request), /超出单期预算/);
    await assert.rejects(dispatch('fill-images', { ...request, raiseTo: 6 }), /重新确认/);
    db.prepare('DELETE FROM charges WHERE k=?').run('deepseek-fixture');
    assert.equal(voiceSource(), 'volcengine');
    const { spent } = await import('../src/pipeline/budget');
    globalThis.fetch = async (_url, init) => {
      const headers = new Headers(init?.headers);
      if (headers.has('authorization')) assert.equal(headers.get('authorization'), 'Bearer fixture');
      else assert.equal(headers.get('X-Api-Key'), 'speech-secret');
      return Response.json({ error: { code: 'InvalidApiKey', message: 'never-echo-this' } },
        { status: 401, headers: { 'x-tt-logid': 'request-12345' } });
    };
    await assert.rejects(dispatch('fill-images', request), (err: Error) =>
      /方舟生图 HTTP 401.*ARK_API_KEY.*InvalidApiKey.*request-12345/.test(err.message) &&
      !/fixture|never-echo-this/.test(err.message));
    await assert.rejects(speech(e, '测试', voiceSource()), /豆包配音 HTTP 401.*VOLC_SPEECH_API_KEY.*request-12345/);
    process.env.ARK_IMAGE_MODEL = 'doubao-seedream-5-5-261028';
    globalThis.fetch = async (_url, init) => {
      const body = JSON.parse(String(init?.body));
      assert.equal(body.model, 'doubao-seedream-5-5-261028');
      assert.ok(!Object.hasOwn(body, 'sequential_image_generation'));
      return Response.json({ error: { code: 'InvalidParameter', param: 'size', message: 'never-echo-this' } },
        { status: 400, headers: { 'x-request-id': 'request-400' } });
    };
    await assert.rejects(dispatch('fill-images', request), (err: Error) =>
      /方舟生图 HTTP 400.*InvalidParameter.*size.*request-400/.test(err.message) &&
      !err.message.includes('never-echo-this'));
    assert.equal(spent(), 0);
    assert.equal(db.prepare('SELECT count(*) n FROM charges').get()!.n, 0);
    const plan = imagePlan(e, e.items[0]);
    assert.equal(plan.input.provider, 'volcengine');
    const path = 'generated/image-' + hash('fixture') + '.png';
    writeFileSync('public/' + path, 'fixture');
    db.prepare('INSERT INTO assets VALUES(?,?,?)').run(path, 'fixture', JSON.stringify({ signature: plan.signature }));
    assert.deepEqual(await estimate(), { count: 1, reuse: 1, total: 0.2 });
    assert.equal(imagePlan(e, e.items[0], true).price, 0.2);
    e.items[0].image = path;
    persist(e);
    assert.deepEqual(await estimate(), { count: 1, reuse: 0, total: 0.2 });
    e.items[1].first = '';
    persist(e);
    await assert.rejects(estimate(), /第 2 题/);
    db.close();
  } finally {
    globalThis.fetch = originalFetch;
    process.env = env;
    process.chdir(cwd);
    rmSync(dir, { recursive: true, force: true });
  }
});
