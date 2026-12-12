// Coordinates use the same metre-based X/Z plane as the floorplan editor.
const color = (key, fallback) => "var(--plan-" + key + "," + fallback + ")";
const wall = color("wall", "#505e55");
const line = color("line", "#879083");
const wood = color("wood", "#d9c9ad");
const cabinet = color("cabinet", "#dfd9c9");
const paper = color("furniture", "#f7f3e7");
const textile = color("upholstery", "#c5ceb9");
const glass = color("glass", "#91aaa2");
const foliage = color("plant", "#acbca5");
const number = (value) => String(Math.round(value * 1000) / 1000);
const point = (p) => number(p[0]) + "," + number(p[1]);
const coordinates = (pts) => pts.map(point).join(" ");
const safe = (s) =>
  String(s).replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
  );
const degrees = (radians) => number((radians * 180) / Math.PI);
const path = (d, extra = "") => '<path d="' + d + '" ' + extra + "/>";
const stroke = (x1, y1, x2, y2, extra = "") =>
  path("M" + point([x1, y1]) + "L" + point([x2, y2]), 'fill="none" ' + extra);
function rect(x, y, w, h, r, fill) {
  return (
    '<rect x="' +
    number(x) +
    '" y="' +
    number(y) +
    '" width="' +
    number(w) +
    '" height="' +
    number(h) +
    '" rx="' +
    number(r) +
    '" fill="' +
    fill +
    '"/>'
  );
}
function oval(x, y, rx, ry, fill) {
  return (
    '<ellipse cx="' +
    number(x) +
    '" cy="' +
    number(y) +
    '" rx="' +
    number(rx) +
    '" ry="' +
    number(ry) +
    '" fill="' +
    fill +
    '"/>'
  );
}
function roomColor(name) {
  if (/卫|浴|洗手/.test(name)) return color("wet", "#e0e9e4");
  if (/卧|书房/.test(name)) return color("bedroom", "#f1e8d8");
  if (/阳台/.test(name)) return color("balcony", "#e1e9d8");
  if (/过廊|杂物|储藏/.test(name)) return color("hall", "#eae8df");
  return color("common", "#f0ecdd");
}
function bed(w, d) {
  const x = -w / 2,
    y = -d / 2;
  const cushionWidth = w * 0.39;
  return (
    rect(x, y, w, d, 0.065, wood) +
    rect(x + 0.045, y + 0.055, w - 0.09, d - 0.1, 0.09, paper) +
    rect(x + w * 0.07, y + d * 0.07, cushionWidth, d * 0.19, 0.07, paper) +
    rect(w * 0.04, y + d * 0.07, cushionWidth, d * 0.19, 0.07, paper) +
    rect(x + 0.045, y + d * 0.32, w - 0.09, d * 0.65, 0.06, textile) +
    stroke(x + 0.055, y + d * 0.39, -x - 0.055, y + d * 0.39)
  );
}
function sofa(w, d) {
  const x = -w / 2,
    y = -d / 2;
  let s = rect(x, y, w, d, 0.1, textile) + rect(x + 0.04, y + 0.045, w - 0.08, d * 0.22, 0.065, textile);
  const arm = Math.min(0.16, w * 0.09);
  const seat = (w - arm * 2) / 3;
  for (let i = 0; i < 3; i++)
    s += rect(x + arm + i * seat + 0.012, y + d * 0.29, seat - 0.024, d * 0.64, 0.075, textile);
  return (
    s +
    rect(x + 0.025, y + d * 0.24, arm - 0.025, d * 0.72, 0.055, textile) +
    rect(-x - arm, y + d * 0.24, arm - 0.025, d * 0.72, 0.055, textile)
  );
}
function plant(w, d) {
  const radius = Math.min(w, d) * 0.48;
  let s = oval(0, 0, radius * 0.46, radius * 0.46, cabinet);
  for (let i = 0; i < 8; i++) {
    const r = radius * (i % 2 ? 0.83 : 1);
    const petal =
      "M0 0Q" +
      point([-r * 0.42, -r * 0.55]) +
      " " +
      point([0, -r]) +
      "Q" +
      point([r * 0.42, -r * 0.59]) +
      " 0 0Z";
    s += path(petal, 'transform="rotate(' + i * 45 + ')" fill="' + foliage + '" stroke-width=".017"');
  }
  return s;
}
function storage(item, w, d) {
  const segs = item.cabinetSegments;
  if (!Array.isArray(segs) || segs.length < 3) return rect(-w / 2, -d / 2, w, d, 0.025, cabinet);
  const s = '<polygon points="' + coordinates(segs.map((s) => s.start)) + '" fill="' + cabinet + '"/>';
  if (segs.length !== 4) return s;
  const xs = segs.map((s) => s.start[0]),
    ys = segs.map((s) => s.start[1]);
  const xmin = Math.min(...xs),
    xmax = Math.max(...xs),
    ymin = Math.min(...ys),
    ymax = Math.max(...ys);
  const count = Math.max(1, Math.min(8, Math.round((xmax - xmin) / 0.74)));
  let seams = "";
  for (let i = 1; i < count; i++) {
    const x = xmin + ((xmax - xmin) * i) / count;
    seams += stroke(x, ymin, x, ymax, 'stroke-width=".015"');
  }
  return s + seams;
}
function furniture(item) {
  if (!Array.isArray(item.position)) return "";
  const w = Number(item.width) || 0.5,
    d = Number(item.depth) || 0.5;
  const x = -w / 2,
    y = -d / 2;
  const name = item.name || "",
    kind = item.kind;
  let symbol = "";
  if (kind === "cabinet") symbol = storage(item, w, d);
  else if (/床|bed/.test(name) || kind === "bed") symbol = bed(w, d);
  else if (/沙发|sofa/.test(name) || kind === "sofa") symbol = sofa(w, d);
  else if (/绿植|盆栽|plant/.test(name)) symbol = plant(w, d);
  else if (kind === "toilet")
    symbol =
      oval(0, d * 0.08, w * 0.43, d * 0.38, paper) +
      rect(x, y, w, d * 0.23, 0.045, paper) +
      oval(0, d * 0.1, w * 0.29, d * 0.26, "none");
  else if (kind === "vanity_mirror_cabinet")
    symbol =
      rect(x, y, w, d, 0.025, paper) +
      rect(x + w * 0.12, y + d * 0.19, w * 0.76, d * 0.66, 0.08, "none") +
      oval(0, -d * 0.2, 0.025, 0.025, line);
  else if (kind === "shower_enclosure")
    symbol =
      rect(x, y, w, d, 0.07, "none") +
      stroke(x + 0.045, y + 0.045, -x - 0.045, -y - 0.045, 'stroke-width=".015"');
  else if (kind === "shower_fixture") symbol = oval(0, 0, 0.065, 0.065, paper);
  else if (/挂画/.test(name)) return "";
  else if (/隔断/.test(name)) symbol = rect(x, y, w, d, 0.01, glass) + stroke(0, y, 0, -y);
  else if (/冰箱/.test(name))
    symbol = rect(x, y, w, d, 0.045, paper) + stroke(x + 0.035, y + d * 0.2, -x - 0.035, y + d * 0.2);
  else symbol = rect(x, y, w, d, 0.05, paper);
  return (
    '<g transform="translate(' +
    point(item.position) +
    ") rotate(" +
    degrees(item.rotation || 0) +
    ')">' +
    symbol +
    "</g>"
  );
}
function structure(w, openings) {
  if (w.virtual) return "";
  const dx = w.end[0] - w.start[0],
    dy = w.end[1] - w.start[1],
    length = Math.hypot(dx, dy);
  if (length < 0.012) return "";
  const thick = w.thickness || 0.14;
  const holes = openings
    .map((o) => ({
      o,
      lo: Math.max(0, o.offset - o.width / 2),
      hi: Math.min(length, o.offset + o.width / 2),
    }))
    .filter((h) => h.hi > h.lo)
    .sort((a, b) => a.lo - b.lo);
  let at = 0,
    body = "",
    details = "";
  function wallPart(a, b) {
    return b > a ? rect(a, -thick / 2, b - a, thick, 0.009, wall) : "";
  }
  for (const { o, lo, hi } of holes) {
    body += wallPart(at, lo);
    at = Math.max(at, hi);
    const span = hi - lo;
    if (o.type === "window") {
      details += rect(lo, -thick * 0.33, span, thick * 0.66, 0, paper);
      details +=
        stroke(lo, -thick * 0.33, hi, -thick * 0.33) +
        stroke(lo, thick * 0.33, hi, thick * 0.33) +
        stroke(lo, 0, hi, 0, 'stroke="' + glass + '"');
      for (let i = 1; i < Math.ceil(span / 0.95); i++) {
        const ix = lo + (span * i) / Math.ceil(span / 0.95);
        details += stroke(ix, -thick * 0.4, ix, thick * 0.4, 'stroke-width=".036"');
      }
    } else if (o.hasLeaf) {
      const hinge = o.hinge === "end" ? hi : lo,
        free = hinge === lo ? hi : lo,
        direction = o.swing === "outward" ? -1 : 1;
      const tip = direction * span,
        sweep = (hinge === lo) === direction > 0 ? 1 : 0;
      details +=
        stroke(hinge, 0, hinge, tip, 'stroke-width=".042"') +
        path(
          "M" +
            point([free, 0]) +
            "A" +
            number(span) +
            " " +
            number(span) +
            " 0 0 " +
            sweep +
            " " +
            point([hinge, tip]),
          'fill="none" stroke-width=".022" stroke-dasharray=".065 .045"',
        );
    }
  }
  body += wallPart(at, length);
  // Closed ends join neighbouring runs. A full-span window stays open.
  if (!holes.length || holes[0].lo > 0.005) body += oval(0, 0, thick / 2, thick / 2, wall);
  if (!holes.length || holes[holes.length - 1].hi < length - 0.005)
    body += oval(length, 0, thick / 2, thick / 2, wall);
  return (
    '<g transform="translate(' +
    point(w.start) +
    ") rotate(" +
    degrees(Math.atan2(dy, dx)) +
    ')"><g stroke="none">' +
    body +
    '</g><g stroke="' +
    line +
    '" stroke-width=".026">' +
    details +
    "</g></g>"
  );
}
export function planGeometry(floor) {
  const rooms = (floor.rooms || [])
    .map(
      (r) =>
        '<polygon data-room="' +
        safe(r.id) +
        '" points="' +
        coordinates(r.polygon) +
        '" fill="' +
        roomColor(r.name) +
        '"/>',
    )
    .join("");
  const furnishing = (floor.furniture || []).map(furniture).join("");
  const holes = new Map();
  for (const o of floor.openings || []) {
    if (!holes.has(o.wallId)) holes.set(o.wallId, []);
    holes.get(o.wallId).push(o);
  }
  const walls = (floor.walls || []).map((w) => structure(w, holes.get(w.id) || [])).join("");
  return (
    '<g data-plan-rooms="">' +
    rooms +
    '</g><g data-furniture-layer="" pointer-events="none" stroke="' +
    line +
    '" stroke-width=".026" stroke-linejoin="round" stroke-linecap="round">' +
    furnishing +
    '</g><g data-plan-walls="" pointer-events="none">' +
    walls +
    "</g>"
  );
}
