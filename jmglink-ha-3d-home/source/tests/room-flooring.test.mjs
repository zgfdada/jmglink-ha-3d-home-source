import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { normalizeFloorFinish } from "../packages/schema/src/room-flooring.js";
import { deriveRoomsFromWalls, normalizeFloorplanProject, sampleProject } from "../packages/schema/src/index.js";
import { ProjectStore } from "../apps/server/src/projects/ProjectStore.js";

const wood = { material: "wood", style: "cool", lengthCm: 135, widthCm: 18 };
const ceramic = { material: "ceramic", style: "warm", lengthCm: 75.5, widthCm: 75.5 };

test("room flooring uses independent material, style and physical dimensions", () => {
    assert.deepEqual(normalizeFloorFinish(wood), wood);
    assert.deepEqual(normalizeFloorFinish(ceramic), ceramic);
    assert.deepEqual(normalizeFloorFinish({ material: "wood", style: "unknown", widthCm: Infinity }),
        { material: "wood", style: "natural", lengthCm: 120, widthCm: 20 });
    assert.deepEqual(normalizeFloorFinish({ material: "stone", style: "dark", lengthCm: 0, widthCm: 12000 }),
        { material: "stone", style: "dark", lengthCm: 5, widthCm: 300 });
    assert.equal(normalizeFloorFinish(null), undefined);
    assert.equal(normalizeFloorFinish({ material: "unknown" }), undefined);
});

function verifyRooms(rooms) {
    assert.deepEqual(rooms.find(room => room.id === "living").floorFinish, wood);
    assert.deepEqual(rooms.find(room => room.id === "bedroom").floorFinish, ceramic);
    const kitchen = rooms.find(room => room.id === "kitchen");
    assert.equal(Object.hasOwn(kitchen, "floorFinish"), false);
    assert.equal(kitchen.floorMaterialId, "oak-floor");
}

function furnishFloors(project) {
    const rooms = project.floors[0].rooms;
    rooms.find(room => room.id === "living").floorFinish = { ...wood };
    rooms.find(room => room.id === "bedroom").floorFinish = { ...ceramic };
    return project;
}

test("wall edits preserve the matched room finish and retain the default for legacy rooms", () => {
    const project = furnishFloors(normalizeFloorplanProject(sampleProject));
    const { walls, rooms } = project.floors[0];
    const moved = walls.map(wall => {
        const extend = ([x, y]) => [x === 8.8 ? 9.4 : x, y];
        return { ...wall, start: extend(wall.start), end: extend(wall.end) };
    });
    const rebuilt = deriveRoomsFromWalls(moved, rooms, "oak-floor");
    verifyRooms(rebuilt);
    assert.ok(rebuilt.find(room => room.id === "bedroom").polygon.some(([x]) => x === 9.4));
});

test("different room finishes survive project save, reload, copy and instance restore", async t => {
    const dir = await mkdtemp(path.join(tmpdir(), "ha3d-room-flooring-"));
    t.after(() => rm(dir, { recursive: true, force: true }));
    const initial = await ProjectStore.create(dir);
    const project = furnishFloors(structuredClone(initial.getProject()));
    await initial.saveProject(project);
    const reopened = await ProjectStore.create(dir);
    verifyRooms(reopened.getProject().floors[0].rooms);
    const copy = await reopened.createProject({ sourceProjectId: project.id });
    verifyRooms(copy.floors[0].rooms);
    const imported = JSON.parse(JSON.stringify(copy));
    await reopened.replaceAll([imported], imported.id);
    verifyRooms((await ProjectStore.create(dir)).getProject().floors[0].rooms);
});
