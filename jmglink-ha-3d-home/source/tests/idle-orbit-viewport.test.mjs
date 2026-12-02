import assert from 'node:assert/strict';
import test from 'node:test';
import {idleOrbitInsets} from '../apps/web/src/domain/idle-orbit-viewport.js';

function rect(left, top, width, height) {
  return {left, top, width, height, right:left+width, bottom:top+height};
}
const frame = rect(160, 80, 1200, 720);

test('侧栏展开、收起或隐藏时按画布原点计算可见宽度', () => {
  assert.deepEqual(idleOrbitInsets(frame,[rect(260,100,380,660)]),{left:480,right:0,top:0,bottom:0});
  assert.deepEqual(idleOrbitInsets(frame,[rect(260,100,62,660)]),{left:162,right:0,top:0,bottom:0});
  assert.deepEqual(idleOrbitInsets(frame,[rect(0,0,0,0)]),{left:0,right:0,top:0,bottom:0});
});

test('右侧停靠将面板外的楼层导航条也纳入遮挡', () => {
  assert.deepEqual(idleOrbitInsets(frame,[rect(1000,100,320,620),rect(930,120,54,580)]),{left:0,right:430,top:0,bottom:0});
});

test('窄屏以实际遮挡决定上下取景，裁剪越过画布的面板', () => {
  const phone=rect(25,40,360,740);
  assert.equal(idleOrbitInsets(phone,[rect(10,20,390,240)]).top,220);
  assert.equal(idleOrbitInsets(phone,[rect(10,580,390,220)]).bottom,200);
  assert.deepEqual(idleOrbitInsets(phone,[rect(500,80,80,200)]),{left:0,right:0,top:0,bottom:0});
});
