import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import * as THREE from "three";
import { floorPatternLayout, floorPatternTile } from "../apps/web/src/domain/room-flooring-texture.js";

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
      if (key === "drawImage") return (brush, ...args) => record(key, brush.toDataURL(), ...args);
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

function coveringBoards(layout, px, py) {
  const hits = [];
  for (const [index, { x, y, ux, uy, vx, vy }] of layout.boards.entries()) {
    const determinant = ux * vy - uy * vx;
    const repeatRange = (p, start, along, across, period) => [
      Math.ceil((p - start - Math.max(0, along) - Math.max(0, across)) / period),
      Math.floor((p - start - Math.min(0, along) - Math.min(0, across)) / period),
    ];
    const [left, right] = repeatRange(px, x, ux, vx, layout.widthCm);
    const [top, bottom] = repeatRange(py, y, uy, vy, layout.heightCm);
    for (let row = top; row <= bottom; row++) {
      for (let col = left; col <= right; col++) {
        const dx = px - x - col * layout.widthCm, dy = py - y - row * layout.heightCm;
        const u = (dx * vy - dy * vx) / determinant, v = (ux * dy - uy * dx) / determinant;
        if (u >= 0 && u < 1 && v >= 0 && v < 1) hits.push(index);
      }
    }
  }
  return hits;
}

test("each bond tiles the plane exactly once with full-size pieces, including square and extreme formats", () => {
  for (const [lengthCm, widthCm] of [[120, 20], [60, 60], [300, 5], [5, 300]]) {
    for (const pattern of ["straight", "staggered", "herringbone", "chevron"]) {
      const layout = floorPatternLayout({ material: "wood", pattern, lengthCm, widthCm });
      const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, pattern + ": " + a + " vs " + b);
      for (const board of layout.boards) {
        const { ux, uy, vx, vy } = board;
        close(Math.hypot(ux, uy), lengthCm);
        close(Math.abs(ux * vy - uy * vx) / lengthCm, widthCm);
        if (pattern === "chevron") {
          close(vx, 0);
          assert.notEqual(uy * vy, 0);
        } else close(ux * vx + uy * vy, 0);
      }
      close(layout.widthCm * layout.heightCm, layout.boards.length * lengthCm * widthCm);
      for (let i = 0; i < 9; i++) {
        for (let j = 0; j < 7; j++) {
          const x = (i + 0.3741) / 9 * layout.widthCm, y = (j + 0.2187) / 7 * layout.heightCm;
          const hits = coveringBoards(layout, x, y);
          assert.equal(hits.length, 1, pattern + " at " + [x, y]);
          assert.deepEqual(coveringBoards(layout, x + layout.widthCm, y - layout.heightCm), hits);
        }
      }
    }
  }
});

test("all four bonds produce distinct artwork and diagonal geometry follows the chosen aspect ratio", t => {
  const original = globalThis.document;
  globalThis.document = { createElement: recordingCanvas };
  t.after(() => original === undefined ? delete globalThis.document : globalThis.document = original);
  const finish = { material: "wood", style: "warm", lengthCm: 120, widthCm: 20 };
  const patterns = ["straight", "staggered", "herringbone", "chevron"];
  assert.equal(new Set(patterns.map(pattern => floorPatternTile({ ...finish, pattern }).url)).size, 4);
  for (const pattern of ["herringbone", "chevron"]) {
    const tile = floorPatternTile({ ...finish, pattern });
    const scaled = floorPatternTile({ ...finish, pattern, lengthCm: 60, widthCm: 10 });
    const wider = floorPatternTile({ ...finish, pattern, widthCm: 40 });
    assert.equal(tile.canvas, scaled.canvas);
    assert.equal(tile.widthM, 2 * scaled.widthM);
    assert.equal(tile.heightM, 2 * scaled.heightM);
    assert.notEqual(tile.canvas, wider.canvas);
  }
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
  const roomMesh = (floorFinish, presentation, points = polygon) => render({ room: { polygon: points, floorFinish }, presentation }).props.children[0];
  for (const presentation of [false, true]) {
    assert.equal(roomMesh(undefined, presentation).props.children[1].props.children, null);
  }
  const repeat = n => (n % 1 + 1) % 1;
  const neighbor = [[3, 1], [4.1, 1], [4.1, 2.4], [3, 2.4]];
  for (const pattern of ["straight", "staggered", "herringbone", "chevron"]) {
    const finish = { material: "stone", style: "cool", lengthCm: 90, widthCm: 60, pattern };
    const tile = floorPatternTile(finish);
    for (const presentation of [false, true]) {
      for (const room of [polygon, neighbor]) {
        const [shapeNode, material] = roomMesh(finish, presentation, room).props.children;
        assert.equal(material.props.children.type, "canvasTexture");
        const props = material.props.children.props;
        assert.equal(props.args[0], tile.canvas);
        const geo = new THREE.ShapeGeometry(...shapeNode.props.args);
        const map = new THREE.CanvasTexture(...props.args);
        map.wrapS = props.wrapS;
        map.wrapT = props.wrapT;
        map.repeat.set(...props.repeat);
        map.updateMatrix();
        for (let i = 0; i < geo.attributes.position.count; i++) {
          const pos = geo.attributes.position;
          const uv = map.transformUv(new THREE.Vector2().fromBufferAttribute(geo.attributes.uv, i));
          assert.ok(Math.abs(repeat(uv.x) - repeat(pos.getX(i) / tile.widthM)) < 1e-6);
          assert.ok(Math.abs(repeat(uv.y) - repeat(-pos.getY(i) / tile.heightM)) < 1e-6);
        }
        geo.dispose();
        map.dispose();
      }
    }
  }
});
