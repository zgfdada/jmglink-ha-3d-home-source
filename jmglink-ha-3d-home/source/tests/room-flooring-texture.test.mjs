import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import * as THREE from "three";
import { FLOOR_MATERIALS } from "../packages/schema/src/room-flooring.js";
import { floorPatternLayout, floorPatternTile } from "../apps/web/src/domain/room-flooring-texture.js";
import {polishedFloorSurface} from '../apps/web/src/domain/polished-floor.js';

// Record drawing commands instead of depending on a browser or a native canvas
// binding. This also distinguishes truly different artwork from extra labels.
function recordingCanvas() {
  const hash = createHash("sha256");
  const geometry = createHash("sha256");
  const canvas = { toDataURL: () => hash.copy().digest("hex") };
  const record = (...args) => {
    const command = JSON.stringify(args);
    hash.update(command);
    if (!["fillStyle", "strokeStyle", "stop", "drawImage"].includes(args[0])) geometry.update(command);
  };
  canvas.geometry = () => geometry.copy().digest("hex");
  const gradient = { addColorStop: (...args) => record("stop", ...args) };
  const ctx = new Proxy({}, {
    set(target, key, value) { record(key, value); target[key] = value; return true; },
    get(target, key) {
      if (key in target) return target[key];
      if (key === "createLinearGradient") return (...args) => { record(key, ...args); return gradient; };
      if (key === "drawImage") return (brush, ...args) => {
        record(key, brush.toDataURL(), ...args);
        geometry.update(brush.geometry());
      };
      if (key === "createImageData") return (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) });
      if (key === "putImageData") return image => { canvas.pixels = image.data; hash.update(image.data); };
      return (...args) => record(key, ...args);
    },
  });
  canvas.getContext = () => ctx;
  return canvas;
}

test("changing direction reuses the same plank artwork and physical size", t => {
  const original = globalThis.document;
  globalThis.document = { createElement: recordingCanvas };
  t.after(() => original === undefined ? delete globalThis.document : globalThis.document = original);
  const finish = {material: "wood", style: "natural", lengthCm: 120, widthCm: 20, pattern: "herringbone"};
  const legacy = floorPatternTile(finish);
  assert.equal(legacy.rotationDeg, 0);
  finish.rotationDeg = -90;
  const rotated = floorPatternTile(finish);
  assert.equal(rotated.rotationDeg, 270);
  assert.equal(rotated.canvas, legacy.canvas);
  assert.deepEqual([rotated.widthM, rotated.heightM], [legacy.widthM, legacy.heightM]);
  assert.equal(floorPatternTile({material: "selfLeveling", rotationDeg: 45}).rotationDeg, 0);
});

test("imported artwork replaces each piece in all four bonds and covers continuous floors", t => {
  const original = globalThis.document;
  globalThis.document = {createElement: recordingCanvas};
  t.after(() => original === undefined ? delete globalThis.document : globalThis.document = original);
  const img = recordingCanvas(), secondImg = recordingCanvas();
  img.getContext("2d").fillRect(0, 0, 5, 2);
  secondImg.getContext("2d").fillRect(0, 0, 1, 6);
  const textureId = "tex-" + "a".repeat(64), secondId = "tex-" + "b".repeat(64);
  for (const [material, pattern] of [["wood","straight"], ["wood","staggered"], ["wood","herringbone"], ["wood","chevron"], ["selfLeveling"]]) {
    const finish = {material, pattern, lengthCm: 90, widthCm: 15, rotationDeg: 37, textureId};
    const fallback = floorPatternTile(finish);
    const installed = floorPatternTile(finish, img);
    const replacement = floorPatternTile({...finish, textureId: secondId}, secondImg);
    assert.notEqual(installed.url, fallback.url, pattern);
    assert.notEqual(installed.url, replacement.url, pattern);
    assert.equal(floorPatternTile(finish, img).canvas, installed.canvas);
    assert.deepEqual([installed.widthM, installed.heightM, installed.rotationDeg],
      [fallback.widthM, fallback.heightM, fallback.rotationDeg]);
  }
});

