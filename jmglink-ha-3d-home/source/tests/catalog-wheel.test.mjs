import assert from 'node:assert/strict';
import test from 'node:test';
import {createWheelGesture} from '../apps/web/src/app/resource-center/catalog-wheel.js';

test('滚动抵达边缘需另一次滚动才翻页，连续惯性只翻一页', () => {
  const wheel = createWheelGesture();
  assert.equal(wheel(0, 1, false, true), 'scroll');
  assert.equal(wheel(20, 1, true, true), 'scroll');
  assert.equal(wheel(300, 1, true, true), 'turn');
  assert.equal(wheel(320, 1, false, true), 'absorb');
  assert.equal(wheel(385, 1, false, true), 'absorb');
  assert.equal(wheel(700, 1, false, true), 'scroll');
});

test('短页可双向翻页，首页和末页不能越界', () => {
  const wheel = createWheelGesture();
  assert.equal(wheel(0, -1, true, false), 'scroll');
  assert.equal(wheel(220, 1, true, true), 'turn');
  assert.equal(wheel(500, 1, true, false), 'scroll');
  assert.equal(wheel(720, -1, true, true), 'turn');
});
