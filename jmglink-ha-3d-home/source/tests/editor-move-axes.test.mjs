import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { transformSync } from "esbuild";
import * as THREE from "three";
import * as scenePicking from "../apps/web/src/domain/scene-picking.js";
import * as gizmoVisibility from "../apps/web/src/domain/editor-gizmo-visibility.js";
import * as placementGesture from "../apps/web/src/domain/editor-placement-gesture.js";

const url = new URL("../apps/web/src/components/editor-move-axes.jsx", import.meta.url);
const code = transformSync(await readFile(url, "utf8"), {loader: "jsx", format: "cjs"}).code;
const React = {
  useRef: initial => ({current: initial}),
  useMemo: fn => fn(),
  useState: initial => [initial, () => {}],
  createElement(type, props, ...children) {
    return typeof type === "function" ? type({...props, children}) : {type, props, children: children.flat(Infinity)};
  },
};
const module = {exports: {}};
let renderFrame;
new Function("require", "module", "exports", code)(name => {
  if (name === "three") return THREE;
  if (name.includes("vendor/react")) return {a: React};
  if (name.includes("vendor/three")) return {b(callback) {renderFrame = callback;}};
  if (name.includes("scene-picking")) return scenePicking;
  if (name.includes("editor-gizmo-visibility")) return gizmoVisibility;
  if (name.includes("editor-placement-gesture")) return placementGesture;
  throw Error(name);
}, module, module.exports);
const EditorMoveAxes = module.exports.default;

function descendants(node) {
  return [node, ...node.children.flatMap(descendants)];
}

test("six direction handles choose their matching horizontal or height axis", () => {
  const picks = [];
  const tree = EditorMoveAxes({position: [3, 1, 2], size: 1, activeAxis: "x",
    onAxisDown: (_event, axis) => picks.push(axis)});
  const handles = descendants(tree).filter(node => node.props?.onPointerDown);
  assert.equal(handles.length, 6);
  for (const handle of handles) handle.props.onPointerDown({button: 0, stopPropagation() {}});
  const axisGroups = descendants(tree).filter(node => node.type === "group" && node.props.rotation);
  const directions = axisGroups.map((handle, i) => {
    const quaternion = new THREE.Quaternion().setFromEuler(new THREE.Euler(...handle.props.rotation));
    const direction = new THREE.Vector3(0, 1, 0).applyQuaternion(quaternion);
    assert.ok(Math.abs(direction[picks[i]]) > 0.999, "arrow and gesture choose the same axis");
    return direction.toArray().map(value => Math.round(value) || 0);
  });
  assert.deepEqual(directions, [[1,0,0], [-1,0,0], [0,0,1], [0,0,-1], [0,1,0], [0,-1,0]]);
  const arrows = descendants(tree).filter(node => node.type === "coneGeometry");
  assert.equal(arrows.length, 6);
  const surfaces = descendants(tree).filter(node => node.type === "meshBasicMaterial" && node.props.color);
  assert.ok(surfaces.every(node => node.props.depthTest === false));
  assert.ok(surfaces.some(node => node.props.opacity < 0.5), "inactive axis recedes");
});

test("top view separates the height pair from the other axes and points up on screen", () => {
  const tree = EditorMoveAxes({position: [0, 1, 0], size: 1, onAxisDown() {}});
  const root = new THREE.Group();
  root.position.fromArray(tree.props.position);
  tree.props.ref.current = root;
  const height = new THREE.Group();
  root.add(height);
  const heightNode = tree.children.find(node => node.props?.ref);
  heightNode.props.ref.current = height;
  const camera = new THREE.PerspectiveCamera(36, 2, 0.1, 150);
  camera.up.set(0, 0, -1);
  camera.position.set(0, 12, 0);
  camera.lookAt(root.position);
  camera.updateMatrixWorld();
  renderFrame({camera, size: {width: 800, height: 400}});
  const centre = height.localToWorld(new THREE.Vector3()).project(camera);
  const upper = height.localToWorld(new THREE.Vector3(0, 1, 0)).project(camera);
  const lower = height.localToWorld(new THREE.Vector3(0, -1, 0)).project(camera);
  assert.ok(centre.x > 0.1, "pair is separated from the object pivot");
  assert.ok(upper.y > centre.y && lower.y < centre.y);
  assert.ok(Math.abs(upper.x - lower.x) < 1e-6);
  camera.position.set(6, 5, 8);
  camera.up.set(0, 1, 0);
  camera.lookAt(root.position);
  camera.updateMatrixWorld();
  renderFrame({camera, size: {width: 800, height: 400}});
  assert.deepEqual(height.position.toArray(), [0, 0, 0]);
  assert.deepEqual(height.quaternion.toArray(), [0, 0, 0, 1]);
});

test("arrow handles keep their real distance and take priority over a visible model", () => {
  const tree = EditorMoveAxes({position: [0, 0, 0], size: 1, onAxisDown() {}});
  const proxy = descendants(tree).find(node => node.type === "mesh" && node.props.onPointerDown);
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 1, 12));
  mesh.userData = proxy.props.userData;
  const ray = new THREE.Raycaster(new THREE.Vector3(0, 0, 5), new THREE.Vector3(0, 0, -1));
  const [hit] = ray.intersectObject(mesh);
  assert.ok(Math.abs(hit.distance - 4.9) < 1e-5);
  const modelHit = { object: new THREE.Object3D(), distance: 4 };
  assert.deepEqual(scenePicking.filterEditorPlacementHits([modelHit, hit]), [hit, modelHit]);
  assert.ok(Math.abs(hit.point.z - 0.1) < 1e-5, "the gesture still receives the true surface point");
  ray.ray.origin.x = 1;
  assert.deepEqual(ray.intersectObject(mesh), []);
  mesh.geometry.dispose();
  mesh.material.dispose();
});
