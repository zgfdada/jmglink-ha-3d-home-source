import { Plane, Raycaster, Vector2, Vector3 } from "three";

// Keep the grabbed surface at the same height for the whole gesture. A delta
// also works when the floor is translated to the centre of the scene.
export function beginEditorPlacementDrag({
  event, canvas, camera, controls, listenTarget = window, onPreview, onCommit, onEnd,
}) {
  const start = event.nativeEvent;
  if (start.button !== 0 || start.isPrimary === false || start.shiftKey || start.ctrlKey ||
      start.metaKey || start.altKey || !Number.isFinite(event.point?.y)) return null;

  const plane = new Plane(new Vector3(0, 1, 0), -event.point.y);
  const raycaster = new Raycaster();
  const ndc = new Vector2();
  const world = new Vector3();
  function project(pointer) {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    ndc.set(2 * (pointer.clientX - rect.left) / rect.width - 1,
      1 - 2 * (pointer.clientY - rect.top) / rect.height);
    raycaster.setFromCamera(ndc, camera);
    const ray = raycaster.ray;
    if (Math.abs(ray.direction.y) < 0.0001) return null;
    const distance = ray.distanceToPlane(plane);
    return distance !== null && distance <= camera.far ? ray.at(distance, world) : null;
  }
  const origin = project(start)?.clone();
  if (!origin) return null;

  event.stopPropagation();
  const previousCursor = canvas.style.cursor;
  const orbitEnabled = controls?.enabled;
  if (controls) controls.enabled = false;
  const pointerId = start.pointerId;
  let finished = false;
  let dragging = false;
  let delta = null;
  function update(pointer) {
    if (!dragging && Math.hypot(pointer.clientX - start.clientX, pointer.clientY - start.clientY) < 4) return;
    const point = project(pointer);
    if (!point) return;
    dragging = true;
    canvas.style.cursor = "grabbing";
    delta = [point.x - origin.x, point.z - origin.z];
  }
  function move(pointer) {
    if (pointer.pointerId !== pointerId) return;
    update(pointer);
    if (dragging) {
      pointer.preventDefault();
      pointer.stopPropagation();
      onPreview(delta);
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
      if (commit && dragging) onCommit(delta);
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
