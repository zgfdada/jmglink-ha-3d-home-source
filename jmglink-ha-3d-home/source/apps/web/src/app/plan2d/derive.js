/* Derive a standalone, display-only floor from project metre coordinates. */
const list = (a) => (Array.isArray(a) ? a : []);
const finite = Number.isFinite;
const point = (p) => Array.isArray(p) && finite(p[0]) && finite(p[1]);
const position = (p) => (Array.isArray(p) && finite(p[0]) && finite(p[2]) ? [p[0], p[2]] : null);
const txt = (v, fallback = "") => (typeof v === "string" && v.trim() ? v.trim() : fallback);
const modelNames = {
  ceiling: "吸顶灯",
  ceiling_round: "圆形吸顶灯",
  ceiling_panel: "平板灯",
  downlight: "筒灯",
  wall_sconce: "壁灯",
  floor_lamp: "落地灯",
  strip: "灯带",
  chandelier: "吊灯",
};
const clamp = (n, low, high) => Math.min(high, Math.max(low, n));
function boundsOf(points) {
  let x = Infinity,
    y = Infinity,
    x2 = -Infinity,
    y2 = -Infinity;
  for (const [a, b] of points) {
    x = Math.min(x, a);
    y = Math.min(y, b);
    x2 = Math.max(x2, a);
    y2 = Math.max(y2, b);
  }
  return [x, y, x2 - x, y2 - y];
}
function areaOf(poly) {
  // Translating first retains precision for drawings far from the origin.
  const [ox, oy] = poly[0];
  let sum = 0;
  for (let i = 1; i < poly.length - 1; i++) {
    const [x, y] = poly[i],
      [a, b] = poly[i + 1];
    sum += (x - ox) * (b - oy) - (y - oy) * (a - ox);
  }
  return Math.abs(sum) / 2;
}
function inside(p, poly) {
  let yes = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [x, y] = poly[i],
      [a, b] = poly[j];
    if (y > p[1] !== b > p[1] && p[0] < ((a - x) * (p[1] - y)) / (b - y) + x) yes = !yes;
  }
  return yes;
}
function edgeDistance(p, poly) {
  let closest = Infinity;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [x, y] = poly[j],
      [a, b] = poly[i],
      dx = a - x,
      dy = b - y;
    const t = clamp(((p[0] - x) * dx + (p[1] - y) * dy) / (dx * dx + dy * dy || 1), 0, 1);
    closest = Math.min(closest, Math.hypot(p[0] - x - t * dx, p[1] - y - t * dy));
  }
  return closest;
}
function interiorLabel(poly, lamps) {
  const [x, y, w, h] = boundsOf(poly);
  const unit = Math.min(w, h),
    cx = x + w / 2,
    cy = y + h / 2;
  const levels = new Set();
  for (let i = 0; i < 18; i++) levels.add(y + ((i + 0.5) * h) / 18);
  // Each gap between vertex heights has constant edge connectivity, including
  // very thin or diagonal rooms that a rectangular sampling grid can miss.
  const heights = [...new Set(poly.map((p) => p[1]))].sort((a, b) => a - b);
  for (let i = 1; i < heights.length; i++) levels.add((heights[i] + heights[i - 1]) / 2);
  levels.add(cy);
  let best = null,
    score = -Infinity;
  for (const sy of levels) {
    const cut = [];
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [ax, ay] = poly[j],
        [bx, by] = poly[i];
      if (ay > sy !== by > sy) cut.push(ax + ((sy - ay) * (bx - ax)) / (by - ay));
    }
    cut.sort((a, b) => a - b);
    for (let i = 0; i + 1 < cut.length; i += 2) {
      const lo = cut[i],
        hi = cut[i + 1];
      if (hi <= lo) continue;
      for (let k = 1; k < 16; k++) {
        const px = lo + ((hi - lo) * k) / 16,
          p = [px, sy];
        const clear = edgeDistance(p, poly);
        if (!(clear > 0)) continue;
        let gap = Infinity;
        for (const lamp of lamps) gap = Math.min(gap, Math.hypot(px - lamp.x, sy - lamp.y));
        // Cap the influence of distant lamps. In a long hallway prefer the centre.
        const centerBias = unit * 0.06 * Math.hypot((px - cx) / w, (sy - cy) / h);
        const s = Math.min(clear, gap * 0.84) + clear * 0.15 - centerBias;
        if (s > score) {
          score = s;
          best = { x: px, y: sy, clear };
        }
      }
    }
  }
  return best;
}
function furniturePoints(item) {
  if (!point(item.position)) return [];
  const w = finite(item.width) ? Math.abs(item.width) : 0.5,
    d = finite(item.depth) ? Math.abs(item.depth) : 0.5;
  const angle = finite(item.rotation) ? item.rotation : 0,
    c = Math.cos(angle),
    s = Math.sin(angle);
  const raw = [];
  for (const seg of list(item.cabinetSegments)) {
    if (point(seg?.start)) raw.push(seg.start);
    if (point(seg?.end)) raw.push(seg.end);
  }
  if (raw.length < 6 || item.kind !== "cabinet")
    raw.push([-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]);
  return raw.map(([a, b]) => [item.position[0] + a * c - b * s, item.position[1] + a * s + b * c]);
}
function structurePoints(floor) {
  const points = [],
    indexed = new Map();
  for (const wall of list(floor.walls)) {
    if (!wall || wall.virtual || !point(wall.start) || !point(wall.end)) continue;
    const r = finite(wall.thickness) ? Math.abs(wall.thickness) / 2 : 0.07;
    for (const [a, b] of [wall.start, wall.end]) points.push([a - r, b - r], [a + r, b + r]);
    indexed.set(wall.id, wall);
  }
  for (const door of list(floor.openings)) {
    if (!door || door.type !== "door" || !door.hasLeaf || !finite(door.offset) || !(door.width > 0))
      continue;
    const wall = indexed.get(door.wallId);
    if (!wall) continue;
    const [x, y] = wall.start,
      dx = wall.end[0] - x,
      dy = wall.end[1] - y,
      len = Math.hypot(dx, dy);
    if (!len) continue;
    const lo = clamp(door.offset - door.width / 2, 0, len),
      hi = clamp(door.offset + door.width / 2, 0, len);
    const hinge = door.hinge === "end" ? hi : lo,
      span = hi - lo,
      direction = door.swing === "outward" ? -1 : 1;
    const cx = x + (dx / len) * hinge,
      cy = y + (dy / len) * hinge;
    const start = Math.atan2(dy, dx) + (hinge === hi ? Math.PI : 0);
    const sweep = (((hinge === lo) === direction > 0 ? 1 : -1) * Math.PI) / 2;
    for (let j = 0; j <= 4; j++) {
      const a = j === 4 ? start + sweep : (j * Math.PI) / 2;
      const diff = ((((a - start) * Math.sign(sweep)) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
      if (j === 4 || diff <= Math.PI / 2 + 1e-10)
        points.push([cx + span * Math.cos(a), cy + span * Math.sin(a)]);
    }
  }
  for (const item of list(floor.furniture)) if (item) points.push(...furniturePoints(item));
  return points;
}
function stripPath(dev, model) {
  if (model !== "light.strip") return null;
  const strip = dev.lightStrip,
    shape = strip?.shape === "ring" ? "ring" : "line",
    nodes = list(strip?.points);
  if (nodes.length >= (shape === "ring" ? 3 : 2) && nodes.every(point))
    return { shape, points: nodes.map((p) => [p[0], p[1]]) };
  const center = position(dev.position);
  if (!center) return null;
  const angle = finite(dev.rotation?.[1]) ? -dev.rotation[1] : 0;
  const scale = finite(dev.scale?.[0]) ? Math.abs(dev.scale[0]) : 1;
  const half = Math.max(0.25, 0.96 * scale) / 2,
    dx = half * Math.cos(angle),
    dy = half * Math.sin(angle);
  return {
    shape: "line",
    points: [
      [center[0] - dx, center[1] - dy],
      [center[0] + dx, center[1] + dy],
    ],
  };
}
function uniqueId(raw, ids) {
  let id = raw,
    ordinal = 2;
  while (ids.has(id)) id = raw + "~" + ordinal++;
  ids.add(id);
  return id;
}
function derivePlan(input, includePlacement = () => true) {
  const floor = input || {},
    id = txt(floor.id, "floor"),
    points = structurePoints(floor);
  const roomIds = new Set(),
    shapes = new Map();
  const rooms = [];
  for (const [index, r] of list(floor.rooms).entries()) {
    if (!r) continue;
    const poly = list(r.polygon);
    if (poly.length < 3 || !poly.every(point)) continue;
    const area = areaOf(poly);
    if (!(area > 0)) continue;
    const rid = uniqueId(txt(r.id, "room-" + (index + 1)), roomIds);
    const room = {
      id: rid,
      name: txt(r.name, "房间 " + (index + 1)),
      area,
      x: 0,
      y: 0,
      compact: false,
    };
    for (const p of poly) points.push(p);
    shapes.set(rid, poly);
    rooms.push(room);
  }
  function roomFor(raw, p) {
    if (shapes.has(raw)) return raw;
    if (!p) return null;
    let found = null;
    for (const r of rooms) {
      if (inside(p, shapes.get(r.id)) || edgeDistance(p, shapes.get(r.id)) <= 1e-9) {
        if (found) return null;
        found = r;
      }
    }
    return found?.id || null;
  }
  const lamps = [],
    lampIds = new Set();
  let missingLampCount = 0;
  for (const [index, d] of list(floor.devices).entries()) {
    if (!d) continue;
    const base = txt(d.id, "device-" + (index + 1));
    const key = txt(d.entityId, txt(d.primaryEntityId, "fixture:" + id + ":" + base));
    const domain = key.split(".")[0];
    const placedPosition = position(d.position);
    if (placedPosition && includePlacement(d)) points.push(placedPosition);
    function addLamp(item, indexInSwitch) {
      const child = indexInSwitch !== undefined;
      const model = txt(item.modelId, child ? "light.downlight" : "light.ceiling").replace(
        /^switch\.light\./,
        "light.",
      );
      const path = stripPath(item, model);
      let pos = position(item.position);
      if (!pos && path) {
        const [sx, sy, sw, sh] = boundsOf(path.points);
        pos = [sx + sw / 2, sy + sh / 2];
      }
      if (!pos) {
        missingLampCount++;
        return;
      }
      const lid = uniqueId(
        child ? base + "/" + txt(item.id, "fixture-" + (indexInSwitch + 1)) : base,
        lampIds,
      );
      const rid = roomFor(item.roomId, pos);
      points.push(pos);
      if (path) for (const p of path.points) points.push(p);
      const fallback = modelNames[model.replace(/^light\./, "")] || "灯";
      const modes = list(d.attributes?.supported_color_modes);
      const binary =
        child ||
        domain === "switch" ||
        d.kind === "switch" ||
        (modes.length > 0 && modes.every((mode) => mode === "onoff"));
      const lamp = {
        id: lid,
        entityId: key,
        roomId: rid,
        x: pos[0],
        y: pos[1],
        name: txt(item.label, txt(item.name, fallback)),
        modelId: model,
        dimmable: !binary,
      };
      if (path) lamp.path = path;
      lamps.push(lamp);
    }
    if (d.kind === "light" || domain === "light" || /^(switch\.)?light\./.test(d.modelId || ""))
      addLamp(d);
    list(d.controlledLightFixtures).forEach((item, i) => {
      if (item) addLamp(item, i);
    });
  }
  const totals = new Map(),
    seen = new Map();
  for (const lamp of lamps) totals.set(lamp.name, (totals.get(lamp.name) || 0) + 1);
  for (const lamp of lamps) {
    const base = lamp.name;
    lamp.baseName = base;
    if (totals.get(base) > 1) {
      const i = (seen.get(base) || 0) + 1;
      seen.set(base, i);
      lamp.name = base + " " + String(i).padStart(2, "0");
    }
  }
  for (const r of rooms) {
    const poly = shapes.get(r.id),
      [x, y, w, h] = boundsOf(poly);
    const near = lamps.filter((l) => l.x >= x && l.x <= x + w && l.y >= y && l.y <= y + h);
    const label = interiorLabel(poly, near);
    if (label) {
      r.x = label.x;
      r.y = label.y;
      r.labelClearance = label.clear;
    } else {
      r.x = poly[0][0];
      r.y = poly[0][1];
      r.labelClearance = 0;
    }
    r.compact = r.labelClearance < 0.65 || r.area < 3.6;
  }
  const hasGeometry = points.length > 0;
  const [x, y, w, h] = hasGeometry ? boundsOf(points) : [0, 0, 6, 6];
  const pad = Math.max(0.35, Math.max(w, h) * 0.046);
  return {
    id,
    name: txt(floor.name, "楼层"),
    bounds: [x - pad, y - pad, w + 2 * pad, h + 2 * pad],
    hasGeometry,
    rooms,
    lamps,
    missingLampCount,
  };
}
export { derivePlan };
