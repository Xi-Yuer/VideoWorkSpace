import test from 'node:test';
import assert from 'node:assert/strict';
import { blank, check, fresh, hintPositions, lines, norm, prompt, script } from '../src/model';
import { coverFrame, silent, timeline } from '../src/timeline';
function sample() {
  const e = fresh('poetry-001');
  e.items = [
    {
      ...blank(0),
      first: '孤舟蓑笠翁',
      second: '独钓寒江雪',
      title: '江雪',
      author: '柳宗元',
      dynasty: '唐',
      hints: [0, 9],
      scene: '蓑衣老翁独自垂钓',
    },
  ];
  return e;
}
test('封面、倒数和开场不泄题，完整朗读晚于揭晓', () => {
  const e = sample();
  check(e);
  const m = silent(e),
    s = m.scenes[0];
  assert.ok(coverFrame(m) < s.reveal);
  assert.equal(s.reveal - s.countdown, 120);
  assert.ok(m.cues[1].start > s.answer);
  assert.equal(script(e)[1], '孤舟蓑笠翁，独钓寒江雪');
  e.opening = '孤舟蓑笠翁？';
  assert.throws(() => check(e), /泄题/);
});
test('七言、长录音、相同字的不同位置', () => {
  const e = sample(),
    q = e.items[0];
  q.first = '年年岁岁花相似';
  q.second = '岁岁年年人不同';
  q.hints = [0, 10];
  assert.deepEqual(hintPositions(q, 0), [0, 10]);
  const t = timeline(e, [150, 1580, 190]);
  assert.ok(t.outro > t.cues[1].end);
  assert.ok(t.frames > t.cues[2].end);
  q.title = '长'.repeat(25);
  assert.throws(() => check(e), /版式/);
});
test('拒绝空署名、重复字位、半联重复和未核素材', () => {
  const e = sample(),
    q = e.items[0];
  assert.throws(() => check(e, true), /版本出处/);
  q.author = '';
  assert.throws(() => check(e), /署名/);
  q.author = '柳宗元';
  q.hints = [0, 0];
  assert.throws(() => check(e), /提示字/);
  q.hints = [2];
  e.items.push({ ...q, second: '千山鸟飞绝' });
  assert.throws(() => check(e), /重复/);
  assert.equal(norm(' 孤舟，蓑笠翁。'), lines(q)[0]);
  assert.ok(prompt(e, q).includes(q.scene));
});
