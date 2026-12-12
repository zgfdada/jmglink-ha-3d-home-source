const list = (value) => (Array.isArray(value) ? value : []);
const finite = Number.isFinite;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

function projectPoint(placement) {
  const p = placement?.position;
  return Array.isArray(p) && finite(p[0]) && finite(p[2]) ? { x: p[0], y: p[2] } : null;
}
function contains({ x, y }, polygon, includeBoundary = true) {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [a, b] = polygon[j],
      [c, d] = polygon[i],
      dx = c - a,
      dy = d - b,
      length2 = dx * dx + dy * dy;
    const t = length2 ? clamp(((x - a) * dx + (y - b) * dy) / length2, 0, 1) : 0;
    if (Math.hypot(x - a - t * dx, y - b - t * dy) <= 1e-9) return includeBoundary;
    if (b > y !== d > y && x < a + ((y - b) * dx) / dy) inside = !inside;
  }
  return inside;
}
function curtainRoom(device, origin, polygons) {
  const nodes = list(device.curtainTrack?.points),
    yaw = device.rotation?.[1] ?? 0;
  if (
    !origin ||
    nodes.length < 2 ||
    !finite(yaw) ||
    !nodes.every((p) => Array.isArray(p) && finite(p[0]) && finite(p[1]))
  )
    return null;
  const c = Math.cos(yaw),
    s = Math.sin(yaw);
  // Match the project's curtainLocalToWorld convention. Track points are
  // local metres; the motor's origin can be outside the window recess.
  const track = nodes.map(([x, z]) => [origin.x + c * x + s * z, origin.y - s * x + c * z]);
  let candidates = new Set(polygons.keys()),
    insideRoom = null;
  for (let i = 1; i < track.length; i++) {
    const [x, y] = track[i - 1],
      [x1, y1] = track[i],
      vx = x1 - x,
      vy = y1 - y,
      len2 = vx * vx + vy * vy;
    if (len2 < 1e-18) continue;
    const cuts = [0, 1];
    // The room membership is constant between successive boundary
    // intersections. Vertices alone can straddle the void of a concave room.
    for (const poly of polygons.values())
      for (let j = 0, k = poly.length - 1; j < poly.length; k = j++) {
        const [ax, ay] = poly[k],
          [bx, by] = poly[j],
          ex = bx - ax,
          ey = by - ay,
          mx = ax - x,
          my = ay - y;
        const det = vx * ey - vy * ex,
          scale = Math.sqrt(len2) * Math.hypot(ex, ey);
        if (Math.abs(det) > 1e-12 * scale) {
          const t = (mx * ey - my * ex) / det,
            u = (mx * vy - my * vx) / det;
          if (t > 0 && t < 1 && u >= -1e-10 && u <= 1 + 1e-10) cuts.push(t);
        } else if (Math.abs(mx * vy - my * vx) <= 1e-9 * Math.sqrt(len2)) {
          for (const [a, b] of [poly[j], poly[k]]) {
            const t = ((a - x) * vx + (b - y) * vy) / len2;
            if (t > 0 && t < 1) cuts.push(t);
          }
        }
      }
    cuts.sort((a, b) => a - b);
    for (let j = 1; j < cuts.length; j++) {
      if (cuts[j] - cuts[j - 1] <= 1e-10) continue;
      const t = (cuts[j] + cuts[j - 1]) / 2,
        p = { x: x + t * vx, y: y + t * vy };
      for (const [id, poly] of polygons) {
        if (!contains(p, poly)) {
          candidates.delete(id);
          continue;
        }
        if (contains(p, poly, false)) {
          if (insideRoom !== null && insideRoom !== id) return null;
          insideRoom = id;
        }
      }
      if (!candidates.size) return null;
    }
  }
  return candidates.size === 1 && candidates.has(insideRoom) ? insideRoom : null;
}

export { projectPoint, contains, curtainRoom };
