import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { crc32 } from 'node:zlib';
import { generateArt, loadArt, reuseArt, selectedArt, themePrompt } from '../src/pipeline/art';
import { budget, quote, reserve, spent } from '../src/pipeline/budget';
import { blankEpisode, save, type Question } from '../src/pipeline/content';
import {
  createStyle, generateIllustration, getStyle, listIllustrations, listStyles, markIllustration,
  markUsage, quoteIllustration, selectedIllustration, uploadIllustration, uploadReference,
} from '../src/pipeline/illustrations';
import { imageCapabilities } from '../src/providers/cloud';

const root = process.cwd();
const requests = 'local/illustrations/requests';
const fakeUrl = 'https://image.test/art.png?signature=never-log-this';
const webp = Buffer.from('UklGRlQAAABXRUJQVlA4IEgAAADwAwCdASpAADAAPm02mEkkIyKhIqgAgA2JZwDU9oB+AAAVGmMcPgzAAP7wm0P/8guWF1yNf/8gP+QH/ID/+PfFDYqwyAAAAAA=', 'base64');
let temp: string;

const question = {
  id: 'one', idiom: '守株待兔', imagePrompt: '古装农夫坐在矮树桩旁等待，远处一只兔子跳过田埂。',
  requiredElements: ['矮树桩', '兔子'], excludedElements: ['长柄锄头'],
} as Question;
const episode = { ...blankEpisode('test-one'), items: [question] };

function picture(w = 64, h = 48, codec: 'png' | 'mjpeg' = 'png') {
  return execFileSync('ffmpeg', [
    '-v', 'error', '-f', 'lavfi', '-i', `color=c=red:s=${w}x${h}`, '-frames:v', '1',
    '-c:v', codec, '-f', 'image2pipe', 'pipe:1',
  ]);
}

beforeEach(() => {
  temp = mkdtempSync(join(tmpdir(), 'idiom-art-test-'));
  cpSync(join(root, 'content/styles/guofeng-v1.json'), join(temp, 'content/styles/guofeng-v1.json'));
  process.chdir(temp);
  process.env.BUDGET_CNY = '2';
  process.env.IMAGE_PROVIDER = 'bailian';
  process.env.DASHSCOPE_IMAGE_MODEL = '';
  process.env.DASHSCOPE_WORKSPACE_ID = '';
  process.env.DASHSCOPE_API_KEY = 'mock-dashscope';
  process.env.ARK_API_KEY = 'mock-ark';
  process.env.ARK_IMAGE_MODEL = '';
  process.env.VOLC_IMAGE_CNY = '0.3';
});

afterEach(() => {
  process.chdir(root);
  rmSync(temp, { recursive: true, force: true });
});

test('画风默认版本与模型固定，另存不修改旧版，参考图独立复用', () => {
  const initial = getStyle();
  assert.match(initial.positive, /水墨淡彩.*青绿.*赭石/);
  assert.match(initial.negative, /拼音.*水印.*肢体/);
  const ref = uploadReference(picture(64, 64));
  assert.equal(uploadReference(picture(64, 64)), ref);
  assert.equal(listIllustrations().length, 0);
  const first = createStyle({ ...initial, name: '参考色版', reference: ref });
  process.env.DASHSCOPE_IMAGE_MODEL = 'qwen-image-2.0-pro-2026-06-22';
  const second = createStyle({ name: 'Pro 画风', reference: ref });
  assert.equal(first.reference, second.reference);
  assert.equal(getStyle(first.id).model, 'qwen-image-2.0-2026-03-03');
  assert.equal(second.model, 'qwen-image-2.0-pro-2026-06-22');
  assert.equal(quoteIllustration({ ...episode, styleId: second.id }, question), 0.5);
  assert.equal(listStyles()[0].id, initial.id);
  assert.deepEqual(getStyle(), initial);
  assert.throws(() => createStyle({ ...initial, model: 'not-supported' }), /不支持/);
  assert.throws(() => createStyle({ ...initial, reference: 'f'.repeat(64) }), /参考图不存在/);
  assert.throws(() => getStyle('../other'), /编号/);
  assert.throws(() => quoteIllustration({ ...episode, styleId: 'missing' }, question), /不存在/);
  for (const style of imageCapabilities) {
    const [w, h] = style.size.split(/[*x]/).map(Number);
    assert.equal(w * 3, h * 4);
  }
});

