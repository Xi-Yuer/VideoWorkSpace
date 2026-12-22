import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { artAction, artBoard, resolveArtFile, selectedArtwork } from '../src/pipeline/art';
import { assertCloudReady, CloudStateUnknown, spent } from '../src/pipeline/assets';
import { save } from '../src/pipeline/content';
import { imageModel } from '../src/providers/cloud';

const ink = 'ink-paper';
const dark = 'dark-scroll';
const source = 'merge-001';
const target = 'merge-002';
const image = 'a'.repeat(64);
const scene = '雨后空山，竖屏无字';

function isolated(t: TestContext, provider: string, credential?: string) {
  const cwd = process.cwd();
  const dir = mkdtempSync(join(tmpdir(), 'char-merge-art-'));
  const env = {
    IMAGE_PROVIDER: provider,
    BUDGET_CNY: '1',
    DASHSCOPE_WORKSPACE_ID: undefined,
    DASHSCOPE_API_KEY: credential,
  };
  const originals = Object.keys(env).map((key) => [key, process.env[key]] as const);
  t.after(() => {
    process.chdir(cwd);
    rmSync(dir, { recursive: true, force: true });
    for (const [key, value] of originals) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  process.chdir(dir);
  for (const [key, value] of Object.entries(env)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  for (const theme of [ink, dark]) {
    save(`themes/${theme}/theme.json`, {});
    writeFileSync(`themes/${theme}/prompt.txt`, `${theme} 原稿\n`);
  }
}

function storedImage() {
  // Only test the gallery filesystem contract; no encoder or real provider is needed.
  const path = `local/art/${source}/${ink}`;
  save(`${path}/manifest.json`, {
    prompt: scene,
    selected: image,
    items: [{
      id: image, provider: 'bailian', model: imageModel('bailian'), workspace: '',
      prompt: scene, created: '2026-01-01T00:00:00Z', origin: source,
    }],
  });
  writeFileSync(`${path}/${image}.png`, '本地图片副本');
  return path;
}

test('未保存期可读取或编辑提示词，本机模式不会生成图片', async (t) => {
  isolated(t, 'local');
  const fetch = t.mock.method(globalThis, 'fetch', () => { throw Error('不应发起请求'); });
  const initial = artBoard(target, ink);
  assert.equal(initial.saved, false);
  assert.equal(initial.selected, null);
  assert.equal(initial.selectedUrl, '/themes/ink-paper/preview.png');
  assert.equal(initial.prompt, 'ink-paper 原稿');
  assert.equal(existsSync('local/art'), false);

  const edited = await artAction(target, ink, { action: 'prompt', prompt: ` ${scene} ` });
  assert.equal(edited.prompt, scene);
  assert.equal(edited.selected, null);
  assert.equal(artBoard(target, dark).prompt, 'dark-scroll 原稿');
  await assert.rejects(artAction(target, ink, { action: 'select', item: null }), /先保存/);
  save(`content/episodes/${target}.json`, {});
  await assert.rejects(artAction(target, ink, { action: 'generate' }), /本机模式/);
  assert.equal(fetch.mock.callCount(), 0);
  assert.equal(spent(), 0);
});

test('同款跨期复用无需凭证、无新费用，来源移除后仍可使用', async (t) => {
  isolated(t, 'bailian');
  const fetch = t.mock.method(globalThis, 'fetch', () => { throw Error('不应发起请求'); });
  const originPath = storedImage();
  save(`content/episodes/${target}.json`, {});
  assert.deepEqual(artBoard(target, ink).library.map((item) => item.id), [image]);

  const reused = await artAction(target, ink, { action: 'generate', prompt: scene });
  assert.equal(reused.reused, true);
  assert.equal(reused.selected, image);
  const chosen = selectedArtwork(target, ink);
  assert.ok(chosen);
  assert.equal(chosen.provider, 'bailian');
  assert.equal(reused.selectedUrl, `/art/${target}/${ink}/${image}.png`);
  assert.equal(resolveArtFile(reused.selectedUrl), chosen.path);
  assert.equal(resolveArtFile(reused.selectedUrl.replace(`/${target}/`, `/../${target}/`)), undefined);
  assert.equal(resolveArtFile(`/art/${target}/${ink}/manifest.json`), undefined);
  assert.notEqual(chosen.path, selectedArtwork(source, ink)?.path);
  rmSync(originPath, { recursive: true });
  assert.equal(readFileSync(chosen.path, 'utf8'), '本地图片副本');
  assert.equal(selectedArtwork(target, dark), null);
  assert.equal((await artAction(target, ink, { action: 'prompt', prompt: '另一张无字底图' })).selected, image);
  assert.equal((await artAction(target, ink, { action: 'select', item: null })).selected, null);
  assert.equal(selectedArtwork(target, ink), null);
  assert.equal(fetch.mock.callCount(), 0);
  assert.equal(spent(), 0);
});

test('生图只发送提示词，另生成不走图库命中，不确定的计费请求阻止重试', async (t) => {
  isolated(t, 'bailian', 'mock-only');
  storedImage();
  save(`content/episodes/${target}.json`, { items: [{ answer: '私有答案' }] });
  let payload: unknown;
  const fetch = t.mock.method(globalThis, 'fetch', async (_url: string, request: RequestInit) => {
    payload = JSON.parse(String(request.body));
    return new Response(null, { status: 503 });
  });
  await assert.rejects(artAction(target, ink, { action: 'generate', prompt: scene, answers: ['私有答案'] }), /不接收题单或答案/);
  assert.equal(fetch.mock.callCount(), 0);

  await assert.rejects(artAction(target, ink, { action: 'generate', prompt: scene, variation: true }), CloudStateUnknown);
  assert.deepEqual(payload, {
    model: imageModel('bailian'),
    input: { messages: [{ role: 'user', content: [{ text: scene }] }] },
    parameters: { size: '1536*2688', n: 1 },
  });
  assert.throws(assertCloudReady, CloudStateUnknown);
  await assert.rejects(artAction(target, dark, { action: 'generate', prompt: '另一张无字底图' }), CloudStateUnknown);
  assert.equal(fetch.mock.callCount(), 1);
  assert.equal(spent(), 0.2);
  assert.equal(selectedArtwork(target, ink), null);
});
