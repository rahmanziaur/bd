// Builds union/ward boundaries, one file per district (dev-only). Run after build-geo.mjs:
//   node scripts/build-unions.mjs
// Source: geoBoundaries gbOpen BGD ADM4 (BBS/OCHA 2015 unions and city wards). Parents are not in the
// source, so each union is assigned to the 2023 upazila that contains a point inside it.
import { readFileSync, writeFileSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { pointInGeometry, bboxOf, distanceKm } from '../js/geo-util.js';

const ROOT = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const CACHE = join(ROOT, '.cache');
const OUT = join(ROOT, 'data', 'geo', 'unions');
const API = 'https://www.geoboundaries.org/api/current/gbOpen/BGD/ADM4/';
const mapshaper = (...args) => execFileSync('npx', ['-y', 'mapshaper@0.6.102', ...args], { cwd: ROOT, stdio: ['ignore', 'ignore', 'inherit'], shell: true });
const read = (p) => JSON.parse(readFileSync(p, 'utf8'));
const slug = (s) => s.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

async function download(url, file) {
  const path = join(CACHE, file);
  if (!existsSync(path)) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
    writeFileSync(path, Buffer.from(await res.arrayBuffer()));
  }
  return path;
}

const meta = read(await download(API, 'gb-adm4-meta.json'));
const raw = await download(meta.gjDownloadURL, 'gb-adm4.geojson');
const simp = join(CACHE, 'adm4-simplified.geojson'), pts = join(CACHE, 'adm4-points.geojson');
// The union outlines are only drawn zoomed in, so a finer 80 m interval than the upazilas.
mapshaper('-i', raw, '-each', '"uid=this.id"', '-simplify', 'interval=80', 'keep-shapes', '-clean',
  '-each', '"area_km2=Math.round(this.area/1e4)/100"', '-o', simp, 'format=geojson', 'rfc7946', 'precision=0.0001', 'force');
// Rounding on output can fold a tiny spike into a self-crossing; re-clean the rounded file.
mapshaper('-i', simp, '-clean', '-o', simp, 'format=geojson', 'rfc7946', 'precision=0.0001', 'force');
mapshaper('-i', raw, '-each', '"uid=this.id"', '-points', 'inner', '-o', pts, 'format=geojson', 'precision=0.00001', 'force');

const upz = read(join(ROOT, 'data', 'geo', 'upazilas.geojson')).features.map((f) => ({ ...f.properties, geometry: f.geometry, box: bboxOf(f.geometry) }));
const where = new Map();
let snapped = 0;
for (const f of read(pts).features) {
  const p = f.geometry.coordinates;
  let hit = upz.find((u) => p[0] >= u.box[0] && p[0] <= u.box[2] && p[1] >= u.box[1] && p[1] <= u.box[3] && pointInGeometry(p, u.geometry));
  if (!hit) { // char lands and coast differ between the 2015 and 2023 editions: take the nearest upazila within 3 km
    const near = upz.map((u) => [u, distanceKm(p, u.geometry)]).sort((a, b) => a[1] - b[1])[0];
    if (near[1] <= 3) { hit = near[0]; snapped++; }
  }
  if (hit) where.set(f.properties.uid, hit);
}

const byDistrict = new Map(), seen = new Map(), dropped = [];
for (const f of read(simp).features) {
  const u = where.get(f.properties.uid);
  if (!u || !f.geometry) { dropped.push(f.properties.shapeName); continue; }
  const base = `${u.id}-${slug(f.properties.shapeName) || 'union'}`;
  const n = (seen.get(base) ?? 0) + 1;
  seen.set(base, n);
  const feature = { type: 'Feature', properties: { id: n > 1 ? `${base}-${n}` : base, name: f.properties.shapeName.trim(), upazila: u.id, district: u.district, area_km2: f.properties.area_km2 }, geometry: f.geometry };
  (byDistrict.get(u.district) ?? byDistrict.set(u.district, []).get(u.district)).push(feature);
}

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
const index = [];
for (const [district, features] of [...byDistrict].sort()) {
  features.sort((a, b) => a.properties.id.localeCompare(b.properties.id));
  writeFileSync(join(OUT, `${district}.geojson`), JSON.stringify({ type: 'FeatureCollection', source: 'geoboundaries-bgd-adm4', features }));
  for (const f of features) index.push([f.properties.id, f.properties.name, f.properties.upazila, district]);
}
writeFileSync(join(OUT, 'index.json'), JSON.stringify({ source: 'geoboundaries-bgd-adm4', fields: ['id', 'name', 'upazila', 'district'], unions: index }));
console.log(`unions: ${index.length} in ${byDistrict.size} district files (${snapped} snapped to the nearest upazila); ${dropped.length} dropped (outside every upazila)`);
