import {FLOOR_MATERIALS} from "./room-flooring.js";
const simpleFamilies = [
  ["paint", "哑光漆", [["smooth", "平涂", "#e8e5da"], ["linen", "织纹漆", "#d0c7b8", "cross"]]],
  ["lacquer", "烤漆", [["smooth", "光面烤漆", "#efdec8"]]],
  ["cloth", "织物", [["linen", "亚麻", "#c4bea8", "cross"], ["plain", "素布", "#b9aa9d"]]],
  ["metal", "金属", [["plain", "素面", "#abb2b3"], ["brushed", "拉丝", "#aaa9a3", "parallel"]]],
  ["glass", "玻璃", [["clear", "清玻", "#dbe9ec"], ["reeded", "细纹玻璃", "#cbdcda", "reeded"]]],
].map(([id, label, styles]) => ({
  id, label, simple: true, styles: styles.map(([id, label, color, grain]) => ({id, label, color, grain})),
}));

export const SURFACE_MATERIALS = [simpleFamilies[0], ...FLOOR_MATERIALS, ...simpleFamilies.slice(1)];

export const normalizeSurfaceMaterial = material => material === "matte" ? "paint" : material;
export function surfaceBuiltinTextureKey(material, style) {
  const kind = FLOOR_MATERIALS.some(item => item.id === material) ? "floor_texture" : "surface_texture";
  return `builtin:${kind}:${material}:${style}`;
}
