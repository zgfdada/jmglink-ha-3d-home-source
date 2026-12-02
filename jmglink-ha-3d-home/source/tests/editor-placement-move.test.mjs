import { test } from "node:test";
import assert from "node:assert/strict";
import { moveEditorPlacement } from "../apps/web/src/domain/editor-placement-move.js";

const left = { id: "left", polygon: [[0,0], [2,0], [2,2], [0,2]] };
const right = { id: "right", polygon: [[2,0], [4,0], [4,2], [2,2]] };
const floor = {
  rooms: [left, right],
  walls: [{ id: "wall" }],
  furniture: [{ id: "shared", position: [1.53, 1], rotation: 1, roomId: "left", elevation: 0.3 }],
  devices: [{
    id: "shared", position: [1.5, 2.2, 1], roomId: "left", entityId: "light.test",
    verticalReference: { targetType: "ceiling", surface: "bottom", offset: -0.1 },
    lightStrip: { shape: "line", points: [[1, 1], [2, 1]] },
    controlledLightFixtures: [{ id: "remote", position: [3, 2.4, 1] }],
  }],
};

test("家具拖动按相对位移吸附并重新归属房间，同名设备不变", () => {
  const moved = moveEditorPlacement(floor, "furniture", "shared", [0.61, -0.12], 0.05);
  assert.deepEqual(moved.furniture[0], { ...floor.furniture[0], position: [2.13, 0.9], roomId: "right" });
  assert.equal(moved.devices, floor.devices);
  assert.equal(moved.walls, floor.walls);
  assert.deepEqual(floor.furniture[0].position, [1.53, 1]);
});

test("设备保留高度、绑定和独立灯具，灯带路径随模型一起平移", () => {
  const moved = moveEditorPlacement(floor, "device", "shared", [1.65, 0.125], 0);
  const device = moved.devices[0];
  assert.deepEqual(device.position, [3.15, 2.2, 1.125]);
  assert.equal(device.roomId, "right");
  assert.deepEqual(device.lightStrip.points, [[2.65, 1.125], [3.65, 1.125]]);
  assert.deepEqual(floor.devices[0].lightStrip.points, [[1, 1], [2, 1]]);
  assert.equal(device.verticalReference, floor.devices[0].verticalReference);
  assert.equal(device.controlledLightFixtures, floor.devices[0].controlledLightFixtures);
  assert.equal(device.entityId, "light.test");
  assert.equal(moved.furniture, floor.furniture);
  assert.equal(moveEditorPlacement(moved, "device", "shared", [10, 0]).devices[0].roomId, undefined);
});

test("吸附后未移动、失效对象和无效位移不产生撤销或保存记录", () => {
  for (const [type, id, delta] of [
    ["furniture", "shared", [0.01, -0.02]], ["device", "absent", [1, 1]],
    ["wall", "wall", [1, 1]], ["device", "shared", [Infinity, 1]],
  ]) {
    assert.equal(moveEditorPlacement(floor, type, id, delta, 0.05), floor);
  }
});
