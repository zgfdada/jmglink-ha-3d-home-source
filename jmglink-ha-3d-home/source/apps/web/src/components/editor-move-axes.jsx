import { Mesh, Vector3 } from "three";
import { a as React } from "../vendor/react.js";
import { b as useFrame } from "../vendor/three.js";
import { ignoreSceneEffectRaycast } from "../domain/scene-picking.js";
import { usesScreenHeightHandle } from "../domain/editor-placement-gesture.js";

const QUARTER_TURN = Math.PI / 2;
const handles = [
  {axis: "x", rotation: [0, 0, -QUARTER_TURN]},
  {axis: "x", rotation: [0, 0, QUARTER_TURN]},
  {axis: "z", rotation: [QUARTER_TURN, 0, 0]},
  {axis: "z", rotation: [-QUARTER_TURN, 0, 0]},
];
const heightRotations = [[0, 0, 0], [Math.PI, 0, 0]];
const colors = {x: "#e85055", z: "#3282ef", y: "#22885b"};
const activeColors = {x: "#e52e35", z: "#0e64dc", y: "#087c4b"};

// Overlay handles draw over the selected model. Prioritise only real hits on
// the handle, preserving both the world hit point and order at arrow crossings.
function hitHandle(raycaster, hits) {
  const start = hits.length;
  Mesh.prototype.raycast.call(this, raycaster, hits);
  for (let i = start; i < hits.length; i++) {
    const hit = hits[i];
    hit.distance = 0.00001 * hit.distance / (1 + hit.distance);
  }
}

function Arrow({axis, rotation, activeAxis, hoveredAxis, setHoveredAxis, onAxisDown}) {
  const locked = activeAxis === axis;
  const emphasis = locked || (!activeAxis && hoveredAxis === axis);
  const thickness = emphasis ? 1.3 : 1;
  const material = {
    color: emphasis ? activeColors[axis] : colors[axis],
    opacity: activeAxis && !locked ? 0.3 : 1,
    transparent: true, depthTest: false, depthWrite: false, toneMapped: false, fog: false,
  };
  return <group rotation={rotation}>
    <mesh position={[0, 0.47, 0]} scale={[thickness, 1, thickness]} renderOrder={1000} raycast={ignoreSceneEffectRaycast}>
      <cylinderGeometry args={[0.035, 0.035, 0.60, 10]} />
      <meshBasicMaterial {...material} />
    </mesh>
    <mesh position={[0, 0.86, 0]} scale={[thickness, 1, thickness]} renderOrder={1000} raycast={ignoreSceneEffectRaycast}>
      <coneGeometry args={[0.10, 0.28, 16]} />
      <meshBasicMaterial {...material} />
    </mesh>
    <mesh position={[0, 0.60, 0]} raycast={hitHandle}
      onPointerOver={event => {event.stopPropagation(); setHoveredAxis(axis);}}
      onPointerOut={() => setHoveredAxis(null)}
      onPointerDown={event => {
        if (event.button !== 0 || event.shiftKey || event.ctrlKey || event.metaKey || event.altKey) return;
        event.stopPropagation();
        onAxisDown(event, axis);
      }}
      onClick={event => {if (!event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey) event.stopPropagation();}}>
      <cylinderGeometry args={[0.145, 0.145, 0.86, 10]} />
      <meshBasicMaterial visible={false} />
    </mesh>
  </group>;
}

export default function EditorMoveAxes({position, size, activeAxis, onAxisDown}) {
  const root = React.useRef(null);
  const heightPair = React.useRef(null);
  const cameraPoint = React.useMemo(() => new Vector3(), []);
  const [hoveredAxis, setHoveredAxis] = React.useState(null);
  useFrame(({camera, size: viewport}) => {
    if (!root.current || !heightPair.current || !viewport.height) return;
    root.current.getWorldPosition(cameraPoint).applyMatrix4(camera.matrixWorldInverse);
    const depth = camera.isOrthographicCamera ? 1 : Math.max(camera.near, -cameraPoint.z);
    const metresPerPixel = 2 * depth / (camera.projectionMatrix.elements[5] * viewport.height);
    // Keep small devices grabbable when zoomed out and leave room for the model when zoomed in.
    const preferredLength = (Number.isFinite(size) ? size / 2 : 0) + 0.28;
    const length = Math.max(44 * metresPerPixel, Math.min(82 * metresPerPixel, preferredLength));
    root.current.scale.setScalar(length);
    const height = heightPair.current;
    if (usesScreenHeightHandle(camera)) {
      // Seen end-on, the two vertical arrows coincide. Move them clear of the crossed
      // floor axes and face them toward the viewer, with raising always pointing up.
      const screenX = cameraPoint.applyMatrix4(camera.projectionMatrix).x;
      const spaceOnRight = (1 - screenX) * viewport.width / 2;
      const side = spaceOnRight < 1.5 * length / metresPerPixel ? -1 : 1;
      height.position.setFromMatrixColumn(camera.matrixWorld, 0).normalize().multiplyScalar(side * 1.3);
      camera.getWorldQuaternion(height.quaternion);
      height.scale.setScalar(0.8);
    } else {
      height.position.set(0, 0, 0);
      height.quaternion.identity();
      height.scale.setScalar(1);
    }
  });
  const handleProps = {activeAxis, hoveredAxis, setHoveredAxis, onAxisDown};
  return <group ref={root} position={position}>
    {handles.map(({axis, rotation}, i) => <Arrow key={i} axis={axis} rotation={rotation} {...handleProps} />)}
    <group ref={heightPair}>
      {heightRotations.map((rotation, i) => <Arrow key={i} axis="y" rotation={rotation} {...handleProps} />)}
    </group>
  </group>;
}
