import test from "node:test";
import assert from "node:assert/strict";
import { PerspectiveCamera, Vector3 } from "three";
import { beginEditorPlacementDrag } from "../apps/web/src/domain/editor-placement-gesture.js";

function gesture({ view = "perspective", enabled = true, input = {}, axis, grabOffset } = {}) {
  const rect = { left: 175, top: 83, width: 900, height: 540 };
  const camera = new PerspectiveCamera(38, rect.width / rect.height, 0.1, 150);
  const grab = new Vector3(3, 1.4, -2);
  const positions = {
    perspective: [11, 10, 9], top: [3, 15, -2], front: [3, 4.2, 13],
    rotated: [-8, 8, -9], level: [3, 1.4, 13],
  };
  camera.position.fromArray(positions[view]);
  if (view === "top") camera.up.set(0, 0, -1);
  camera.lookAt(grab);
  camera.updateMatrixWorld(true);
  if (grabOffset) grab.add(grabOffset);
  function screen(point) {
    const ndc = point.clone().project(camera);
    return {
      clientX: rect.left + (ndc.x + 1) * rect.width / 2,
      clientY: rect.top + (1 - ndc.y) * rect.height / 2,
    };
  }
  const start = screen(grab);
  const at = (x, z) => screen(grab.clone().add(new Vector3(x, 0, z)));
  const atHeight = y => screen(grab.clone().add(new Vector3(0, y, 0)));
  const end = at(1.8, 0);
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
    event, canvas, camera, controls, listenTarget, axis,
    onPreview: (delta, lockedAxis, height) => previews.push({delta, axis: lockedAxis, height}),
    onCommit: (delta, lockedAxis, height) => commits.push({delta, axis: lockedAxis, height}),
    onEnd: () => endCount++,
  });
  function dispatch(type, properties = {}) {
    listenTarget.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), pointer, properties));
  }
  return { start, end, at, atHeight, cancel, controls, previews, commits, dispatch, endCount: () => endCount };
}

function assertDragDelta(change, axis = "x", distance = 1.8) {
  assert.equal(change.axis, axis);
  assert.equal(change.height, 0, "horizontal drags never change height");
  const i = axis === "x" ? 0 : 1;
  assert.equal(change.delta[1-i], 0, "the other floor axis stays exactly still");
  assert.ok(Math.abs(change.delta[i] - distance) < 1e-6, "offset from initial hit");
}

for (const view of ["perspective", "top", "front", "rotated"]) {
  for (const axis of ["x", "z"]) test(`body drag follows projected ${axis} in the ${view} view`, () => {
    const g = gesture({view});
    const end = axis === "x" ? g.at(1.8, 0) : g.at(0, -1.8);
    const distance = axis === "x" ? 1.8 : -1.8;
    assert.equal(typeof g.cancel, "function");
    g.dispatch("pointermove", end);
    assert.equal(g.controls.enabled, false);
    assertDragDelta(g.previews.at(-1), axis, distance);
    assert.equal(g.commits.length, 0);
    g.dispatch("pointerup", end);
    g.dispatch("pointermove", g.start);
    g.dispatch("pointerup", g.start);
    assert.equal(g.commits.length, 1);
    assertDragDelta(g.commits[0], axis, distance);
    assert.equal(g.endCount(), 1);
    assert.equal(g.controls.enabled, true);
  });
}

test("a diagonal body drag locks once, even as the pointer turns or reverses", () => {
  const g = gesture({view: "top"});
  g.dispatch("pointermove", g.at(-0.65, 0.4));
  assertDragDelta(g.previews.at(-1), "x", -0.65);
  g.dispatch("pointermove", g.at(0.2, 1.8));
  assertDragDelta(g.previews.at(-1), "x", 0.2);
  g.dispatch("pointerup", g.at(0.2, 2.1));
  assertDragDelta(g.commits[0], "x", 0.2);
});

test("an explicit handle keeps its axis even when pointer motion favours the other one", () => {
  const g = gesture({view: "top", axis: "z"});
  g.dispatch("pointermove", g.at(-1.8, 0.3));
  assertDragDelta(g.previews.at(-1), "z", 0.3);
  g.dispatch("pointerup", g.at(-1.8, -0.4));
  assertDragDelta(g.commits[0], "z", -0.4);
});

for (const view of ["perspective", "rotated", "front"]) {
  test(`height arrows raise and lower without moving on the floor in ${view} view`, () => {
    const g = gesture({view, axis: "y"});
    g.dispatch("pointermove", g.atHeight(1.2));
    g.dispatch("pointerup", g.atHeight(-0.65));
    for (const [change, height] of [[g.previews.at(-1), 1.2], [g.commits[0], -0.65]]) {
      assert.equal(change.axis, "y");
      assert.deepEqual(change.delta, [0, 0]);
      assert.ok(Math.abs(change.height - height) < 1e-6);
    }
  });
}

test("in top view, dragging the height arrow upwards raises even an off-centre model", () => {
  const g = gesture({view: "top", axis: "y", grabOffset: new Vector3(2.8, 0, 1.5)});
  g.dispatch("pointermove", {...g.start, clientX: g.start.clientX + 80, clientY: g.start.clientY - 10});
  g.dispatch("pointerup", {...g.start, clientY: g.start.clientY + 10});
  const first = g.previews.at(-1), last = g.commits[0];
  assert.equal(first.axis, "y");
  assert.equal(last.axis, "y");
  assert.deepEqual(first.delta, [0, 0]);
  assert.deepEqual(last.delta, [0, 0]);
  assert.ok(first.height > 0 && first.height < 1);
  assert.ok(Math.abs(first.height + last.height) < 1e-6);
});

test("a level camera can drag across the screen without an intersection with the floor", () => {
  const g = gesture({view: "level"});
  g.dispatch("pointerup", g.at(1.8, 0));
  assertDragDelta(g.commits[0]);
});

test("an end-on depth handle remains finite and proportional to small pointer motions", () => {
  const g = gesture({view: "level", axis: "z"});
  g.dispatch("pointermove", {...g.start, clientY: g.start.clientY + 8});
  const first = g.previews.at(-1);
  g.dispatch("pointerup", {...g.start, clientY: g.start.clientY + 16});
  const last = g.commits[0];
  assert.equal(last.axis, "z");
  assert.equal(last.delta[0], 0);
  assert.ok(first.delta[1] > 0 && last.delta[1] < 1);
  assert.ok(last.delta[1] > first.delta[1]);
});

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
