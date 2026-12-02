import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { ProjectStore } from "../apps/server/src/projects/ProjectStore.js";
import {
    CABINET_FINISH_MATERIALS, CABINET_FINISH_STYLES, getCabinetFinishStyle, normalizeCabinetFinishes,
} from "../packages/schema/src/cabinet-finishes.js";
import { normalizeFurniture } from "../packages/schema/src/index.js";

test("body and door overrides can be set or cleared independently", () => {
    assert.deepEqual(CABINET_FINISH_MATERIALS.map(({ id }) => id), ["matte", "wood", "lacquer", "metal"]);
    const initial = { body: { color: "#aBC", material: "wood" }, doors: { color: "#fF0000", material: "lacquer" } };
    const normalized = normalizeCabinetFinishes(initial);
    assert.deepEqual(normalized, {
        body: { color: "#aabbcc", material: "wood" }, doors: { color: "#ff0000", material: "lacquer" },
    });
    assert.deepEqual(normalizeCabinetFinishes({
        body: { ...normalized.body, color: null }, doors: { ...normalized.doors, material: "" },
    }), { body: { material: "wood" }, doors: { color: "#ff0000" } });
    assert.deepEqual(normalizeCabinetFinishes({ body: {}, doors: { color: "#ff000000", material: "metal" } }), { doors: { material: "metal" } });
    assert.equal(normalizeCabinetFinishes({ body: { color: "red" }, doors: { material: "other" } }), undefined);
    assert.equal(normalizeCabinetFinishes(null), undefined);
});

test("legacy cabinet conversion preserves its shape and fallback color", () => {
    const old = normalizeFurniture({ kind: "wardrobe", color: "#775544" }, "floor-1");
    assert.equal(old.kind, "cabinet");
    assert.equal(old.cabinetStyle, "tall");
    assert.equal(old.color, "#775544");
    assert.ok(!Object.hasOwn(old, "cabinetFinishes"));
    for (const kind of ["sofa", "vanity_mirror_cabinet", "custom_model"]) {
        assert.ok(!Object.hasOwn(normalizeFurniture({ kind, cabinetFinishes: { body: { color: "#aaa" } } }, "floor-1"), "cabinetFinishes"));
    }
});

test("body and door styles are independent of each other and of explicit colours", () => {
    assert.equal(new Set(CABINET_FINISH_STYLES.map(item => item.motif)).size, 8);
    for (const style of CABINET_FINISH_STYLES) {
        assert.equal(getCabinetFinishStyle({ style: style.id }), style);
        assert.ok(CABINET_FINISH_MATERIALS.some(material => material.id === style.material));
        assert.match(style.color, /^#[a-f0-9]{6}$/);
    }
    const configured = normalizeCabinetFinishes({
        body: { style: "nordic", material: "wood" }, doors: { style: "shaker", color: "#aBC" },
    });
    assert.deepEqual(configured, { body: { style: "nordic" }, doors: { style: "shaker", color: "#aabbcc" } });
    assert.deepEqual(normalizeCabinetFinishes({ ...configured, doors: { ...configured.doors, style: "", material: "" } }),
        { body: { style: "nordic" }, doors: { color: "#aabbcc" } });
    assert.deepEqual(normalizeCabinetFinishes({ ...configured, doors: { ...configured.doors, color: null } }),
        { body: { style: "nordic" }, doors: { style: "shaker" } });
    for (const input of [undefined, { material: "metal" }, { style: "not-a-style" }]) {
        assert.equal(getCabinetFinishStyle(input), undefined);
    }
    assert.deepEqual(normalizeCabinetFinishes({ body: { style: "unknown", material: "metal" } }),
        { body: { material: "metal" } });
});

test("custom cabinet finishes survive saving, reopening and resetting the project", async t => {
    const dir = await mkdtemp(path.join(tmpdir(), "ha3d-cabinet-finishes-"));
    t.after(() => rm(dir, { recursive: true, force: true }));
    const store = await ProjectStore.create(dir);
    const project = structuredClone(store.getProject());
    project.floors[0].furniture = [{
        id: "wardrobe", kind: "wardrobe", color: "#775544",
        cabinetFinishes: { body: { color: "#abc", material: "wood" }, doors: { material: "metal" } },
    }];
    await store.saveProject(project);
    const reopened = await ProjectStore.create(dir);
    const saved = structuredClone(reopened.getProject());
    const cabinet = saved.floors[0].furniture[0];
    assert.equal(cabinet.kind, "cabinet");
    assert.equal(cabinet.cabinetStyle, "tall");
    assert.deepEqual(cabinet.cabinetFinishes, { body: { color: "#aabbcc", material: "wood" }, doors: { material: "metal" } });
    cabinet.cabinetFinishes = { ...cabinet.cabinetFinishes, doors: { style: "fluted", color: "#321", material: "metal" } };
    await reopened.saveProject(saved);
    const restyled = (await ProjectStore.create(dir)).getProject().floors[0].furniture[0];
    assert.deepEqual(restyled.cabinetFinishes, { body: { color: "#aabbcc", material: "wood" }, doors: { style: "fluted", color: "#332211" } });
    cabinet.cabinetFinishes = { body: {}, doors: {} };
    await reopened.saveProject(saved);
    const cleared = (await ProjectStore.create(dir)).getProject().floors[0].furniture[0];
    assert.equal(cleared.color, "#775544");
    assert.ok(!Object.hasOwn(cleared, "cabinetFinishes"));
});
