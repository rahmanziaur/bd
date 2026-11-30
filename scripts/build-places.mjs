// Builds city/town points and pourashava outlines (dev-only). Run after build-geo.mjs and build-landcover.py:
//   node scripts/build-places.mjs
// Cities: OCHA COD-AB v03 administrative capitals (national, divisional, district, upazila HQs), linked to the
// city corporation that contains them (from the upazila layer) and to the GHSL urban centre that contains them.
// Pourashavas: OpenStreetMap boundary relations named "... Pourashava/Paurashava/Municipality" (partial coverage).
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { pointInGeometry, bboxOf } from '../js/geo-util.js';

const ROOT = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const CACHE = join(ROOT, '.cache');
const read = (p) => JSON.parse(readFileSync(p, 'utf8'));
const slug = (s) => s.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const norm = (s) => s.normalize('NFKD').toLowerCase().replace(/[^a-z]/g, '');
const fail = (m) => { console.error(`build-places: ${m}`); process.exit(1); };
const OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];

const admin = read(join(ROOT, 'data', 'admin.json'));
const lookup = new Map();
for (const d of admin.districts) for (const n of [d.name, d.id, ...d.aliases]) lookup.set(norm(n), d);
const divLookup = new Map();
for (const d of admin.divisions) for (const n of [d.name, d.id, ...d.aliases]) divLookup.set(norm(n), d);
const withBox = (fc) => fc.features.map((f) => ({ p: f.properties, g: f.geometry, box: bboxOf(f.geometry) }));
const inside = (list, pt) => list.find(({ g, box }) => pt[0] >= box[0] && pt[0] <= box[2] && pt[1] >= box[1] && pt[1] <= box[3] && pointInGeometry(pt, g))?.p;

// GHSL polygons come from build-landcover.py: rewind to RFC 7946 and clean after rounding (keeps the top-level source).
const ucPath = join(ROOT, 'data', 'geo', 'urban-centres.geojson');
const ucSource = read(ucPath).source;
execFileSync('npx', ['-y', 'mapshaper@0.6.102', '-i', ucPath, '-clean', '-o', ucPath, 'format=geojson', 'rfc7946', 'precision=0.0001', 'force'], { cwd: ROOT, shell: true, stdio: ['ignore', 'ignore', 'inherit'] });
writeFileSync(ucPath, JSON.stringify({ type: 'FeatureCollection', source: ucSource, features: read(ucPath).features }));
const upazilas = withBox(read(join(ROOT, 'data', 'geo', 'upazilas.geojson')));
const urban = withBox(read(join(ROOT, 'data', 'geo', 'urban-centres.geojson')));
const cityCorps = upazilas.filter(({ p }) => /City Corporation$/.test(p.name));

// ---- cities and towns ----
const caps = read(join(CACHE, 'hdx-ab', 'bgd_admincapitals.geojson')).features;
const KIND = { 0: 'capital', 1: 'division', 2: 'district', 3: 'upazila' };
const features = [], seen = new Set();
for (const f of caps) {
  const p = f.properties;
  const pt = [Math.round(p.x_coord * 1e4) / 1e4, Math.round(p.y_coord * 1e4) / 1e4];
  const up = inside(upazilas, pt);
  if (!up) { console.warn(`  skipped ${p.name}: outside every upazila`); continue; }
  const kind = KIND[p.adm_p_lvl] ?? fail(`unknown capital level ${p.adm_p_lvl}`);
  const district = admin.districts.find((d) => d.id === up.district);
  // Capitals carry pre-2018 spellings; show the register's name for division and district HQs.
  const name = kind === 'upazila' ? p.name : kind === 'district' ? district.name : (divLookup.get(norm(p.adm1_name ?? p.name))?.name ?? p.name);
  let id = `${slug(name)}-${kind}`;
  if (seen.has(id)) id = `${id}-${up.district}`;
  seen.add(id);
  const cc = inside(cityCorps, pt);
  const uc = inside(urban, pt);
  features.push({
    type: 'Feature',
    properties: { id, name, kind, district: up.district, division: district.division, upazila: up.id,
      ...(cc ? { city_corporation: cc.id } : {}), ...(uc ? { urban_centre: uc.id } : {}), pcode: p.adm3_pcode ?? p.adm2_pcode ?? p.adm1_pcode ?? null },
    geometry: { type: 'Point', coordinates: pt },
  });
}
const order = { capital: 0, division: 1, district: 2, upazila: 3 };
features.sort((a, b) => order[a.properties.kind] - order[b.properties.kind] || a.properties.name.localeCompare(b.properties.name));
for (const f of features) if (f.properties.pcode === null) delete f.properties.pcode;
writeFileSync(join(ROOT, 'data', 'geo', 'cities.geojson'), JSON.stringify({ type: 'FeatureCollection', source: 'ocha-cod-ab-bgd', features }));
const count = (k) => features.filter((f) => f.properties.kind === k).length;
console.log(`cities.geojson: ${count('capital')} capital, ${count('division')} divisional, ${count('district')} district, ${count('upazila')} upazila HQs; ${features.filter((f) => f.properties.city_corporation).length} in a city corporation`);
if (count('capital') + count('division') !== 8 || count('capital') + count('division') + count('district') !== 64) fail('expected 8 divisional and 64 district headquarters');

