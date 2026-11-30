// Rebuilds data/geo/*.geojson from upstream (dev-only). Run: node scripts/build-geo.mjs
// Needs network on first run; downloads are cached in .cache/. Uses mapshaper via npx.
import { readFileSync, writeFileSync, existsSync, mkdirSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

const ROOT = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const CACHE = join(ROOT, '.cache');
const OUT = join(ROOT, 'data', 'geo');
const MAPSHAPER = ['-y', 'mapshaper@0.6.102'];
const GB_API = 'https://www.geoboundaries.org/api/current/gbOpen/BGD/ADM2/';
const OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];

// Major rivers: id, Overpass name regex (matched against name:en / name / int_name), Bangla name.
// Bangla names are the standard Bangla Academy forms; omitted where not confidently known.
const RIVERS = [
  ['padma', 'Padma', 'পদ্মা'],
  ['jamuna', 'Jamuna', 'যমুনা'],
  ['meghna', 'Meghna', 'মেঘনা'],
  ['brahmaputra', 'Brahmaputra', 'ব্রহ্মপুত্র'],
  ['teesta', 'Teesta|Tista', 'তিস্তা'],
  ['surma', 'Surma', 'সুরমা'],
  ['kushiyara', 'Kushiyara', 'কুশিয়ারা'],
  ['karnaphuli', 'Karnaphuli|Karnafuli', 'কর্ণফুলী'],
  ['dharla', 'Dharla', 'ধরলা'],
  ['atrai', 'Atrai', 'আত্রাই'],
  ['mahananda', 'Mahananda', 'মহানন্দা'],
  ['gorai', 'Gorai|Garai', 'গড়াই'],
  ['madhumati', 'Madhumati|Madhumoti', 'মধুমতী'],
  ['arial-khan', 'Arial Khan', 'আড়িয়াল খাঁ'],
  ['dhaleshwari', 'Dhaleshwari|Dhaleswari', 'ধলেশ্বরী'],
  ['buriganga', 'Buriganga', 'বুড়িগঙ্গা'],
  ['shitalakshya', 'Shitalakshya|Sitalakshya|Shitalakhya|Sitalakhya|Shitalakkhya', 'শীতলক্ষ্যা'],
  ['turag', 'Turag', 'তুরাগ'],
  ['gumti', 'Gumti|Gomti|Gomati', 'গোমতী'],
  ['sangu', 'Sangu', 'সাঙ্গু'],
  ['matamuhuri', 'Matamuhuri', 'মাতামুহুরী'],
  ['feni', 'Feni', 'ফেনী'],
  ['rupsha', 'Rupsha|Rupsa', 'রূপসা'],
  ['pasur', 'Pasur|Passur|Pashur', 'পশুর'],
  ['kopotakkho', 'Kopotakkho|Kobadak|Kapotaksha', 'কপোতাক্ষ'],
  ['tetulia', 'Tetulia|Tentulia', 'তেঁতুলিয়া'],
  ['kirtankhola', 'Kirtankhola', 'কীর্তনখোলা'],
  ['bhairab', 'Bhairab|Bhairav', 'ভৈরব'],
];

const mapshaper = (...args) => execFileSync('npx', [...MAPSHAPER, ...args], { cwd: ROOT, stdio: 'inherit', shell: true });
const norm = (s) => s.normalize('NFKD').toLowerCase().replace(/[^a-z]/g, '');

async function download(url, file, opts) {
  const path = join(CACHE, file);
  if (existsSync(path)) return path;
  const res = await fetch(url, opts);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  writeFileSync(path, Buffer.from(await res.arrayBuffer()));
  console.log(`downloaded ${file}`);
  return path;
}

function fail(msg) { console.error(`build-geo: ${msg}`); process.exit(1); }

async function districtsRaw(admin) {
  await download(GB_API, 'gb-meta.json');
  const meta = JSON.parse(readFileSync(join(CACHE, 'gb-meta.json'), 'utf8'));
  const raw = JSON.parse(readFileSync(await download(meta.gjDownloadURL, 'gb-adm2.geojson'), 'utf8'));
  if (raw.features.length !== 64) fail(`upstream has ${raw.features.length} ADM2 features, expected 64`);

  const lookup = new Map();
  for (const d of admin.districts) for (const n of [d.name, d.id, ...d.aliases]) lookup.set(norm(n), d);
  const seen = new Set();
  for (const f of raw.features) {
    const p = f.properties;
    const d = lookup.get(norm(p.shapeName));
    if (!d) fail(`unmatched upstream district "${p.shapeName}"`);
    if (seen.has(d.id)) fail(`duplicate match for ${d.id} ("${p.shapeName}")`);
    seen.add(d.id);
    const pcode = p.ADM2_PCODE || p.pcode || p.shapeISO; // geoBoundaries BGD has none; HDX COD has ADM2_PCODE
    f.properties = { id: d.id, name: d.name, division: d.division, ...(pcode ? { pcode } : {}) };
  }
  const missing = admin.districts.filter((d) => !seen.has(d.id)).map((d) => d.id);
  if (missing.length) fail(`admin districts with no geometry: ${missing.join(', ')}`);
  const path = join(CACHE, 'adm2-ided.geojson');
  writeFileSync(path, JSON.stringify(raw));
  return path;
}

