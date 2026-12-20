import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import assert from 'node:assert/strict';
import test from 'node:test';
import { previewVoice, quoteAssets, type prepare } from '../src/pipeline/assets';
import { blankEpisode, hash, json, save } from '../src/pipeline/content';
import { deliver, signatureFor } from '../src/pipeline/export';
import { checkImages, checkTiming, FrameError, width, height } from '../src/pipeline/frame-check';
import { geometry } from '../src/components/geometry';
import { firstEpisode } from './fixtures/alternate-episode';

const frames = 100;
const scenes = [0, 50].map((start) => ({
  start, imageReady: start + 5, countdown: start + 10, reveal: start + 36,
  revealDone: start + 44, end: start + 50, answerVoice: start + 44,
  letters: [start + 36, start + 38, start + 40, start + 42],
}));
const pixels = width * height;
function fill(frame: Buffer, x0: number, x1: number, y0: number, y1: number, value: number) {
  for (let y = Math.floor(y0 * height / 1920); y < Math.floor(y1 * height / 1920); y++)
    frame.fill(value, y * width + Math.floor(x0 * width / 1080), y * width + Math.floor(x1 * width / 1080));
}
function pictures() {
  return Buffer.concat(Array.from({ length: frames }, (_, n) => {
    const frame = Buffer.alloc(pixels, 52);
    const s = scenes[+(n >= 50)];
    fill(frame, 320, 760, 150, 210, 230);
    fill(frame, 150, 930, 420, 1000, n >= 50 ? 160 : 90);
    if (n >= s.countdown && n < s.reveal) {
      const { left, top, width, height } = geometry.timer;
      fill(frame, left, left + width, top, top + height, n % 2 ? 80 : 160);
    }
    if (n >= s.reveal) {
      for (let i = 0; i < s.letters.filter((f) => f <= n).length; i++)
        fill(frame, 210 + i * 165, 340 + i * 165, geometry.slots.top + 52, geometry.slots.top + 164, 220);
    }
    return frame;
  }));
}

test('时间戳使用显示顺序，但不接受补帧伪造的重复时间戳', () => {
  assert.doesNotThrow(() => checkTiming([0, 1024, 512], '1/15360', 3));
  assert.throws(() => checkTiming([0, 512, 512], '1/15360', 3), /时间戳/);
});

test('正常计时变化不触发静止检查，揭晓按字变化无需每帧都有像素变化', () => {
  assert.doesNotThrow(() => checkImages(pictures(), frames, scenes));
});

test('独立报出黑帧和单帧题图跳变，不误伤后一帧', () => {
  const data = pictures();
  data.fill(0, 12 * pixels, 13 * pixels);
  fill(data.subarray(17 * pixels, 18 * pixels), 150, 930, 420, 1000, 225);
  assert.throws(() => checkImages(data, frames, scenes), (e) =>
    e instanceof FrameError && e.indices.join(',') === '12,17');
});

test('第二题沿用第一题画面和揭晓区缺失均会失败', () => {
  const stale = pictures();
  for (let n = 50; n < frames; n++)
    fill(stale.subarray(n * pixels, (n + 1) * pixels), 150, 930, 420, 1000, 90);
  assert.throws(() => checkImages(stale, frames, scenes), /上一题/);
  const frozen = pictures();
  for (let n = 36; n < 50; n++)
    fill(frozen.subarray(n * pixels, (n + 1) * pixels), 180, 900, geometry.slots.top, geometry.slots.top + geometry.slots.height, 52);
  assert.throws(() => checkImages(frozen, frames, scenes), /揭晓/);
});

test('答案格在揭晓前提前出现和揭晓后单帧闪动都可定位', () => {
  const data = pictures();
  fill(data.subarray(32 * pixels, 33 * pixels), 210, 405, geometry.slots.top + 40, geometry.slots.top + 170, 220);
  fill(data.subarray(47 * pixels, 48 * pixels), 210, 405, geometry.slots.top + 40, geometry.slots.top + 170, 52);
  assert.throws(() => checkImages(data, frames, scenes), (error) =>
    error instanceof FrameError && error.indices.join(',') === '32,47' &&
    /揭晓前/.test(error.message) && /揭晓后/.test(error.message));
});

test('本机预检不把离线插画当成已审核插画，缺图会逐题列出', () => {
  const episode = firstEpisode();
  const local = quoteAssets(episode, true);
  assert.equal(local.cny, 0);
  assert.deepEqual(local.missing, []);
  assert.deepEqual(local.unchecked, episode.items.map((q) => q.id));
  const incomplete = quoteAssets({ ...episode, id: 'no-fixtures-for-test' }, true);
  assert.deepEqual(incomplete.missing, episode.items.map((q) => q.id));
});

