import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { cachedAssetKey, pendingCharge, planAssets, quote } from '../src/pipeline/assets';
import { hash, load, save } from '../src/pipeline/content';
import { exportSignature, signatureFor, verificationVersion, verifiedVersion } from '../src/pipeline/export';
import { checkImages, coverFrame, height, width } from '../src/pipeline/frame-check';
import { claimAnswers, retryDirectory, sameBatchRun, type BatchConfig, type BatchHistory } from '../src/pipeline/retry';
import { mix, rate } from '../src/pipeline/sound';
import { countdownFrames, defaultLines, fps, mergeFrames, revealMixStartFrames, timeline } from '../src/timeline';

function scratch() {
  const dir = mkdtempSync(join(tmpdir(), 'char-merge-production-'));
  return { dir, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

test('离线素材计划不用供应商配置或请求；签名跟踪当前素材、题单、画质和程序', (t) => {
  const p = load('merge-001');
  const oldProviders = [process.env.IMAGE_PROVIDER, process.env.VOICE_PROVIDER];
  process.env.IMAGE_PROVIDER = process.env.VOICE_PROVIDER = '无效云服务';
  t.after(() => {
    for (const [i, key] of ['IMAGE_PROVIDER', 'VOICE_PROVIDER'].entries()) {
      if (oldProviders[i] === undefined) delete process.env[key];
      else process.env[key] = oldProviders[i];
    }
  });
  const fetch = t.mock.method(globalThis, 'fetch', () => { throw Error('不应发起请求'); });
  const planned = planAssets(p, true);
  assert.equal(quote(planned.files), 0);
  assert.ok(planned.files.every((file) => file.provider === 'local'));
  const opening = `第一题答案是${p.questions[0].answer}。`;
  const withOpening = planAssets(p, true, {
    ...planned.script,
    lines: [{ kind: 'opening', text: opening }, ...planned.script.lines],
  });
  assert.equal(withOpening.script.lines[0]?.text, opening);
  assert.equal(fetch.mock.callCount(), 0);

  const { dir, cleanup } = scratch();
  t.after(cleanup);
  const fakeAssets = {
    ...planned,
    files: planned.files.map((file, i) => ({ ...file, path: join(dir, String(i)) })),
  };
  assert.equal(cachedAssetKey(p, fakeAssets), null);
  for (const file of fakeAssets.files) writeFileSync(file.path, file.key);
  const current = cachedAssetKey(p, fakeAssets)!;
  assert.match(current, /^[0-9a-f]{64}$/);
  assert.equal(cachedAssetKey(p, { ...fakeAssets, script: { ...planned.script, created: 'new timestamp' } }), current);
  assert.notEqual(cachedAssetKey({ ...p, raw: { ...p.raw, title: '更新标题' } }, fakeAssets), current);
  assert.notEqual(cachedAssetKey({ ...p, themeId: 'dark-scroll' }, fakeAssets), current);
  writeFileSync(fakeAssets.files[1].path, '变更录音');
  assert.notEqual(cachedAssetKey(p, fakeAssets), current);
  assert.notEqual(signatureFor(current, '4k'), signatureFor(current, '1080p'));
  assert.notEqual(
    exportSignature(current, '1080p', [['Quiz.tsx', 'old']]),
    exportSignature(current, '1080p', [['Quiz.tsx', 'new']]),
  );
});

test('费用按尚未落盘的唯一素材计算，重跑不重复报价', (t) => {
  const { dir, cleanup } = scratch();
  t.after(cleanup);
  const [file] = planAssets(load('merge-001'), true).files;
  const image = { ...file, path: join(dir, 'cached.image'), price: 0.2 };
  const voice = { ...image, key: 'voice', path: join(dir, 'cached.audio'), price: 0.1 };
  assert.ok(Math.abs(quote([image, image, voice]) - 0.3) < 1e-9);
  writeFileSync(image.path, '已落盘');
  assert.equal(quote([image, image, voice]), 0.1);
  writeFileSync(voice.path, '已落盘');
  assert.equal(quote([image, voice]), 0);
});

test('计费暂挂标记只阻止未完成落盘的请求，已落盘材料可继续复用', () => {
  const image = `${'a'.repeat(64)}.image`;
  const voice = `${'b'.repeat(64)}.audio`;
  const entries = [`${image}.pending`, `${voice}.pending`, '图片候选.pending'];
  assert.equal(pendingCharge(entries, (name) => name === image), `${voice}.pending`);
  assert.equal(pendingCharge(entries, (name) => name === image || name === voice), undefined);
});

test('同签名也必须有结构化质检记录和全部交付文件的校验和', (t) => {
  const { dir, cleanup } = scratch();
  t.after(cleanup);
  const files = Object.fromEntries(
    ['video.mp4', 'cover.jpg', 'caption.txt', 'script.json', 'episode.json'].map((name) => {
      writeFileSync(join(dir, name), name);
      return [name, hash(name)];
    }),
  );
  const manifest = {
    verification: verificationVersion, signature: 'sig', files, videoSha256: files['video.mp4'],
    quality: { frames: 300, checkedFrames: 300, decode: true, nonSilent: true, video: 'h264', audio: 'aac' },
  };
  save(join(dir, 'manifest.json'), manifest);
  assert.equal(verifiedVersion(dir, 'sig')?.status, 'reused');
  assert.equal(verifiedVersion(dir, 'another-signature'), null);
  save(join(dir, 'manifest.json'), { ...manifest, quality: { ...manifest.quality, checkedFrames: 299 } });
  assert.equal(verifiedVersion(dir, 'sig'), null);
  save(join(dir, 'manifest.json'), manifest);
  writeFileSync(join(dir, 'cover.jpg'), '被修改的封面');
  assert.equal(verifiedVersion(dir, 'sig'), null);
  writeFileSync(join(dir, 'cover.jpg'), 'cover.jpg');
  rmSync(join(dir, 'caption.txt'));
  assert.equal(verifiedVersion(dir, 'sig'), null);
});

test('重跑只把本次输入签名一致的成功期作为候选，输入变化和未完成期继续排队', () => {
  const ids = ['merge-001', 'merge-002'];
  const config: BatchConfig = { theme: null, offline: true, quality: '1080p', final: false };
  const dir = 'outputs/pilot/merge-001/v003';
  const history: BatchHistory = {
    ids, config, entries: [
      { id: ids[0], status: 'success', signature: 'old', dir },
      { id: ids[1], status: 'pending', signature: 'old', dir: 'outputs/pilot/merge-002/v003' },
    ],
  };
  assert.ok(sameBatchRun(history, ids, config));
  assert.ok(!sameBatchRun(history, ids.slice().reverse(), config));
  assert.ok(!sameBatchRun(history, ids, { ...config, quality: '4k' }));
  assert.equal(retryDirectory(history, 'pilot', ids[0], 'old'), dir);
  assert.equal(retryDirectory(history, 'pilot', ids[0], 'new-material-or-code'), null);
  assert.equal(retryDirectory(history, 'pilot', ids[1], 'old'), null);
  history.entries[0] = { ...history.entries[0], status: 'skipped' };
  assert.equal(retryDirectory(history, 'pilot', ids[0], 'old'), dir);
  assert.equal(retryDirectory(history, 'another-batch', ids[0], 'old'), null);
});

test('批次以标准化答案去重，拒绝的期不会占位', () => {
  const used = new Set<string>();
  assert.equal(claimAnswers(used, ['樂', '明']), null);
  assert.equal(claimAnswers(used, ['品', '樂']), '樂');
  assert.equal(claimAnswers(used, ['品']), null);
  assert.equal(claimAnswers(used, ['林', '林']), '林');
  assert.equal(claimAnswers(used, ['林']), null);
});

test('封面和倒数位于首题揭晓前，质检区分部件移动和整字过渡', () => {
  const [question] = load('merge-001').questions;
  const { scenes, frames } = timeline([question], [fps]);
  const [s] = scenes;
  const cover = coverFrame(scenes);
  assert.ok(cover >= s.countdown && cover < s.reveal && cover < s.answerShown);
  assert.equal(s.reveal - s.countdown, countdownFrames);
  assert.throws(() => coverFrame([{ ...s, countdown: s.reveal }]), /封面/);
  const pixels = width * height;
  const data = Buffer.alloc(pixels * frames, 100);
  for (let frame = s.countdown; frame < s.reveal; frame++) {
    const timer = frame * pixels + 160 * width;
    data.fill(20 + 40 * Math.floor((frame - s.countdown) / fps), timer, timer + 12);
  }
  for (let frame = s.reveal; frame < s.answerShown; frame++) {
    const glyph = frame * pixels + 100 * width + (frame - s.reveal);
    data.fill(200, glyph, glyph + 1);
    data.fill(200, glyph + width, glyph + width + 1);
    data.fill(200, glyph + width * 2, glyph + width * 2 + 1);
  }
  assert.doesNotThrow(() => checkImages(data, frames, scenes));
  const finishedEarly = Buffer.from(data);
  for (let frame = s.reveal + mergeFrames; frame < s.answerShown; frame++)
    finishedEarly.copy(finishedEarly, frame * pixels, s.answerShown * pixels, (s.answerShown + 1) * pixels);
  assert.doesNotThrow(() => checkImages(finishedEarly, frames, scenes));
  const unchangedTransition = Buffer.from(data);
  for (let frame = s.reveal + revealMixStartFrames; frame <= s.reveal + mergeFrames; frame++)
    data.copy(unchangedTransition, frame * pixels, (s.reveal + revealMixStartFrames) * pixels, (s.reveal + revealMixStartFrames + 1) * pixels);
  assert.throws(() => checkImages(unchangedTransition, frames, scenes), /整字过渡动画运动不足/);
  for (let frame = s.reveal + 1; frame <= s.reveal + revealMixStartFrames; frame++)
    data.copy(data, frame * pixels, s.reveal * pixels, (s.reveal + 1) * pixels);
  assert.throws(() => checkImages(data, frames, scenes), /部件合拢动画运动不足/);
});

test('长口播完整保留，答案语音晚于合字和提示音', (t) => {
  const { dir, cleanup } = scratch();
  t.after(cleanup);
  const p = load('merge-001');
  const questions = p.questions.slice(0, 1);
  const file = join(dir, 'mixed.wav');
  const clip = new Int16Array(rate * 14).fill(2400);
  const movie = mix(questions, [clip], p.theme, file, defaultLines(questions));
  const [scene] = movie.scenes;
  const [cue] = movie.cues;
  const wave = readFileSync(file);
  const sample = (n: number) => wave.readInt16LE(44 + n * 2);
  const from = cue.start * rate / fps;
  assert.ok(cue.start >= scene.answerShown);
  assert.ok(scene.end > cue.end);
  assert.equal(sample(from - 1), 0);
  assert.equal(sample(from), 2400);
  assert.equal(sample(from + clip.length - 1), 2400);
  assert.equal(wave.readUInt32LE(40), movie.frames * rate / fps * 2);
});