async function riversRaw() {
  const path = join(CACHE, 'osm-rivers.json');
  if (!existsSync(path)) {
    const re = RIVERS.map((r) => r[1]).join('|');
    // bbox not area: far cheaper for public Overpass; output is clipped to the country later
    const q = `[out:json][timeout:300][bbox:20.5,88.0,26.7,92.7];
(way[waterway=river]["name:en"~"^(${re})( River)?$",i];way[waterway=river][name~"^(${re})( River)?$",i];);out geom;`;
    let ok = false;
    for (let i = 0; i < 8 && !ok; i++) for (const url of OVERPASS) {
      if (i) await new Promise((r) => setTimeout(r, 15000 * i)); // public Overpass is often at capacity: back off
      try { await download(url, 'osm-rivers.json', { method: 'POST', headers: { 'User-Agent': 'geo-build-script/1.0' }, body: new URLSearchParams({ data: q }) }); ok = true; break; }
      catch (e) { console.warn(e.message); }
    }
    if (!ok) fail('Overpass unavailable; retry later');
  }
  const osm = JSON.parse(readFileSync(path, 'utf8'));
  const features = [];
  for (const e of osm.elements) {
    const label = e.tags['name:en'] || e.tags.name || '';
    const r = RIVERS.find(([, re]) => new RegExp(`^(${re})( River)?$`, 'i').test(label.trim()));
    if (!r || !e.geometry) continue;
    features.push({ type: 'Feature', properties: { id: r[0] }, geometry: { type: 'LineString', coordinates: e.geometry.map((g) => [g.lon, g.lat]) } });
  }
  const out = join(CACHE, 'rivers-ided.geojson');
  writeFileSync(out, JSON.stringify({ type: 'FeatureCollection', features }));
  return out;
}

function finish(file, props, source) {
  const path = join(OUT, file);
  const gj = { type: 'FeatureCollection', source, ...JSON.parse(readFileSync(path, 'utf8')) };
  gj.features = gj.features.map((f) => ({ type: 'Feature', properties: props(f.properties), geometry: f.geometry }))
    .sort((a, b) => a.properties.id.localeCompare(b.properties.id));
  for (const f of gj.features) if (!f.geometry || !f.geometry.coordinates.length) fail(`${file}: empty geometry for ${f.properties.id}`);
  writeFileSync(path, JSON.stringify(gj));
  console.log(`${file}: ${gj.features.length} features, ${(statSync(path).size / 1024).toFixed(0)} KB`);
  return gj;
}

mkdirSync(CACHE, { recursive: true });
mkdirSync(OUT, { recursive: true });
const admin = JSON.parse(readFileSync(join(ROOT, 'data', 'admin.json'), 'utf8'));
const adm2 = await districtsRaw(admin);
const rivers = await riversRaw();

// One mapshaper run so districts, divisions and country share the same simplified arcs.
mapshaper('-i', adm2, 'name=districts',
  '-simplify', 'interval=200', 'keep-shapes', '-clean',
  '-o', 'data/geo/districts.geojson', 'format=geojson', 'rfc7946', 'precision=0.0001',
  '-dissolve', 'division', '+', 'name=divisions',
  '-o', 'data/geo/divisions.geojson', 'format=geojson', 'rfc7946', 'precision=0.0001',
  '-target', 'districts', '-dissolve', '+', 'name=country', '-each', '"id=1"',
  '-o', 'data/geo/country.geojson', 'format=geojson', 'rfc7946', 'precision=0.0001');
mapshaper('-i', rivers, '-clip', 'data/geo/country.geojson', '-dissolve', 'id',
  '-simplify', 'interval=250',
  '-o', 'data/geo/rivers.geojson', 'format=geojson', 'rfc7946', 'precision=0.0001');

const divName = new Map(admin.divisions.map((d) => [d.id, d.name]));
const byId = new Map(RIVERS.map(([id, re, bn]) => [id, { name: re.split('|')[0], bn }]));
const GB = 'geoboundaries-bgd-adm2';
const dist = finish('districts.geojson', (p) => p, GB);
const div = finish('divisions.geojson', (p) => ({ id: p.division, name: divName.get(p.division) }), GB);
finish('country.geojson', () => ({ id: 'bgd', name: 'Bangladesh' }), GB);
finish('rivers.geojson', (p) => ({ id: p.id, name: byId.get(p.id).name, ...(byId.get(p.id).bn ? { name_bn: byId.get(p.id).bn } : {}) }), 'osm-bgd-rivers');
if (dist.features.length !== 64 || new Set(dist.features.map((f) => f.properties.id)).size !== 64) fail('districts output is not 64 unique ids');
if (div.features.length !== 8 || div.features.some((f) => !f.properties.name)) fail('divisions output is not 8 named divisions');
console.log('build-geo: ok');