test("continuous mineral and resin finishes cover the entire surface without grout or a unit-size dependency", t => {
  const original = globalThis.document;
  globalThis.document = { createElement: recordingCanvas };
  t.after(() => original === undefined ? delete globalThis.document : globalThis.document = original);
  const material = FLOOR_MATERIALS.find(item => item.id === "selfLeveling");
  assert.ok(material, "self-leveling material registered");
  const textures = new Map();
  for (const style of material.styles) {
    const finish = { material: material.id, style: style.id };
    const layout = floorPatternLayout(finish);
    assert.deepEqual(layout.boards, []);
    const tile = floorPatternTile(finish);
    assert.ok(tile.widthM > 0 && tile.widthM === tile.heightM);
    const malformed = floorPatternTile({ ...finish, pattern: "chevron", widthCm: Infinity, lengthCm: -100 });
    assert.equal(malformed.canvas, tile.canvas);
    assert.equal(malformed.widthM, tile.widthM);
    const { width, height, pixels } = tile.canvas;
    const channel = (x, y) => pixels[(y * width + x) * 4];
    let wrapChange = 0, totalChange = 0;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        assert.equal(pixels[(y * width + x) * 4 + 3], 255);
        totalChange += Math.abs(channel(x,y) - channel((x + 1) % width, y));
        totalChange += Math.abs(channel(x,y) - channel(x, (y + 1) % height));
      }
      wrapChange += Math.abs(channel(0,y) - channel(width-1,y));
    }
    for (let x = 0; x < width; x++) wrapChange += Math.abs(channel(x,0) - channel(x,height-1));
    assert.ok(totalChange > 0, "visible mineral/resin surface texture");
    assert.ok(wrapChange / (width + height) < 2.5 * totalChange / (2 * width * height) + 0.1,
      "wrapped edges blend as smoothly as pixels within the surface");
    textures.set(style.motif, tile.roughness);
  }
  assert.ok(textures.get("mineral") > textures.get("resin"));
});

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

