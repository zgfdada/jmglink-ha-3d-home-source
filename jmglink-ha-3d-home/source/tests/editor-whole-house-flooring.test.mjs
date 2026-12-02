import test from "node:test";
import assert from "node:assert/strict";
import { applyWholeHouseFlooring } from "../apps/web/src/domain/whole-house-flooring.js";
import { switchFloorMaterial, updateFloorFinish } from "../packages/schema/src/room-flooring.js";

test("whole-house installation uses one project edit across floors and preserves each room's other materials", () => {
  const oak = updateFloorFinish(switchFloorMaterial(undefined, "wood"), {
    style: "dark", widthCm: 16, lengthCm: 88, pattern: "chevron", rotationDeg: 37,
  });
  const kitchenTile = updateFloorFinish(switchFloorMaterial(undefined, "ceramic"), { widthCm: 72, rotationDeg: 90 });
  const living = { id: "living", floorFinish: oak };
  const basement = { id: "basement", rooms: [] };
  const project = { floors: [
    { id: "ground", rooms: [living, { id: "kitchen", floorFinish: kitchenTile }] },
    { id: "upper", rooms: [{ id: "bedroom" }] }, basement,
  ] };
  const next = applyWholeHouseFlooring(project, oak);
  assert.equal(next.floors[0].rooms[0], living);
  assert.equal(next.floors[2], basement);
  for (const room of next.floors.flatMap(floor => floor.rooms)) {
    const { material, style, pattern, widthCm, lengthCm, rotationDeg } = room.floorFinish;
    assert.deepEqual([material, style, pattern, widthCm, lengthCm, rotationDeg], ["wood", "dark", "chevron", 16, 88, 37]);
  }
  assert.equal(switchFloorMaterial(next.floors[0].rooms[1].floorFinish, "ceramic").widthCm, 72);
  assert.equal(switchFloorMaterial(next.floors[0].rooms[1].floorFinish, "ceramic").rotationDeg, 90);
  assert.equal(project.floors[0].rooms[1].floorFinish, kitchenTile);
  assert.equal(project.floors[1].rooms[0].floorFinish, undefined);
  assert.equal(applyWholeHouseFlooring(next, oak), next);
});
