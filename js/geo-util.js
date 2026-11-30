// Pure lon/lat geometry helpers shared by the browser and the dev build scripts (no DOM).

const polygonsOf = (g) => (g?.type === 'Polygon' ? [g.coordinates] : g?.type === 'MultiPolygon' ? g.coordinates : []);
const linesOf = (g) => (g?.type === 'LineString' ? [g.coordinates] : g?.type === 'MultiLineString' ? g.coordinates
  : polygonsOf(g).flat()); // a water-body outline counts as its boundary lines

export function bboxOf(g) {
  const b = [Infinity, Infinity, -Infinity, -Infinity];
  const add = ([x, y]) => { if (x < b[0]) b[0] = x; if (y < b[1]) b[1] = y; if (x > b[2]) b[2] = x; if (y > b[3]) b[3] = y; };
  if (g?.type === 'Point') add(g.coordinates); else for (const l of linesOf(g)) l.forEach(add);
  return b;
}
export const bboxOverlap = (a, b) => a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3];

function inRing([x, y], ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** True when pt [lon, lat] is inside a Polygon/MultiPolygon (holes respected). */
export function pointInGeometry(pt, g) {
  return polygonsOf(g).some(([outer, ...holes]) => inRing(pt, outer) && !holes.some((h) => inRing(pt, h)));
}

/** Approximate distance in km from pt to the edges of a Polygon/MultiPolygon (local equirectangular). */
export function distanceKm(pt, g) {
  const ky = 111.32, kx = ky * Math.cos((pt[1] * Math.PI) / 180);
  let best = Infinity;
  for (const ring of polygonsOf(g).flat()) {
    for (let i = 0; i < ring.length - 1; i++) {
      const ax = (ring[i][0] - pt[0]) * kx, ay = (ring[i][1] - pt[1]) * ky;
      const bx = (ring[i + 1][0] - pt[0]) * kx, by = (ring[i + 1][1] - pt[1]) * ky;
      const dx = bx - ax, dy = by - ay, len = dx * dx + dy * dy;
      const t = len ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len)) : 0;
      best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy));
    }
  }
  return best;
}

/**
 * Landmark placement rule shared by the build and the validator: inside its own district, or in no
 * district at all (sea, river gap — the coastline is generalised) and within maxKm of its own district.
 */
export function placedInDistrict(pt, own, others, maxKm = 3) {
  if (pointInGeometry(pt, own)) return true;
  return !others.some((g) => pointInGeometry(pt, g)) && distanceKm(pt, own) <= maxKm;
}

const cross = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
function segsCross(a, b, c, d) {
  const d1 = cross(a, b, c), d2 = cross(a, b, d), d3 = cross(c, d, a), d4 = cross(c, d, b);
  return ((d1 > 0) !== (d2 > 0)) && ((d3 > 0) !== (d4 > 0));
}

/** True when any part of a line/polygon geometry lies inside or crosses polygon g. polyBox = bboxOf(g). */
export function touchesPolygon(lineGeom, g, polyBox = bboxOf(g)) {
  const edges = polygonsOf(g).flat();
  for (const line of linesOf(lineGeom)) {
    for (let i = 0; i < line.length; i++) {
      const p = line[i];
      const inBox = p[0] >= polyBox[0] && p[0] <= polyBox[2] && p[1] >= polyBox[1] && p[1] <= polyBox[3];
      if (inBox && pointInGeometry(p, g)) return true;
      const q = line[i + 1];
      if (!q || Math.max(p[0], q[0]) < polyBox[0] || Math.min(p[0], q[0]) > polyBox[2] || Math.max(p[1], q[1]) < polyBox[1] || Math.min(p[1], q[1]) > polyBox[3]) continue;
      for (const ring of edges) for (let k = 0; k < ring.length - 1; k++) if (segsCross(p, q, ring[k], ring[k + 1])) return true;
    }
  }
  return false;
}

// ---- distance and direction (WGS84 sphere, mean radius) ----
const R_KM = 6371.0088;
const rad = (d) => (d * Math.PI) / 180;

/** Great-circle distance in km between [lon, lat] points (haversine). */
export function haversineKm([lon1, lat1], [lon2, lat2]) {
  const a = Math.sin(rad(lat2 - lat1) / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lon2 - lon1) / 2) ** 2;
  return 2 * R_KM * Math.asin(Math.min(1, Math.sqrt(a)));
}

/** Initial bearing in degrees (0 = north, clockwise) from a to b. */
export function bearingDeg([lon1, lat1], [lon2, lat2]) {
  const y = Math.sin(rad(lon2 - lon1)) * Math.cos(rad(lat2));
  const x = Math.cos(rad(lat1)) * Math.sin(rad(lat2)) - Math.sin(rad(lat1)) * Math.cos(rad(lat2)) * Math.cos(rad(lon2 - lon1));
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

const POINTS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
export const compass = (deg) => POINTS[Math.round(deg / 22.5) % 16];

/** Legs of a path: [{ km, bearing }] and the total length in km. */
export function pathLegs(points) {
  const legs = points.slice(1).map((p, i) => ({ km: haversineKm(points[i], p), bearing: bearingDeg(points[i], p) }));
  return { legs, totalKm: legs.reduce((s, l) => s + l.km, 0) };
}
