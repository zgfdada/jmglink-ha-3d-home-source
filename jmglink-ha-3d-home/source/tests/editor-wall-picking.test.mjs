import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import * as picking from "../apps/web/src/domain/scene-picking.js";
import { isVirtualWall } from "../apps/web/src/domain/walls.js";
import { isDoorSensorOpen } from "../apps/web/src/domain/door-sensor.js";
import { wallTintBlend } from "../apps/web/src/domain/wall-appearance.js";

// Render the scene's actual wall, openings and skirting without a GPU. Only
// meshes registered for pointer events enter the raycast, as in the editor.
const events = new WeakSet();
const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
const geometries = {
  boxGeometry: THREE.BoxGeometry, planeGeometry: THREE.PlaneGeometry,
  sphereGeometry: THREE.SphereGeometry, extrudeGeometry: THREE.ExtrudeGeometry,
};
function jsx(type, props) {
  if (typeof type === "function") return type(props);
  if (type in geometries) return new geometries[type](...props.args);
  const children = [props.children].flat(Infinity).filter(Boolean);
  let object;
  if (type === "mesh") {
    object = new THREE.Mesh(children.find(child => child.isBufferGeometry), material);
  } else if (type === "roundedBox") {
    object = new THREE.Mesh(new RoundedBoxGeometry(...props.args, props.smoothness, props.radius), material);
  } else if (type === "group") {
    object = new THREE.Group();
  } else {
    return null;
  }
  for (const child of children) if (child.isObject3D) object.add(child);
  if (props.position) object.position.fromArray(props.position);
  if (props.rotation) object.rotation.set(...props.rotation);
  if (props.userData) Object.assign(object.userData, props.userData);
  if (props.onPointerDown) events.add(object);
  return object;
}
const source = await readFile(new URL("../apps/web/src/app/scene.js", import.meta.url), "utf8");
const bindings = {
    surfaceOwner: (kind, item) => ({kind, objectId:item.id}),
  t: { jsx, jsxs: jsx, Fragment: "group" }, L: { useMemo: fn => fn(), useContext: () => null },
  Le: THREE.Shape, Qs: THREE.Path, Xa: THREE, J: THREE.DoubleSide,
  WALL_SHADOW_PROPS: {}, HomeStyleOverrides: {}, ue: () => "normal", ge: () => ({}),
  $: color => color, Y: () => null, D: "roundedBox", Mn: isDoorSensorOpen,
  ignoreSceneEffectRaycast: picking.ignoreSceneEffectRaycast, isVirtualWall, wallTintBlend,
};
const wallComponents = source.slice(source.indexOf("const stopEditorWallPointer"), source.indexOf("const An ="));
const renderWall = new Function(...Object.keys(bindings), wallComponents + "\nreturn Bn;")(...Object.values(bindings));

function wall(options = {}) {
  return renderWall({
    wall: { start: [-3, 0], end: [3, 0], thickness: 0.2 }, openings: [],
    renderHeight: 2.8, presentation: false, thicknessScale: 1, entities: {}, editorPicking: true,
    ...options,
  });
}
function target(name, [x, y, z], userData = {}) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.15, 0.15), material);
  mesh.name = name;
  mesh.position.set(x, y, z);
  Object.assign(mesh.userData, userData);
  events.add(mesh);
  return mesh;
}
function pick(cameraPosition, point, ...objects) {
  const objectsForEvents = [];
  for (const root of objects.filter(Boolean)) {
    root.updateMatrixWorld(true);
    root.traverse(node => { if (events.has(node)) objectsForEvents.push(node); });
  }
  const camera = new THREE.PerspectiveCamera(45, 1, 0.01, 100);
  camera.position.set(...cameraPosition);
  camera.lookAt(...point);
  camera.updateMatrixWorld(true);
  const ray = new THREE.Raycaster();
  ray.setFromCamera(new THREE.Vector2(0, 0), camera);
  return picking.filterEditorPlacementHits(ray.intersectObjects(objectsForEvents, false));
}

