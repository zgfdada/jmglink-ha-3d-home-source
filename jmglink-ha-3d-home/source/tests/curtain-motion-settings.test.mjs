import test from "node:test";
import assert from "node:assert/strict";
import { normalizeFloorplanProject } from "../packages/schema/src/index.js";
import { resolveCurtainMotion } from "../packages/schema/src/curtain-track.js";

test("旧窗帘默认跟随反馈，项目往返保留每扇窗帘的独立时长和模式", () => {
  const createDevice = (name, modelId, curtainMotion) => ({
    id: name, entityId: "cover." + name, kind: "cover", modelId, curtainMotion,
    position: [3, 2, 1], scale: [2, 1, 2],
  });
  const project = normalizeFloorplanProject({ floors: [{ id: "f1", devices: [
    createDevice("old", "cover.curtain"),
    createDevice("sheer", "cover.sheer", { feedbackMode: "estimated", travelSeconds: 23.5 }),
    createDevice("blind", "cover.blind", { feedbackMode: "reported", travelSeconds: 42 }),
  ] }] });
  const [legacy, sheer, blind] = normalizeFloorplanProject(JSON.parse(JSON.stringify(project))).floors[0].devices;
  assert.equal(legacy.curtainMotion, undefined);
  assert.deepEqual(resolveCurtainMotion(legacy), { feedbackMode: "reported", travelSeconds: 20 });
  assert.deepEqual(sheer.curtainMotion, { feedbackMode: "estimated", travelSeconds: 23.5 });
  assert.deepEqual(blind.curtainMotion, { feedbackMode: "reported", travelSeconds: 42 });
  assert.deepEqual(sheer.scale, [2, 1, 2]);
  assert.equal(sheer.curtainTrack, undefined);
});

test("无效模式和行程配置回退，合法的小数秒数保留", () => {
  for (const invalid of [undefined, null, "", "abc", 0, -1, Infinity]) {
    assert.deepEqual(resolveCurtainMotion({ curtainMotion: { feedbackMode: "other", travelSeconds: invalid } }),
      { feedbackMode: "reported", travelSeconds: 20 });
  }
  assert.equal(resolveCurtainMotion({ curtainMotion: { travelSeconds: 2.5 } }).travelSeconds, 2.5);
});
