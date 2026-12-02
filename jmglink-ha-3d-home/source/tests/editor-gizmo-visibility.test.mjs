import test from "node:test";
import assert from "node:assert/strict";
import { BoxGeometry, Group, Mesh, OrthographicCamera, PerspectiveCamera, Vector3 } from "three";
import { createEditorGizmoVisibility } from "../apps/web/src/domain/editor-gizmo-visibility.js";

function wall(parent, x, y, z, width, height) {
  const mesh = new Mesh(new BoxGeometry(width, height, 0.1));
  mesh.position.set(x, y, z);
  mesh.userData.editorWallOccluder = true;
  parent.add(mesh);
  return mesh;
}

test("selected gizmo follows the actual wall silhouette in perspective and orthographic views", () => {
  for (const camera of [new PerspectiveCamera(60, 1, 0.1, 100), new OrthographicCamera(-5, 5, 5, -5, 0.1, 100)]) {
    const walls = new Group();
    // Full opening at the middle with a solid lintel above.
    wall(walls, -2, 0, -3, 2, 4);
    wall(walls, 2, 0, -3, 2, 4);
    wall(walls, 0, 1.75, -3, 2, 0.5);
    const visible = createEditorGizmoVisibility();
    const pivot = new Vector3(0, 0, -5);
    assert.equal(visible(camera, pivot, walls, 0), true, "opening");
    pivot.x = 2;
    assert.equal(visible(camera, pivot, walls, 0), false, "solid wall");
    pivot.y = 4;
    assert.equal(visible(camera, pivot, walls, 0), true, "above the rendered wall");
    pivot.set(2, 0, -2);
    assert.equal(visible(camera, pivot, walls, 0), true, "model in front of the wall");
  }
});

test("camera, floor transform and door revisions invalidate occlusion without repeated idle raycasts", () => {
  const camera = new PerspectiveCamera(60, 1, 0.1, 100);
  const floor = new Group();
  const walls = new Group();
  floor.add(walls);
  const door = wall(walls, 0, 0, -2, 0.8, 4);
  const raycast = door.raycast;
  let calls = 0;
  door.raycast = function(...args) { calls++; return raycast.apply(this, args); };
  const pivot = new Vector3(0, 0, -5);
  const visible = createEditorGizmoVisibility();
  assert.equal(visible(camera, pivot, walls, 1), false);
  assert.equal(visible(camera, pivot, walls, 1), false);
  assert.equal(calls, 1);
  camera.position.x = 3;
  assert.equal(visible(camera, pivot, walls, 1), true, "new viewpoint");
  floor.position.x = 1.8;
  assert.equal(visible(camera, pivot, walls, 1), false, "floor transform");
  door.position.x = -4;
  assert.equal(visible(camera, pivot, walls, 2), true, "moved door");
});

test("alignment helpers and glass do not obscure the selected pivot", () => {
  const camera = new OrthographicCamera(-2, 2, 2, -2, 0.1, 100);
  const walls = new Group();
  const solid = new Group();
  solid.userData.editorWallOccluder = true;
  walls.add(solid);
  const resize = wall(solid, 0, 0, -1, 4, 4);
  resize.userData.editorWallResizeHandle = true;
  const glass = wall(walls, 0, 0, -2, 4, 4);
  delete glass.userData.editorWallOccluder;
  const pivot = new Vector3(0, 0, -3);
  const visible = createEditorGizmoVisibility();
  assert.equal(visible(camera, pivot, walls, 1), true);
  const frame = wall(solid, 0, 0, -1, 4, 4);
  delete frame.userData.editorWallOccluder;
  assert.equal(visible(camera, pivot, walls, 2), false);
  solid.visible = false;
  assert.equal(visible(camera, pivot, walls, 3), true);
});
