import test from "node:test";
import assert from "node:assert/strict";
import { PerspectiveCamera, Vector3 } from "three";
import { beginEditorPlacementDrag } from "../apps/web/src/domain/editor-placement-gesture.js";

function gesture({ view = "perspective", enabled = true, input = {} } = {}) {
  const rect = { left: 175, top: 83, width: 900, height: 540 };
  const camera = new PerspectiveCamera(38, rect.width / rect.height, 0.1, 150);
  const grab = new Vector3(3, 1.4, -2);
  const positions = { perspective: [11, 10, 9], top: [3, 15, -2], front: [3, 4.2, 13] };
  camera.position.fromArray(positions[view]);
  if (view === "top") camera.up.set(0, 0, -1);
  camera.lookAt(grab);
  camera.updateMatrixWorld(true);
  function screen(point) {
    const ndc = point.clone().project(camera);
    return {
      clientX: rect.left + (ndc.x + 1) * rect.width / 2,
      clientY: rect.top + (1 - ndc.y) * rect.height / 2,
    };
  }
  const start = screen(grab);
  const end = screen(grab.clone().add(new Vector3(1.8, 0, -0.9)));
  const listenTarget = new EventTarget();
  const canvas = Object.assign(new EventTarget(), {
    getBoundingClientRect: () => rect, style: {}, ownerDocument: { defaultView: listenTarget },
  });
  const controls = { enabled };
  const previews = [], commits = [];
  let endCount = 0;
  const pointer = { ...start, pointerId: 17, button: 0, pointerType: "mouse", isPrimary: true, ...input };
  const nativeEvent = Object.assign(new Event("pointerdown", {cancelable: true}), pointer);
  const event = { ...pointer, point: grab, nativeEvent, stopPropagation() {} };
  const cancel = beginEditorPlacementDrag({
    event, canvas, camera, controls, listenTarget,
    onPreview: delta => previews.push(delta),
    onCommit: delta => commits.push(delta),
    onEnd: () => endCount++,
  });
  function dispatch(type, properties = {}) {
    listenTarget.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), pointer, properties));
  }
  return { start, end, cancel, controls, previews, commits, dispatch, endCount: () => endCount };
}

function assertDragDelta(delta) {
  assert.ok(delta && delta.length === 2, "expected one plan-space translation");
  assert.ok(Math.abs(delta[0] - 1.8) < 1e-6, "offset X from initial hit");
  assert.ok(Math.abs(delta[1] + 0.9) < 1e-6, "offset Z from initial hit");
}

for (const view of ["perspective", "top", "front"]) {
  test(`3D drag follows the elevated grab point in the ${view} view`, () => {
    const g = gesture({view});
    assert.equal(typeof g.cancel, "function");
    g.dispatch("pointermove", g.end);
    assert.equal(g.controls.enabled, false);
    assertDragDelta(g.previews.at(-1));
    assert.equal(g.commits.length, 0);
    g.dispatch("pointerup", g.end);
    g.dispatch("pointermove", g.start);
    g.dispatch("pointerup", g.start);
    assert.equal(g.commits.length, 1);
    assertDragDelta(g.commits[0]);
    assert.equal(g.endCount(), 1);
    assert.equal(g.controls.enabled, true);
  });
}

test("click jitter or events from another pointer never move the placement", () => {
  const g = gesture();
  g.dispatch("pointermove", {...g.end, pointerId: 18});
  g.dispatch("pointerup", {...g.end, pointerId: 18});
  assert.equal(g.endCount(), 0);
  const slight = {...g.start, clientX: g.start.clientX + 2};
  g.dispatch("pointermove", slight);
  g.dispatch("pointerup", slight);
  assert.equal(g.previews.length, 0);
  assert.equal(g.commits.length, 0);
  assert.equal(g.endCount(), 1);
});

for (const action of ["pointercancel", "blur", "Escape", "unmount"]) {
  test(`${action} discards preview and restores the previous orbit setting`, () => {
    const g = gesture({enabled: false});
    g.dispatch("pointermove", g.end);
    assertDragDelta(g.previews.at(-1));
    if (action === "unmount") g.cancel();
    else if (action === "Escape") g.dispatch("keydown", {key: "Escape"});
    else g.dispatch(action);
    g.dispatch("pointerup", g.end);
    assert.equal(g.endCount(), 1);
    assert.equal(g.commits.length, 0);
    assert.equal(g.controls.enabled, false);
  });
}

test("secondary buttons and selection modifiers leave placement unchanged", () => {
  for (const input of [{button: 1}, {button: 2}, {isPrimary: false}, {shiftKey: true}, {ctrlKey: true}, {metaKey: true}, {altKey: true}]) {
    const g = gesture({input});
    g.dispatch("pointermove", g.end);
    g.dispatch("pointerup", g.end);
    assert.equal(g.previews.length, 0);
    assert.equal(g.commits.length, 0);
    assert.equal(g.controls.enabled, true);
  }
});
