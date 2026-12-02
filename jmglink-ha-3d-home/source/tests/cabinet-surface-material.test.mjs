import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import * as THREE from "three";
import * as layout from "../apps/web/src/domain/cabinet-layout.js";
import { cabinetSurfaceProps } from "../apps/web/src/domain/cabinet-surface-material.js";

test("wood shows grain independent of paint, and matte, lacquer and metal use different optical properties", () => {
  const first = cabinetSurfaceProps({material: "wood", color: "#ffdd99"});
  const second = cabinetSurfaceProps({material: "wood", color: "#885533"});
  assert.equal(first.map, second.map);
  assert.ok(new Set(first.map.image.data.filter((_, index) => index % 4 === 0)).size > 12);
  assert.equal(second.color, "#885533");
  assert.ok(cabinetSurfaceProps({material: "matte"}).roughness > cabinetSurfaceProps({material: "lacquer"}).roughness);
  assert.ok(cabinetSurfaceProps({material: "metal"}).metalness > 0.5);
  assert.deepEqual(cabinetSurfaceProps({color: "#224466"}), {color: "#224466"});
  assert.deepEqual(cabinetSurfaceProps(), {});
});

test("cabinet solids, doors, drawer fronts and hardware receive the correct independent finish", async () => {
  const src = await readFile(new URL("../apps/web/src/app/scene.js", import.meta.url), "utf8");
  const block = src.slice(src.indexOf('e.kind === "cabinet" &&', src.indexOf("function FurnitureBody")), src.indexOf('(e.kind === "sideboard"', src.indexOf("function FurnitureBody"))).trim().replace(/,$/, "");
  const jsx = (type, props, key) => ({type, props, key});
  const bindings = { ...layout, Xa: THREE, H: "box", CabinetBodyGeometry: "shellGeometry",
    t: { jsx, jsxs: jsx, Fragment: "fragment" }, explicitColor: null,
    u: "#aaaaaa", h: "#777777", m: "#555555", a: false, i: false, r: false,
    qe: color => color, cabinetSurfaceProps };
  const render = new Function("e", ...Object.keys(bindings), "return " + block);
  const body = {material: "wood", color: "#654321"};
  const doors = {material: "lacquer", color: "#123456"};
  function flatten(node) {
    if (Array.isArray(node)) return node.flatMap(flatten);
    return node?.props ? [node, ...flatten(node.props.children)] : [];
  }
  for (const style of ["base", "tall", "segmented", "shoe", "tv", "bedside", "shelf"]) {
    const item = {kind: "cabinet", width: 1.6, depth: 0.6, height: 1.8, cabinetStyle: style, cabinetDoorCount: 3, cabinetFinishes: {body, doors}};
    const nodes = flatten(render(item, ...Object.values(bindings)));
    const surfaces = nodes.filter(node => node.type === "meshPhysicalMaterial");
    assert.ok(surfaces.length >= 2, style);
    assert.ok(surfaces.every(node => node.props.color === body.color && node.props.map?.isDataTexture), style);
    const parts = nodes.filter(node => node.type === "box");
    assert.ok(parts.length, style);
    for (const node of parts) {
      const expected = /-handle-|-line-/.test(node.key) ? undefined : style === "shelf" ? body : doors;
      assert.equal(node.props.cabinetSurface, expected, node.key);
    }
  }
});
