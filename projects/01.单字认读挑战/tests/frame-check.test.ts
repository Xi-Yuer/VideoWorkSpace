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

test('补词要有运动，提示和词典卡允许停留，进卡允许切换', () => {
  const data = Buffer.alloc(pixels * 8);
  const scene = { reveal: 1, hint: 3, hold: 5, end: 8 };
  const change = (frame: number, value: number) =>
    data.fill(value, frame * pixels + 12000, frame * pixels + 13000);
  change(1, 100);
  for (let n = 5; n < 8; n++) change(n, 200);
  const check = () => checkImages(data, 8, [scene]);
  check();
  change(6, 0);
  assert.throws(check, /静止画面突变，帧号 6/);
  change(1, 0);
  assert.throws(check, /补词动画停帧，帧号 1/);
});

test('同一期的多处花屏一次定位，不把正常恢复帧误判为坏帧', () => {
  const data = Buffer.alloc(pixels * 19, 220);
  for (const n of [0, 5, 9, 18]) data.fill(0, n * pixels, (n + 1) * pixels);
  assert.throws(() => checkImages(data, 19, []), /帧号 0、5、9、18$/);
});
