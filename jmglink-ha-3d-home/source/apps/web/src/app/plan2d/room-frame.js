import { planGeometry } from "./map.js";
/* Frame each room in its own local view. Coordinates remain in project metres. */
const list = (a) => (Array.isArray(a) ? a : []);
const pt = (p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]);
const fmt = (n) => String(Math.round(n * 1e6) / 1e6);
const pts = (poly) => poly.map((p) => fmt(p[0]) + "," + fmt(p[1])).join(" ");
const tau = Math.PI * 2;
const dot = (x, y, a, b) => x * a + y * b;
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
function line(a, b) {
  if (!pt(a) || !pt(b)) return null;
  const dx = b[0] - a[0],
    dy = b[1] - a[1],
    len = Math.hypot(dx, dy);
  return len > 0 ? { a, b, len, ux: dx / len, uy: dy / len } : null;
}
function along(edge, n) {
  return [edge.a[0] + edge.ux * n, edge.a[1] + edge.uy * n];
}
function project(p, e) {
  return dot(p[0] - e.a[0], p[1] - e.a[1], e.ux, e.uy);
}
function perpendicular(p, e) {
  return Math.abs(dot(p[0] - e.a[0], p[1] - e.a[1], -e.uy, e.ux));
}
function inside(p, poly) {
  let v = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [x, y] = poly[i],
      [a, b] = poly[j];
    if (y > p[1] !== b > p[1] && p[0] < ((a - x) * (p[1] - y)) / (b - y) + x) v = !v;
  }
  return v;
}
function extrema(poly) {
  let x = Infinity,
    y = Infinity,
    x2 = -Infinity,
    y2 = -Infinity;
  for (const [a, b] of poly) {
    x = Math.min(x, a);
    y = Math.min(y, b);
    x2 = Math.max(x2, a);
    y2 = Math.max(y2, b);
  }
  return [x, y, x2, y2];
}
function signedArea(poly) {
  let area = 0;
  const [ox, oy] = poly[0];
  for (let i = 1; i < poly.length - 1; i++) {
    const [ax, ay] = poly[i],
      [bx, by] = poly[i + 1];
    area += (ax - ox) * (by - oy) - (ay - oy) * (bx - ox);
  }
  return area / 2;
}
// Overlap along collinear segments. A touching endpoint alone is insufficient.
function overlap(a, b, tol) {
  if (
    Math.abs(a.ux * b.uy - a.uy * b.ux) > 0.015 ||
    perpendicular(b.a, a) > tol ||
    perpendicular(b.b, a) > tol
  )
    return 0;
  const x = project(b.a, a),
    y = project(b.b, a);
  return Math.max(0, Math.min(a.len, Math.max(x, y)) - Math.max(0, Math.min(x, y)));
}
function sharedPriority(name) {
  if (/过廊|走廊|过道|玄关|门厅|hall|corridor|foyer|entry/i.test(name)) return 3;
  if (/客厅|起居|餐厅|公共|客餐厅|living|dining|lounge/i.test(name)) return 2;
  return 0;
}
function makeRooms(floor) {
  const rooms = [];
  for (const [i, raw] of list(floor.rooms).entries()) {
    if (!raw) continue;
    const poly = list(raw.polygon);
    if (poly.length < 3 || !poly.every(pt)) continue;
    const area = signedArea(poly);
    if (!area) continue;
    const edges = poly.map((p, j) => line(p, poly[(j + 1) % poly.length])).filter(Boolean);
    const polarity = Math.sign(area),
      id = String(raw.id || "room-" + (i + 1));
    rooms.push({
      raw: { ...raw, id },
      id,
      poly,
      edges,
      polarity,
      rank: sharedPriority(raw.name || ""),
      choices: [],
      links: new Set(),
    });
  }
  return rooms;
}
function enteringRooms(rooms, cut, center, tol) {
  const hits = [];
  for (const room of rooms) {
    let best = null,
      depth = 0;
    for (const edge of room.edges) {
      const lx = project(center, edge);
      if (lx < -tol || lx > edge.len + tol) continue;
      const n = overlap(edge, cut, tol);
      if (n > depth) {
        best = edge;
        depth = n;
      }
    }
    if (best) {
      let nx = room.polarity * best.uy,
        ny = -room.polarity * best.ux;
      // A concave outline can contain retraced edges. Check the local sides.
      const probe = Math.min(0.025, Math.max(0.00002, depth * 0.04));
      const forward = inside([center[0] + nx * probe, center[1] + ny * probe], room.poly);
      const reverse = inside([center[0] - nx * probe, center[1] - ny * probe], room.poly);
      if (forward && !reverse) {
        nx = -nx;
        ny = -ny;
      }
      if (forward && reverse) continue;
      hits.push({ room, nx, ny });
    }
  }
  return hits;
}
function entrances(floor, rooms, walls) {
  const entries = [];
  function register(cut, real, opening, tol) {
    const center = along(cut, cut.len / 2);
    const hits = enteringRooms(rooms, cut, center, tol);
    for (const h of hits) {
      const others = hits.filter((o) => o !== h && h.nx * o.nx + h.ny * o.ny < -0.7);
      // A zero-height divider describes an open passage only where two
      // actual room polygons meet. An isolated outline supplies no door.
      if (!real && !others.length) continue;
      if (!others.length) others.push({ room: null });
      for (const other of others) {
        const choice = {
          center,
          nx: h.nx,
          ny: h.ny,
          other: other.room,
          real,
          width: cut.len,
          opening,
          order: entries.length,
        };
        h.room.choices.push(choice);
        entries.push(choice);
        if (other.room) h.room.links.add(other.room);
      }
    }
  }
  for (const o of list(floor.openings)) {
    if (o?.type !== "door" || !Number.isFinite(o.offset) || !Number.isFinite(o.width) || o.width <= 0)
      continue;
    const w = walls.get(o.wallId);
    if (!w) continue;
    const lo = clamp(o.offset - o.width / 2, 0, w.edge.len),
      hi = clamp(o.offset + o.width / 2, 0, w.edge.len);
    const cut = line(along(w.edge, lo), along(w.edge, hi));
    if (cut) register(cut, true, o, w.tol);
  }
  for (const w of walls.values()) {
    if (!w.raw.virtual) continue;
    const stops = new Set([0, w.edge.len]);
    for (const r of rooms)
      for (const v of r.poly)
        if (perpendicular(v, w.edge) <= w.tol) stops.add(clamp(project(v, w.edge), 0, w.edge.len));
    for (const s of walls.values()) {
      if (s.raw.virtual || !overlap(w.edge, s.edge, w.tol)) continue;
      for (const p of [s.edge.a, s.edge.b]) stops.add(clamp(project(p, w.edge), 0, w.edge.len));
    }
    const spans = [...stops].sort((a, b) => a - b);
    for (let i = 1; i < spans.length; i++) {
      const cut = line(along(w.edge, spans[i - 1]), along(w.edge, spans[i]));
      if (!cut || cut.len <= w.tol * 2) continue;
      const blocked = [...walls.values()].some(
        (s) => !s.raw.virtual && overlap(cut, s.edge, w.tol) > cut.len * 0.5,
      );
      if (!blocked) register(cut, false, null, w.tol);
    }
  }
  const distance = new Map(),
    queue = [];
  for (const r of rooms)
    if (r.choices.some((c) => c.real && !c.other)) {
      distance.set(r, 0);
      queue.push(r);
    }
  for (let i = 0; i < queue.length; i++) {
    const r = queue[i];
    for (const n of r.links)
      if (!distance.has(n)) {
        distance.set(n, distance.get(r) + 1);
        queue.push(n);
      }
  }
  function score(c, r) {
    const dest = c.other;
    const entry = /入户|入门|主入口|正门|front door|main entrance/i.test(
      c.opening?.name || c.opening?.label || "",
    );
    if (entry) return 10000;
    let s = 0;
    if (!dest) s += r.rank === 3 ? 130 : r.rank === 2 ? 98 : 47;
    else {
      s += dest.rank * 23;
      if (distance.has(r) && distance.has(dest) && distance.get(dest) < distance.get(r)) s += 24;
    }
    return s + (c.real ? 12 : 0) + Math.min(c.width, 4) * 2;
  }
  for (const r of rooms)
    r.choice =
      r.choices.slice().sort((a, b) => score(b, r) - score(a, r) || a.order - b.order)[0] || null;
}
function includedFurniture(f, r, ids) {
  if (!pt(f?.position)) return false;
  if (f.roomId === r.id) return true;
  if (f.roomId && ids.has(f.roomId)) return false;
  if (inside(f.position, r.poly)) return true;
  if (!(Number.isFinite(f.width) && Number.isFinite(f.depth))) return false;
  const c = Math.cos(f.rotation || 0),
    s = Math.sin(f.rotation || 0);
  const halfW = f.width / 2,
    halfD = f.depth / 2;
  const corners = [
    [-halfW, -halfD],
    [halfW, -halfD],
    [halfW, halfD],
    [-halfW, halfD],
  ].map(([a, b]) => [f.position[0] + a * c - b * s, f.position[1] + a * s + b * c]);
  if (corners.some((p) => inside(p, r.poly)) || r.poly.some((p) => inside(p, corners))) return true;
  return corners.some((v, i) => {
    const e = line(v, corners[(i + 1) % 4]);
    if (!e) return false;
    return r.edges.some((k) => {
      const det = e.ux * k.uy - e.uy * k.ux;
      if (Math.abs(det) < 1e-10) return false;
      const dx = k.a[0] - v[0],
        dy = k.a[1] - v[1];
      const a = (dx * k.uy - dy * k.ux) / det,
        b = (dx * e.uy - dy * e.ux) / det;
      return a >= 0 && a <= e.len && b >= 0 && b <= k.len;
    });
  });
}
function view(r, angle, stroke) {
  const [x, y, x2, y2] = extrema(r.poly),
    cx = (x + x2) / 2,
    cy = (y + y2) / 2;
  const rad = (angle * Math.PI) / 180,
    c = Math.cos(rad),
    s = Math.sin(rad);
  const box = extrema(
    r.poly.map(([a, b]) => [cx + (a - cx) * c - (b - cy) * s, cy + (a - cx) * s + (b - cy) * c]),
  );
  const w = box[2] - box[0],
    h = box[3] - box[1];
  const pad = Math.max(w, h) * 0.07 + stroke;
  return { cx, cy, bounds: [box[0] - pad, box[1] - pad, w + 2 * pad, h + 2 * pad] };
}
function clipGeometry(r, key, thickness) {
  // SVG clipping uses filled silhouettes rather than painted stroke width.
  // These edge strips retain both faces of the bounding walls.
  let region = '<polygon points="' + pts(r.poly) + '"/>';
  for (const e of r.edges) {
    const [ax, ay] = e.a,
      [bx, by] = e.b,
      nx = -e.uy * thickness,
      ny = e.ux * thickness;
    region +=
      '<polygon points="' +
      pts([
        [ax + nx, ay + ny],
        [bx + nx, by + ny],
        [bx - nx, by - ny],
        [ax - nx, ay - ny],
      ]) +
      '"/>';
    region += '<circle cx="' + fmt(ax) + '" cy="' + fmt(ay) + '" r="' + fmt(thickness) + '"/>';
  }
  return (
    '<defs><clipPath id="' + key + '" clipPathUnits="userSpaceOnUse">' + region + "</clipPath></defs>"
  );
}
function deriveRoomFrames(input) {
  const floor = input || {},
    rooms = makeRooms(floor),
    result = Object.create(null),
    walls = new Map();
  if (!rooms.length) return result;

  for (const [i, w] of list(floor.walls).entries()) {
    const e = line(w?.start, w?.end);
    if (!e) continue;
    const raw = { ...w, id: w.id || "wall-" + i };
    walls.set(raw.id, {
      raw,
      edge: e,
      tol: Math.max(0.0001, Math.min(0.06, (w.thickness || 0.14) * 0.3)),
    });
  }
  entrances(floor, rooms, walls);
  const roomIds = new Set(rooms.map((r) => r.id));
  const keyPart = (s) => Array.from(String(s), (c) => c.codePointAt(0).toString(36)).join("-");
  for (const r of rooms) {
    const c = r.choice;
    let angle = c ? (Math.atan2(c.nx, c.ny) * 360) / tau : 0;
    if (Math.abs(angle) < 1e-8) angle = 0;
    if (Math.abs(Math.abs(angle) - 180) < 1e-8) angle = 180;
    const selected = [...walls.values()].filter(
      (w) =>
        r.edges.some((e) => overlap(e, w.edge, w.tol) > 0) ||
        inside(along(w.edge, w.edge.len / 2), r.poly),
    );
    const ids = new Set(selected.map((w) => w.raw.id));
    const stroke =
      Math.max(0.025, ...selected.map((w) => Math.max(0, w.raw.thickness || 0.14) / 2)) + 0.006;
    const sliced = {
      rooms: [r.raw],
      walls: selected.map((w) => w.raw),
      openings: list(floor.openings).filter((o) => ids.has(o?.wallId)),
      furniture: list(floor.furniture).filter((f) => includedFurniture(f, r, roomIds)),
    };
    const key = "room-clip-" + keyPart(floor.id || "floor") + "_" + keyPart(r.id);
    result[r.id] = {
      svg:
        clipGeometry(r, key, stroke) +
        '<g clip-path="url(#' +
        key +
        ')">' +
        planGeometry(sliced) +
        "</g>",
      angle,
      ...view(r, angle, stroke),
      door: c ? [...c.center] : null,
      doorNote: c ? (c.real ? "入口" : "开放通道") : "未标注入口",
    };
  }
  return result;
}
export { deriveRoomFrames };
