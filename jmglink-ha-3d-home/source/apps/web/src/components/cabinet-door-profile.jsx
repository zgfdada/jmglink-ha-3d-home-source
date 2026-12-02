import { BufferGeometry, Float32BufferAttribute } from "three";
import { a as React } from "../vendor/react.js";

// Across each rail: fractional distance from its outside edge, then relief
// above the underlying flat panel. The moulded section has two raised beads.
const sections = {
  shaker: [[0,0], [0.10,1], [0.81,1], [1,0]],
  moulded: [[0,0], [0.09,0.36], [0.15,0.89], [0.22,1], [0.29,0.78],
    [0.35,0.34], [0.58,0.34], [0.65,0.78], [0.72,0.88], [0.8,0.75], [0.89,0.4], [1,0]],
};

export function createCabinetDoorProfileGeometry(width, height, motif) {
  const section = sections[motif];
  if (!section || !Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return null;
  const smallerSide = Math.min(width, height);
  const margin = Math.min(0.011, smallerSide * 0.045);
  const railWidth = Math.min(motif === "shaker" ? 0.064 : 0.05, smallerSide * 0.16);
  const relief = Math.min(motif === "shaker" ? 0.0052 : 0.0065, railWidth * 0.22);
  const rings = section.map(([offset, raised]) => {
    const inset = margin + railWidth * offset;
    const x = width / 2 - inset, y = height / 2 - inset;
    const z = -relief * raised;
    return [[-x,-y,z], [-x,y,z], [x,y,z], [x,-y,z]];
  });
  const positions = [], uvs = [];
  for (let row = 1; row < rings.length; row++) {
    const outer = rings[row - 1], inner = rings[row];
    for (let side = 0; side < 4; side++) {
      const next = (side + 1) % 4;
      for (const point of [outer[side], outer[next], inner[next], outer[side], inner[next], inner[side]]) {
        positions.push(...point);
        // Same UV orientation as the negative-Z face of BoxGeometry.
        uvs.push(0.5 - point[0] / width, 0.5 + point[1] / height);
      }
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new Float32BufferAttribute(uvs, 2));
  geometry.computeVertexNormals();
  return geometry;
}

// Place at the centre of the visible surface, with local -Z pointing outside.
export default function CabinetDoorProfile({ width, height, motif, position, rotation, materialProps }) {
  const geometry = React.useMemo(() => createCabinetDoorProfileGeometry(width, height, motif), [width, height, motif]);
  React.useEffect(() => () => geometry?.dispose(), [geometry]);
  if (!geometry) return null;
  return <mesh position={position} rotation={rotation} castShadow receiveShadow>
    <primitive object={geometry} attach="geometry" />
    <meshPhysicalMaterial {...materialProps} />
  </mesh>;
}