test('上传严格解码和校验像素，历史版本独立，同画风跨期可用', () => {
  const bytes = picture();
  const item = uploadIllustration(episode, question, bytes);
  const newer = uploadIllustration(episode, question, bytes);
  assert.notEqual(newer.id, item.id);
  assert.equal(newer.file, item.file);
  assert.equal(item.cost, 0);
  assert.equal(item.source, 'upload');
  assert.equal(item.checked, false);
  assert.deepEqual([item.width, item.height], [64, 48]);
  assert.match(item.file, /^public\/generated\/illustration-[a-f0-9]{64}\.png$/);
  assert.ok(existsSync(item.file));
  assert.equal(listIllustrations('画蛇添足').length, 0);
  assert.equal(listIllustrations(question.idiom).length, 2);
  assert.equal(selectedIllustration(episode, question), undefined);
  const used = { ...question, id: 'second-question', imageId: item.id };
  const second = { ...episode, id: 'test-two', items: [used] };
  markUsage(item.id, second.id);
  markUsage(item.id, second.id);
  assert.deepEqual(readdirSync(`local/illustrations/usage/${item.id}`), ['test-two.json']);
  assert.equal(markIllustration(item.id, true).checked, true);
  assert.equal(selectedIllustration(second, used)?.checked, true);
  assert.equal(selectedIllustration(second, { ...used, idiom: '画蛇添足' }), undefined);
  const different = createStyle({ provider: 'local', name: '仅上传版' });
  assert.equal(selectedIllustration({ ...second, styleId: different.id }, used), undefined);
  assert.equal(quoteIllustration({ ...episode, styleId: different.id }, question), 0);
  assert.throws(() => uploadIllustration(episode, question, picture(64, 64)), /实际像素/);
  assert.throws(() => uploadIllustration(episode, question, bytes.subarray(0, -1)), /不完整/);
  const corrupt = Buffer.from(bytes);
  const idat = corrupt.indexOf('IDAT');
  const dataLength = corrupt.readUInt32BE(idat - 4);
  corrupt[idat + 4] ^= 0xff; // Invalid compressed data with a correct chunk checksum.
  corrupt.writeUInt32BE(crc32(corrupt.subarray(idat, idat + 4 + dataLength)), idat + 4 + dataLength);
  assert.throws(() => uploadIllustration(episode, question, corrupt), /无法完整解码/);
  const jpeg = picture(64, 48, 'mjpeg');
  for (const input of [jpeg, webp]) {
    const other = uploadIllustration(episode, question, input);
    assert.equal(other.width * 3, other.height * 4);
  }
  assert.throws(() => uploadIllustration(episode, question, Buffer.concat([jpeg, jpeg])), /单张|无法完整解码/);
  writeFileSync(item.file, 'replaced');
  assert.equal(selectedIllustration(second, used), undefined);
  assert.throws(() => markIllustration(item.id, true), /受损/);
});

