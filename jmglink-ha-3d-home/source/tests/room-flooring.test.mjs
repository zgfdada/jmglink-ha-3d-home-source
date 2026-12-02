import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { applyRoomFloorFinish, FLOOR_MATERIALS, FLOOR_PATTERNS, normalizeFloorFinish, switchFloorMaterial, updateFloorFinish } from "../packages/schema/src/room-flooring.js";
import { deriveRoomsFromWalls, normalizeFloorplanProject, sampleProject } from "../packages/schema/src/index.js";
import { ProjectStore } from "../apps/server/src/projects/ProjectStore.js";

const wood = { material: "wood", style: "cool", lengthCm: 135, widthCm: 18, rotationDeg: 30 };
const ceramic = { material: "ceramic", style: "warm", lengthCm: 75.5, widthCm: 75.5, rotationDeg: 60 };

function active(finish) {
    const { materialSettings, ...current } = finish;
    return current;
}

test("room flooring uses independent material, style and physical dimensions", () => {
    assert.deepEqual(active(normalizeFloorFinish(wood)), { ...wood, pattern: "staggered" });
    assert.deepEqual(active(normalizeFloorFinish(ceramic)), { ...ceramic, pattern: "straight" });
    assert.deepEqual(active(normalizeFloorFinish({ material: "wood", style: "unknown", widthCm: Infinity, pattern: "invalid" })),
        { material: "wood", style: "natural", lengthCm: 120, widthCm: 20, pattern: "staggered", rotationDeg: 0 });
    assert.deepEqual(active(normalizeFloorFinish({ material: "stone", style: "dark", lengthCm: 0, widthCm: 12000 })),
        { material: "stone", style: "dark", lengthCm: 5, widthCm: 300, pattern: "straight", rotationDeg: 0 });
    assert.equal(normalizeFloorFinish(null), undefined);
    assert.equal(normalizeFloorFinish({ material: "unknown" }), undefined);
});

test("each material supplies its own styles, sizes and initial pattern", () => {
    assert.deepEqual(FLOOR_PATTERNS.map(p => p.id), ["straight", "staggered", "herringbone", "chevron"]);
    for (const material of FLOOR_MATERIALS) {
        const initial = switchFloorMaterial(undefined, material.id);
        assert.ok(material.styles.some(style => style.id === initial.style));
        if (material.continuous) {
            assert.deepEqual(Object.keys(active(initial)).sort(), ["material", "style"]);
        } else {
            assert.ok(material.sizes.some(([length, width]) => length === initial.lengthCm && width === initial.widthCm));
        }
    }
    const labels = FLOOR_MATERIALS.flatMap(material => material.styles.map(style => style.label));
    assert.equal(new Set(labels).size, labels.length);
});

test("seamless flooring drops tile-only dimensions, preserves the previous tiled finish and supports whole-house use", () => {
    const planks = updateFloorFinish(wood, {pattern: "chevron"});
    const poured = updateFloorFinish(switchFloorMaterial(planks, "selfLeveling"), {
        style: "rust", lengthCm: 80, widthCm: 80, pattern: "herringbone", rotationDeg: 27,
    });
    assert.deepEqual(active(poured), {material: "selfLeveling", style: "rust"});
    assert.deepEqual(poured.materialSettings.selfLeveling, {style: "rust"});
    const restored = switchFloorMaterial(poured, "wood");
    assert.deepEqual(active(restored), active(planks));
    assert.deepEqual(active(switchFloorMaterial(restored, "selfLeveling")), active(poured));
    const installed = applyRoomFloorFinish(ceramic, poured);
    assert.deepEqual(active(installed), active(poured));
    assert.deepEqual(active(switchFloorMaterial(installed, "ceramic")), active(normalizeFloorFinish(ceramic)));
    assert.equal(applyRoomFloorFinish(installed, poured), installed);
    const example = structuredClone(sampleProject);
    example.floors[0].rooms[0].floorFinish = poured;
    assert.deepEqual(normalizeFloorplanProject(JSON.parse(JSON.stringify(example))).floors[0].rooms[0].floorFinish, poured);
});

