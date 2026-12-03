import { FLOOR_MATERIALS, normalizeFloorFinish } from "../../../../packages/schema/src/room-flooring.js";

const palettes = {
  wood: { natural: "#cba880", warm: "#bd8d58", cool: "#a1978c", dark: "#73513d" },
  ceramic: { natural: "#e5e1da", warm: "#ede0c6", cool: "#aab4bb", dark: "#585c61" },
  stone: { natural: "#d8d3ca", warm: "#d9b998", cool: "#afb8c3", dark: "#535864" },
  terrazzo: { natural: "#cabfac", warm: "#d9bb9f", cool: "#aab8b9", dark: "#505053" },
};
const artwork = new Map();
const MAX_CACHED_PATTERNS = 24;
const liveFinishes = new WeakMap();
const CONTINUOUS_PERIOD_CM = 200;

function randomSequence(seed) {
  let state = seed;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

const grainCuts = {
  oak: { lines: 54, bend: 0.29, wave: 0.12 },
  ash: { lines: 64, bend: 0.13, wave: 0.07 },
  maple: { lines: 72, bend: 0.06, wave: 0.045 },
  jatoba: { lines: 66, bend: 0.19, wave: 0.27 },
  walnut: { lines: 48, bend: 0.36, wave: 0.23 },
  smoked: { lines: 57, bend: 0.21, wave: 0.16 },
  brushed: { lines: 82, bend: 0.1, wave: 0.1 },
  rustic: { lines: 51, bend: 0.48, wave: 0.24 },
};
function woodGrain(ctx, w, h, random, motif) {
  const cut = grainCuts[motif] ?? { lines: 50, bend: 0.28, wave: 0.14 };
  const knotX = w * (0.18 + random() * 0.67);
  const knotY = h * (0.26 + random() * 0.48);
  for (let i = 0; i < cut.lines; i++) {
    const y = random() * h;
    const bend = (y < knotY ? -1 : 1) * (1 - Math.abs(y - knotY) / h) ** 4 * h * cut.bend;
    const wave = (random() - 0.5) * h * cut.wave;
    ctx.strokeStyle = i % 3 ? "rgba(63,35,16,0.16)" : "rgba(255,244,211,0.29)";
    ctx.lineWidth = 0.35 + random() * 0.9;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.bezierCurveTo(knotX * 0.65, y + wave, knotX * 0.75, y + bend, knotX, y + bend);
    ctx.bezierCurveTo(knotX + w * 0.16, y + bend, w * 0.9, y + wave, w, y + wave);
    ctx.stroke();
  }
  if (motif === "rustic") {
    ctx.strokeStyle = "rgba(70,42,23,.29)";
    for (let ring = 1; ring < 4; ring++) {
      ctx.beginPath();
      ctx.ellipse(knotX, knotY, w * 0.018 * ring, h * 0.022 * ring, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
}

function stoneVeins(ctx, w, h, random, colour = "rgba(255,253,244,0.52)", count = 3) {
  for (let i = 0; i < count; i++) {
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
    ctx.strokeStyle = colour;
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
const aggregateProfiles = {
  fine: [400, 1.8], medium: [210, 3.4], coarse: [108, 6.4], mixed: [240, 5.4],
};
function terrazzoChips(ctx, w, h, random, style, motif, colors) {
  const chips = colors ?? terrazzoAggregates[style] ?? terrazzoAggregates.natural;
  const [count, size] = aggregateProfiles[motif] ?? [160, 3.7];
  for (let i = 0; i < count; i++) {
    const x = random() * w, y = random() * h;
    const radius = 0.6 + random() ** (motif === "mixed" ? 3 : 1.7) * size;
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

function mineralGrains(ctx, w, h, random, count, radius, alpha) {
  for (let i = 0; i < count; i++) {
    const x = random() * w, y = random() * h, r = radius * (0.2 + random() * 0.8);
    ctx.fillStyle = i % 3 ? `rgba(58,53,47,${alpha})` : `rgba(255,249,232,${alpha * 1.8})`;
    ctx.beginPath();
    ctx.ellipse(x, y, r * 1.45, r, 0, 0, Math.PI * 2);
    ctx.fill();
  }
}

function boardSurface(ctx, material, entry, motif, w, h, random) {
  if (material === "wood") return woodGrain(ctx, w, h, random, motif);
  if (material === "terrazzo") return terrazzoChips(ctx, w, h, random, entry.id, motif, entry.chips);
  if (material === "stone" && !motif) {
    return entry.id === "warm" ? travertine(ctx, w, h, random) : stoneVeins(ctx, w, h, random);
  }
  switch (motif) {
    case "marble":
      stoneVeins(ctx, w, h, random);
      if (entry.id === "coffee-breccia") {
        ctx.translate(w, 0);
        ctx.rotate(Math.PI / 2);
        stoneVeins(ctx, h, w, random, "rgba(250,230,205,.4)", 6);
      }
      return;
    case "travertine": return travertine(ctx, w, h, random);
    case "limestone": return mineralGrains(ctx, w, h, random, 350, 1.2, 0.14);
    case "granite": return mineralGrains(ctx, w, h, random, 1100, 1.75, 0.36);
    case "quartzite":
      stoneVeins(ctx, w, h, random, "rgba(205,160,76,.82)", 6);
      return mineralGrains(ctx, w, h, random, 460, 0.9, 0.19);
    case "slate":
      ctx.scale(1, 0.25);
      return stoneVeins(ctx, w, h * 4, random);
    case "cement": return mineralGrains(ctx, w, h, random, 680, 1.3, 0.075);
    case "terracotta": return mineralGrains(ctx, w, h, random, 430, 1.65, 0.16);
    case "speckled": return mineralGrains(ctx, w, h, random, 280, 1.28, 0.28);
    // The base glaze already supplies a subtle uninterrupted ceramic finish.
    default: return;
  }
}

function drawPiece(ctx, material, entry, w, h, seed, image) {
  const random = randomSequence(seed);
  ctx.save();
  const joint = material === "wood" ? 0.9 : 1.7;
  ctx.beginPath();
  ctx.rect(joint / 2, joint / 2, w - joint, h - joint);
  ctx.clip();
  if (image) {
    ctx.drawImage(image, 0, 0, w, h);
    ctx.restore();
    return;
  }
  const originalColor = palettes[material]?.[entry.id];
  ctx.fillStyle = originalColor ?? entry.color;
  ctx.fillRect(0, 0, w, h);
  const glaze = ctx.createLinearGradient(0, 0, w, h);
  glaze.addColorStop(0, `rgba(255,255,255,${0.05 + random() * 0.13})`);
  glaze.addColorStop(1, `rgba(41,33,27,${0.035 + random() * 0.08})`);
  ctx.fillStyle = glaze;
  ctx.fillRect(0, 0, w, h);
  boardSurface(ctx, material, entry, originalColor ? undefined : entry.motif, w, h, random);
  ctx.restore();
}

// Coordinates are in centimetres. A board starts at (x,y), extends along
// (ux,uy), then across (vx,vy). This keeps square ends on a herringbone
// installation and puts mitred ends on chevron boards.
export function floorPatternLayout({ material, pattern, lengthCm, widthCm }) {
  const boards = [];
  if (material === "selfLeveling") return { widthCm: CONTINUOUS_PERIOD_CM, heightCm: CONTINUOUS_PERIOD_CM, boards };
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

// Smoothing a periodic lattice keeps both the values and gradients continuous
// across the edges of the image when WebGL and SVG repeat the surface.
function periodicNoise(size, random) {
  const grid = Float32Array.from({ length: size * size }, () => random() * 2 - 1);
  const smooth = t => t * t * (3 - 2 * t);
  const mix = (a, b, t) => a + (b - a) * t;
  return (u, v) => {
    const px = u * size, py = v * size;
    const x = Math.floor(px), y = Math.floor(py);
    const nextX = (x + 1) % size, nextY = (y + 1) % size;
    const fx = smooth(px - x), fy = smooth(py - y);
    const top = mix(grid[y * size + x], grid[y * size + nextX], fx);
    const bottom = mix(grid[nextY * size + x], grid[nextY * size + nextX], fx);
    return mix(top, bottom, fy);
  };
}

function continuousSurface(ctx, size, entry) {
  const mineral = entry.motif === "mineral";
  const random = randomSequence(mineral ? 107 : 307);
  const base = parseInt(entry.color.slice(1), 16);
  const rgb = [base >> 16, (base >> 8) & 255, base & 255];
  const cloud = periodicNoise(4, random), grains = periodicNoise(12, random), fine = periodicNoise(71, random);
  const image = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) / size, v = (y + 0.5) / size;
      const shade = mineral
        ? 6.2 * cloud(u, v) + 3.8 * grains(u, v) + 2.4 * fine(u, v)
        : 2.8 * cloud(u, v) + 1.1 * grains(u, v) + 0.9 * fine(u, v);
      const offset = (y * size + x) * 4;
      for (let c = 0; c < 3; c++) image.data[offset + c] = rgb[c] + shade;
      image.data[offset + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
}

function drawBoardAtlas(canvas, ctx, finish, entry, layout, image) {
  const { material, style } = finish;
  const wood = material === "wood";
  ctx.fillStyle = style === "dark" ? "#39383a" : wood ? "#856c53" : "#98958c";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const brush = document.createElement("canvas");
  brush.width = wood ? 256 : 128;
  brush.height = wood ? 64 : 128;
  const piece = brush.getContext("2d");
  if (!piece) return false;
  // Give each catalogue swatch its own repeatable grain, retaining the seeds
  // of the original sixteen styles used in existing floor plans.
  const seedOffset = palettes[material]?.[style] ? 0 : parseInt(entry.color.slice(1), 16);
  layout.boards.forEach((board, i) => {
    piece.clearRect(0, 0, brush.width, brush.height);
    drawPiece(piece, material, entry, brush.width, brush.height, seedOffset + 317 + i * 7229, image);
    drawWrappedBoard(ctx, brush, board, layout, canvas.width / layout.widthCm, canvas.height / layout.heightCm);
  });
  return true;
}

function patternArtwork(finish, layout, image, tint) {
  const { material, style, pattern } = finish;
  const diagonal = pattern === "herringbone" || pattern === "chevron";
  const aspect = layout.widthCm / layout.heightCm;
  const key = [material, style, pattern, diagonal ? aspect : "", image ? finish.textureId : "", tint].join(":");
  if (artwork.has(key)) {
    const source = artwork.get(key);
    artwork.delete(key);
    artwork.set(key, source);
    return source;
  }
  const canvas = globalThis.document?.createElement("canvas");
  if (!canvas) return null;
  const catalog = FLOOR_MATERIALS.find(item => item.id === material);
  const entry = catalog.styles.find(item => item.id === style);
  if (catalog.continuous) {
    canvas.width = canvas.height = image ? 512 : 128;
  } else {
    canvas.width = diagonal ? Math.max(64, Math.round(512 * Math.min(1, aspect))) : material === "wood" ? 512 : 256;
    canvas.height = diagonal ? Math.max(64, Math.round(512 * Math.min(1, 1 / aspect))) : 256;
  }
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  if (catalog.continuous) {
    if (image) ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    else continuousSurface(ctx, canvas.width, entry);
  } else if (!drawBoardAtlas(canvas, ctx, finish, entry, layout, image)) return null;
  if (tint) {
    ctx.save();
    ctx.globalCompositeOperation = "multiply";
    ctx.fillStyle = tint;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.restore();
  }
  let url;
  const roughness = catalog.continuous ? (entry.motif === "resin" ? 0.34 : 0.76) : undefined;
  const source = { canvas, roughness, get url() { return url ??= canvas.toDataURL("image/png"); } };
  if (artwork.size >= MAX_CACHED_PATTERNS) artwork.delete(artwork.keys().next().value);
  artwork.set(key, source);
  return source;
}

export function floorPatternTile(value, image, tint) {
  const finish = normalizeFloorFinish(value);
  if (!finish) return null;
  if (tint?.toLowerCase() === "#ffffff") tint = undefined;
  const key = [finish.material, finish.style, finish.pattern, finish.lengthCm, finish.widthCm, finish.rotationDeg, image ? finish.textureId : "", tint].join(":");
  const active = liveFinishes.get(value);
  if (active?.key === key) return active.tile;
  const layout = floorPatternLayout(finish);
  const source = patternArtwork(finish, layout, image, tint);
  if (!source) return null;
  const tile = {
    canvas: source.canvas,
    roughness: source.roughness,
    rotationDeg: finish.rotationDeg ?? 0,
    widthM: layout.widthCm / 100,
    heightM: layout.heightCm / 100,
    get url() { return source.url; },
  };
  liveFinishes.set(value, { key, tile });
  return tile;
}
