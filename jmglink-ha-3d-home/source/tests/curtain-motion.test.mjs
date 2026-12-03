import test from 'node:test';
import assert from 'node:assert/strict';
import { createCurtainMotion } from '../apps/web/src/domain/curtain-motion.js';

const estimated = () => createCurtainMotion({ feedbackMode: 'estimated', travelSeconds: 20 });

test('部分行程按全程比例匀速运行，旧位置和提前到达的目标回执都不会引发跳变', () => {
  const motion = estimated();
  motion.report({ state: 'open', position: 20 }, 0);
  motion.command(70, 100);
  motion.report({ state: 'opening', position: 20 }, 600);
  motion.report({ state: 'open', position: 70 }, 2100);
  assert.equal(motion.positionAt(5100), 45);
  assert.equal(motion.positionAt(10100), 70);
  assert.equal(motion.isMoving(10100), false);
  motion.report({ state: 'open', position: 70 }, 12300);
  assert.equal(motion.positionAt(12300), 70);
});

test('中途反向和停止均从当前画面位置开始，停止后只用新的位置校正', () => {
  const motion = estimated();
  motion.report({ state: 'closed', position: 0 }, 0);
  motion.command(100, 0);
  motion.report({ state: 'opening', position: 0 }, 1000);
  motion.command(10, 8000);
  assert.equal(motion.positionAt(8000), 40);
  motion.report({ state: 'closing', position: 0 }, 8500);
  motion.command('stop', 10000);
  assert.equal(motion.positionAt(10000), 30);
  motion.report({ state: 'open', position: 0 }, 10200);
  motion.report({ state: 'open' }, 11000);
  assert.equal(motion.positionAt(30000), 30);
  motion.report({ state: 'open', position: 29 }, 31000);
  assert.equal(motion.positionAt(31500), 29);
});

test('外部遥控开关的方向事件也能启动和反向，保留最近已知位置', () => {
  const motion = estimated();
  motion.report({ state: 'closed' }, 0);
  motion.report({ state: 'opening' }, 1000);
  assert.equal(motion.positionAt(9000), 40);
  motion.report({ state: 'closing' }, 9000);
  assert.equal(motion.positionAt(12000), 25);
  motion.report({ state: 'open', position: 26 }, 12000);
  assert.equal(motion.positionAt(12500), 26);
  assert.equal(motion.isMoving(12500), false);
});

test('估算结束后保持目标，随后收到的真实终点能校正', () => {
  const motion = estimated();
  motion.report({ state: 'open', position: 30 }, 0);
  motion.command(50, 0);
  motion.report({ state: 'opening', position: 30 }, 2100);
  motion.report({ state: 'open', position: 30 }, 4100);
  assert.equal(motion.positionAt(5000), 50);
  motion.report({ state: 'open', position: 47 }, 5100);
  assert.equal(motion.positionAt(5200) > 47, true);
  assert.equal(motion.positionAt(5350), 47);
});

test('反馈模式只按报告的开度平滑显示，不因发命令或 opening 且缺值而移到端点', () => {
  const motion = createCurtainMotion({ feedbackMode: 'reported', travelSeconds: 20 });
  motion.report({ state: 'open', position: 40, updatedAt: 100 }, 0);
  motion.command(70, 0);
  motion.report({ state: 'opening', updatedAt: 200 }, 2000);
  assert.equal(motion.positionAt(3000), 40);
  motion.report({ state: 'opening', position: 50, updatedAt: 300 }, 3000);
  assert.ok(motion.positionAt(3050) > 40 && motion.positionAt(3050) < 50);
  motion.report({ state: 'open', position: 20, updatedAt: 250 }, 3080);
  assert.equal(motion.positionAt(3400), 50);
});

test('未知起点不从零开始；断线冻结画面并接受重新连接的实际位置', () => {
  const motion = estimated();
  motion.report({ state: 'unknown', position: null }, 0);
  motion.command(70, 0);
  motion.report({ state: 'opening', position: ' ' }, 1000);
  assert.equal(motion.positionAt(4000), null);
  motion.report({ state: 'opening', position: 60 }, 4000);
  assert.equal(motion.positionAt(5000), 65);
  motion.report({ state: 'unavailable', position: 0 }, 5000);
  assert.equal(motion.positionAt(20000), 65);
  motion.report({ state: 'open', position: 58 }, 20000);
  assert.equal(motion.positionAt(20500), 58);
});

test('旧配置的二态开合设备仍能呈现两个端点，缺数值的 open 保留已知部分开度', () => {
  const binary = createCurtainMotion();
  binary.report({ state: 'closed' }, 0);
  binary.report({ state: 'opening' }, 2100);
  binary.report({ state: 'open' }, 6200);
  assert.equal(binary.positionAt(6600), 100);
  for (const motion of [createCurtainMotion(), estimated()]) {
    motion.report({ state: 'open', position: 30 }, 0);
    motion.report({ state: 'open' }, 1000);
    assert.equal(motion.positionAt(2000), 30);
  }
});

test('停机事件包含新读数时，实际停止点优先于估算点', () => {
  const motion = estimated();
  motion.report({ state: 'open', position: 10 }, 0);
  motion.report({ state: 'opening', position: 10 }, 100);
  motion.report({ state: 'stopped', position: 34 }, 4100);
  assert.equal(motion.positionAt(4500), 34);
  assert.equal(motion.isMoving(4500), false);
});

test('收到上一次本地动作的延迟方向回执不会重启已停止的窗帘', () => {
  const motion = estimated();
  motion.report({ state: 'closed', position: 0 }, 0);
  motion.command(100, 0);
  motion.command('stop', 2000);
  motion.report({ state: 'opening', position: 0 }, 2050);
  assert.equal(motion.positionAt(2500), 10);
  motion.report({ state: 'open', position: 10 }, 2500);
  motion.report({ state: 'opening', position: 10 }, 4000);
  assert.equal(motion.positionAt(6000), 20);
});

test('外部关闭动作提前转为 open、位置仍是旧读数时，冻结中途停止点', () => {
  const motion = estimated();
  motion.report({ state: 'open', position: 80 }, 0);
  motion.report({ state: 'closing', position: 80 }, 100);
  motion.report({ state: 'open', position: 80 }, 4100);
  assert.equal(motion.positionAt(5500), 60);
});
