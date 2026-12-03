import {FLOOR_MATERIALS} from "../../../../packages/schema/src/room-flooring.js";
import {floorPatternTile} from "./room-flooring-texture.js";

const simpleFamilies = [
  ["paint", "哑光漆", [["smooth", "平涂", "#e8e5da"], ["linen", "织纹漆", "#d0c7b8", "cross"]]],
  ["cloth", "织物", [["linen", "亚麻", "#c4bea8", "cross"], ["plain", "素布", "#b9aa9d"]]],
  ["metal", "金属", [["plain", "素面", "#abb2b3"], ["brushed", "拉丝", "#aaa9a3", "parallel"]]],
  ["glass", "玻璃", [["clear", "清玻", "#dbe9ec"], ["reeded", "细纹玻璃", "#cbdcda", "reeded"]]],
].map(([id, label, styles]) => ({
  id, label, simple: true, styles: styles.map(([id, label, color, grain]) => ({id, label, color, grain})),
}));

export const SURFACE_MATERIALS = [simpleFamilies[0], ...FLOOR_MATERIALS, ...simpleFamilies.slice(1)];

function simpleTile(style) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = style.color;
  ctx.fillRect(0, 0, 128, 128);
  if (style.grain) {
    ctx.fillStyle = "rgba(50,45,39,.13)";
    for (let p = 0; p < 128; p += style.grain === "reeded" ? 8 : 4) {
      if (style.grain !== "parallel") ctx.fillRect(p, 0, 1, 128);
      if (style.grain !== "reeded") ctx.fillRect(0, p, 128, 1);
    }
  }
  return {canvas, widthM: .65, heightM: .65};
}

// Keep the original RGB artwork intact. A neutral relief map lets a custom
// colour retain grain contrast without multiplying two unrelated hues.
export function sampleSurfaceCanvas(source, defaultColor) {
  const canvas = document.createElement("canvas");
  canvas.width = source.width;
  canvas.height = source.height;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(source, 0, 0);
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const data = pixels.data;
  const rgb = [0, 0, 0];
  for (let i = 0; i < data.length; i += 4) {
    for (let c = 0; c < 3; c++) rgb[c] += data[i + c];
  }
  const average = rgb.map(sum => sum / (data.length / 4));
  const luminance = (r,g,b) => .2126*r + .7152*g + .0722*b;
  const mean = luminance(...average);
  for (let i = 0; i < data.length; i += 4) {
    const gray = Math.max(20, Math.min(255, 235 + 2*(luminance(data[i],data[i+1],data[i+2]) - mean)));
    data[i] = data[i+1] = data[i+2] = gray;
  }
  ctx.putImageData(pixels, 0, 0);
  return {tintCanvas: canvas, base: defaultColor ?? "#" + average.map(v => Math.round(v).toString(16).padStart(2,"0")).join("")};
}

const samples = new Map();
export function surfacePatternTile(material, styleId) {
  const key = material + "/" + styleId;
  if (samples.has(key)) return samples.get(key);
  const family = SURFACE_MATERIALS.find(item => item.id === material);
  const style = family?.styles.find(item => item.id === styleId);
  if (!style) return null;
  const tile = family.simple ? simpleTile(style) : floorPatternTile({material,style:styleId});
  if (!tile) return null;
  let sample;
  const getSample = () => sample ??= sampleSurfaceCanvas(tile.canvas, style.color);
  const entry = {
    canvas: tile.canvas, widthM: tile.widthM, heightM: tile.heightM,
    get base() { return style.color ?? getSample().base; },
    get tintCanvas() { return getSample().tintCanvas; },
  };
  if (samples.size >= 24) samples.delete(samples.keys().next().value);
  samples.set(key, entry);
  return entry;
}
