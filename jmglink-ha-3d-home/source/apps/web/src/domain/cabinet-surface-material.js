import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, SRGBColorSpace } from "three";

const finishes = {
  matte: { roughness: 0.9, metalness: 0, clearcoat: 0 },
  wood: { roughness: 0.6, metalness: 0, clearcoat: 0.12, clearcoatRoughness: 0.62 },
  lacquer: { roughness: 0.24, metalness: 0, clearcoat: 0.92, clearcoatRoughness: 0.15 },
  metal: { roughness: 0.34, metalness: 0.76, clearcoat: 0 },
};

let grainMap;
function cabinetWoodGrain() {
  if (grainMap) return grainMap;
  // A neutral, seamless grain map can be tinted independently on any panel.
  const size = 128;
  const pixels = new Uint8Array(size * size * 4);
  const turn = 2 * Math.PI;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x * turn / size, v = y * turn / size;
      const warp = 0.85 * Math.sin(v) + 0.35 * Math.sin(v * 3 + Math.sin(u));
      const grain = Math.sin(u * 13 + warp) + 0.48 * Math.sin(u * 31 + warp * 2);
      const shade = Math.round(227 + 13 * grain - 21 * Math.max(0, grain - 0.6) ** 2);
      const offset = (y * size + x) * 4;
      pixels.set([shade + 5, shade, shade - 7, 255], offset);
    }
  }
  grainMap = new DataTexture(pixels, size, size);
  grainMap.colorSpace = SRGBColorSpace;
  grainMap.wrapS = grainMap.wrapT = RepeatWrapping;
  grainMap.magFilter = LinearFilter;
  grainMap.minFilter = LinearMipmapLinearFilter;
  grainMap.generateMipmaps = true;
  grainMap.needsUpdate = true;
  return grainMap;
}

export function cabinetSurfaceProps(finish) {
  const preset = finishes[finish?.material];
  return {
    ...preset,
    ...(finish?.color && { color: finish.color }),
    ...(finish?.material === "wood" && { map: cabinetWoodGrain() }),
  };
}