test('批次按期记错，重试拒绝不同画质，保留原报告', () => {
  const dir = mkdtempSync(join(tmpdir(), 'idiom-batch-test-'));
  try {
    const report = join(dir, 'outputs/no-media/report.json');
    const ids = ['missing-a', 'missing-b'];
    save(join(dir, 'content/batches/no-media.json'), { batch_id: 'no-media', episodes: ids });
    const run = (quality: string, ...args: string[]) => spawnSync(resolve('node_modules/.bin/tsx'), [
      resolve('src/cli.ts'), 'batch', '--batch', 'no-media', '--offline', '--quality', quality, ...args,
    ], { cwd: dir, encoding: 'utf8' });
    const failure = run('1080p');
    assert.equal(failure.status, 1, failure.stderr);
    const original = json(report);
    assert.equal(original.counts.failed, 2);
    assert.deepEqual(original.rows.map((row: { id: string }) => row.id), ids);
    const mismatch = run('4k', '--retry-failed');
    assert.equal(mismatch.status, 1);
    assert.match(mismatch.stderr, /重试要求/);
    assert.deepEqual(json(report), original);
    const retry = run('1080p', '--retry-failed');
    assert.equal(retry.status, 1);
    assert.equal(json(report).counts.failed, 2);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('签名和全部交付文件的校验和匹配时复用旧版本', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'idiom-reuse-test-'));
  const cwd = process.cwd();
  try {
    process.chdir(dir);
    for (const file of ['src/index.tsx', 'src/timeline.ts', 'src/pipeline/export.ts',
      'src/pipeline/frame-check.ts', 'tools/check_audio.py', 'package-lock.json']) save(file, {});
    const episode = blankEpisode('reuse-test');
    const movie = { episode, frames: 30 };
    const prepared = { key: 'test-key', movie } as Awaited<ReturnType<typeof prepare>>;
    const output = 'outputs/pilot/reuse-test/v001';
    const files = ['video.mp4', 'cover.jpg', 'episode.json', 'script.json', 'caption.txt'];
    const sha256 = Object.fromEntries(files.map((file) => {
      save(`${output}/${file}`, { file });
      return [file, hash(readFileSync(`${output}/${file}`))];
    }));
    save(`${output}/manifest.json`, {
      signature: signatureFor(prepared.key, '1080p'), sha256,
      quality: { frames: 30, checkedFrames: 30, audioCheck: { checkedWindows: 10 } },
    });
    const result = await deliver(episode, prepared, 'pilot', '1080p');
    assert.equal(result.status, 'reused');
    assert.equal(result.dir, output);
  } finally {
    process.chdir(cwd);
    rmSync(dir, { recursive: true, force: true });
  }
});

const ffmpeg = (...args: string[]) => execFileSync('ffmpeg', ['-v', 'error', ...args], { stdio: 'pipe' });
test('语音精确缓存区分声线，未知扣费状态不重复提交（只使用本地 mock）', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'idiom-voice-test-'));
  const cwd = process.cwd();
  const originalFetch = globalThis.fetch;
  const keys = ['VOICE_PROVIDER', 'DASHSCOPE_API_KEY', 'DASHSCOPE_WORKSPACE_ID', 'BUDGET_CNY'] as const;
  const env = new Map(keys.map((key) => [key, process.env[key]]));
  let submissions = 0;
  try {
    const file = join(dir, 'fixture.wav');
    ffmpeg('-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=1', file);
    const wav = readFileSync(file);
    process.chdir(dir);
    process.env.VOICE_PROVIDER = 'bailian';
    process.env.DASHSCOPE_API_KEY = 'mock-tts-only';
    process.env.BUDGET_CNY = '1';
    delete process.env.DASHSCOPE_WORKSPACE_ID;
    globalThis.fetch = async (target, options) => {
      if (String(target) === 'https://example.test/clip.wav') return new Response(new Uint8Array(wav));
      assert.equal(options?.method, 'POST');
      submissions++;
      const { input } = JSON.parse(String(options?.body));
      if (input.text === '这句模拟服务异常。') throw Error('mock interrupted');
      return Response.json({ output: { audio: { url: 'https://example.test/clip.wav' } } });
    };
    const text = '你能猜出几题？';
    const first = await previewVoice(text, false, 'Cherry');
    assert.equal(first, await previewVoice(text, false, 'Cherry'));
    assert.notEqual(first, await previewVoice(text, false, 'Ethan'));
    assert.equal(submissions, 2);
    await assert.rejects(() => previewVoice('这句模拟服务异常。', false, 'Cherry'), /核对服务账单/);
    await assert.rejects(() => previewVoice('这句模拟服务异常。', false, 'Cherry'), /上次请求状态未知/);
    assert.equal(submissions, 3);
  } finally {
    process.chdir(cwd);
    globalThis.fetch = originalFetch;
    for (const [key, value] of env) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    rmSync(dir, { recursive: true, force: true });
  }
});

test('音轨按原时间比对：AAC 正常衰减可通过，同长度局部错位及音轨尾端截断失败', () => {
  const dir = mkdtempSync(join(tmpdir(), 'idiom-audio-test-'));
  try {
    const ref = join(dir, 'reference.wav');
    const input = join(dir, 'input.m4a');
    ffmpeg('-f', 'lavfi', '-i', 'aevalsrc=if(between(t\\,0.2\\,0.6)+between(t\\,1.15\\,1.61)\\,0.2*sin(2200*t+1600*t*t)\\,0):s=48000:d=2', ref);
    const verify = () => spawnSync('python3', [
      'tools/check_audio.py', input, ref, '--frames', '60', '--boundaries', '[0,30,60]',
    ], { encoding: 'utf8' });
    ffmpeg('-i', ref, '-c:a', 'aac', '-b:a', '192k', input);
    const good = verify();
    assert.equal(good.status, 0, good.stderr);
    ffmpeg('-y', '-i', ref, '-filter_complex',
      '[0:a]atrim=end=1[a];[0:a]atrim=start=1,asetpts=PTS-STARTPTS,adelay=100,atrim=end=1[b];[a][b]concat=n=2:v=0:a=1,aformat=channel_layouts=mono',
      '-c:a', 'aac', input);
    assert.match(verify().stderr, /音轨片段/);
    ffmpeg('-y', '-i', ref, '-t', '1.8', '-c:a', 'aac', input);
    assert.match(verify().stderr, /时长/);
    ffmpeg('-y', '-i', ref, '-t', '1.99', '-c:a', 'aac', input);
    assert.match(verify().stderr, /时长/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
