import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkTiming, checkImages, width, height } from '../src/pipeline/frame-check';

const pixels = width * height;

test('按显示顺序校验时间戳，接受 B 帧重排，拒绝均值为 30 fps 的局部重复和跳帧', () => {
  checkTiming([0, 9000, 3000, 6000], '1/90000', 4);
  assert.throws(() => checkTiming([0, 3000, 3000, 9000], '1/90000', 4), /帧号 2/);
});

test('头尾和中间的单帧花屏都会被检测到，允许压缩噪声', () => {
  const data = Buffer.alloc(pixels * 5, 200);
  for (const n of [0, 2, 4]) {
    data.fill(10, n * pixels, n * pixels + 1000);
    assert.throws(() => checkImages(data, 5, []), new RegExp('帧号 ' + n));
    data.fill(201, n * pixels, n * pixels + 1000);
  }
  checkImages(data, 5, []);
  assert.throws(() => checkImages(data, 6, []), /解码帧数/);
});

test('飞字停帧与倒数静止区突变', () => {
  const data = Buffer.alloc(pixels * 22);
  const check = () => checkImages(data, 22, [{ start: 0, countdown: 18, reveal:22, end: 22 }]);
  function change(n: number, v: number) {
    data.fill(v, n * pixels + 12000, n * pixels + 13000);
  }
  for (let i = 6; i <= 15; i++) change(i, i % 2 ? 0 : 100);
  check();
  change(20, 100);
  assert.throws(check, /静止画面突变，帧号 20/);
  change(20, 0);
  change(6, 0);
  assert.throws(check, /飞字动画停帧，帧号 6/);
});

test('同一期的多处花屏一次定位，不把正常恢复帧误判为坏帧', () => {
  const data = Buffer.alloc(pixels * 19, 220);
  for (const n of [0, 5, 9, 18]) data.fill(0, n * pixels, (n + 1) * pixels);
  assert.throws(() => checkImages(data, 19, []), /帧号 0、5、9、18$/);
});