test("every material has a referenced collection and its individual catalogue styles survive a round trip", () => {
    assert.deepEqual(FLOOR_MATERIALS.map(m => m.id), ["wood", "ceramic", "stone", "terrazzo", "selfLeveling"]);
    for (const material of FLOOR_MATERIALS) {
        assert.ok(material.collection.brand);
        assert.match(material.collection.url, /^https:\/\//);
        assert.ok(material.styles.filter(style => style.ref).length >= 6);
        assert.equal(new Set(material.styles.map(style => style.id)).size, material.styles.length);
        for (const style of material.styles) {
            assert.equal(normalizeFloorFinish({material: material.id, style: style.id}).style, style.id);
            if (style.ref) assert.match(style.color, /^#[\da-f]{6}$/i);
        }
    }
});

test("material switching remembers custom sizes, style and layout independently", () => {
    const first = updateFloorFinish(wood, { pattern: "chevron" });
    const tile = switchFloorMaterial(first, "ceramic");
    assert.deepEqual(active(tile), { material: "ceramic", style: "natural", lengthCm: 60, widthCm: 60, pattern: "straight", rotationDeg: 0 });
    const second = updateFloorFinish(tile, { ...ceramic, pattern: "herringbone" });
    const saved = normalizeFloorFinish(JSON.parse(JSON.stringify(second)));
    const restored = switchFloorMaterial(saved, "wood");
    assert.deepEqual(active(restored), { ...wood, pattern: "chevron" });
    assert.deepEqual(active(switchFloorMaterial(restored, "ceramic")), { ...ceramic, pattern: "herringbone" });
    assert.equal(first.materialSettings.ceramic, undefined);
});

test("whole-floor application uses only the source's active material and keeps target history", () => {
    const source = updateFloorFinish(switchFloorMaterial(wood, "ceramic"), { ...ceramic, pattern: "herringbone" });
    const target = normalizeFloorFinish({ ...wood, style: "dark", widthCm: 15 });
    const result = applyRoomFloorFinish(target, source);
    assert.deepEqual(active(result), active(source));
    assert.deepEqual(active(switchFloorMaterial(result, "wood")), active(target));
    assert.equal(applyRoomFloorFinish(result, source), result);
    assert.equal(applyRoomFloorFinish(wood, normalizeFloorFinish(wood)), wood);
    assert.equal(applyRoomFloorFinish(target, { material: "invalid" }), target);
    assert.deepEqual(Object.keys(applyRoomFloorFinish(undefined, source).materialSettings), ["ceramic"]);
});

test("tiled directions use integer clockwise degrees, with legacy layouts at zero", () => {
    for (const { id, continuous } of FLOOR_MATERIALS) {
        if (continuous) continue;
        for (const [value, expected] of [[undefined, 0], [Infinity, 0], [-360, 0], [720.2, 0], [-90, 270], [371.8, 12]]) {
            const finish = normalizeFloorFinish({ material: id, rotationDeg: value });
            assert.equal(finish.rotationDeg, expected);
            assert.equal(finish.materialSettings[id].rotationDeg, expected);
        }
        const legacy = { material: id };
        assert.equal(applyRoomFloorFinish(legacy, { ...legacy, rotationDeg: 360 }), legacy);
        const turned = applyRoomFloorFinish(legacy, { ...legacy, rotationDeg: 90 });
        assert.notEqual(turned, legacy);
        assert.equal(turned.rotationDeg, 90);
        assert.equal(applyRoomFloorFinish(turned, { ...legacy, rotationDeg: -270 }), turned);
        assert.equal(updateFloorFinish(turned, { rotationDeg: -1 }).rotationDeg, 359);
    }
    const poured = normalizeFloorFinish({ material: "selfLeveling", rotationDeg: 90, materialSettings: { selfLeveling: { rotationDeg: 90 } } });
    assert.ok(!Object.hasOwn(poured, "rotationDeg"));
    assert.ok(!Object.hasOwn(poured.materialSettings.selfLeveling, "rotationDeg"));
});

function verifyRooms(rooms) {
    const living = rooms.find(room => room.id === "living").floorFinish;
    assert.deepEqual(active(living), { ...wood, pattern: "chevron" });
    assert.deepEqual(active(switchFloorMaterial(living, "ceramic")), { ...ceramic, pattern: "herringbone" });
    assert.deepEqual(active(rooms.find(room => room.id === "bedroom").floorFinish), { ...ceramic, pattern: "straight" });
    const kitchen = rooms.find(room => room.id === "kitchen");
    assert.equal(Object.hasOwn(kitchen, "floorFinish"), false);
    assert.equal(kitchen.floorMaterialId, "oak-floor");
}

function furnishFloors(project) {
    const rooms = project.floors[0].rooms;
    const tile = updateFloorFinish(ceramic, { pattern: "herringbone" });
    rooms.find(room => room.id === "living").floorFinish = updateFloorFinish(switchFloorMaterial(tile, "wood"), { ...wood, pattern: "chevron" });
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
