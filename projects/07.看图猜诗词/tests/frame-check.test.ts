import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkImages, checkTiming, height, width } from '../src/pipeline/frame-check';

const pixels = width * height;
const brand = { logoX: 32, logoY: 48, logoWidth: 132, opacity: 100 };

function fill(data: Buffer, frame: number, value: number) {
  data.fill(value, frame * pixels, (frame + 1) * pixels);
}

function paintLogo(data: Buffer, frame: number, value: number) {
  const x1 = Math.ceil((32 * width) / 1080);
  const y1 = Math.ceil((48 * height) / 1920);
  const x2 = Math.floor(((32 + 132) * width) / 1080);
  const y2 = Math.floor(((48 + 132 * 1.2) * height) / 1920);
  for (let y = y1; y < y2; y++)
    for (let x = x1; x < x2; x++) data[frame * pixels + y * width + x] = value;
}

test('按显示顺序校验时间戳，接受 B 帧重排，拒绝局部重复和跳帧', () => {
  checkTiming([0, 9000, 3000, 6000], '1/90000', 4);
  assert.throws(() => checkTiming([0, 3000, 3000, 9000], '1/90000', 4), /帧号 2/);
});

test('头像平铺、黑帧和画面残缺都会被标成坏帧', () => {
  const data = Buffer.alloc(pixels * 5, 180);
  for (let n = 0; n < 5; n++) paintLogo(data, n, 220);
  checkImages(data, 5, brand);
  paintLogo(data, 2, 40);
  data.fill(40, 2 * pixels, 3 * pixels);
  paintLogo(data, 2, 40);
  assert.throws(() => checkImages(data, 5, brand), /帧号 2/);
  fill(data, 2, 180);
  paintLogo(data, 2, 220);
  fill(data, 2, 8);
  assert.throws(() => checkImages(data, 5, brand), /黑帧/);
  fill(data, 2, 180);
  paintLogo(data, 2, 220);
  data.fill(8, 2 * pixels + Math.floor(pixels * 0.4), 3 * pixels);
  assert.throws(() => checkImages(data, 5, brand), /画面残缺/);
});

test('同一期的多处花屏一次定位，不把正常恢复帧误判为坏帧', () => {
  const data = Buffer.alloc(pixels * 9, 190);
  for (let n = 0; n < 9; n++) paintLogo(data, n, 210);
  for (const n of [0, 4, 8]) {
    fill(data, n, 30);
    paintLogo(data, n, 20);
  }
  assert.throws(() => checkImages(data, 9, brand), /帧号 0、4、8$/);
});
