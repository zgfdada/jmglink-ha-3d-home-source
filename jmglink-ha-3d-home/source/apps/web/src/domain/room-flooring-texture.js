import { normalizeFloorFinish } from "../../../../packages/schema/src/room-flooring.js";

const palettes = {
  wood: { natural: "#cba880", warm: "#bd8d58", cool: "#a1978c", dark: "#73513d" },
  ceramic: { natural: "#e5e1da", warm: "#ede0c6", cool: "#aab4bb", dark: "#585c61" },
  stone: { natural: "#d8d3ca", warm: "#d9b998", cool: "#afb8c3", dark: "#535864" },
  terrazzo: { natural: "#cabfac", warm: "#d9bb9f", cool: "#aab8b9", dark: "#505053" },
};
const artwork = new Map();
const MAX_CACHED_PATTERNS = 24;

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

function travertine(ctx, w, h, random) {
  for (let i = 0; i < 12; i++) {
    const y = h * random();
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.bezierCurveTo(w * 0.4, y - 3, w * 0.7, y + 4, w, y + 2);
    ctx.lineWidth = 1 + 2 * random();
    ctx.strokeStyle = i % 2 ? "rgba(123,91,61,.12)" : "rgba(255,245,221,.25)";
    ctx.stroke();
  }
  ctx.fillStyle = "rgba(103,75,48,.22)";
  for (let i = 0; i < 50; i++) {
    ctx.beginPath();
    ctx.ellipse(w * random(), h * random(), 0.5 + random() * 2, 0.4 + random(), 0, 0, Math.PI * 2);
    ctx.fill();
  }
}

