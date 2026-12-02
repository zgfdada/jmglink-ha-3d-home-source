import { Vector4 } from "three";

// A nearly overhead view foreshortens height and makes its projection point in
// different screen directions across the floor. Use a screen-up height handle.
export function usesScreenHeightHandle(camera) {
  return Math.abs(camera.matrixWorld.elements[9]) > 0.96;
}

function projectPlacementAxes(point, camera, rect) {
  if (!rect.width || !rect.height) return null;
  const toClip = vector => vector.applyMatrix4(camera.matrixWorldInverse).applyMatrix4(camera.projectionMatrix);
  const origin = toClip(new Vector4(point.x, point.y, point.z, 1));
  if (!(origin.w > 0)) return null;
  const pixelsPerMetre = rect.height * camera.projectionMatrix.elements[5] / (2 * origin.w);
  function projectAxis(x, y, z) {
    if (y && usesScreenHeightHandle(camera)) {
      return {x: 0, y: -1, length: pixelsPerMetre, depthRate: 0, minDensity: pixelsPerMetre, visible: true};
    }
    const direction = toClip(new Vector4(x, y, z, 0));
    const depthRate = direction.w / origin.w;
    // Screen derivative at the grabbed surface, in CSS pixels per world metre.
    const dx = (direction.x - origin.x * depthRate) * rect.width / (2 * origin.w);
    const dy = -(direction.y - origin.y * depthRate) * rect.height / (2 * origin.w);
    const length = Math.hypot(dx, dy);
    const visible = length > pixelsPerMetre * 0.03;
    return {
      x: visible ? dx / length : 0,
      y: visible ? dy / length : y ? -1 : Math.sign(-direction.w) || -1,
      length, depthRate, visible,
      // Near end-on views need finite motion even when the cursor nears a vanishing point.
      minDensity: visible ? Math.max(length / 2, pixelsPerMetre * 0.12) : pixelsPerMetre,
    };
  }
  return {x: projectAxis(1, 0, 0), y: projectAxis(0, 1, 0), z: projectAxis(0, 0, 1)};
}

export function beginEditorPlacementDrag({
  event, canvas, camera, controls, axis, listenTarget = window, onPreview, onCommit, onEnd,
}) {
  const start = event.nativeEvent;
  if (start.button !== 0 || start.isPrimary === false || start.shiftKey || start.ctrlKey ||
      start.metaKey || start.altKey || ![event.point?.x, event.point?.y, event.point?.z].every(Number.isFinite)) return null;
  const axes = projectPlacementAxes(event.point, camera, canvas.getBoundingClientRect());
  if (!axes) return null;
  let lockedAxis = ["x", "y", "z"].includes(axis) ? axis : null;

  event.stopPropagation();
  const previousCursor = canvas.style.cursor;
  const orbitEnabled = controls?.enabled;
  if (controls) controls.enabled = false;
  const pointerId = start.pointerId;
  let finished = false;
  let dragging = false;
  let delta = null;
  let height = 0;
  function update(pointer) {
    const dx = pointer.clientX - start.clientX, dy = pointer.clientY - start.clientY;
    if (!dragging && Math.hypot(dx, dy) < 4) return;
    if (!lockedAxis) {
      const xScore = axes.x.visible ? Math.abs(dx * axes.x.x + dy * axes.x.y) : -1;
      const zScore = axes.z.visible ? Math.abs(dx * axes.z.x + dy * axes.z.y) : -1;
      if (Math.max(xScore, zScore) < 3) return;
      lockedAxis = xScore >= zScore ? "x" : "z";
    }
    const projection = axes[lockedAxis];
    const pixels = dx * projection.x + dy * projection.y;
    // Invert the perspective projection along this line. Perpendicular pointer
    // motion never changes the other coordinate, including after reversing.
    const metres = pixels / Math.max(projection.minDensity, projection.length - projection.depthRate * pixels);
    dragging = true;
    canvas.style.cursor = "grabbing";
    delta = [lockedAxis === "x" ? metres : 0, lockedAxis === "z" ? metres : 0];
    height = lockedAxis === "y" ? metres : 0;
  }
  function move(pointer) {
    if (pointer.pointerId !== pointerId) return;
    update(pointer);
    if (dragging) {
      pointer.preventDefault();
      pointer.stopPropagation();
      onPreview(delta, lockedAxis, height);
    }
  }
  function finish(commit) {
    if (finished) return;
    finished = true;
    listenTarget.removeEventListener("pointermove", move, true);
    listenTarget.removeEventListener("pointerup", up, true);
    listenTarget.removeEventListener("pointercancel", pointerCancel, true);
    listenTarget.removeEventListener("keydown", keydown, true);
    listenTarget.removeEventListener("blur", cancel);
    if (controls) controls.enabled = orbitEnabled;
    canvas.style.cursor = previousCursor;
    try {
      if (commit && dragging) onCommit(delta, lockedAxis, height);
    } finally {
      onEnd();
    }
  }
  function up(pointer) {
    if (pointer.pointerId !== pointerId) return;
    update(pointer);
    finish(true);
  }
  function cancel() { finish(false); }
  function pointerCancel(pointer) {
    if (pointer.pointerId === pointerId) cancel();
  }
  function keydown(key) {
    if (key.key === "Escape") {
      key.preventDefault();
      key.stopPropagation();
      cancel();
    }
  }
  listenTarget.addEventListener("pointermove", move, { capture: true, passive: false });
  listenTarget.addEventListener("pointerup", up, true);
  listenTarget.addEventListener("pointercancel", pointerCancel, true);
  listenTarget.addEventListener("keydown", keydown, true);
  listenTarget.addEventListener("blur", cancel);
  return cancel;
}