test("the expanded catalog renders every colour and motif and keeps active rooms cached beyond the global limit", t => {
  const original = globalThis.document;
  globalThis.document = { createElement: recordingCanvas };
  t.after(() => original === undefined ? delete globalThis.document : globalThis.document = original);
  const rooms = [];
  for (const material of FLOOR_MATERIALS) {
    const colours = new Set(), representativeShapes = new Map();
    for (const entry of material.styles) {
      const finish = { material: material.id, style: entry.id };
      const tile = floorPatternTile(finish);
      rooms.push({ finish, tile });
      colours.add(tile.url);
      if (entry.motif && !material.continuous && !representativeShapes.has(entry.motif)) {
        representativeShapes.set(entry.motif, tile.canvas.geometry());
      }
    }
    assert.equal(colours.size, material.styles.length, material.id + " swatches");
    assert.equal(new Set(representativeShapes.values()).size, representativeShapes.size, material.id + " texture motifs");
  }
  assert.ok(rooms.length > 24);
  for (const room of rooms) assert.equal(floorPatternTile(room.finish), room.tile);
  const { finish, tile } = rooms[0];
  finish.style = FLOOR_MATERIALS[0].styles[1].id;
  assert.notEqual(floorPatternTile(finish).canvas, tile.canvas);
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

test("a library tint invalidates the rendered floor artwork and a neutral tint reuses the original", t => {
  const original = globalThis.document;
  globalThis.document = {createElement: recordingCanvas};
  t.after(() => original === undefined ? delete globalThis.document : globalThis.document = original);
  for (const finish of [{material:"wood",style:"natural"}, {material:"selfLeveling",style:"dove"}]) {
    const base=floorPatternTile(finish);
    const tinted=floorPatternTile(finish,undefined,"#e49965");
    assert.notEqual(base.url,tinted.url);
    assert.equal(floorPatternTile(finish,undefined,"#e49965"),tinted);
    assert.equal(floorPatternTile(finish,undefined,"#ffffff").canvas,base.canvas);
  }
});

test("editor and home rotate the shared flooring repeat in world metres across adjacent rooms and keep legacy floors", async t => {
  const original = globalThis.document;
  globalThis.document = { createElement: recordingCanvas };
  t.after(() => original === undefined ? delete globalThis.document : globalThis.document = original);
  const source = await readFile(new URL("../apps/web/src/app/scene.js", import.meta.url), "utf8");
  const roomComponent = source.slice(source.indexOf("const floorFinishRoughness"), source.indexOf("const FurnitureColorOverride"));
  const jsx = (type, props) => ({ type, props });
  const memos = [];
  let hook = 0;
  const useMemo = (fn, deps) => {
    const i = hook++;
    if (!memos[i] || deps.some((value, j) => !Object.is(value, memos[i].deps[j]))) {
      memos[i] = { value: fn(), deps };
    }
    return memos[i].value;
  };
  const bindings = {
    polishedFloorSurface,
    surfaceOwner: (kind, item) => ({kind, objectId:item.id}),
    t: { jsx, jsxs: jsx }, L: { useMemo, useContext: () => null },
    Xa: THREE, Le: THREE.Shape, Ps: () => [0, 0], floorPatternTile, useLocalTextureImage: () => undefined,
    ue: () => "glass", ge: () => ({}), HomeStyleOverrides: {}, Bt: () => "#bbbbbb",
    Te: () => "#aa9966", Qe: value => value, $: color => color, Y: {},
  };
  const render = new Function(...Object.keys(bindings), roomComponent + "\nreturn Rn;")(...Object.values(bindings));
  const polygon = [[-2, 1], [3, 1], [3, 2.4], [0.2, 2.4], [0.2, 4], [-2, 4]];
  const roomMesh = (floorFinish, presentation, points = polygon) => {
    hook = 0;
    return render({ room: { polygon: points, floorFinish }, presentation }).props.children[0];
  };
  for (const presentation of [false, true]) {
    assert.equal(roomMesh(undefined, presentation).props.children[1].props.children, null);
  }
  const samePhase = (sample, expected) => {
    const delta = sample - expected;
    assert.ok(Math.abs(delta - Math.round(delta)) < 1e-6, "UV phase " + sample + " vs " + expected);
  };
  const neighbor = [[3, 1], [4.1, 1], [4.1, 2.4], [3, 2.4]];
  const finishes = ["straight", "staggered", "herringbone", "chevron"].map(pattern =>
    ({ material: "stone", style: "cool", lengthCm: 90, widthCm: 60, pattern }));
  finishes.push({ material: "selfLeveling", style: "dove" });
  finishes.push({ material: "selfLeveling", style: "dove", rotationDeg: 90 });
  for (const rotationDeg of [90, 37, -65]) {
    finishes.push({material: "wood", style: "warm", lengthCm: 150, widthCm: 15, pattern: "straight", rotationDeg});
  }
  for (const finish of finishes) {
    const tile = floorPatternTile(finish);
    const angle = (finish.material === "selfLeveling" ? 0 : finish.rotationDeg ?? 0) * Math.PI / 180;
    const cos = Math.cos(angle), sin = Math.sin(angle);
    for (const presentation of [false, true]) {
      for (const room of [polygon, neighbor]) {
        const [shapeNode, material] = roomMesh(finish, presentation, room).props.children;
        assert.equal(material.props.children.type, "canvasTexture");
        if (finish.material === "selfLeveling") assert.equal(material.props.roughness, tile.roughness);
        const props = material.props.children.props;
        assert.equal(props.args[0], tile.canvas);
        const geo = new THREE.ShapeGeometry(...shapeNode.props.args);
        const map = new THREE.CanvasTexture(...props.args);
        map.wrapS = props.wrapS;
        map.wrapT = props.wrapT;
        map.repeat.set(...props.repeat);
        map.rotation = props.rotation ?? 0;
        map.updateMatrix();
        for (let i = 0; i < geo.attributes.position.count; i++) {
          const pos = geo.attributes.position;
          const uv = map.transformUv(new THREE.Vector2().fromBufferAttribute(geo.attributes.uv, i));
          const x = pos.getX(i), z = -pos.getY(i);
          samePhase(uv.x, (cos * x + sin * z) / tile.widthM);
          samePhase(uv.y, (-sin * x + cos * z) / tile.heightM);
        }
        // Walk through one horizontal then one vertical repeat in the rotated
        // plan; both displacements must land back on the same source texel.
        const origin = new THREE.Vector2(0.19, -0.63);
        const initial = map.transformUv(origin.clone());
        for (const [dx,dz] of [[tile.widthM*cos, tile.widthM*sin], [-tile.heightM*sin, tile.heightM*cos]]) {
          const after = map.transformUv(new THREE.Vector2(origin.x + dx, origin.y - dz));
          samePhase(after.x, initial.x);
          samePhase(after.y, initial.y);
        }
        geo.dispose();
        map.dispose();
      }
    }
  }
});