const terrazzoAggregates = {
  natural: ["#8c826d", "#f6f2de", "#bfa381", "#a6a499", "#ddd2bc"],
  warm: ["#a36852", "#f4dcbb", "#997760", "#b98e74", "#dfc0a5"],
  cool: ["#596c72", "#e7eae3", "#92a7a9", "#7e888b", "#b7bab4"],
  dark: ["#c3c5bc", "#dee0d4", "#b3987b", "#767c79", "#85877c"],
};
function terrazzoChips(ctx, w, h, random, style) {
  const chips = terrazzoAggregates[style];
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

function drawPiece(ctx, material, style, w, h, seed) {
  const random = randomSequence(seed);
  ctx.save();
  const joint = material === "wood" ? 0.9 : 1.7;
  ctx.beginPath();
  ctx.rect(joint / 2, joint / 2, w - joint, h - joint);
  ctx.clip();
  ctx.fillStyle = palettes[material][style];
  ctx.fillRect(0, 0, w, h);
  const glaze = ctx.createLinearGradient(0, 0, w, h);
  glaze.addColorStop(0, `rgba(255,255,255,${0.05 + random() * 0.13})`);
  glaze.addColorStop(1, `rgba(41,33,27,${0.035 + random() * 0.08})`);
  ctx.fillStyle = glaze;
  ctx.fillRect(0, 0, w, h);
  if (material === "wood") woodGrain(ctx, w, h, random);
  if (material === "stone") {
    if (style === "warm") travertine(ctx, w, h, random);
    else stoneVeins(ctx, w, h, random);
  }
  if (material === "terrazzo") terrazzoChips(ctx, w, h, random, style);
  ctx.restore();
}

// Coordinates are in centimetres. A board starts at (x,y), extends along
// (ux,uy), then across (vx,vy). This keeps square ends on a herringbone
// installation and puts mitred ends on chevron boards.
export function floorPatternLayout({ material, pattern, lengthCm, widthCm }) {
  const boards = [];
  function board(x, y, ux, uy, vx, vy) {
    boards.push({ x, y, ux, uy, vx, vy });
  }
  if (pattern === "herringbone" || pattern === "chevron") {
    const l = lengthCm * Math.SQRT1_2;
    const w = widthCm * Math.SQRT1_2;
    for (let row = 0; row < 2; row++) {
      const y = row * 2 * w;
      if (pattern === "herringbone") {
        board(0, y, l, -l, w, w);
        board(l, y - l, l, l, w, -w);
      } else {
        board(0, y, l, -l, 0, 2 * w);
        board(l, y - l, l, l, 0, 2 * w);
      }
    }
    return { widthCm: 2 * l, heightCm: 4 * w, boards };
  }
  const rows = material === "wood" ? 4 : 2;
  for (let row = 0; row < rows; row++) {
    const offset = pattern === "staggered" && row % 2 ? 0.5 : 0;
    for (let col = 0; col < 2; col++) {
      board((col + offset) * lengthCm, row * widthCm, lengthCm, 0, 0, widthCm);
    }
  }
  return { widthCm: 2 * lengthCm, heightCm: rows * widthCm, boards };
}

// Draw all periodic images that intersect the atlas, including both halves
// of any board cut by its edge. A long diagonal plank can cross many rows.
function drawWrappedBoard(ctx, brush, board, layout, sx, sy) {
  const { x, y, ux, uy, vx, vy } = board;
  const { widthCm, heightCm } = layout;
  const xMin = x + Math.min(0, ux) + Math.min(0, vx);
  const xMax = x + Math.max(0, ux) + Math.max(0, vx);
  const yMin = y + Math.min(0, uy) + Math.min(0, vy);
  const yMax = y + Math.max(0, uy) + Math.max(0, vy);
  for (let row = Math.floor(-yMax / heightCm) + 1; row < 1 - yMin / heightCm; row++) {
    for (let col = Math.floor(-xMax / widthCm) + 1; col < 1 - xMin / widthCm; col++) {
      ctx.setTransform(ux * sx / brush.width, uy * sy / brush.width,
        vx * sx / brush.height, vy * sy / brush.height,
        (x + col * widthCm) * sx, (y + row * heightCm) * sy);
      ctx.drawImage(brush, 0, 0);
    }
  }
}

function patternArtwork(finish, layout) {
  const { material, style, pattern } = finish;
  const diagonal = pattern === "herringbone" || pattern === "chevron";
  const aspect = layout.widthCm / layout.heightCm;
  const key = [material, style, pattern, diagonal ? aspect : ""].join(":");
  if (artwork.has(key)) {
    const source = artwork.get(key);
    artwork.delete(key);
    artwork.set(key, source);
    return source;
  }
  const canvas = globalThis.document?.createElement("canvas");
  if (!canvas) return null;
  const wood = material === "wood";
  canvas.width = diagonal ? Math.max(64, Math.round(512 * Math.min(1, aspect))) : wood ? 512 : 256;
  canvas.height = diagonal ? Math.max(64, Math.round(512 * Math.min(1, 1 / aspect))) : 256;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.fillStyle = style === "dark" ? "#39383a" : wood ? "#856c53" : "#98958c";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const brush = document.createElement("canvas");
  brush.width = wood ? 256 : 128;
  brush.height = wood ? 64 : 128;
  const piece = brush.getContext("2d");
  if (!piece) return null;
  layout.boards.forEach((board, i) => {
    piece.clearRect(0, 0, brush.width, brush.height);
    drawPiece(piece, material, style, brush.width, brush.height, 317 + i * 7229);
    drawWrappedBoard(ctx, brush, board, layout, canvas.width / layout.widthCm, canvas.height / layout.heightCm);
  });
  let url;
  const source = { canvas, get url() { return url ??= canvas.toDataURL("image/png"); } };
  if (artwork.size >= MAX_CACHED_PATTERNS) artwork.delete(artwork.keys().next().value);
  artwork.set(key, source);
  return source;
}

export function floorPatternTile(value) {
  const finish = normalizeFloorFinish(value);
  if (!finish) return null;
  const layout = floorPatternLayout(finish);
  const source = patternArtwork(finish, layout);
  if (!source) return null;
  return {
    canvas: source.canvas,
    widthM: layout.widthCm / 100,
    heightM: layout.heightCm / 100,
    get url() { return source.url; },
  };
}
