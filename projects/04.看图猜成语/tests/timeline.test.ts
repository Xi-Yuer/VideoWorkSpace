import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { buildLines, fps, silentMovie, timeline, type Line, type Movie } from '../src/timeline';
import { mix, pcm, rate } from '../src/pipeline/sound';

const episode: Movie['episode'] = {
  id: 'idiom-001',
  title: '看图猜成语',
  audience: '亲子共玩',
  theme: 'ink-paper',
  review: 'draft',
  caption: '五幅图里各藏一个成语。',
  items: ['守株待兔', '画蛇添足', '掩耳盗铃', '井底之蛙', '刻舟求剑'].map((idiom, i) => ({
    id: `q${i + 1}`,
    idiom,
    pinyin: ['shǒu', 'zhū', 'dài', 'tù'],
    hint: '留意画中的动作。',
    shortMeaning: '比喻不主动努力，只想侥幸获得成功。',
    narration: idiom,
    difficulty: '简单',
    meaning: '',
    example: '',
    source: '',
    sourceNote: '',
    clue: '',
    subjects: '',
    actions: '',
    setting: '',
    layers: '',
    imagePrompt: '',
    requiredElements: [],
    excludedElements: [],
    confusable: [],
  })),
  opening: '看图猜一猜。',
  closing: '你猜对了几个？',
  countdownSeconds: 3,
  readMeaning: true,
  useHints: true,
};
const theme = JSON.parse(readFileSync(new URL('../themes/ink-paper/theme.json', import.meta.url), 'utf8')) as Movie['theme'];

test('台词按题序排列，关闭提示或释义朗读时不产生对应口播', () => {
  const lines = buildLines(episode);
  assert.deepEqual(lines.slice(0, 4), [
    { kind: 'opening', text: episode.opening },
    { kind: 'hint', question: 1, text: episode.items[0].hint },
    { kind: 'idiom', question: 1, text: episode.items[0].narration },
    { kind: 'meaning', question: 1, text: episode.items[0].shortMeaning },
  ]);
  assert.deepEqual(lines.at(-1), { kind: 'closing', text: episode.closing });
  assert.deepEqual(
    buildLines({ ...episode, useHints: false, readMeaning: false }).map(({ kind }) => kind),
    ['opening', 'idiom', 'idiom', 'idiom', 'idiom', 'idiom', 'closing'],
  );
});

test('图完整后才倒数，揭晓 24 帧、实际逐字起帧和 12 帧转场一致', () => {
  const lines = buildLines(episode);
  const times = timeline(episode, lines.map(() => 30));
  assert.deepEqual(timeline(episode, lines.map(() => 30), lines), times);
  for (const [i, s] of times.scenes.entries()) {
    const hint = times.cues.find((c) => c.kind === 'hint' && c.question === i + 1)!;
    const idiom = times.cues.find((c) => c.kind === 'idiom' && c.question === i + 1)!;
    const meaning = times.cues.find((c) => c.kind === 'meaning' && c.question === i + 1)!;
    assert.equal(s.imageReady - s.start, 18);
    assert.equal(s.countdown, hint.end);
    assert.ok(hint.start >= s.imageReady + 1);
    assert.equal(s.reveal - s.countdown, 3 * fps);
    assert.equal(s.revealDone - s.reveal, 24);
    assert.deepEqual([...s.letters].sort((a, b) => a - b), [0, 4, 8, 12].map((n) => s.reveal + n));
    assert.equal(s.answerVoice, idiom.start);
    assert.ok(idiom.start >= s.revealDone);
    assert.equal(s.meaning, meaning.start);
    assert.ok(meaning.start >= idiom.end);
    assert.equal(s.end - s.transition, 12);
    if (i > 0) assert.equal(s.start, times.scenes[i - 1].end);
  }
  assert.ok(times.frames >= 45 * fps);
  assert.ok(times.frames < 65 * fps);
});

test('补充画面释义和典源不会改变台词或延长音画时间轴', () => {
  const updated = structuredClone(episode);
  updated.items[0].meaning = '一段丰富的书面释义，用于揭晓画面阅读。'.repeat(12);
  updated.items[0].source = '《韩非子·五蠹》';
  updated.items[0].example = '不能总指望守株待兔。';
  updated.items[0].synonyms = ['坐享其成'];
  updated.items[0].antonyms = ['自力更生'];
  const clipFrames = buildLines(episode).map(() => 30);
  assert.deepEqual(buildLines(updated), buildLines(episode));
  assert.deepEqual(timeline(updated, clipFrames), timeline(episode, clipFrames));
});

test('自定义倒数不变，长录音推动解释、转场和尾帧且不截断', () => {
  const shorter = { ...episode, countdownSeconds: 1.5, useHints: false };
  const lines = buildLines(shorter);
  const lengths = [504, 490, 512, ...lines.slice(3, -1).map(() => 1), 550];
  const { scenes, cues, frames } = timeline(shorter, lengths, lines);
  assert.equal(scenes[0].countdown, scenes[0].imageReady + 1);
  assert.equal(scenes[0].reveal - scenes[0].countdown, 45);
  assert.ok(cues[0].end < scenes[0].start);
  assert.ok(cues[2].start >= cues[1].end);
  assert.ok(cues[2].end < scenes[0].transition);
  assert.ok(cues.at(-1)!.end < frames);
  assert.deepEqual(cues.map((cue) => cue.end - cue.start), lengths);
});

