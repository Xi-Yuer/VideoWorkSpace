import assert from 'node:assert/strict';
import test from 'node:test';
import {
  answerLeadFrames,
  chimeFrames,
  chimeSec,
  closingFrames,
  countdownExitProgress,
  countdownValue,
  defaultLines,
  fps,
  mergeFrames,
  openingFrames,
  partPose,
  revealFrames,
  revealMixStartFrames,
  revealProgress,
  spokenAnswer,
  timeline,
  type Line,
  type Question,
} from '../src/timeline';

const first: Question = {
  answer: '明', parts: ['日', '月'], layout: 'lr', pinyin: 'míng',
  meaning: '明亮，光线充足。', source: '测试用例', words: ['明亮', '明天'],
};
const second: Question = {
  answer: '品', parts: ['口', '口', '口'], layout: 'top-two', pinyin: 'pǐn',
  meaning: '物品，具有一定用途的东西。', source: '测试用例',
};

test('默认口播只按题序读完整字与释义', () => {
  const lines = defaultLines([first, second]);
  assert.equal(spokenAnswer(first), '明。明亮，光线充足。');
  assert.deepEqual(lines, [
    { kind: 'answer', question: 1, text: spokenAnswer(first) },
    { kind: 'answer', question: 2, text: spokenAnswer(second) },
  ]);
  const movie = timeline([first, second], [23, 24]);
  assert.equal(movie.scenes[0].start, openingFrames);
  assert.deepEqual(movie.scenes[0].words, ['明亮', '明天']);
  assert.equal(movie.scenes[1].words, undefined);
  assert.equal(movie.frames, movie.scenes[1].end + closingFrames);
  assert.deepEqual(movie.cues.map(({ kind }) => kind), ['answer', 'answer']);
});

test('倒数整三秒，尾帧之后倒数才退场，合字减速归位并衔接标准字', () => {
  const { scenes: [scene], cues: [answer] } = timeline([first], [11], 2);
  assert.equal(scene.reveal - scene.countdown, 3 * fps);
  assert.equal(countdownValue(scene, scene.countdown - 1), null);
  for (let frame = scene.countdown; frame < scene.reveal; frame++) {
    assert.equal(countdownValue(scene, frame), 3 - Math.floor((frame - scene.countdown) / fps));
  }
  assert.equal(countdownValue(scene, scene.reveal), null);
  assert.deepEqual(revealProgress(scene, scene.reveal - 1), { move: 0, mix: 0, complete: false });
  assert.deepEqual(revealProgress(scene, scene.reveal), { move: 0, mix: 0, complete: false });
  assert.equal(countdownExitProgress(scene, scene.reveal - 1), 0);
  assert.equal(countdownExitProgress(scene, scene.reveal), 0);
  assert.ok(countdownExitProgress(scene, scene.reveal + 2) > 0);
  assert.equal(countdownExitProgress(scene, scene.reveal + revealMixStartFrames), 1);
  const travel = [1, 5, 10, 15].map((n) => revealProgress(scene, scene.reveal + n));
  assert.ok(travel[0].move > 0 && travel[0].move < travel[1].move && travel[1].move < travel[2].move);
  assert.ok(travel[2].move < travel[3].move && travel[3].move - travel[2].move < travel[2].move - travel[1].move);
  assert.ok(travel.every(({ mix, complete }) => mix === 0 && !complete));
  assert.equal(revealProgress(scene, scene.reveal + revealMixStartFrames).mix, 0);
  const landing = revealProgress(scene, scene.reveal + mergeFrames - 1);
  assert.ok(landing.move < 1 && landing.mix > 0 && !landing.complete);
  assert.equal(revealProgress(scene, scene.reveal + mergeFrames).move, 1);
  const blending = revealProgress(scene, scene.reveal + mergeFrames + 5);
  assert.equal(blending.move, 1);
  assert.ok(blending.mix > 0 && blending.mix < 1 && !blending.complete);
  assert.equal(revealProgress(scene, scene.answerShown - 1).complete, false);
  assert.equal(scene.answerShown, scene.reveal + revealFrames);
  assert.deepEqual(revealProgress(scene, scene.answerShown), { move: 1, mix: 1, complete: true });
  assert.equal(chimeSec, .42);
  assert.equal(chimeFrames, Math.ceil(chimeSec * fps));
  assert.equal(scene.answerVoice, scene.reveal + answerLeadFrames);
  assert.ok(scene.answerVoice >= scene.reveal + chimeFrames);
  assert.ok(scene.answerVoice > scene.answerShown);
  assert.equal(answer.start, scene.answerVoice);
});