test("furniture and device handles behind a wall are blocked from either side", () => {
  const surface = wall();
  const near = target("furniture", [1, 1, 1]);
  const far = target("device", [1, 1, -2]);
  const axis = target("axis", [1, 1, -1.5], { editorMoveHandle: true });
  const cast = z => pick([1, 1, z], [1, 1, 0], near, far, axis, surface).map(hit => hit.object);
  const front = cast(5);
  assert.equal(front[0], near);
  assert.ok(front.some(object => object.userData.editorWallOccluder));
  assert.ok(!front.includes(far) && !front.includes(axis));
  const back = cast(-5);
  assert.equal(back[0], axis, "the selected axis wins over the device on the same side");
  assert.ok(back.includes(far) && !back.includes(near));
});

test("a doorway, window pane and cut wall admit rays only through the visible opening", () => {
  const door = { id: "door", type: "door", offset: 1.5, bottom: 0, width: 1.2, height: 2, hasLeaf: false };
  const window = { id: "window", type: "window", offset: 4.5, bottom: 0.8, width: 1, height: 1 };
  const surface = wall({ openings: [door, window] });
  function reachable(surface, x, y) {
    const furniture = target("furniture", [x, y, -1]);
    return pick([x, y, 3], [x, y, 0], surface, furniture).some(hit => hit.object === furniture);
  }
  assert.ok(reachable(surface, -1.5, 1), "doorway");
  assert.ok(!reachable(surface, -0.925, 1), "door jamb");
  assert.ok(!reachable(surface, -1.5, 2.3), "wall above the doorway");
  assert.ok(reachable(surface, 1.5, 1.3), "window pane");
  assert.ok(!reachable(surface, 1.994, 1.3), "window frame");
  const closed = wall({ openings: [{ ...door, hasLeaf: true, entityId: "binary_sensor.door" }],
    entities: { "binary_sensor.door": { state: "off" } } });
  assert.ok(!reachable(closed, -1.5, 1), "closed door leaf");
  const cut = wall({ renderHeight: 0.6 });
  assert.ok(!reachable(cut, 0, 0.3));
  assert.ok(reachable(cut, 0, 1));
  assert.ok(reachable(wall({ editorPicking: false }), 0, 1), "home wall is outside the editor event set");
  assert.ok(reachable(wall({ wall: { virtual: true } }), 0, 1), "virtual divider");
});

test("a rotated wall on an upper floor blocks an oblique ray without blocking a view above it", () => {
  const floor = new THREE.Group();
  floor.position.set(7, 3, -2);
  floor.add(wall({ wall: { start: [-2, -2], end: [2, 2], thickness: 0.2 } }));
  const device = target("device", [7.5, 4, -2.5]);
  const deviceVisible = origin => pick(origin, device.position.toArray(), floor, device)
    .some(hit => hit.object === device);
  assert.ok(!deviceVisible([5, 6, 0]));
  assert.ok(deviceVisible([6.8, 8.5, -2.2]));
});

test("the first wall hides a second wall's resize handle while the front wall remains editable", () => {
  const front = wall();
  const back = wall();
  back.position.z -= 2;
  const nearestHandle = target("first wall top", [0, 2.8, 0], { editorWallResizeHandle: true });
  const hiddenHandle = target("second wall top", [0, 2.8, -2], { editorWallResizeHandle: true });
  // A grazing ray would reach both the device and the second handle in isolation.
  const device = target("device", [0, 2.8, -2.25]);
  const camera = [0, 2.77, 3];
  const focus = hiddenHandle.position.toArray();
  assert.ok(pick(camera, focus, hiddenHandle).some(hit => hit.object === hiddenHandle));
  assert.ok(pick(camera, focus, device).some(hit => hit.object === device));
  const blocked = pick(camera, focus, front, back, nearestHandle, hiddenHandle, device);
  assert.ok(!blocked.some(hit => [device, hiddenHandle].includes(hit.object)));
  const frontTop = pick([0, 3.05, 3], nearestHandle.position.toArray(), front, back, nearestHandle, hiddenHandle);
  assert.ok(frontTop.some(hit => hit.object === nearestHandle));
});
