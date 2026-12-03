import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import * as THREE from "three";
import * as layout from "../apps/web/src/domain/cabinet-layout.js";
import { cabinetCaseProfiles, cabinetOutwardSign } from "../apps/web/src/domain/cabinet-body-geometry.js";
import { getCabinetFinishStyle } from "../packages/schema/src/cabinet-finishes.js";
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

test("cabinet styles supply decor colours, distinct grain and relief, and let each part override its own tint", () => {
  const oak = cabinetSurfaceProps({style: "nordic"});
  const walnut = cabinetSurfaceProps({style: "walnut"});
  const fluted = cabinetSurfaceProps({style: "fluted"});
  const metal = cabinetSurfaceProps({style: "industrial"});
  assert.match(oak.color, /^#[\da-f]{6}$/i);
  assert.notEqual(walnut.color, oak.color);
  assert.notDeepEqual(walnut.map.image.data, oak.map.image.data);
  assert.ok(fluted.bumpMap?.isDataTexture && fluted.bumpScale > 0);
  assert.ok(metal.metalness > 0.5 && metal.map?.isDataTexture);
  assert.equal(cabinetSurfaceProps({style: "fluted", color: "#abcdef"}).map, fluted.map);
  assert.equal(cabinetSurfaceProps({style: "fluted", color: "#abcdef"}).color, "#abcdef");
});

test("cabinet solids, doors, drawer fronts and hardware receive the correct independent finish", async () => {
  const src = await readFile(new URL("../apps/web/src/app/scene.js", import.meta.url), "utf8");
  const block = src.slice(src.indexOf('e.kind === "cabinet" &&', src.indexOf("function FurnitureBody")), src.indexOf('(e.kind === "sideboard"', src.indexOf("function FurnitureBody"))).trim().replace(/,$/, "");
  const jsx = (type, props, key) => ({type, props, key});
  const bindings = { ...layout, Xa: THREE, H: "box", CabinetBodyGeometry: "shellGeometry", CabinetDoorProfile: "profile",
    cabinetCaseProfiles, cabinetOutwardSign, getCabinetFinishStyle,
    t: { jsx, jsxs: jsx, Fragment: "fragment" }, explicitColor: null,
    u: "#aaaaaa", h: "#777777", m: "#555555", a: false, i: false, r: false,
    qe: color => color, cabinetSurfaceProps, bodyMap: undefined, doorMap: undefined };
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
  const framed = {kind: "cabinet", width: 1.4, depth: 0.6, height: 1.8, cabinetStyle: "segmented", cabinetDoorCount: 2,
    cabinetFinishes: {body: {style: "shaker", color: "#443322"}, doors: {style: "heritage", color: "#aabbcc"}}};
  const profiles = flatten(render(framed, ...Object.values(bindings))).filter(node => node.type === "profile");
  assert.equal(profiles.filter(node => node.props.motif === "moulded" && node.props.materialProps.color === "#aabbcc").length, 4);
  assert.ok(profiles.some(node => node.props.motif === "shaker" && node.props.materialProps.color === "#443322"));

  const bodyMap = new THREE.Texture(), doorMap = new THREE.Texture();
  const loaded = {...bindings, bodyMap, doorMap};
  const cabinetFinishes = {
    body: {textureId: "tex-" + "1".repeat(64), material: "wood"},
    doors: {textureId: "tex-" + "2".repeat(64), material: "metal", color: "#c1a185"},
  };
  for (const cabinetStyle of ["tall", "shelf", "bedside"]) {
    const parts = flatten(render({...framed, cabinetStyle, cabinetFinishes}, ...Object.values(loaded)));
    assert.ok(parts.some(node => node.type === "meshPhysicalMaterial" && node.props.map === bodyMap && node.props.color === "#ffffff"));
    const faces = parts.filter(node => node.type === "box" && node.props.cabinetSurface);
    assert.ok(faces.length > 0);
    for (const face of faces) {
      const props = cabinetSurfaceProps(face.props.cabinetSurface, face.props.cabinetMap);
      assert.equal(props.map, cabinetStyle === "shelf" ? bodyMap : doorMap);
      assert.equal(props.color, cabinetStyle === "shelf" ? "#ffffff" : "#c1a185");
    }
  }
});

test("case trim follows the outside of either winding and skips the door fronts", () => {
  const outline = [[-1, -0.3],[1,-0.3],[1,0.3],[-1,0.3]];
  for (const points of [outline, [...outline].reverse()]) {
    const segments = points.map((start, i) => ({id: String(i), start, end: points[(i + 1) % 4], isDoorFront: i === 0}));
    const profiles = cabinetCaseProfiles(segments, 1.4, 0.8);
    assert.equal(profiles.length, 3);
    for (const p of profiles) {
      assert.ok(Math.abs(p.position[1] - 1.8) < 1e-9);
      const normal = new THREE.Vector3(0, 0, -1).applyEuler(new THREE.Euler(...p.rotation));
      assert.ok(normal.x * p.position[0] + normal.z * p.position[2] > 0);
    }
  }
});
