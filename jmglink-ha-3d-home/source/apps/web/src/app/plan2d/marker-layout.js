/* Floor-coordinate anchors, with screen-pixel offsets and visible icon sizes. */
const valid = Number.isFinite,
  list = (value) => (Array.isArray(value) ? value : []);
const centerCache = new WeakMap();
function inside(x, y, poly) {
  let v = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [a, b] = poly[j],
      [c, d] = poly[i];
    if (b > y !== d > y && x < a + ((c - a) * (y - b)) / (d - b)) v = !v;
  }
  return v;
}
function clearance(x, y, poly) {
  let best = Infinity;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [a, b] = poly[j],
      [c, d] = poly[i],
      dx = c - a,
      dy = d - b;
    const t = Math.max(0, Math.min(1, ((x - a) * dx + (y - b) * dy) / (dx * dx + dy * dy || 1)));
    const ex = x - a - dx * t,
      ey = y - b - dy * t;
    best = Math.min(best, ex * ex + ey * ey);
  }
  return Math.sqrt(best);
}
function visualCenter(poly) {
  if (!poly || poly.length < 3) return null;
  if (centerCache.has(poly)) return centerCache.get(poly);
  const ys = new Set();
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity;
  for (const p of poly) {
    if (!Array.isArray(p) || !valid(p[0]) || !valid(p[1])) return null;
    const [x, y] = p;
    x0 = Math.min(x, x0);
    x1 = Math.max(x, x1);
    y0 = Math.min(y, y0);
    y1 = Math.max(y, y1);
    ys.add(y);
  }
  const w = x1 - x0,
    h = y1 - y0,
    cx = x0 + w / 2,
    cy = y0 + h / 2;
  if (!w || !h) return null;
  // Scanline intervals also produce interior candidates in an extremely
  // narrow diagonal wing or an L whose bounding-box centre lies outside.
  const levels = new Set([cy]),
    sorted = [...ys].sort((a, b) => a - b);
  for (let i = 1; i < sorted.length; i++) levels.add(sorted[i - 1] + (sorted[i] - sorted[i - 1]) / 2);
  for (let i = 0; i < 24; i++) levels.add(y0 + (h * (i + 0.5)) / 24);
  let winner = null,
    score = -Infinity;
  function consider(x, y) {
    const r = clearance(x, y, poly);
    const s = r - Math.min(w, h) * 0.07 * Math.hypot((x - cx) / w, (y - cy) / h);
    if (r > 0 && s > score) {
      winner = { x, y, clearance: r };
      score = s;
    }
  }
  for (const y of levels) {
    const cuts = [];
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [a, b] = poly[j],
        [c, d] = poly[i];
      if (b > y !== d > y) cuts.push(a + ((c - a) * (y - b)) / (d - b));
    }
    cuts.sort((a, b) => a - b);
    for (let i = 0; i + 1 < cuts.length; i += 2) {
      const a = cuts[i],
        b = cuts[i + 1];
      if (!(b > a)) continue;
      for (let k = 1; k < 16; k++) consider(a + ((b - a) * k) / 16, y);
    }
  }
  if (winner) {
    // Refine after the bounded scan, avoiding an arbitrary grid snap.
    let step = Math.min(w, h) / 18;
    for (let k = 0; k < 8; k++, step /= 2) {
      const { x, y } = winner;
      for (const [a, b] of directions) {
        const X = x + a * step,
          Y = y + b * step;
        if (inside(X, Y, poly)) consider(X, Y);
      }
    }
  }
  centerCache.set(poly, winner);
  return winner;
}
const directions = [
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
  [-0.7071, -0.7071],
  [0.7071, -0.7071],
  [-0.7071, 0.7071],
  [0.7071, 0.7071],
  [-0.3827, -0.9239],
  [0.3827, -0.9239],
  [-0.3827, 0.9239],
  [0.3827, 0.9239],
  [-0.9239, -0.3827],
  [0.9239, -0.3827],
  [-0.9239, 0.3827],
  [0.9239, 0.3827],
];
// A marker can be inserted or shrink. Querying the old larger cells after
// a shrink is conservative, as the exact overlap check uses current sizes.
class Index {
  constructor() {
    this.cells = new Map();
  }
  cellsFor(x, y, w, h, visit) {
    const size = 36;
    for (let i = Math.floor((x - w) / size); i <= Math.floor((x + w) / size); i++)
      for (let j = Math.floor((y - h) / size); j <= Math.floor((y + h) / size); j++) visit(i + "|" + j);
  }
  add(item, x, y, w, h) {
    this.cellsFor(x, y, w, h, (key) => {
      let cell = this.cells.get(key);
      if (!cell) this.cells.set(key, (cell = []));
      cell.push(item);
    });
  }
  near(x, y, w, h) {
    const found = new Set();
    this.cellsFor(x, y, w, h, (key) => {
      for (const n of this.cells.get(key) || []) if (!n.hidden) found.add(n);
    });
    return [...found];
  }
}
function intersects(g, x, y, r) {
  if (g.rect) {
    const dx = Math.max(0, Math.abs(x - g.sx) - g.hw),
      dy = Math.max(0, Math.abs(y - g.sy) - g.hh);
    return dx * dx + dy * dy < (r + 1) * (r + 1);
  }
  const dx = g.sx - x,
    dy = g.sy - y;
  return dx * dx + dy * dy < (g.clearance + r + 1) * (g.clearance + r + 1);
}
// Fit larger phone icons into the space left after placement. Each icon keeps
// its reserved spacing and can use up to half the gap to a neighbour.
function fitPhoneIcons(placed, index, roomId) {
  const maxRadius = roomId ? 14 : 11, fillRatio = 0.9;
  const reach = (2 * maxRadius) / fillRatio + 1;
  for (const g of placed) {
    let radius = maxRadius;
    for (const h of index.near(g.sx, g.sy, reach, reach)) {
      if (g === h) continue;
      const dx = Math.max(0, Math.abs(g.sx - h.sx) - (h.hw ?? 0)),
        dy = Math.max(0, Math.abs(g.sy - h.sy) - (h.hh ?? 0));
      const gap = Math.hypot(dx, dy) - 1;
      const space = h.rect ? gap : Math.min(gap / 2, gap - h.clearance);
      radius = Math.min(radius, space * fillRatio);
    }
    g.radius = Math.max(g.radius, g.clearance * fillRatio, radius);
  }
}
function planMarkerLayout(options = {}) {
  const { items, rooms, polygons, roomId, narrow } = options;
  const px = valid(options.px) && options.px > 0 ? options.px : 1,
    theta = ((options.angle || 0) * Math.PI) / 180;
  const c = Math.cos(theta),
    s = Math.sin(theta);
  const defaults = roomId
    ? { radius: narrow ? 10 : 12, clearance: narrow ? 15 : 16 }
    : { radius: narrow ? 7.5 : 9, clearance: narrow ? 10 : 11 };
  const minGapAcrossRooms = narrow ? 13 : 6;
  const screen = (x, y) => [(x * c - y * s) * px, (x * s + y * c) * px];
  const polygon = (id) => (polygons?.get ? polygons.get(id) : polygons?.[id]);
  const roomShapes = new Map();
  for (const r of list(rooms)) {
    const poly = polygon(r.id) || r.polygon;
    if (poly?.length >= 3) roomShapes.set(r.id, { poly, center: visualCenter(poly) });
  }
  const norm = (id) => id ?? null;
  const anchors = [],
    byAnchor = new Map();
  for (const item of list(items)) {
    if (
      !item ||
      item.positioned === false ||
      !valid(item.x) ||
      !valid(item.y) ||
      (roomId != null && item.roomId !== roomId)
    )
      continue;
    const rid = norm(item.roomId),
      shape = roomShapes.get(rid),
      climate = item.kind === "climate" && !item.fixture;
    const center = !narrow && climate && shape?.center,
      x = center ? center.x : item.x,
      y = center ? center.y : item.y;
    // Desktop climate controls can use the room centre. A phone projects each
    // placement from its own X/Z, even when the map is rotated or zoomed.
    const key = JSON.stringify([rid, x, y, climate]);
    let g = byAnchor.get(key);
    if (!g) {
      const [ax, ay] = screen(x, y);
      g = {
        items: [],
        x,
        y,
        dx: 0,
        dy: 0,
        roomId: rid,
        hasClimate: climate,
        radius: defaults.radius,
        clearance: defaults.clearance,
        ax,
        ay,
        sx: ax,
        sy: ay,
        shape,
        order: anchors.length,
      };
      anchors.push(g);
      byAnchor.set(key, g);
    }
    g.items.push(item);
  }
  const placed = [],
    index = new Index();
  const offsets = list(options.labels).map(() => ({ dx: 0, dy: 0, hidden: false }));
  function place(g, dx = 0, dy = 0) {
    g.dx = dx;
    g.dy = dy;
    g.sx = g.ax + dx;
    g.sy = g.ay + dy;
    placed.push(g);
    index.add(g, g.sx, g.sy, g.clearance + 1, g.clearance + 1);
  }
  function blockers(g, dx = 0, dy = 0) {
    const x = g.ax + dx,
      y = g.ay + dy;
    return index
      .near(x, y, g.clearance + 1, g.clearance + 1)
      .filter((t) => intersects(t, x, y, g.clearance));
  }
  function centreFits(g, dx, dy) {
    if (!g.shape?.center) return true;
    const x = g.x + (dx * c + dy * s) / px,
      y = g.y + (-dx * s + dy * c) / px;
    if (!inside(x, y, g.shape.poly)) return false;
    const guard = Math.min((g.radius * 0.36) / px, g.shape.center.clearance * 0.55);
    return clearance(x, y, g.shape.poly) >= guard;
  }
  function hideLabel(label) {
    label.hidden = true;
    offsets[label.i].hidden = true;
  }
  function combine(receiver, g) {
    for (const item of g.items) receiver.items.push(item);
    receiver.hasClimate = receiver.hasClimate || g.hasClimate;
  }
  // When several devices share a screen position, use a real device as the
  // stack's anchor. Prefer a distinct appliance over a generic lamp symbol.
  if (narrow) {
    const priority = g => g.hasClimate ? 0 : g.items.some(item => item.kind !== "light") ? 1 : 2;
    anchors.sort((a, b) => priority(a) - priority(b));
  }
  const movable = [];
  for (const g of anchors) {
    if (!narrow && !g.items.some((item) => item.kind === "light")) {
      movable.push(g);
      continue;
    }
    const conflicts = blockers(g).map((other) => ({
      other,
      gap: Math.hypot(other.sx - g.sx, other.sy - g.sy),
    }));
    // If even the faces touch, use one selectable stack until the map is
    // enlarged. A shared location must never silently toggle the first lamp.
    const stack = conflicts
      .filter(({ other, gap }) => gap < minGapAcrossRooms ||
        (other.roomId === g.roomId && gap < other.radius + g.radius + 1))
      .sort((a, b) => a.gap - b.gap)[0];
    if (stack) {
      combine(stack.other, g);
      continue;
    }
    // Use the available spacing without moving either icon.
    for (const { other, gap } of conflicts) {
      const limit = (gap - 1) / 2;
      for (const pin of [other, g]) {
        pin.clearance = Math.min(pin.clearance, limit);
        pin.radius = Math.min(pin.radius, pin.clearance);
      }
    }
    place(g);
  }
  const pinned = new Set();
  for (const g of movable) {
    if (g.hasClimate && !blockers(g).length) {
      place(g);
      pinned.add(g);
    }
  }
  function labelFits(r, x, y) {
    return !index.near(x, y, r.hw + 1, r.hh + 1).some((n) => {
      if (n.rect) return Math.abs(x - n.sx) < r.hw + n.hw + 1 && Math.abs(y - n.sy) < r.hh + n.hh + 1;
      return intersects({ rect: true, sx: x, sy: y, hw: r.hw, hh: r.hh }, n.sx, n.sy, n.clearance);
    });
  }
  for (const [i, l] of list(options.labels).entries()) {
    if (!l || !valid(l.x) || !valid(l.y)) continue;
    const w = l.width ?? l.w,
      h = l.height ?? l.h;
    if (!(w > 0 && h > 0 && valid(w) && valid(h))) continue;
    const [ax, ay] = screen(l.x, l.y),
      shape = roomShapes.get(l.roomId ?? l.id);
    const label = { rect: true, i, hw: Math.min(w / 2, 300), hh: Math.min(h / 2, 64) };
    const baseDx = valid(l.dx) ? l.dx : 0,
      baseDy = valid(l.dy) ? l.dy : 0;
    const candidates = [[0, 0]];
    for (const d of [
      label.hh + defaults.clearance + 3,
      label.hw + defaults.clearance + 4,
      Math.max(label.hw, label.hh) + defaults.clearance + 9,
      Math.max(label.hw, label.hh) + defaults.clearance + 18,
      Math.max(label.hw, label.hh) + defaults.clearance + 28,
    ])
      for (const [a, b] of [[0, -1], [0, 1], [-1, 0], [1, 0], ...directions.slice(4)])
        candidates.push([a * d, b * d]);
    let fits = false;
    for (const [a, b] of candidates) {
      const dx = baseDx + a,
        dy = baseDy + b,
        x = ax + dx,
        y = ay + dy;
      if (
        shape?.center &&
        !inside(l.x + (dx * c + dy * s) / px, l.y + (-dx * s + dy * c) / px, shape.poly)
      )
        continue;
      if (!labelFits(label, x, y)) continue;
      label.sx = x;
      label.sy = y;
      index.add(label, x, y, label.hw + 1, label.hh + 1);
      offsets[i] = { dx, dy, hidden: false };
      fits = true;
      break;
    }
    if (!fits) offsets[i].hidden = true;
  }
  const pending = [];
  // Air conditioners prefer the centre, but must yield to real fixtures.
  movable.sort((a, b) => Number(b.hasClimate) - Number(a.hasClimate));
  for (const g of movable) {
    if (pinned.has(g)) continue;
    if (!blockers(g).length) place(g);
    else pending.push(g);
  }
  for (const g of pending) {
    const conflicts = blockers(g);
    const almost = conflicts.find(
      (h) =>
        !h.rect &&
        h.roomId === g.roomId &&
        !g.hasClimate && !h.hasClimate &&
        Math.hypot(h.ax - g.ax, h.ay - g.ay) < Math.max(1, g.clearance * 0.3),
    );
    if (almost) {
      combine(almost, g);
      continue;
    }
    let finished = false;
    const distances = [0.65, 1.2, 1.8, 2.25, 2.8];
    for (const factor of distances) {
      const distance = factor * g.clearance;
      for (const [a, b] of directions) {
        const dx = a * distance,
          dy = b * distance;
        if (!centreFits(g, dx, dy) || blockers(g, dx, dy).length) continue;
        place(g, dx, dy);
        finished = true;
        break;
      }
      if (finished) break;
    }
    if (finished) continue;
    // Keep local placements and short leaders before aggregating. A fallback
    // cluster stays with its room even when labels occupied the free space.
    const near = index.near(g.ax, g.ay, g.clearance * 4 + 1, g.clearance * 4 + 1);
    const local = near.filter((h) => !h.rect && h.roomId === g.roomId);
    if (local.length) {
      local.sort(
        (a, b) =>
          Number(a.hasClimate) - Number(b.hasClimate) ||
          Math.hypot(a.sx - g.ax, a.sy - g.ay) - Math.hypot(b.sx - g.ax, b.sy - g.ay),
      );
      combine(local[0], g);
      continue;
    }
    for (const label of conflicts.filter((h) => h.rect)) hideLabel(label);
    const circles = blockers(g).filter((h) => !h.rect);
    if (!circles.length) {
      place(g);
      continue;
    }
    // Distinct rooms on a tiny viewport can have less than one icon's gap.
    // Keep their source anchors with the available diameter. When even a
    // visible disc cannot fit, keep every item in one selectable stack.
    const nearest = circles.reduce((a, b) =>
      Math.hypot(a.sx - g.ax, a.sy - g.ay) < Math.hypot(b.sx - g.ax, b.sy - g.ay) ? a : b,
    );
    const minGap = Math.min(...circles.map((n) => Math.hypot(n.sx - g.ax, n.sy - g.ay)));
    if (minGap < minGapAcrossRooms) {
      combine(nearest, g);
      continue;
    }
    for (const n of circles) {
      const limit = (Math.hypot(n.sx - g.ax, n.sy - g.ay) - 1) / 2;
      n.clearance = Math.min(n.clearance, limit);
      n.radius = Math.min(n.radius, n.clearance * 0.85);
      g.clearance = Math.min(g.clearance, limit);
      g.radius = Math.min(g.radius, g.clearance * 0.85);
    }
    place(g);
  }
  if (narrow) fitPhoneIcons(placed, index, roomId);
  const result = placed
    .sort((a, b) => a.order - b.order)
    .map(({ items, x, y, dx, dy, radius, hasClimate }) => ({
      items,
      x,
      y,
      dx,
      dy,
      radius,
      hasClimate,
    }));
  Object.defineProperty(result, "labelOffsets", { value: offsets });
  return result;
}
export { planMarkerLayout };