// ---- pourashavas (OSM, partial) ----
const osmFile = join(CACHE, 'osm-pourashava.json');
if (!existsSync(osmFile)) {
  const q = '[out:json][timeout:300][bbox:20.5,88.0,26.7,92.7];(rel[boundary=administrative][name~"(Pourashava|Paurashava|Pourasava|Paurasava|Municipality)$",i];rel[boundary=administrative]["name:en"~"(Pourashava|Paurashava|Pourasava|Paurasava|Municipality)$",i];);out body geom;';
  let ok = false;
  for (let i = 0; i < 6 && !ok; i++) for (const url of OVERPASS) {
    if (i) await new Promise((r) => setTimeout(r, 15000 * i));
    const res = await fetch(url, { method: 'POST', headers: { 'User-Agent': 'geo-build-script/1.0' }, body: new URLSearchParams({ data: q }) }).catch(() => null);
    const text = res?.ok ? await res.text() : '';
    if (text.includes('"elements"') && !/runtime error/.test(text)) { writeFileSync(osmFile, text); ok = true; break; }
  }
  if (!ok) fail('Overpass unavailable; retry later');
}
const conv = join(CACHE, 'pourashava.geojson');
execFileSync('npx', ['-y', 'osmtogeojson@3.0.0-beta.5', `"${osmFile}"`, '>', `"${conv}"`], { cwd: ROOT, shell: true, stdio: ['ignore', 'ignore', 'inherit'] });
const raw = read(conv).features.filter((f) => /Polygon/.test(f.geometry?.type));
const tmp = join(CACHE, 'pourashava-ided.geojson');
const pf = [];
for (const f of raw) {
  const t = f.properties.tags ?? f.properties;
  const name = (t['name:en'] ?? t.name ?? '').trim();
  if (!/^[\x20-\x7e]+$/.test(name)) continue; // English name needed for a label
  const c = f.geometry.type === 'Polygon' ? f.geometry.coordinates[0][0] : f.geometry.coordinates[0][0][0];
  const up = inside(upazilas, c) ?? upazilas.find(({ g }) => pointInGeometry(c, g))?.p;
  pf.push({ type: 'Feature', properties: { key: slug(name), name, district: up?.district ?? '', osm: f.properties.id ?? f.id ?? '' }, geometry: f.geometry });
}
writeFileSync(tmp, JSON.stringify({ type: 'FeatureCollection', features: pf }));
const out = join(ROOT, 'data', 'geo', 'pourashavas.geojson');
execFileSync('npx', ['-y', 'mapshaper@0.6.102', '-i', tmp, '-clip', 'data/geo/country.geojson', '-simplify', 'interval=40', 'keep-shapes', '-clean',
  '-each', '"area_km2=Math.round(this.area/1e4)/100"', '-o', out, 'format=geojson', 'rfc7946', 'precision=0.0001', 'force'], { cwd: ROOT, shell: true, stdio: ['ignore', 'ignore', 'inherit'] });
const gj = read(out);
const ids = new Map();
gj.features = gj.features.filter((f) => f.geometry && f.properties.district).map((f) => {
  const n = (ids.get(f.properties.key) ?? 0) + 1;
  ids.set(f.properties.key, n);
  const p = f.properties;
  return { type: 'Feature', properties: { id: n > 1 ? `${p.key}-${n}` : p.key, name: p.name, district: p.district, area_km2: p.area_km2, osm: p.osm }, geometry: f.geometry };
}).sort((a, b) => a.properties.id.localeCompare(b.properties.id));
writeFileSync(out, JSON.stringify({ type: 'FeatureCollection', source: 'osm-bgd-pourashavas', ...gj, features: gj.features }));
console.log(`pourashavas.geojson: ${gj.features.length} outlines (OpenStreetMap coverage is partial)`);
