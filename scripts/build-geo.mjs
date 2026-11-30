// Rebuilds data/geo/*.geojson from upstream (dev-only). Run: node scripts/build-geo.mjs
// Needs network on first run; downloads are cached in .cache/. Uses mapshaper via npx.
import { readFileSync, writeFileSync, existsSync, mkdirSync, statSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

const ROOT = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const CACHE = join(ROOT, '.cache');
const OUT = join(ROOT, 'data', 'geo');
const MAPSHAPER = ['-y', 'mapshaper@0.6.102'];
// OCHA COD-AB v03 (BBS boundaries, valid 2023-05-21): upazilas with P-codes and parent districts.
const HDX_AB = 'https://data.humdata.org/dataset/401d3fae-4262-48c9-891f-461fd776d49b/resource/cec2abe3-d8b7-4025-9362-9f7e780f2a07/download/bgd_admin_boundaries.geojson.zip';
// OCHA COD-PS: 2022 census population by upazila (on the older 2015 upazila set, matched by name).
const HDX_POP = 'https://data.humdata.org/dataset/fdf0606c-8a3b-421a-b3e8-903301e5b2ff/resource/f23d4da2-e473-4960-9d94-37df92c8d044/download/bgd_admpop_adm3_2022.csv';
const BBOX = '[bbox:20.5,88.0,26.7,92.7]'; // bbox not area: far cheaper for public Overpass; outputs are clipped to the country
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

const slug = (s) => s.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const latin = (s) => !!s && /^[\x20-\x7e–—’]+$/.test(s);
const bengali = (s) => !!s && /[ঀ-৿]/.test(s);

function districtLookup(admin) {
  const lookup = new Map();
  for (const d of admin.districts) for (const n of [d.name, d.id, ...d.aliases]) lookup.set(norm(n), d);
  return lookup;
}

// Upazilas from OCHA COD-AB v03, tagged with our district/division ids. Returns { path, list }.
async function upazilasRaw(admin) {
  const zip = await download(HDX_AB, 'hdx-ab-geojson.zip');
  const dir = join(CACHE, 'hdx-ab');
  if (!existsSync(dir) || !readdirSync(dir).length) { mkdirSync(dir, { recursive: true }); execFileSync('unzip', ['-o', '-q', zip, '-d', dir]); }
  const file = readdirSync(dir).find((n) => /admin3.*\.geojson$/i.test(n)) ?? fail('no admin3 GeoJSON in the HDX zip');
  const raw = JSON.parse(readFileSync(join(dir, file), 'utf8'));
  const lookup = districtLookup(admin);
  const count = new Map(), list = [];
  for (const f of raw.features) {
    const p = f.properties;
    const d = lookup.get(norm(p.adm2_name)) ?? fail(`unmatched upstream district "${p.adm2_name}"`);
    const base = slug(p.adm3_name);
    count.set(base, (count.get(base) ?? 0) + 1);
    list.push({ f, d, base, name: p.adm3_name.trim(), pcode: p.adm3_pcode, area: p.area_sqkm });
  }
  for (const u of list) {
    u.id = count.get(u.base) > 1 ? `${u.base}-${u.d.id}` : u.base; // names like "Kotwali" repeat across districts
    u.f.properties = { id: u.id, name: u.name, district: u.d.id, division: u.d.division, pcode: u.pcode };
  }
  if (new Set(list.map((u) => u.id)).size !== list.length) fail('duplicate upazila ids');
  const empty = admin.districts.filter((d) => !list.some((u) => u.d.id === d.id)).map((d) => d.id);
  if (empty.length) fail(`districts with no upazilas: ${empty.join(', ')}`);
  const path = join(CACHE, 'adm3-ided.geojson');
  writeFileSync(path, JSON.stringify(raw));
  return { path, list };
}

// 2022 census population per upazila, matched to v03 upazilas by district + name.
async function upazilaStats(admin, list) {
  const csv = readFileSync(await download(HDX_POP, 'hdx-pop-adm3.csv'), 'utf8').replace(/^﻿/, '').trim().split(/\r?\n/);
  const head = csv[0].split(',');
  const col = (k) => head.indexOf(k);
  const lookup = districtLookup(admin);
  const key = (dist, name) => `${dist}|${norm(name).replace(/upazila|thana/g, '')}`;
  const pop = new Map();
  for (const line of csv.slice(1)) {
    const c = line.split(',');
    const d = lookup.get(norm(c[col('ADM2_NAME')]));
    if (d) pop.set(key(d.id, c[col('ADM3_NAME')]), Number(c[col('T_TL')]));
  }
  const out = {}, unmatched = [];
  for (const u of list) {
    const p = pop.get(key(u.d.id, u.name));
    const rec = {};
    if (Number.isFinite(p)) rec.population = { label: 'Population', value: p, unit: 'persons', year: 2022, source: 'ocha-cod-ps-bgd-2022', status: 'verified' };
    else unmatched.push(`${u.d.id}/${u.name}`);
    if (Number.isFinite(u.area)) rec.area_km2 = { label: 'Area (mapped)', value: Math.round(u.area * 10) / 10, unit: 'km²', year: 2023, source: 'ocha-cod-ab-bgd', status: 'verified' };
    if (rec.population && rec.area_km2) rec.density_per_km2 = { label: 'Population density', value: Math.round(p / rec.area_km2.value), unit: 'persons/km²', year: 2022, source: ['ocha-cod-ps-bgd-2022', 'ocha-cod-ab-bgd'], status: 'verified', derived: true };
    out[u.id] = rec;
  }
  console.log(`upazila population: ${list.length - unmatched.length}/${list.length} matched${unmatched.length ? `; no 2022 figure for: ${unmatched.join(', ')}` : ''}`);
  return out;
}

// Overpass ways (out geom) → GeoJSON LineString features; props returning null drops the way.
const wayFeatures = (osm, props) => osm.elements.filter((e) => e.type === 'way' && e.geometry?.length > 1)
  .map((e) => ({ type: 'Feature', properties: props(e.tags ?? {}), geometry: { type: 'LineString', coordinates: e.geometry.map((g) => [g.lon, g.lat]) } }))
  .filter((f) => f.properties);
const writeTmp = (name, features) => { const p = join(CACHE, name); writeFileSync(p, JSON.stringify({ type: 'FeatureCollection', features })); return p; };

const ROAD_CLASS = { N: 'national', R: 'regional', Z: 'zila' };
async function roadsRaw() {
  // two smaller queries: public Overpass rejects one big one when busy
  const osm = { elements: [...(await overpass('osm-roads.json', 'way[highway~"^(motorway|trunk|primary)(_link)?$"];out tags geom;')).elements,
    ...(await overpass('osm-roads-secondary.json', 'way[highway~"^secondary(_link)?$"];out tags geom;')).elements] };
  return writeTmp('roads-ided.geojson', wayFeatures(osm, (t) => {
    const ref = (t.ref ?? '').split(';')[0].trim().toUpperCase().replace(/\s+/g, '');
    const byRef = /^[NRZ]\d+$/.test(ref) ? ROAD_CLASS[ref[0]] : null;
    const cls = byRef ?? (/^(motorway|trunk)/.test(t.highway) ? 'national' : /^primary/.test(t.highway) ? 'regional' : 'zila');
    return { key: byRef ? ref : `${cls}-other`, cls, ref: byRef ? ref : '', name: [t['name:en'], t.name].find(latin) ?? '' };
  }));
}

async function railRaw() {
  const osm = await overpass('osm-rail.json', 'way[railway=rail][!service];out tags geom;');
  return writeTmp('rail-ided.geojson', wayFeatures(osm, () => ({ key: 'railway' })));
}

async function waterwaysRaw() {
  const osm = await overpass('osm-waterways.json', 'way[waterway=river][name];out tags geom;');
  const major = new RegExp(`^(${RIVERS.map((r) => r[1]).join('|')})( River)?$`, 'i');
  return writeTmp('waterways-ided.geojson', wayFeatures(osm, (t) => {
    const en = [t['name:en'], t.name].find(latin)?.trim(), bn = [t['name:bn'], t.name].find(bengali)?.trim();
    if (!en || major.test(en)) return null; // majors live in rivers.geojson; rivers without an English name are left out
    return { key: en.replace(/\s+river$/i, ''), name_bn: bn ?? '' };
  }));
}

async function waterRaw() {
  await overpass('osm-water.json', '(wr[natural=water][name][water!~"^(river|canal|stream|ditch|drain|pond|fishpond|wastewater|basin|moat)$"];wr[natural=wetland][name];);out tags geom;');
  const conv = join(CACHE, 'water.geojson');
  if (!existsSync(conv)) execFileSync('npx', ['-y', 'osmtogeojson@3.0.0-beta.5', `"${join(CACHE, 'osm-water.json')}"`, '>', `"${conv}"`], { cwd: ROOT, shell: true, stdio: ['ignore', 'ignore', 'inherit'] });
  const gj = JSON.parse(readFileSync(conv, 'utf8'));
  return writeTmp('water-ided.geojson', gj.features.filter((f) => /Polygon/.test(f.geometry?.type)).map((f) => {
    const t = f.properties.tags ?? f.properties;
    const en = [t['name:en'], t.name].find(latin)?.trim(), bn = [t['name:bn'], t.name].find(bengali)?.trim();
    const kind = t.natural === 'wetland' ? 'wetland' : (t.water ?? 'lake');
    return { type: 'Feature', properties: { key: en ?? bn ?? '', name_bn: en ? (bn ?? '') : '', kind }, geometry: f.geometry };
  }).filter((f) => f.properties.key));
}

// Unique slug ids for features keyed by a display string (Bangla-only names fall back to "feature").
function idsFrom(features, keyOf) {
  const seen = new Map();
  return features.map((f) => {
    const base = slug(keyOf(f)) || 'feature';
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return n > 1 ? `${base}-${n}` : base;
  });
}

async function overpass(file, body) {
  const path = join(CACHE, file);
  if (!existsSync(path)) {
    const q = `[out:json][timeout:300]${BBOX};${body}`;
    let ok = false;
    for (let i = 0; i < 8 && !ok; i++) for (const url of OVERPASS) {
      if (i) await new Promise((r) => setTimeout(r, 15000 * i)); // public Overpass is often at capacity: back off
      try { await download(url, file, { method: 'POST', headers: { 'User-Agent': 'geo-build-script/1.0' }, body: new URLSearchParams({ data: q }) }); ok = true; break; }
      catch (e) { console.warn(e.message); }
    }
    if (!ok) fail('Overpass unavailable; retry later');
  }
  const osm = JSON.parse(readFileSync(path, 'utf8'));
  if (!Array.isArray(osm.elements) || /runtime error/.test(osm.remark ?? '')) fail(`${file}: bad Overpass response; delete it and retry`);
  return osm;
}

async function riversRaw() {
  const re = RIVERS.map((r) => r[1]).join('|');
  const osm = await overpass('osm-rivers.json', `(way[waterway=river]["name:en"~"^(${re})( River)?$",i];way[waterway=river][name~"^(${re})( River)?$",i];);out geom;`);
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
const upz = await upazilasRaw(admin);
const rivers = await riversRaw();
const roads = await roadsRaw(), rail = await railRaw(), waterways = await waterwaysRaw(), water = await waterRaw();
const GEO = (name) => ['-o', `data/geo/${name}.geojson`, 'format=geojson', 'rfc7946', 'precision=0.0001'];

// One mapshaper run so upazilas, districts, divisions and country share the same simplified arcs
// (every boundary nests exactly).
mapshaper('-i', upz.path, 'name=upazilas',
  '-simplify', 'interval=150', 'keep-shapes', '-clean',
  ...GEO('upazilas'),
  '-dissolve', 'district', 'copy-fields=division', '+', 'name=districts', ...GEO('districts'),
  '-dissolve', 'division', '+', 'name=divisions', ...GEO('divisions'),
  '-target', 'districts', '-dissolve', '+', 'name=country', '-each', '"id=1"', ...GEO('country'));
const CLIP = ['-clip', 'data/geo/country.geojson'];
mapshaper('-i', rivers, ...CLIP, '-dissolve', 'id', '-simplify', 'interval=250', ...GEO('rivers'));
mapshaper('-i', roads, ...CLIP, '-dissolve', 'key', 'copy-fields=cls,ref,name', '-simplify', 'interval=150', ...GEO('roads'));
mapshaper('-i', rail, ...CLIP, '-dissolve', 'key', '-simplify', 'interval=150', ...GEO('railways'));
mapshaper('-i', waterways, ...CLIP, '-dissolve', 'key', 'copy-fields=name_bn', '-simplify', 'interval=250', ...GEO('waterways'));
// Water bodies of at least 1 km² only: Bangladesh has hundreds of thousands of mapped ponds.
mapshaper('-i', water, ...CLIP, '-dissolve2', 'key', 'copy-fields=name_bn,kind',
  '-filter', '"this.area >= 1e6"', '-simplify', 'interval=100', 'keep-shapes', '-clean', ...GEO('waterbodies'));

const divName = new Map(admin.divisions.map((d) => [d.id, d.name]));
const distName = new Map(admin.districts.map((d) => [d.id, d.name]));
const byId = new Map(RIVERS.map(([id, re, bn]) => [id, { name: re.split('|')[0], bn }]));
const AB = 'ocha-cod-ab-bgd';
const opt = (k, v) => (v ? { [k]: v } : {});
const OTHER = { national: 'Other national roads', regional: 'Other regional roads', zila: 'Other zila roads' };

const u = finish('upazilas.geojson', (p) => ({ id: p.id, name: p.name, district: p.district, division: p.division, pcode: p.pcode }), AB);
const dist = finish('districts.geojson', (p) => ({ id: p.district, name: distName.get(p.district), division: p.division }), AB);
const div = finish('divisions.geojson', (p) => ({ id: p.division, name: divName.get(p.division) }), AB);
finish('country.geojson', () => ({ id: 'bgd', name: 'Bangladesh' }), AB);
finish('rivers.geojson', (p) => ({ id: p.id, name: byId.get(p.id).name, ...opt('name_bn', byId.get(p.id).bn) }), 'osm-bgd-rivers');
finish('roads.geojson', (p) => ({ id: slug(p.key), name: p.ref || OTHER[p.cls], class: p.cls, ...opt('ref', p.ref), ...opt('label', p.name) }), 'osm-bgd-roads');
finish('railways.geojson', (p) => ({ id: slug(p.key), name: 'Railway' }), 'osm-bgd-railways');
for (const [file, src] of [['waterways.geojson', 'osm-bgd-waterways'], ['waterbodies.geojson', 'osm-bgd-waterbodies']]) {
  const path = join(OUT, file);
  const gj = JSON.parse(readFileSync(path, 'utf8'));
  const ids = idsFrom(gj.features, (f) => f.properties.key);
  gj.features.forEach((f, i) => { const p = f.properties; f.properties = { id: ids[i], name: p.key, ...opt('name_bn', p.name_bn), ...opt('kind', p.kind) }; });
  writeFileSync(path, JSON.stringify(gj));
  finish(file, (p) => p, src);
}

// Upazila register (generated; admin.json stays the hand-curated division/district register).
const reg = [...upz.list].sort((a, b) => a.d.id.localeCompare(b.d.id) || a.name.localeCompare(b.name))
  .map((x) => `    ${JSON.stringify({ id: x.id, name: x.name, district: x.d.id, pcode: x.pcode })}`);
writeFileSync(join(ROOT, 'data', 'upazilas.json'), `{
  "_comment": "Generated by scripts/build-geo.mjs from OCHA COD-AB v03. Do not edit by hand; ids are stable slugs (district suffix only where a name repeats).",
  "source": "${AB}",
  "upazilas": [
${reg.join(',\n')}
  ]
}
`);
writeFileSync(join(ROOT, 'data', 'stats', 'upazilas.json'), JSON.stringify(await upazilaStats(admin, upz.list), null, 1) + '\n');

if (dist.features.length !== 64 || new Set(dist.features.map((f) => f.properties.id)).size !== 64) fail('districts output is not 64 unique ids');
if (div.features.length !== 8 || div.features.some((f) => !f.properties.name)) fail('divisions output is not 8 named divisions');
if (u.features.length !== upz.list.length) fail(`upazilas output has ${u.features.length} features, register has ${upz.list.length}`);
console.log(`build-geo: ok (${upz.list.length} upazilas)`);
