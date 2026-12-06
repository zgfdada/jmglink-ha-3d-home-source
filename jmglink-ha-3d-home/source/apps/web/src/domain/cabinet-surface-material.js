import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, SRGBColorSpace } from "three";
import { getCabinetFinishStyle } from "../../../../packages/schema/src/cabinet-finishes.js";

const finishes = {
  paint: {roughness: .9, metalness: 0},
  ceramic: {roughness: .36, metalness: 0},
  stone: {roughness: .26, metalness: 0},
  terrazzo: {roughness: .48, metalness: 0},
  selfLeveling: {roughness: .34, metalness: 0},
  cloth: {roughness: .97, metalness: 0},
  glass: {roughness: .1, metalness: 0, opacity: .3, transparent: true},
  matte: { roughness: 0.9, metalness: 0, clearcoat: 0 },
  wood: { roughness: 0.6, metalness: 0, clearcoat: 0.12, clearcoatRoughness: 0.62 },
  lacquer: { roughness: 0.24, metalness: 0, clearcoat: 0.92, clearcoatRoughness: 0.15 },
  metal: { roughness: 0.34, metalness: 0.76, clearcoat: 0 },
};

const surfaceMaps = new Map();
function surfaceShade(motif, u, v) {
  if (motif === "fluted") {
    const ridge = (1 - Math.cos(u * 10)) / 2;
    return 180 + 65 * Math.min(1, ridge * 2) + 4 * Math.sin(u * 29 + Math.sin(v));
  }
  if (motif === "brushed-metal") {
    return 229 + 9 * Math.sin(37 * v + 0.3 * Math.sin(u)) + 5 * Math.sin(19 * v - u);
  }
  if (motif === "walnut") {
    const arch = 3.4 * Math.cos(v) + 1.2 * Math.cos(2 * v - Math.sin(u));
    return 220 + 17 * Math.sin(8 * u + arch) + 9 * Math.sin(17 * u + 1.6 * arch);
  }
  const warp = 0.85 * Math.sin(v) + 0.35 * Math.sin(v * 3 + Math.sin(u));
  const grain = Math.sin(u * 13 + warp) + 0.48 * Math.sin(u * 31 + warp * 2);
  return 227 + 13 * grain - 21 * Math.max(0, grain - 0.6) ** 2;
}

function cabinetSurfaceMap(motif) {
  if (surfaceMaps.has(motif)) return surfaceMaps.get(motif);
  // Paint tints the neutral map. One texture per motif serves every colour and cabinet.
  const size = 128;
  const pixels = new Uint8Array(size * size * 4);
  const turn = 2 * Math.PI;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x * turn / size, v = y * turn / size;
      const shade = Math.round(surfaceShade(motif, u, v));
      const offset = (y * size + x) * 4;
      pixels.set(motif === "brushed-metal" ? [shade, shade, shade, 255] : [shade + 5, shade, shade - 7, 255], offset);
    }
  }
  const grainMap = new DataTexture(pixels, size, size);
  grainMap.colorSpace = SRGBColorSpace;
  grainMap.wrapS = grainMap.wrapT = RepeatWrapping;
  grainMap.magFilter = LinearFilter;
  grainMap.minFilter = LinearMipmapLinearFilter;
  grainMap.generateMipmaps = true;
  grainMap.needsUpdate = true;
  surfaceMaps.set(motif, grainMap);
  return grainMap;
}

export function cabinetSurfaceProps(finish, imageMap) {
  if (finish?.textureId) return {
    ...finishes[finish.material ?? "matte"],
    color: finish.color ?? "#ffffff",
    ...(imageMap && {map: imageMap}),
  };
  const style = getCabinetFinishStyle(finish);
  const material = style?.material ?? finish?.material;
  const color = finish?.color ?? style?.color;
  const motif = style?.motif;
  const hasTexture = material === "wood" || motif === "brushed-metal";
  const texture = hasTexture ? cabinetSurfaceMap(motif ?? "oak") : undefined;
  return {
    ...finishes[material],
    ...(color && { color }),
    ...(texture && { map: texture }),
    ...(motif === "fluted" && { bumpMap: texture, bumpScale: 0.006 }),
  };
}