test('百炼 mock：发送锁定参数与负词，精确缓存不计费，变体独立且不覆盖普通缓存', async (t) => {
  const bytes = picture();
  const style = createStyle({ ...getStyle(), reference: uploadReference(picture(64, 64)) });
  const e = { ...episode, styleId: style.id };
  const calls = t.mock.method(globalThis, 'fetch', async (url: string, init?: RequestInit) => {
    if (url === fakeUrl) return new Response(new Uint8Array(bytes));
    assert.match(url, /^https:\/\/dashscope\.aliyuncs\.com\//);
    const body = JSON.parse(String(init?.body));
    assert.equal(body.model, style.model);
    assert.deepEqual(body.parameters, {
      size: '1536*1152', n: 1, watermark: false, prompt_extend: false,
      negative_prompt: style.negative + '\n本题还需排除：长柄锄头',
    });
    const content = body.input.messages[0].content;
    assert.match(content[0].image, /^data:image\/png;base64,/);
    assert.match(content[1].text, /节目题面描述：古装农夫.*\n必须清晰表现：矮树桩、兔子/);
    return Response.json({ output: { choices: [{ message: { content: [{ image: fakeUrl }] } }] } });
  });
  assert.equal(quoteIllustration(e, question), 0.2);
  const item = await generateIllustration(e, question);
  const across = { ...e, id: 'test-two' };
  assert.equal(quoteIllustration(across, { ...question, id: 'two' }), 0);
  assert.equal((await generateIllustration(across, question)).id, item.id);
  assert.equal(quoteIllustration(e, { ...question, requiredElements: ['树桩', '兔子'] }), 0.2);
  assert.equal(quoteIllustration(e, { ...question, excludedElements: ['石碑'] }), 0.2);
  assert.equal(quoteIllustration(e, { ...question, imagePrompt: '不同画面描述' }), 0.2);
  assert.equal(quoteIllustration(e, question, true), 0.2);
  const alternative = await generateIllustration(e, question, true);
  assert.notEqual(alternative.id, item.id);
  assert.equal((await generateIllustration(e, question)).id, item.id);
  assert.equal(calls.mock.callCount(), 4);
  assert.equal(spent(), 0.4);
  assert.equal(item.checked, false);
  assert.equal(item.source, 'generated');
  for (const receipt of readdirSync(requests))
    assert.doesNotMatch(readFileSync(join(requests, receipt), 'utf8'), /never-log-this|mock-dashscope/);
});

test('火山 mock：并发锁和失败未决标记不会重复提交或预留；日志不回传签名地址', async (t) => {
  const reference = uploadReference(picture(64, 64));
  const style = createStyle({ provider: 'volcengine', reference });
  const e = { ...episode, styleId: style.id };
  process.env.ARK_IMAGE_MODEL = 'unexpected-alias';
  let release!: (response: Response) => void;
  const reply = new Promise<Response>((resolve) => { release = resolve; });
  const calls = t.mock.method(globalThis, 'fetch', async (url: string, init?: RequestInit) => {
    assert.equal(url, 'https://ark.cn-beijing.volces.com/api/v3/images/generations');
    const body = JSON.parse(String(init?.body));
    assert.equal(body.model, 'doubao-seedream-5-5-261028');
    assert.equal(body.size, '2368x1776');
    assert.equal(body.response_format, 'b64_json');
    assert.equal(body.watermark, false);
    assert.match(body.image, /^data:image\/png;base64,/);
    assert.match(body.prompt, /画面必须排除：禁止[^。\n]*汉字.*\n本题还需排除：长柄锄头/);
    return reply;
  });
  const pending = generateIllustration(e, question);
  const failed = assert.rejects(pending, (error: Error) =>
    /HTTP 500/.test(error.message) && !/never-log-this|mock-ark/.test(error.message));
  await assert.rejects(generateIllustration(e, question, true), /状态未知/);
  release(Response.json({ error: { message: fakeUrl } }, { status: 500 }));
  await failed;
  assert.throws(() => quoteIllustration(e, question), /状态未知/);
  await assert.rejects(generateIllustration({ ...e, id: 'test-two' }, question), /状态未知/);
  assert.equal(calls.mock.callCount(), 1);
  assert.equal(spent(), 0.3);
  assert.deepEqual(listIllustrations(), []);
  const [file] = readdirSync(requests);
  assert.match(file, /\.pending$/);
  assert.doesNotMatch(readFileSync(join(requests, file), 'utf8'), /never-log-this|mock-ark/);
});

test('费用预检先于模型提交，火山 base64 响应须解码后才登记', async (t) => {
  const style = createStyle({ provider: 'volcengine' });
  const e = { ...episode, styleId: style.id };
  const bytes = picture();
  const calls = t.mock.method(globalThis, 'fetch', async () => Response.json({
    data: [{ b64_json: bytes.toString('base64') }],
  }));
  process.env.BUDGET_CNY = '0.25';
  await assert.rejects(generateIllustration(e, question), /超出本机累计预算/);
  assert.equal(calls.mock.callCount(), 0);
  assert.equal(spent(), 0);
  assert.equal(existsSync(requests), false);
  process.env.BUDGET_CNY = '0.8';
  process.env.ARK_API_KEY = '';
  await assert.rejects(generateIllustration(e, question), /ARK_API_KEY/);
  assert.equal(existsSync(requests), false);
  process.env.ARK_API_KEY = 'mock-ark';
  const item = await generateIllustration(e, question);
  assert.equal(item.cost, 0.3);
  assert.equal(item.checked, false);
  assert.equal(calls.mock.callCount(), 1);
  reserve(0.2, 'extra');
  reserve(0.2, 'extra');
  assert.equal(spent(), 0.5);
  assert.ok(Math.abs(budget() - 0.3) < 1e-9);
  assert.throws(() => reserve(0.1, 'extra'), /金额不一致/);
  assert.equal(quote('bailian', 'voice', 100), 0.016);
});

test('云端响应中的尺寸声明不能替代真实像素检查', async (t) => {
  const style = createStyle({ provider: 'volcengine' });
  const e = { ...episode, styleId: style.id };
  const bytes = picture(64, 64);
  const calls = t.mock.method(globalThis, 'fetch', async () => Response.json({
    data: [{ b64_json: bytes.toString('base64'), size: '2368x1776' }],
  }));
  await assert.rejects(generateIllustration(e, question), /实际像素必须为横向 4:3/);
  assert.equal(existsSync('public/generated'), false);
  await assert.rejects(generateIllustration(e, question), /状态未知/);
  assert.equal(calls.mock.callCount(), 1);
  assert.equal(spent(), 0.3);
});

test('封面底图鉴权失败释放本次预留，改正密钥后相同提示词可重试', async t => {
  const theme = 'dark-scroll';
  cpSync(join(root, 'themes', theme), join(temp, 'themes', theme), { recursive: true });
  process.env.IMAGE_PROVIDER = 'volcengine';
  process.env.BUDGET_CNY = '0.5';
  reserve(0.2, 'previous-success');
  const info = t.mock.method(console, 'info', () => {});
  const warn = t.mock.method(console, 'warn', () => {});
  const bytes = picture();
  const calls = t.mock.method(globalThis, 'fetch', async (url: string, init?: RequestInit) => {
    if (url === fakeUrl) return new Response(new Uint8Array(bytes));
    const token = (init?.headers as Record<string, string>)?.Authorization;
    return token === 'Bearer corrected-fixture-key' ? Response.json({ data: [{ url: fakeUrl }] }) :
      Response.json({ error: {
        code: 'AuthenticationError', type: 'Unauthorized',
        message: `The API key doesn't exist. Request id: ark-trace-fixture-123 ${token} ${fakeUrl} fixture-private-prompt`,
      } }, { status: 401 });
  });
  await assert.rejects(generateArt('bg-one', theme, 'fixture-private-prompt'), (error: Error) =>
    /HTTP 401.*ARK_API_KEY/.test(error.message) && !/mock-ark|never-log-this|\.pending/.test(error.message));
  assert.equal(spent(), 0.2);
  assert.deepEqual(readdirSync('local/art/requests'), []);
  process.env.ARK_API_KEY = 'corrected-fixture-key';
  assert.ok((await generateArt('bg-one', theme, 'fixture-private-prompt')).selected);
  assert.equal(calls.mock.callCount(), 3);
  assert.equal(spent(), 0.5);
  const logs = JSON.stringify([...info.mock.calls, ...warn.mock.calls].map(call => call.arguments));
  assert.match(logs, /"kind":"background"/);
  assert.match(logs, /"provider":"volcengine"/);
  assert.match(logs, /"credential":"ARK_API_KEY"/);
  assert.match(logs, /"stage":"submit".*"status":401.*"requestId":"ark-trace-fixture-123"/);
  assert.match(logs, /"providerCode":"AuthenticationError"/);
  assert.match(logs, /"providerType":"Unauthorized"/);
  assert.match(logs, /"providerMessage":"The API key doesn't exist\."/);
  assert.match(logs, /"stage":"download".*"status":200/);
  assert.doesNotMatch(logs, /mock-ark|corrected-fixture-key|never-log-this|fixture-private-prompt|image\.test/);
});

test('封面底图提交成功后下载返回 401，保留预留并阻止重复提交', async t => {
  const theme = 'dark-scroll';
  cpSync(join(root, 'themes', theme), join(temp, 'themes', theme), { recursive: true });
  process.env.IMAGE_PROVIDER = 'volcengine';
  const warn = t.mock.method(console, 'warn', () => {});
  const calls = t.mock.method(globalThis, 'fetch', async (url: string) => url === fakeUrl ?
    new Response(null, { status: 401, headers: { 'x-request-id': 'download-fixture-123' } }) :
    Response.json({ data: [{ url: fakeUrl }] }));
  await assert.rejects(generateArt('bg-one', theme), /HTTP 401.*\.pending/);
  assert.equal(spent(), 0.3);
  await assert.rejects(generateArt('bg-one', theme), /请求状态未知/);
  assert.equal(calls.mock.callCount(), 2);
  const logs = JSON.stringify(warn.mock.calls.map(call => call.arguments));
  assert.match(logs, /"stage":"download".*"status":401.*"requestId":"download-fixture-123"/);
  assert.doesNotMatch(logs, /secret|image\.test|never-log-this/);
});

test('背景兼容基线的本地选择、图库与跨期复用', async () => {
  const theme = 'dark-scroll';
  cpSync(join(root, 'themes', theme), join(temp, 'themes', theme), { recursive: true });
  process.env.IMAGE_PROVIDER = 'local';
  assert.equal(loadArt('bg-one', theme).prompt, themePrompt(theme));
  const board = await generateArt('bg-one', theme);
  const id = board.selected!;
  assert.ok(selectedArt('bg-one', theme)?.path);
  assert.equal(reuseArt('bg-two', theme, id).selected, id);
  rmSync('local/art/bg-one', { recursive: true, force: true });
  assert.equal(selectedArt('bg-two', theme)?.id, id);
  assert.equal(spent(), 0);
});

test('旧版按期保存的背景在复用时加入共享图库，不复制到新期目录', () => {
  const theme = 'dark-scroll';
  cpSync(join(root, 'themes', theme), join(temp, 'themes', theme), { recursive: true });
  const id = '1234567890abcdef', file = id + '.png';
  const origin = 'local/art/legacy-issue';
  save(`${origin}/manifest.json`, { selected: id, theme, prompt: themePrompt(theme), items: [{
    id, file, theme, prompt: themePrompt(theme), provider: 'local', model: 'imagegen-preview', created: '2026-01-01',
  }] });
  writeFileSync(`${origin}/${file}`, picture());
  assert.equal(selectedArt('legacy-issue', theme)?.path, `${origin}/${file}`);
  const reused = reuseArt('next-issue', theme, id);
  assert.equal(reused.selected, id);
  assert.equal(reused.items[0].url, '/art/library/' + file);
  assert.ok(existsSync(`${origin}/${file}`));
  assert.ok(!existsSync(`local/art/next-issue/${file}`));
  rmSync(origin, { recursive: true, force: true });
  assert.equal(selectedArt('next-issue', theme)?.path, 'local/art/library/' + file);
});
