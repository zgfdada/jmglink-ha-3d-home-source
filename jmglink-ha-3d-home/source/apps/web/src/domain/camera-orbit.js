// The floor's vertical axis stays Y for every preset, including the top view.
// Changing camera.up to Z would make OrbitControls orbit through the foundation.
export const FLOOR_CAMERA_UP = [0, 1, 0];
export const FLOOR_ORBIT_LIMITS = {
  minPolarAngle: 0,
  maxPolarAngle: Math.PI / 2.05,
  minAzimuthAngle: -Infinity,
  maxAzimuthAngle: Infinity,
};

// Apply viewport framing to the camera and its target together. Moving only the
// target gives a near-vertical Y-up camera a sideways heading (roughly 90°).
export function alignedTopCameraPosition(position, frameTarget, orbitTarget) {
  return position.map((value, index) => value + orbitTarget[index] - frameTarget[index]);
}

// A fitted destination must be reachable by OrbitControls, especially on tall
// screens where safe-area framing can exceed maxDistance.
export function reachableOrbitPosition(position, target, minDistance, maxDistance) {
  const offset = position.map((value, index) => value - target[index]);
  const distance = Math.hypot(...offset);
  if (!distance) return [...position];
  const scale = Math.max(minDistance, Math.min(maxDistance, distance)) / distance;
  return offset.map((value, index) => target[index] + value * scale);
}

export function cancelFitOnOrbitStart(controls, fitting) {
  const cancel = () => { fitting.current = false; };
  controls?.addEventListener('start', cancel);
  return () => controls?.removeEventListener('start', cancel);
}

export function presentationCameraPosition(target, distance, stacked) {
  const polar = (stacked ? 62 : 48) * Math.PI / 180;
  const x = stacked ? .86 : .74;
  const z = stacked ? 1.04 : .88;
  const y = Math.hypot(x, z) / Math.tan(polar);
  return [target[0] + x * distance, target[1] + y * distance, target[2] + z * distance];
}

// Move the lens composition, never the world-space rotation centre.
export function applyOrbitProjection(camera, enabled, width, height, insets, verticalShift = 0) {
  if (!enabled) { camera.clearViewOffset?.(); return; }
  const horizontal = ((insets.left ?? 0) - (insets.right ?? 0)) / 2;
  const vertical = ((insets.top ?? 0) - (insets.bottom ?? 0)) / 2;
  camera.setViewOffset(width, height, -horizontal, -vertical - verticalShift, width, height);
}

export function anchorOrbitTarget(camera, controls, target) {
  if (!controls?.target) return;
  const delta = controls.target.clone().fromArray(target).sub(controls.target);
  camera.position.add(delta);
  controls.target.fromArray(target);
}

export const MIN_ORBIT_RPM = 0.1;
export const MAX_ORBIT_RPM = 6;

export function orbitSpeed(value) {
  return Number.isFinite(value)
    ? Math.min(MAX_ORBIT_RPM, Math.max(MIN_ORBIT_RPM, Math.round(value * 10) / 10))
    : 1.7;
}

export function advanceCameraOrbit(camera, controls, rpm, seconds) {
  const target = controls.target;
  const angle = -Math.PI * 2 * rpm * Math.min(seconds, 0.1) / 60;
  const x = camera.position.x - target.x;
  const z = camera.position.z - target.z;
  camera.position.x = target.x + x * Math.cos(angle) + z * Math.sin(angle);
  camera.position.z = target.z + z * Math.cos(angle) - x * Math.sin(angle);
  controls.update();
}
