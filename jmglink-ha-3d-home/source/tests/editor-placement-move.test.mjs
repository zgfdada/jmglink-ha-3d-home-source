import { test } from "node:test";
import assert from "node:assert/strict";
import { moveEditorPlacement } from "../apps/web/src/domain/editor-placement-move.js";
import { normalizeFloorplanProject, validateFloorplanProject } from "../packages/schema/src/index.js";
import { getObjectVerticalElevation, objectVerticalHeight } from "../apps/web/src/domain/vertical-reference.js";
import { resolveCurtainTrack } from "../packages/schema/src/curtain-track.js";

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

for (const [name, delta, fixed] of [["X", [0.62, 0], 1], ["Z", [0, -0.33], 0]]) {
  test(`沿 ${name} 轴拖动并保存后，家具、设备和灯带在另一轴上精确不动`, () => {
    const origin = [1.41237891, 1.62354321];
    const points = [[1.49587123, 1.77543821], [1.67823981, 1.79125434]];
    let fixture = {
      ...floor, id: "floor-editor-test", walls: [],
      furniture: [{ ...floor.furniture[0], position: origin }],
      devices: [{ ...floor.devices[0], position: [origin[0], 2.2, origin[1]],
        lightStrip: { shape: "line", points } }],
    };
    for (const type of ["furniture", "device"]) {
      fixture = moveEditorPlacement(fixture, type, "shared", delta, 0.05);
    }
    const saved = validateFloorplanProject({ id: "axis-test", floors: [fixture] });
    assert.equal(saved.valid, true);
    const persisted = normalizeFloorplanProject(JSON.parse(JSON.stringify(saved.project))).floors[0];
    assert.equal(persisted.furniture[0].position[fixed], origin[fixed]);
    assert.equal(persisted.devices[0].position[fixed * 2], origin[fixed]);
    persisted.devices[0].lightStrip.points.forEach((point, index) => {
      assert.equal(point[fixed], points[index][fixed]);
      assert.notEqual(point[1 - fixed], points[index][1 - fixed]);
    });
  });
}

test("沿 Y 轴可抬高旧家具并保留支承关系，保存后柜顶设备一起升高", () => {
  const cabinet = { ...floor.furniture[0], id: "cabinet", kind: "cabinet", height: 0.8 };
  const device = { ...floor.devices[0], verticalReference: {
    targetType: "furniture", targetId: "cabinet", surface: "top", offset: 0.02,
  } };
  const fixture = { ...floor, height: 2.8, furniture: [cabinet], devices: [device] };
  const raised = moveEditorPlacement(fixture, "furniture", "cabinet", [0,0], 0.05, 0.37);
  assert.deepEqual(raised.furniture[0].position, cabinet.position);
  assert.equal(raised.furniture[0].elevation, 0.65);
  assert.equal(raised.devices, fixture.devices);
  assert.ok(Math.abs(getObjectVerticalElevation(raised, "device", device.id) - 1.47) < 1e-9);
  const lowered = moveEditorPlacement(raised, "device", device.id, [0,0], 0, -0.2);
  assert.deepEqual(lowered.devices[0].verticalReference, { ...device.verticalReference, offset: -0.18 });
  assert.equal(lowered.devices[0].roomId, device.roomId);
  assert.equal(lowered.devices[0].lightStrip, device.lightStrip);
  const saved = validateFloorplanProject({ id: "y-axis", floors: [lowered] });
  assert.equal(saved.valid, true);
  const restored = normalizeFloorplanProject(JSON.parse(JSON.stringify(saved.project))).floors[0];
  assert.ok(Math.abs(getObjectVerticalElevation(restored, "device", device.id) - 1.27) < 1e-9);
});

test("吸顶摄像头下移产生负偏移，上推到顶后不再生成撤销记录", () => {
  const camera = { ...floor.devices[0], kind: "camera", modelId: "camera.wall",
    verticalReference: {targetType: "ceiling", surface: "bottom", offset: 0} };
  const fixture = { ...floor, height: 2.8, devices: [camera] };
  assert.equal(moveEditorPlacement(fixture, "device", camera.id, [0,0], 0, 1), fixture);
  const moved = moveEditorPlacement(fixture, "device", camera.id, [0,0], 0, -0.3);
  assert.equal(moved.devices[0].verticalReference.offset, -0.3);
  assert.ok(Math.abs(getObjectVerticalElevation(moved, "device", camera.id)
    - (2.8 - objectVerticalHeight(camera) - 0.3)) < 1e-9);
  const bottom = moveEditorPlacement(moved, "device", camera.id, [0,0], 0, -99);
  assert.ok(getObjectVerticalElevation(bottom, "device", camera.id) < 1e-8);
  assert.equal(moveEditorPlacement(bottom, "device", camera.id, [0,0], 0, -0.1), bottom);
});

test("上下移动窗帘轨道时保留形状和布高，自定义窗帘模型按普通设备移动", () => {
  const item = { ...floor.devices[0], kind: "cover", modelId: undefined, scale: [1,1,1],
    verticalReference: undefined, curtainTrack: { points: [[-1,0], [0,0], [0,1]],
      fabric: "blackout", height: 1.6, drop: 0.2 } };
  const fixture = { ...floor, height: 3, devices: [item] };
  const moved = moveEditorPlacement(fixture, "device", item.id, [0,0], 0, -0.4, {}, "cover.curtain");
  assert.ok(Math.abs(moved.devices[0].curtainTrack.drop - 0.6) < 1e-8);
  const bottom = moveEditorPlacement(moved, "device", item.id, [0,0], 0, -5, {}, "cover.curtain");
  const track = resolveCurtainTrack(bottom.devices[0],3);
  assert.deepEqual(track.points, item.curtainTrack.points);
  assert.equal(track.height, 1.6);
  assert.ok(Math.abs(track.drop - 1.4) < 1e-8);
  const live = { [item.entityId]: { deviceModel: {source: {type: "upload"}, dimensions: {height: 0.5}} } };
  const custom = moveEditorPlacement(fixture, "device", item.id, [0,0], 0, 0.25, live, "cover.curtain");
  assert.equal(custom.devices[0].curtainTrack, item.curtainTrack);
  assert.deepEqual(custom.devices[0].position, [1.5, 2.45, 1]);
});
