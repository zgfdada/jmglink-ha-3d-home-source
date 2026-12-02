import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import * as THREE from "three";
import { floorPatternTile } from "../apps/web/src/domain/room-flooring-texture.js";

// Record drawing commands instead of depending on a browser or a native canvas
// binding. This also distinguishes truly different artwork from extra labels.
function recordingCanvas() {
  const hash = createHash("sha256");
  const record = (...args) => hash.update(JSON.stringify(args));
  const gradient = { addColorStop: (...args) => record("stop", ...args) };
  const ctx = new Proxy({}, {
    set(target, key, value) { record(key, value); target[key] = value; return true; },
    get(target, key) {
      if (key in target) return target[key];
      if (key === "createLinearGradient") return (...args) => { record(key, ...args); return gradient; };
      return (...args) => record(key, ...args);
    },
  });
  return { getContext: () => ctx, toDataURL: () => hash.copy().digest("hex") };
}

test("the same finish is reused across rooms and resizing changes only the physical repeat", t => {
  const original = globalThis.document;
  globalThis.document = { createElement: recordingCanvas };
  t.after(() => original === undefined ? delete globalThis.document : globalThis.document = original);
  const finish = { material: "wood", style: "natural", lengthCm: 120, widthCm: 20 };
  const tile = floorPatternTile(finish);
  const resized = floorPatternTile({ ...finish, lengthCm: 60 });
  assert.equal(tile.widthM, 2.4);
  assert.equal(tile.heightM, 0.8);
  assert.equal(resized.widthM, 1.2);
  assert.equal(tile.canvas, resized.canvas);
  assert.equal(tile.url, resized.url);
  const samples = new Set();
  for (const material of ["wood", "stone", "ceramic", "terrazzo"]) {
    for (const style of ["natural", "warm", "cool", "dark"]) samples.add(floorPatternTile({ material, style }).url);
  }
  assert.equal(samples.size, 16);
  assert.equal(floorPatternTile(undefined), null);
  assert.equal(floorPatternTile({ material: "unknown" }), null);
});

test("the editor and home scene use the shared repeat on an irregular room and keep legacy floor materials", async t => {
  const original = globalThis.document;
  globalThis.document = { createElement: recordingCanvas };
  t.after(() => original === undefined ? delete globalThis.document : globalThis.document = original);
  const source = await readFile(new URL("../apps/web/src/app/scene.js", import.meta.url), "utf8");
  const roomComponent = source.slice(source.indexOf("const floorFinishRoughness"), source.indexOf("const FurnitureColorOverride"));
  const jsx = (type, props) => ({ type, props });
  const bindings = {
    t: { jsx, jsxs: jsx }, L: { useMemo: fn => fn(), useContext: () => null },
    Xa: THREE, Le: THREE.Shape, Ps: () => [0, 0], floorPatternTile,
    ue: () => "glass", ge: () => ({}), HomeStyleOverrides: {}, Bt: () => "#bbbbbb",
    Te: () => "#aa9966", Qe: value => value, $: color => color, Y: {},
  };
  const render = new Function(...Object.keys(bindings), roomComponent + "\nreturn Rn;")(...Object.values(bindings));
  const polygon = [[-2, 1], [3, 1], [3, 2.4], [0.2, 2.4], [0.2, 4], [-2, 4]];
  const finish = { material: "stone", style: "cool", lengthCm: 90, widthCm: 60 };
  const roomMesh = (floorFinish, presentation) => render({ room: { polygon, floorFinish }, presentation }).props.children[0];
  const tile = floorPatternTile(finish);
  for (const presentation of [false, true]) {
    const material = roomMesh(finish, presentation).props.children[1];
    assert.equal(material.props.children.type, "canvasTexture");
    assert.equal(material.props.children.props.args[0], tile.canvas);
    assert.equal(roomMesh(undefined, presentation).props.children[1].props.children, null);
  }
  const [shapeNode, material] = roomMesh(finish, true).props.children;
  const props = material.props.children.props;
  const geo = new THREE.ShapeGeometry(...shapeNode.props.args);
  const map = new THREE.CanvasTexture(...props.args);
  map.wrapS = props.wrapS;
  map.wrapT = props.wrapT;
  map.repeat.set(...props.repeat);
  map.updateMatrix();
  const repeat = n => (n % 1 + 1) % 1;
  for (let i = 0; i < geo.attributes.position.count; i++) {
    const pos = geo.attributes.position;
    const uv = map.transformUv(new THREE.Vector2().fromBufferAttribute(geo.attributes.uv, i));
    assert.ok(Math.abs(repeat(uv.x) - repeat(pos.getX(i) / tile.widthM)) < 1e-6);
    assert.ok(Math.abs(repeat(uv.y) - repeat(-pos.getY(i) / tile.heightM)) < 1e-6);
  }
  geo.dispose();
  map.dispose();
});
