import { normalizeFloorFinish } from "../../../../packages/schema/src/room-flooring.js";

// Each swatch uses the same artwork as the room. The images depend on material
// and style only; the physical repeat is set separately for each installation.
const palettes = {
  wood: { natural: "#bf986e", warm: "#d7ba96", cool: "#a79c90", dark: "#795840" },
  ceramic: { natural: "#d7cbb7", warm: "#eddfc7", cool: "#b5bfc4", dark: "#686b70" },
  stone: { natural: "#cbc7bd", warm: "#e0caae", cool: "#b6c0c5", dark: "#6b6b70" },
  terrazzo: { natural: "#c4b9ab", warm: "#dec6b3", cool: "#b4c0c0", dark: "#626265" },
};
const artwork = new Map();

function randomSequence(seed) {
  let state = seed;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function woodGrain(ctx, w, h, random) {
  const knotX = w * (0.18 + random() * 0.67);
  const knotY = h * (0.26 + random() * 0.48);
  for (let i = 0; i < 50; i++) {
    const y = random() * h;
    const bend = (y < knotY ? -1 : 1) * (1 - Math.abs(y - knotY) / h) ** 4 * h * 0.28;
    const wave = (random() - 0.5) * h * 0.14;
    ctx.strokeStyle = i % 3 ? "rgba(63,35,16,0.16)" : "rgba(255,244,211,0.29)";
    ctx.lineWidth = 0.35 + random() * 0.9;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.bezierCurveTo(knotX * 0.65, y + wave, knotX * 0.75, y + bend, knotX, y + bend);
    ctx.bezierCurveTo(knotX + w * 0.16, y + bend, w * 0.9, y + wave, w, y + wave);
    ctx.stroke();
  }
}

function stoneVeins(ctx, w, h, random) {
  for (let i = 0; i < 3; i++) {
    const y = (random() * 1.5 - 0.2) * h;
    const rise = (random() - 0.5) * h;
    const offset = (random() - 0.5) * h * 0.32;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.bezierCurveTo(w * 0.18, y + offset, w * 0.3, y + rise - offset, w * 0.52, y + rise * 0.5);
    ctx.bezierCurveTo(w * 0.73, y + offset, w * 0.88, y + rise + offset, w, y + rise);
    ctx.lineWidth = 2.5 + random() * 3;
    ctx.strokeStyle = "rgba(75,67,61,0.09)";
    ctx.stroke();
    ctx.lineWidth = 0.9;
    ctx.strokeStyle = "rgba(255,253,244,0.52)";
    ctx.stroke();
  }
}

const chips = ["#504f4d", "#f6f2de", "#91765c", "#a6a499", "#ddd2bc"];
function terrazzoChips(ctx, w, h, random) {
  for (let i = 0; i < 160; i++) {
    const x = random() * w, y = random() * h;
    const radius = 0.6 + random() ** 1.7 * 3.7;
    ctx.fillStyle = chips[Math.floor(random() * chips.length)];
    ctx.beginPath();
    ctx.moveTo(x, y - radius);
    ctx.lineTo(x + radius, y - radius * 0.25);
    ctx.lineTo(x + radius * 0.3, y + radius * (0.6 + random()));
    ctx.lineTo(x - radius * (0.4 + random()), y);
    ctx.closePath();
    ctx.fill();
  }
}

function drawPiece(ctx, material, base, x, y, w, h, seed) {
  const random = randomSequence(seed);
  ctx.save();
  ctx.translate(x, y);
  const joint = material === "wood" ? 0.9 : 1.7;
  ctx.beginPath();
  ctx.rect(joint / 2, joint / 2, w - joint, h - joint);
  ctx.clip();
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, w, h);
  const glaze = ctx.createLinearGradient(0, 0, w, h);
  glaze.addColorStop(0, `rgba(255,255,255,${0.05 + random() * 0.13})`);
  glaze.addColorStop(1, `rgba(41,33,27,${0.035 + random() * 0.08})`);
  ctx.fillStyle = glaze;
  ctx.fillRect(0, 0, w, h);
  if (material === "wood") woodGrain(ctx, w, h, random);
  if (material === "stone") stoneVeins(ctx, w, h, random);
  if (material === "terrazzo") terrazzoChips(ctx, w, h, random);
  ctx.restore();
}

function patternArtwork(material, style) {
  const key = material + ":" + style;
  if (artwork.has(key)) return artwork.get(key);
  const canvas = globalThis.document?.createElement("canvas");
  if (!canvas) return null;
  const wood = material === "wood";
  const rows = wood ? 4 : 2, columns = 2;
  canvas.width = wood ? 512 : 256;
  canvas.height = 256;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const w = canvas.width / columns, h = canvas.height / rows;
  const base = palettes[material][style];
  ctx.fillStyle = style === "dark" ? "#39383a" : wood ? "#856c53" : "#98958c";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  for (let row = 0; row < rows; row++) {
    const offset = wood && row % 2 ? 0.5 : 0;
    for (let col = offset ? -1 : 0; col < columns; col++) {
      // The two ends of a staggered board use the same grain across the repeat boundary.
      const board = (col + columns) % columns;
      drawPiece(ctx, material, base, (col + offset) * w, row * h, w, h, 317 + row * 13951 + board * 7229);
    }
  }
  let url;
  const source = { canvas, columns, rows, get url() { return url ??= canvas.toDataURL("image/png"); } };
  artwork.set(key, source);
  return source;
}

export function floorPatternTile(value) {
  const finish = normalizeFloorFinish(value);
  if (!finish) return null;
  const source = patternArtwork(finish.material, finish.style);
  if (!source) return null;
  return {
    canvas: source.canvas,
    widthM: source.columns * finish.lengthCm / 100,
    heightM: source.rows * finish.widthCm / 100,
    get url() { return source.url; },
  };
}