test('拒绝少录音、非法录音帧数和错位台词', () => {
  const lines = buildLines(episode);
  const lengths = lines.map(() => 1);
  assert.throws(() => timeline(episode, lengths.slice(1)), /录音/);
  assert.throws(() => timeline(episode, [0.5, ...lengths.slice(1)]), /录音/);
  const misplaced: Line[] = lines.map((line, i) => i === 1 ? { ...line, question: 2 } : line);
  assert.throws(() => timeline(episode, lengths, misplaced), /台词/);
  const leaked = lines.map((line) => line.kind === 'hint' ? { ...line, text: episode.items[0].idiom } : line);
  assert.throws(() => timeline(episode, lengths, leaked), /台词/);
});

test('无声预览仍完整排入解释，动画选择不随录音长短改变', () => {
  const withoutVoice = { ...episode, useHints: false, readMeaning: false };
  const images = episode.items.map((item) => `${item.id}.jpg`);
  const movie = silentMovie(withoutVoice, theme, '', images);
  const real = timeline(withoutVoice, buildLines(withoutVoice).map(() => 100));
  assert.equal(movie.audio, '');
  assert.deepEqual(movie.images, images);
  assert.equal(movie.episode, withoutVoice);
  for (const [i, s] of movie.scenes.entries()) {
    const t = real.scenes[i];
    assert.equal(s.entryVariant, t.entryVariant);
    assert.equal(s.revealVariant, t.revealVariant);
    assert.deepEqual(s.letters.map((f) => f - s.reveal), t.letters.map((f) => f - t.reveal));
    assert.ok(s.meaning >= s.answerVoice && s.meaning < s.transition);
  }
});

test('混音 WAV 保留整段口播，按倒数窗口写 tick，提示音不碰口播', () => {
  const dir = mkdtempSync(join(tmpdir(), 'idiom-mix-'));
  try {
    const file = join(dir, 'mix.wav');
    const sampleFrame = rate / fps;
    const lines = buildLines(episode);
    const clips = lines.map((_, i) => new Int16Array(i === 2 ? rate * 17 + 13 : rate / 4 + 17).fill(2100 + i));
    const times = mix(episode, clips, theme, file, lines);
    const wav = readFileSync(file);
    const chunks: Record<string, Buffer> = {};
    for (let offset = 12; offset + 8 <= wav.length;) {
      const size = wav.readUInt32LE(offset + 4);
      chunks[wav.toString('ascii', offset, offset + 4)] = wav.subarray(offset + 8, offset + 8 + size);
      offset += 8 + size + size % 2;
    }
    const samples = chunks.data;
    assert.equal(wav.readUInt32LE(4), wav.length - 8);
    assert.equal(samples.length, times.frames * sampleFrame * 2);
    const at = (sample: number) => samples.readInt16LE(2 * sample);
    for (const [i, cue] of times.cues.entries()) {
      const start = cue.start * sampleFrame;
      assert.equal(at(start), clips[i][0]);
      assert.equal(at(start + clips[i].length - 1), clips[i][0]);
      assert.equal(at(start + clips[i].length), 0);
    }
    for (const scene of times.scenes) {
      for (let f = scene.countdown; f < scene.reveal; f += fps) {
        assert.notEqual(at(f * sampleFrame + 25), 0);
        assert.equal(at((f + 6) * sampleFrame), 0);
      }
      assert.notEqual(at(scene.reveal * sampleFrame + 25), 0);
      assert.equal(at(scene.answerVoice * sampleFrame - 1), 0);
    }
    const decoded = pcm(waveClip(clips[2]));
    assert.equal(decoded.length, clips[2].length);
    assert.equal(decoded.at(-1), 24500);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('非整秒倒数的 tick 跟随圆环数字变化', () => {
  const dir = mkdtempSync(join(tmpdir(), 'idiom-ticks-'));
  try {
    const changed = { ...episode, countdownSeconds: 2.5, useHints: false };
    const lines = buildLines(changed);
    const file = join(dir, 'mix.wav');
    const times = mix(changed, lines.map(() => new Int16Array(rate / 4).fill(2000)), theme, file, lines);
    const wav = readFileSync(file);
    const start = times.scenes[0].countdown;
    const at = (offset: number) => wav.readInt16LE(44 + ((start + offset) * rate / fps + 25) * 2);
    for (const offset of [0, 15, 45]) assert.notEqual(at(offset), 0);
    for (const offset of [10, 30, 60]) assert.equal(at(offset), 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

function waveClip(samples: Int16Array) {
  const wav = Buffer.alloc(44 + samples.byteLength);
  wav.write('RIFF', 0);
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24);
  wav.writeUInt32LE(rate * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(samples.byteLength, 40);
  for (const [i, sample] of samples.entries()) wav.writeInt16LE(sample, 44 + i * 2);
  return wav;
}