test('六种结构从横排按阅读顺序归位，移动中字的可读区域保持分离', () => {
  const homes: Record<Question['layout'], [number, number][]> = {
    lr: [[-1, 0], [1, 0]],
    tb: [[0, -1], [0, 1]],
    lr3: [[-1, 0], [0, 0], [1, 0]],
    tb3: [[0, -1], [0, 0], [0, 1]],
    'top-two': [[-1, -1], [1, -1], [0, 1]],
    'bottom-two': [[0, -1], [-1, 1], [1, 1]],
  };
  const size = 338;
  for (const layout of Object.keys(homes) as Question['layout'][]) {
    const positions = (move: number) => homes[layout].map((_, i) => partPose(layout, i, move, { size, gap: 54 }));
    const start = positions(0);
    const end = positions(1);
    assert.ok(start.every((pose, i) => pose.y === 0 && (i === 0 || pose.x > start[i - 1].x)));
    assert.deepEqual(end.map(({ x, y }) => [Math.sign(x), Math.sign(y)]), homes[layout]);
    for (let step = 0; step <= 20; step++) {
      const poses = positions(step / 20);
      for (const [i, pose] of poses.entries()) {
        assert.ok(pose.fontSize >= start[i].fontSize * .78, `${layout} 字形过小，第 ${step} 步`);
        for (const other of poses.slice(i + 1)) {
          const ink = (pose.fontSize + other.fontSize) * .41;
          assert.ok(Math.max(Math.abs(pose.x - other.x), Math.abs(pose.y - other.y)) >= ink,
            `${layout} 笔画区域重叠，第 ${step} 步`);
        }
      }
    }
  }
});

test('长录音结束后仍有停留，不会挤进下一题的倒数或尾页', () => {
  const frames = 16 * fps;
  const quick = timeline([first, second], [3, 5]);
  const long = timeline([first, second], [frames, frames]);
  const [a, b] = long.scenes;
  assert.equal(a.reveal, quick.scenes[0].reveal);
  assert.equal(b.start, a.end);
  assert.ok(long.frames > quick.frames);
  for (const [i, s] of long.scenes.entries()) {
    const cue = long.cues[i];
    assert.equal(cue.start, s.answerVoice);
    assert.equal(cue.end - cue.start, frames);
    assert.ok(s.end > cue.end);
    assert.equal(s.reveal - s.countdown, 3 * fps);
  }
  assert.equal(long.frames, b.end + closingFrames);
});

test('可选的首尾口播保留完整录音，并保持录音与 cue 对应顺序', () => {
  const lines: Line[] = [
    { kind: 'opening', text: '先看清每个部件。' },
    ...defaultLines([first]),
    { kind: 'closing', text: '你答对了几题？' },
  ];
  const { cues, scenes: [scene], frames } = timeline([first], [180, 90, 300], 1, lines);
  assert.deepEqual(cues.map(({ kind }) => kind), ['opening', 'answer', 'closing']);
  assert.ok(scene.start > cues[0].end);
  assert.ok(cues[2].start >= scene.end);
  assert.ok(frames > cues[2].end);
  assert.throws(() => timeline([first], [180, 90], 1, lines), /每句台词/);
  assert.throws(() => timeline([first], [0]), /每句台词/);
  assert.throws(() => timeline([first], [90], 1, [{ kind: 'answer', question: 2, text: spokenAnswer(first) }]), /按题序/);
  assert.throws(() => timeline([first], [90], 1, [{ kind: 'answer', question: 1, text: first.pinyin }]), /完整字与释义/);
});
