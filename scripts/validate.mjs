#!/usr/bin/env node
// Data + site validation for DeshDarpan. Zero dependencies, Node 20+.
// Usage: node scripts/validate.mjs [repoRoot]   Exit code 1 on any error; warnings never fail.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, dirname, resolve, posix } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { placedInDistrict } from '../js/geo-util.js';

export const BBOX = { minLon: 87.5, maxLon: 93, minLat: 20, maxLat: 27 };
export const STATUSES = ['verified', 'unverified', 'needs-review'];
export const FACT_CATEGORIES = ['history', 'culture', 'economy', 'education', 'infrastructure', 'geography', 'nature'];
export const SOURCE_FIELDS = ['title', 'publisher', 'url', 'licence', 'reference_date', 'accessed'];
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const LANDMARK_KINDS = ['heritage', 'religious', 'museum', 'nature', 'landmark'];
export const ROAD_CLASSES = ['national', 'regional', 'zila'];
export const LAYER_KINDS = ['roads', 'railways', 'waterways', 'waterbodies', 'landmarks', 'cities', 'urban-centres', 'pourashavas'];
export const CITY_KINDS = ['capital', 'division', 'district', 'upazila'];
const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const isComment = (k) => k.startsWith('_'); // "_comment" etc. are allowed in any JSON object
const result = () => ({ errors: [], warnings: [], info: [] });

// ---------- admin ----------

export function adminIndex(admin) {
  const divisions = new Set(), districts = new Set(), districtDivision = new Map(), upazilas = new Set(), upazilaDistrict = new Map();
  for (const d of admin?.divisions ?? []) if (d?.id) divisions.add(d.id);
  for (const d of admin?.districts ?? []) if (d?.id) { districts.add(d.id); districtDivision.set(d.id, d.division); }
  for (const u of admin?.upazilas ?? []) if (u?.id) { upazilas.add(u.id); upazilaDistrict.set(u.id, u.district); }
  return { divisions, districts, districtDivision, upazilas, upazilaDistrict };
}

export function checkAdmin(admin) {
  const r = result();
  if (!isObj(admin) || !Array.isArray(admin.divisions) || !Array.isArray(admin.districts)) {
    r.errors.push('admin.json must be an object with divisions[] and districts[]');
    return r;
  }
  const { divisions, districts } = admin;
  if (divisions.length !== 8) r.errors.push(`expected exactly 8 divisions, found ${divisions.length}`);
  if (districts.length !== 64) r.errors.push(`expected exactly 64 districts, found ${districts.length}`);
  for (const [kind, list] of [['division', divisions], ['district', districts]]) {
    const ids = new Set(), names = new Set();
    for (const x of list) {
      if (typeof x?.id !== 'string' || !SLUG.test(x.id)) r.errors.push(`${kind} id ${JSON.stringify(x?.id)} is not a lowercase slug`);
      else if (ids.has(x.id)) r.errors.push(`duplicate ${kind} id "${x.id}"`);
      else ids.add(x.id);
      if (!x?.name) r.errors.push(`${kind} "${x?.id}" has no name`);
      else if (names.has(x.name)) r.errors.push(`duplicate ${kind} name "${x.name}"`);
      else names.add(x.name);
    }
  }
  const divIds = new Set(divisions.map((d) => d?.id));
  const perDivision = new Map();
  for (const d of districts) {
    if (!divIds.has(d?.division)) r.errors.push(`district "${d?.id}" references unknown division ${JSON.stringify(d?.division)}`);
    else perDivision.set(d.division, (perDivision.get(d.division) ?? 0) + 1);
  }
  for (const id of divIds) if (!perDivision.get(id)) r.errors.push(`division "${id}" has no districts`);
  r.info.push(`${divisions.length} divisions, ${districts.length} districts`);
  return r;
}

/** data/upazilas.json: { source, upazilas: [{ id, name, district, pcode }] }. */
export function checkUpazilaRegister(reg, admin) {
  const r = result();
  if (!isObj(reg) || !Array.isArray(reg.upazilas)) { r.errors.push('expected an object with upazilas[]'); return r; }
  if (!reg.source) r.errors.push('missing top-level "source"');
  const idx = adminIndex(admin), ids = new Set(), pcodes = new Set(), perDistrict = new Map();
  for (const [i, u] of reg.upazilas.entries()) {
    const where = `upazilas[${i}] ${JSON.stringify(u?.id)}`;
    if (typeof u?.id !== 'string' || !SLUG.test(u.id)) r.errors.push(`${where}: id is not a lowercase slug`);
    else if (ids.has(u.id)) r.errors.push(`duplicate upazila id "${u.id}"`);
    else ids.add(u.id);
    if (!u?.name) r.errors.push(`${where}: no name`);
    if (!idx.districts.has(u?.district)) r.errors.push(`${where}: unknown district ${JSON.stringify(u?.district)}`);
    else perDistrict.set(u.district, (perDistrict.get(u.district) ?? 0) + 1);
    if (u?.pcode) { if (pcodes.has(u.pcode)) r.errors.push(`${where}: duplicate pcode ${u.pcode}`); pcodes.add(u.pcode); }
  }
  for (const d of idx.districts) if (!perDistrict.get(d)) r.errors.push(`district "${d}" has no upazilas`);
  r.info.push(`${reg.upazilas.length} upazilas`);
  return r;
}

// ---------- geometry ----------

export function signedArea(ring) {
  let a = 0;
  for (let i = 0; i < ring.length - 1; i++) a += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1];
  return a / 2; // > 0 means counter-clockwise in lon/lat
}

const orient = (a, b, c) => Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
const onSeg = (a, b, p) => Math.min(a[0], b[0]) <= p[0] && p[0] <= Math.max(a[0], b[0]) && Math.min(a[1], b[1]) <= p[1] && p[1] <= Math.max(a[1], b[1]);
function segmentsIntersect(a, b, c, d) {
  const o1 = orient(a, b, c), o2 = orient(a, b, d), o3 = orient(c, d, a), o4 = orient(c, d, b);
  if (o1 !== o2 && o3 !== o4) return true;
  return (o1 === 0 && onSeg(a, b, c)) || (o2 === 0 && onSeg(a, b, d)) || (o3 === 0 && onSeg(c, d, a)) || (o4 === 0 && onSeg(c, d, b));
}

/** Returns a position near the first self-intersection of a closed ring, or null. O(n²) with bbox reject. */
export function selfIntersection(ring) {
  const p = ring.filter((q, i) => i === 0 || q[0] !== ring[i - 1][0] || q[1] !== ring[i - 1][1]);
  const n = p.length - 1; // segment count
  for (let i = 0; i < n; i++) {
    const a = p[i], b = p[i + 1];
    const x0 = Math.min(a[0], b[0]), x1 = Math.max(a[0], b[0]), y0 = Math.min(a[1], b[1]), y1 = Math.max(a[1], b[1]);
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue; // first and last segments share the closing vertex
      const c = p[j], d = p[j + 1];
      if (Math.max(c[0], d[0]) < x0 || Math.min(c[0], d[0]) > x1 || Math.max(c[1], d[1]) < y0 || Math.min(c[1], d[1]) > y1) continue;
      if (segmentsIntersect(a, b, c, d)) return a;
    }
  }
  return null;
}

function checkPositions(list, where, r) {
  for (const q of list) {
    if (!Array.isArray(q) || q.length < 2 || !Number.isFinite(q[0]) || !Number.isFinite(q[1])) {
      r.errors.push(`${where}: invalid position ${JSON.stringify(q)}`);
      return false;
    }
    if (q[0] < BBOX.minLon || q[0] > BBOX.maxLon || q[1] < BBOX.minLat || q[1] > BBOX.maxLat) {
      r.errors.push(`${where}: position [${q[0]}, ${q[1]}] outside Bangladesh bbox (lon ${BBOX.minLon}–${BBOX.maxLon}, lat ${BBOX.minLat}–${BBOX.maxLat})`);
      return false;
    }
  }
  return true;
}

/** Validates one geometry, pushing errors to r. Returns the number of rings with non-RFC 7946 winding. */
function checkGeometry(g, label, r) {
  if (g.type === 'Point') { checkPositions([g.coordinates], label, r); return 0; }
  const polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : null;
  const lines = g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : null;
  if (!Array.isArray(polys ?? lines) || (polys && polys.some((p) => !Array.isArray(p)))) {
    r.errors.push(`${label}: coordinates are not nested arrays`);
    return 0;
  }
  for (const [i, line] of (lines ?? []).entries()) {
    if (!Array.isArray(line) || line.length < 2) r.errors.push(`${label} line ${i}: needs ≥2 positions`);
    else checkPositions(line, `${label} line ${i}`, r);
  }
  let badWinding = 0;
  for (const [pi, poly] of (polys ?? []).entries()) {
    if (!poly.length) { r.errors.push(`${label} polygon ${pi}: no rings`); continue; }
    for (const [k, ring] of poly.entries()) {
      const where = `${label} polygon ${pi} ring ${k}`;
      if (!Array.isArray(ring) || ring.length < 4) { r.errors.push(`${where}: ${ring?.length ?? 0} positions (need ≥4)`); continue; }
      if (!checkPositions(ring, where, r)) continue;
      const a = ring[0], b = ring[ring.length - 1];
      if (a[0] !== b[0] || a[1] !== b[1]) { r.errors.push(`${where}: ring not closed (first ≠ last position)`); continue; }
      const area = signedArea(ring);
      if (Math.abs(area) < 1e-10) { r.errors.push(`${where}: degenerate ring (zero area)`); continue; }
      if ((k === 0) !== (area > 0)) badWinding++;
      const x = selfIntersection(ring);
      if (x) r.errors.push(`${where}: self-intersection near [${x[0]}, ${x[1]}]`);
    }
  }
  return badWinding;
}

const ALLOWED = {
  rivers: ['LineString', 'MultiLineString', 'Polygon', 'MultiPolygon'],
  roads: ['LineString', 'MultiLineString'], railways: ['LineString', 'MultiLineString'], waterways: ['LineString', 'MultiLineString'],
  landmarks: ['Point'], cities: ['Point'],
};
const REGISTERED = { districts: 'districts', divisions: 'divisions', upazilas: 'upazilas' };
// kinds whose features need a name but whose files are not under a single registry check
const NAMED_ONLY = new Set(['unions']);

/** kind: 'districts' | 'divisions' | 'upazilas' | 'rivers' | 'roads' | 'railways' | 'waterways' | 'waterbodies' | 'landmarks' */
export function checkGeo(fc, kind, admin) {
  const r = result();
  if (!isObj(fc) || fc.type !== 'FeatureCollection' || !Array.isArray(fc.features)) {
    r.errors.push('not a GeoJSON FeatureCollection with a features[] array');
    return r;
  }
  const idx = adminIndex(admin);
  const allowed = ALLOWED[kind] ?? ['Polygon', 'MultiPolygon'];
  if (!REGISTERED[kind] && !fc.source) r.errors.push('missing top-level "source"');
  const seen = new Map();
  let badWinding = 0;
  fc.features.forEach((f, i) => {
    const id = f?.properties?.id;
    const label = id ? `"${id}"` : `feature[${i}]`;
    if (f?.type !== 'Feature') r.errors.push(`${label}: type is ${JSON.stringify(f?.type)}, expected "Feature"`);
    if (!id) r.errors.push(`${label}: missing properties.id`);
    else seen.set(id, (seen.get(id) ?? 0) + 1);
    const g = f?.geometry;
    if (!g || !allowed.includes(g.type)) r.errors.push(`${label}: geometry type ${JSON.stringify(g?.type)} not allowed (${allowed.join(', ')})`);
    else badWinding += checkGeometry(g, label, r);
    const p = f?.properties ?? {};
    if (!REGISTERED[kind] && !p.name) r.errors.push(`${label}: missing properties.name`);
    if (kind === 'roads' && !ROAD_CLASSES.includes(p.class)) r.errors.push(`${label}: class ${JSON.stringify(p.class)} not one of ${ROAD_CLASSES.join('|')}`);
    if (kind === 'landmarks') {
      if (!LANDMARK_KINDS.includes(p.kind)) r.errors.push(`${label}: kind ${JSON.stringify(p.kind)} not one of ${LANDMARK_KINDS.join('|')}`);
      if (!idx.districts.has(p.district)) r.errors.push(`${label}: unknown district ${JSON.stringify(p.district)}`);
      if (!p.source) r.errors.push(`${label}: missing properties.source`);
    }
    if (kind === 'cities') {
      if (!CITY_KINDS.includes(p.kind)) r.errors.push(`${label}: kind ${JSON.stringify(p.kind)} not one of ${CITY_KINDS.join('|')}`);
      if (!idx.districts.has(p.district)) r.errors.push(`${label}: unknown district ${JSON.stringify(p.district)}`);
      for (const k of ['upazila', 'city_corporation']) if (p[k] !== undefined && !idx.upazilas.has(p[k])) r.errors.push(`${label}: ${k} ${JSON.stringify(p[k])} is not an upazila id`);
    }
    if (kind === 'urban-centres' && !(Number.isFinite(p.area_km2) && Number.isFinite(p.population_2025))) r.errors.push(`${label}: needs numeric area_km2 and population_2025`);
    if (kind === 'pourashavas' && !idx.districts.has(p.district)) r.errors.push(`${label}: unknown district ${JSON.stringify(p.district)}`);
    if (kind === 'upazilas' && idx.upazilaDistrict.has(id) && p.district !== idx.upazilaDistrict.get(id)) {
      r.errors.push(`${label}: properties.district ${JSON.stringify(p.district)} ≠ register "${idx.upazilaDistrict.get(id)}"`);
    }
    if (kind === 'districts' && idx.districtDivision.has(id) && f.properties.division !== idx.districtDivision.get(id)) {
      r.errors.push(`${label}: properties.division ${JSON.stringify(f.properties.division)} ≠ admin "${idx.districtDivision.get(id)}"`);
    }
  });
  for (const [id, n] of seen) if (n > 1) r.errors.push(`"${id}" appears ${n} times`);
  if (REGISTERED[kind]) {
    const expected = idx[kind];
    for (const id of seen.keys()) if (!expected.has(id)) r.errors.push(`"${id}" is not a ${kind.slice(0, -1)} id in the register`);
    const missing = [...expected].filter((id) => !seen.has(id));
    if (missing.length) r.errors.push(`missing ${missing.length} ${kind}: ${missing.join(', ')}`);
  }
  if (badWinding) r.warnings.push(`${badWinding} ring(s) not RFC 7946 wound (exterior counter-clockwise, holes clockwise)`);
  r.info.push(`${fc.features.length} features`);
  return r;
}

/** Each landmark point must lie inside its own district (or just offshore of it, see placedInDistrict) and name a sourced landmark of that district. */
export function checkLandmarkPlacement(landmarks, districtsGeo, knowledge) {
  const r = result();
  const geom = new Map((districtsGeo?.features ?? []).map((f) => [f.properties?.id, f.geometry]));
  for (const f of landmarks?.features ?? []) {
    const p = f.properties ?? {};
    if (f.geometry?.type !== 'Point' || !geom.has(p.district)) continue;
    const others = [...geom].filter(([id]) => id !== p.district).map(([, g]) => g);
    if (!placedInDistrict(f.geometry.coordinates, geom.get(p.district), others)) r.errors.push(`landmark "${p.id}" lies outside its district "${p.district}"`);
    if (!knowledge?.[p.district]?.landmarks?.some((l) => l.name === p.name)) r.warnings.push(`landmark "${p.id}" has no matching entry in data/knowledge/districts.json`);
  }
  r.info.push(`${landmarks?.features?.length ?? 0} landmarks placed`);
  return r;
}

/** Headquarters: exactly 8 divisional (incl. the capital) and 64 district towns; urban-centre links resolve. */
export function checkCities(cities, urban) {
  const r = result();
  const fs = cities?.features ?? [];
  const n = (k) => fs.filter((f) => f.properties?.kind === k).length;
  if (n('capital') + n('division') !== 8) r.errors.push(`expected 8 divisional headquarters (incl. the capital), found ${n('capital') + n('division')}`);
  if (n('capital') + n('division') + n('district') !== 64) r.errors.push(`expected 64 district headquarters, found ${n('capital') + n('division') + n('district')}`);
  const ucs = new Set((urban?.features ?? []).map((f) => f.properties?.id));
  for (const f of fs) if (f.properties?.urban_centre && !ucs.has(f.properties.urban_centre)) r.errors.push(`city "${f.properties.id}": urban_centre "${f.properties.urban_centre}" not in urban-centres.geojson`);
  r.info.push(`${n('capital')} capital, ${n('division')} divisional, ${n('district')} district, ${n('upazila')} upazila HQs`);
  return r;
}

/** Union files (one per district) and their search index. readJson(rel) → parsed JSON or undefined. */
export function checkUnions(readJson, admin) {
  const r = result();
  const idx = adminIndex(admin);
  const ids = new Set();
  let count = 0;
  for (const d of idx.districts) {
    const fc = readJson(`data/geo/unions/${d}.geojson`);
    if (!fc) { r.errors.push(`data/geo/unions/${d}.geojson is missing`); continue; }
    const g = checkGeo(fc, 'unions', admin);
    r.errors.push(...g.errors.map((m) => `${d}: ${m}`));
    for (const f of fc.features ?? []) {
      const p = f.properties ?? {};
      count++;
      if (ids.has(p.id)) r.errors.push(`duplicate union id "${p.id}"`);
      ids.add(p.id);
      if (idx.upazilaDistrict.get(p.upazila) !== d || p.district !== d) r.errors.push(`union "${p.id}": upazila "${p.upazila}" / district "${p.district}" do not belong to file ${d}`);
    }
  }
  const index = readJson('data/geo/unions/index.json');
  if (!index) r.errors.push('data/geo/unions/index.json is missing');
  else if (index.unions?.length !== count || index.unions.some(([id]) => !ids.has(id))) r.errors.push(`index.json lists ${index.unions?.length} unions; the district files hold ${count}`);
  r.info.push(`${count} unions in ${idx.districts.size} files`);
  return r;
}

/** landcover.json: bounds inside the country box and both overlay images present. */
export function checkLandcover(lc, exists) {
  const r = result();
  const b = lc?.bounds;
  if (!Array.isArray(b) || b.length !== 4 || !b.every(Number.isFinite) || b[0] >= b[2] || b[1] >= b[3]) r.errors.push('bounds must be [west, south, east, north]');
  else if (b[0] < BBOX.minLon || b[2] > BBOX.maxLon || b[1] < BBOX.minLat || b[3] > BBOX.maxLat) r.errors.push('bounds fall outside the Bangladesh bbox');
  for (const k of ['treecover', 'builtup']) {
    const img = lc?.[k]?.image;
    if (!img || !exists(`data/geo/${img}`)) r.errors.push(`${k} image ${JSON.stringify(img)} is missing`);
  }
  if (!lc?.source) r.errors.push('missing "source"');
  return r;
}

/** Night-sky data: star rows, star names, constellation lines, Sun/Moon/planet and Hijri month names. */
export function checkSky(stars, cons, names) {
  const r = result();
  const okRaDec = (ra, dec) => Number.isFinite(ra) && Number.isFinite(dec) && ra >= 0 && ra < 360 && dec >= -90 && dec <= 90;
  const rows = stars?.stars ?? [];
  if (rows.length < 5000) r.errors.push(`stars.json has ${rows.length} stars; expected the Bright Star Catalogue (≥ 5,000)`);
  const hrs = new Set();
  rows.forEach(([ra, dec, mag, , hr], i) => {
    if (!okRaDec(ra, dec) || !Number.isFinite(mag)) r.errors.push(`stars[${i}] (HR ${hr}): bad position or magnitude`);
    hrs.add(hr);
  });
  for (let i = 1; i < rows.length; i++) if (rows[i][2] < rows[i - 1][2]) { r.errors.push('stars must be sorted brightest first'); break; }
  for (const n of stars?.names?.list ?? []) {
    if (!hrs.has(n.hr)) r.errors.push(`star name "${n.en}": HR ${n.hr} is not in the catalogue`);
    if (n.bn !== undefined && !/^[ঀ-৿\s]+$/.test(n.bn)) r.errors.push(`star name "${n.en}": bn "${n.bn}" is not plain Bengali`);
  }
  const list = cons?.constellations ?? [];
  if (list.length < 88) r.errors.push(`expected the 88 IAU constellations, found ${list.length}`);
  for (const c of list) {
    if (!c.id || !c.en) r.errors.push(`constellation ${JSON.stringify(c.id)}: missing id or name`);
    if (!okRaDec(...(c.label ?? []))) r.errors.push(`constellation "${c.id}": bad label point`);
    if ((c.lines ?? []).some((l) => l.length < 2 || l.some(([ra, dec]) => !okRaDec(ra, dec)))) r.errors.push(`constellation "${c.id}": bad line coordinates`);
  }
  if (names?.months?.length !== 12 || names.months.some((m, i) => m.n !== i + 1 || !m.en)) r.errors.push('names.json must list the 12 Hijri months in order');
  for (const k of ['sun', 'moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn']) if (!names?.bodies?.[k]?.en) r.errors.push(`names.json: missing body "${k}"`);
  r.info.push(`${rows.length} stars, ${stars?.names?.list?.length ?? 0} named, ${list.length} constellations`);
  return r;
}

// ---------- stats + knowledge ----------

function requireFields(obj, fields, where, r) {
  for (const f of fields) if (obj[f] === undefined || obj[f] === null || obj[f] === '') r.errors.push(`${where}: missing "${f}"`);
  if (obj.status !== undefined && !STATUSES.includes(obj.status)) r.errors.push(`${where}: status ${JSON.stringify(obj.status)} not one of ${STATUSES.join('|')}`);
}

/** Unknown keys → error; missing ids → one coverage warning. Returns entries to check. */
function entityEntries(data, ids, kind, r) {
  if (!isObj(data)) { r.errors.push(`expected an object keyed by ${kind} id`); return []; }
  const entries = Object.entries(data).filter(([k]) => !isComment(k));
  for (const [k] of entries) if (!ids.has(k)) r.errors.push(`unknown ${kind} id "${k}"`);
  const missing = [...ids].filter((id) => !(id in data));
  if (missing.length) r.warnings.push(`coverage: ${missing.length}/${ids.size} ${kind}s have no entry (${missing.slice(0, 8).join(', ')}${missing.length > 8 ? ', …' : ''})`);
  return entries.filter(([k]) => ids.has(k));
}

function checkMetric(m, where, r) {
  if (!isObj(m)) { r.errors.push(`${where}: metric must be an object, got ${JSON.stringify(m)}`); return; }
  if (m.value === null) { requireFields(m, ['label'], where, r); return; } // missing data is allowed as null
  requireFields(m, ['value', 'label', 'unit', 'year', 'source', 'status'], where, r);
  if (typeof m.value === 'number' && !Number.isFinite(m.value)) r.errors.push(`${where}: value is not finite`);
  else if (m.value !== undefined && typeof m.value !== 'number') r.warnings.push(`${where}: non-numeric value ${JSON.stringify(m.value)}`);
}

function checkMetricSet(set, where, r) {
  if (!isObj(set)) { r.errors.push(`${where}: expected an object of metrics`); return; }
  for (const [k, m] of Object.entries(set)) if (!isComment(k)) checkMetric(m, `${where}.${k}`, r);
  const pop = set.population?.value, area = set.area_km2?.value, dens = set.density_per_km2;
  if (Number.isFinite(pop) && Number.isFinite(area) && area > 0 && Number.isFinite(dens?.value)) {
    const expected = pop / area, off = Math.abs(dens.value - expected) / expected;
    if (off > 0.01) {
      const msg = `${where}.density_per_km2: ${dens.value} differs from population/area = ${expected.toFixed(1)} by ${(off * 100).toFixed(1)}%`;
      (dens.derived ? r.errors : r.warnings).push(msg); // a separately sourced density may use a different year
    }
  }
}

/** kind: 'national' | 'divisions' | 'districts' | 'upazilas' */
export function checkStats(stats, kind, admin) {
  const r = result();
  if (kind === 'national') { checkMetricSet(stats, 'national', r); return r; }
  const idx = adminIndex(admin);
  const entries = entityEntries(stats, idx[kind], kind.slice(0, -1), r);
  for (const [id, set] of entries) checkMetricSet(set, id, r);
  r.info.push(`${entries.length} entities`);
  return r;
}

/** Warn when a division's population differs from the sum of its districts by more than 2%. */
export function checkDivisionTotals(divStats, distStats, admin) {
  const r = result();
  for (const div of admin?.divisions ?? []) {
    const total = divStats?.[div.id]?.population?.value;
    if (!Number.isFinite(total)) continue;
    const kids = (admin.districts ?? []).filter((d) => d.division === div.id);
    const vals = kids.map((d) => distStats?.[d.id]?.population?.value);
    if (!vals.length || !vals.every(Number.isFinite)) continue;
    const sum = vals.reduce((a, b) => a + b, 0), off = Math.abs(sum - total) / total;
    if (off > 0.02) r.warnings.push(`${div.id}: population ${total} vs sum of districts ${sum} (${(off * 100).toFixed(1)}% off)`);
  }
  return r;
}

/** Warn when a district's population differs from the sum of its upazilas by more than 2%. */
export function checkUpazilaTotals(distStats, upzStats, admin) {
  const r = result();
  for (const d of admin?.districts ?? []) {
    const total = distStats?.[d.id]?.population?.value;
    const vals = (admin.upazilas ?? []).filter((u) => u.district === d.id).map((u) => upzStats?.[u.id]?.population?.value);
    if (!Number.isFinite(total) || !vals.length || !vals.every(Number.isFinite)) continue;
    const sum = vals.reduce((a, b) => a + b, 0), off = Math.abs(sum - total) / total;
    if (off > 0.02) r.warnings.push(`${d.id}: population ${total} vs sum of upazilas ${sum} (${(off * 100).toFixed(1)}% off)`);
  }
  return r;
}

/** kind: 'divisions' | 'districts' */
export function checkKnowledge(kn, kind, admin) {
  const r = result();
  const idx = adminIndex(admin);
  const entries = entityEntries(kn, kind === 'divisions' ? idx.divisions : idx.districts, kind.slice(0, -1), r);
  for (const [id, e] of entries) {
    if (!isObj(e)) { r.errors.push(`${id}: expected an object`); continue; }
    if (e.summary !== undefined) {
      if (!isObj(e.summary)) r.errors.push(`${id}.summary: expected an object`);
      else requireFields(e.summary, ['text', 'source', 'status'], `${id}.summary`, r);
    }
    for (const [list, fields] of [['facts', ['category', 'text', 'source', 'status']], ['landmarks', ['name', 'text', 'source', 'status']]]) {
      if (e[list] === undefined) continue;
      if (!Array.isArray(e[list])) { r.errors.push(`${id}.${list}: expected an array`); continue; }
      const texts = new Set();
      e[list].forEach((x, i) => {
        const where = `${id}.${list}[${i}]`;
        if (!isObj(x)) { r.errors.push(`${where}: expected an object`); return; }
        requireFields(x, fields, where, r);
        if (list === 'facts' && x.category && !FACT_CATEGORIES.includes(x.category)) r.errors.push(`${where}: category "${x.category}" not one of ${FACT_CATEGORIES.join('|')}`);
        const t = typeof x.text === 'string' ? x.text.trim().toLowerCase().replace(/\s+/g, ' ') : '';
        if (t && texts.has(t)) r.errors.push(`${where}: duplicate text in ${id}`);
        texts.add(t);
      });
    }
  }
  r.info.push(`${entries.length} entities`);
  return r;
}

// ---------- sources ----------

/** Collects every `source` / `via` id (string or array of strings) in obj into refs: Map<id, string[]>. */
export function collectSourceRefs(obj, where, refs = new Map()) {
  const add = (id) => { if (typeof id === 'string') { if (!refs.has(id)) refs.set(id, []); refs.get(id).push(where); } };
  const walk = (x) => {
    if (Array.isArray(x)) { x.forEach(walk); return; }
    if (!isObj(x)) return;
    for (const [k, v] of Object.entries(x)) {
      if (k === 'source' || k === 'via') (Array.isArray(v) ? v : [v]).forEach(add);
      else walk(v);
    }
  };
  walk(obj);
  return refs;
}

/** registries: { fileName: registryObject }, refs: from collectSourceRefs. */
export function checkSources(registries, refs) {
  const r = result();
  const owner = new Map();
  for (const [file, reg] of Object.entries(registries)) {
    if (!isObj(reg)) { r.errors.push(`${file}: expected an object keyed by source id`); continue; }
    for (const [id, e] of Object.entries(reg)) {
      if (isComment(id)) continue;
      if (owner.has(id)) r.errors.push(`source id "${id}" defined in both ${owner.get(id)} and ${file}`);
      owner.set(id, file);
      if (!isObj(e)) { r.errors.push(`${file} "${id}": expected an object`); continue; }
      requireFields(e, SOURCE_FIELDS, `${file} "${id}"`, r);
      if (e.url && !/^https:\/\//.test(e.url)) r.errors.push(`${file} "${id}": url must be https (${e.url})`);
    }
  }
  for (const [id, wheres] of refs) {
    if (!owner.has(id)) r.errors.push(`unknown source "${id}" referenced in ${[...new Set(wheres)].slice(0, 3).join(', ')}`);
  }
  for (const id of owner.keys()) if (!refs.has(id)) r.warnings.push(`source "${id}" (${owner.get(id)}) is never referenced`);
  r.info.push(`${owner.size} sources, ${refs.size} referenced ids`);
  return r;
}

// ---------- status summary ----------

export function countStatuses(obj, counts = { verified: 0, unverified: 0, 'needs-review': 0 }) {
  if (Array.isArray(obj)) obj.forEach((x) => countStatuses(x, counts));
  else if (isObj(obj)) {
    if (typeof obj.status === 'string' && obj.status in counts) counts[obj.status]++;
    for (const v of Object.values(obj)) if (typeof v === 'object') countStatuses(v, counts);
  }
  return counts;
}

// ---------- site ----------

/** Exact-case existence check (Windows/macOS are case-insensitive, GitHub Pages is not). */
export function makeExists(root) {
  const cache = new Map();
  const list = (d) => {
    if (!cache.has(d)) { try { cache.set(d, new Set(readdirSync(d))); } catch { cache.set(d, null); } }
    return cache.get(d);
  };
  return (rel) => {
    let cur = root;
    for (const part of rel.split('/').filter((p) => p && p !== '.')) {
      if (!list(cur)?.has(part)) return false;
      cur = join(cur, part);
    }
    return true;
  };
}

/** Strips comments and the bodies of <script>/<style> so their text is not parsed as markup. */
export function cleanHtml(html) {
  return html.replace(/<!--[\s\S]*?-->/g, '').replace(/(<(script|style)\b[^>]*>)[\s\S]*?(<\/\2\s*>)/gi, '$1$3');
}

/** Returns [{ tag, attrs: {name: value}, index }] for every start tag. Good enough for our own hand-written HTML. */
export function parseTags(html) {
  const tags = [];
  for (const m of cleanHtml(html).matchAll(/<([a-zA-Z][\w-]*)\b((?:[^>"']|"[^"]*"|'[^']*')*)>/g)) {
    const attrs = {};
    for (const a of m[2].matchAll(/([^\s=/"'>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g)) {
      attrs[a[1].toLowerCase()] = a[2] ?? a[3] ?? a[4] ?? '';
    }
    tags.push({ tag: m[1].toLowerCase(), attrs, index: m.index });
  }
  return tags;
}

function walkFiles(dir, root, pred, out = []) {
  let names;
  try { names = readdirSync(join(root, dir)); } catch { return out; }
  for (const n of names) {
    if (n === '.git' || n === 'node_modules' || n === '_site' || n === '.cache' || n === 'vendor') continue; // build cache and vendored libraries are not ours to lint
    const rel = dir ? `${dir}/${n}` : n;
    if (rel === 'tests/fixtures') continue; // deliberately broken validator fixtures
    if (statSync(join(root, rel)).isDirectory()) walkFiles(rel, root, pred, out);
    else if (pred(rel)) out.push(rel);
  }
  return out;
}

const SKIP_SCHEME = /^(mailto|tel|data|javascript|blob):/i;
const EXTERNAL = /^(https?:)?\/\//i;

export function checkSite(root) {
  const r = result();
  const exists = makeExists(root);
  const idCache = new Map();
  const idsOf = (rel) => {
    if (!idCache.has(rel)) {
      const ids = new Set();
      for (const t of parseTags(readFileSync(join(root, rel), 'utf8'))) { if (t.attrs.id) ids.add(t.attrs.id); if (t.tag === 'a' && t.attrs.name) ids.add(t.attrs.name); }
      idCache.set(rel, ids);
    }
    return idCache.get(rel);
  };
  let checked = 0;

  // Resolves a relative URL from baseDir (posix, repo-relative) and checks the target; mode: 'html' | 'asset' | 'md'.
  const checkRef = (from, baseDir, url, mode) => {
    checked++;
    const [pathPart, frag] = url.split('#');
    const clean = pathPart.split('?')[0];
    let decoded;
    try { decoded = decodeURIComponent(clean); } catch { r.errors.push(`${from}: malformed URL "${url}"`); return; }
    const target = clean === '' ? from : posix.normalize(posix.join(mode === 'md' && decoded.startsWith('/') ? '' : baseDir, decoded));
    if (target.startsWith('..')) { r.errors.push(`${from}: "${url}" points outside the site`); return; }
    if (!exists(target)) { r.errors.push(`${from}: "${url}" → ${target} does not exist (paths are case-sensitive on Pages)`); return; }
    const isDir = statSync(join(root, target)).isDirectory();
    if (isDir && mode !== 'md' && !exists(posix.join(target, 'index.html'))) r.errors.push(`${from}: "${url}" is a directory without index.html`);
    if (frag && !isDir && target.endsWith('.html') && !idsOf(target).has(decodeURIComponent(frag))) r.errors.push(`${from}: anchor "#${frag}" not found in ${target}`);
  };

  // HTML pages at repo root
  for (const page of readdirSync(root).filter((f) => f.endsWith('.html')).sort()) {
    for (const { tag, attrs } of parseTags(readFileSync(join(root, page), 'utf8'))) {
      for (const attr of ['href', 'src']) {
        const url = attrs[attr]?.trim();
        if (!url || url === '#' || SKIP_SCHEME.test(url)) continue;
        const where = `${page} <${tag} ${attr}>`;
        if (/^http:/i.test(url)) { r.errors.push(`${where}: insecure http:// URL "${url}"`); continue; }
        if (EXTERNAL.test(url)) { if (tag !== 'a') r.errors.push(`${where}: external resource "${url}" (site must not depend on third-party hosts at runtime)`); continue; }
        if (/^[a-z][a-z0-9+.-]*:/i.test(url)) continue;
        if (url.startsWith('/')) { r.errors.push(`${where}: root-absolute path "${url}" breaks under /<repo>/ on Pages; use a relative path`); continue; }
        checkRef(page, '', url, 'html');
      }
    }
  }

  // JS modules: imports resolve from the module, fetch() from the page (repo root)
  const stripJsComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  for (const file of walkFiles('js', root, (f) => /\.m?js$/.test(f))) {
    const src = stripJsComments(readFileSync(join(root, file), 'utf8'));
    const dir = posix.dirname(file);
    const refs = [];
    for (const m of src.matchAll(/\b(?:import|export)\s[^'";]*?\bfrom\s*['"]([^'"]+)['"]/g)) refs.push([m[1], dir, 'import']);
    for (const m of src.matchAll(/\bimport\s*\(?\s*['"]([^'"]+)['"]/g)) refs.push([m[1], dir, 'import']);
    for (const m of src.matchAll(/new\s+URL\(\s*['"]([^'"]+)['"]\s*,\s*import\.meta\.url/g)) refs.push([m[1], dir, 'URL']);
    for (const m of src.matchAll(/\bfetch\(\s*['"]([^'"]+)['"]/g)) refs.push([m[1], '', 'fetch']);
    for (const [url, base, how] of refs) {
      const where = `${file} ${how} "${url}"`;
      if (EXTERNAL.test(url)) r.errors.push(`${where}: external runtime request`);
      else if (url.startsWith('/')) r.errors.push(`${where}: root-absolute path breaks under /<repo>/ on Pages`);
      else if (how === 'import' && !url.startsWith('.')) r.errors.push(`${where}: bare specifier needs a bundler; use a relative path`);
      else checkRef(file, base, url, 'asset');
    }
  }

  // CSS url() and @import
  for (const file of walkFiles('css', root, (f) => f.endsWith('.css'))) {
    const src = readFileSync(join(root, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    for (const m of src.matchAll(/url\(\s*['"]?([^'")]+)['"]?\s*\)|@import\s+['"]([^'"]+)['"]/g)) {
      const url = (m[1] ?? m[2]).trim();
      if (SKIP_SCHEME.test(url) || url.startsWith('#')) continue;
      if (EXTERNAL.test(url)) r.errors.push(`${file}: external resource "${url}"`);
      else if (url.startsWith('/')) r.errors.push(`${file}: root-absolute path "${url}"`);
      else checkRef(file, posix.dirname(file), url, 'asset');
    }
  }

  // Markdown relative links (file existence only; GitHub heading slugs are not checked)
  for (const file of walkFiles('', root, (f) => f.endsWith('.md'))) {
    const src = readFileSync(join(root, file), 'utf8').replace(/```[\s\S]*?```/g, '').replace(/`[^`\n]*`/g, '');
    for (const m of src.matchAll(/!?\[[^\]\n]*\]\(\s*<?([^)\s>]+)>?(?:\s+["'][^"']*["'])?\s*\)/g)) {
      const url = m[1];
      if (url.startsWith('#') || EXTERNAL.test(url) || /^[a-z][a-z0-9+.-]*:/i.test(url)) continue;
      checkRef(file, posix.dirname(file), url.split('#')[0] || file, 'md');
    }
  }
  r.info.push(`${checked} internal references checked`);
  return r;
}

// ---------- runner ----------

export function runAll(root) {
  const groups = [];
  const exists = makeExists(root);
  const group = (name, r) => { groups.push({ name, ...r }); return r; };
  const load = (rel, r) => {
    if (!exists(rel)) { r.errors.push(`${rel} is missing`); return undefined; }
    try { return JSON.parse(readFileSync(join(root, rel), 'utf8').replace(/^﻿/, '')); } catch (e) { r.errors.push(`${rel}: invalid JSON (${e.message})`); return undefined; }
  };
  const withLoad = (name, rel, fn) => {
    const r = result();
    const data = load(rel, r);
    if (data !== undefined) { const c = fn(data); r.errors.push(...c.errors); r.warnings.push(...c.warnings); r.info.push(...c.info); }
    group(name, r);
    return data;
  };

  const admin = withLoad('Admin register (data/admin.json)', 'data/admin.json', checkAdmin);
  const upzReg = withLoad('Upazila register (data/upazilas.json)', 'data/upazilas.json', (d) => checkUpazilaRegister(d, admin));
  if (admin && upzReg) admin.upazilas = upzReg.upazilas;
  const geo = {};
  for (const kind of ['districts', 'divisions', 'upazilas', 'rivers', ...LAYER_KINDS]) geo[kind] = withLoad(`GeoJSON data/geo/${kind}.geojson`, `data/geo/${kind}.geojson`, (d) => checkGeo(d, kind, admin));
  const stats = {};
  for (const kind of ['national', 'divisions', 'districts', 'upazilas']) stats[kind] = withLoad(`Stats data/stats/${kind}.json`, `data/stats/${kind}.json`, (d) => checkStats(d, kind, admin));
  group('Stats: division totals vs districts', checkDivisionTotals(stats.divisions, stats.districts, admin));
  group('Stats: district totals vs upazilas', checkUpazilaTotals(stats.districts, stats.upazilas, admin));
  const knowledge = {};
  for (const kind of ['divisions', 'districts']) knowledge[kind] = withLoad(`Knowledge data/knowledge/${kind}.json`, `data/knowledge/${kind}.json`, (d) => checkKnowledge(d, kind, admin));
  group('Landmarks placed inside their districts', checkLandmarkPlacement(geo.landmarks, geo.districts, knowledge.districts));
  group('Cities and towns (headquarters, links)', checkCities(geo.cities, geo['urban-centres']));
  group('Unions (data/geo/unions/)', checkUnions((rel) => { try { return exists(rel) ? JSON.parse(readFileSync(join(root, rel), 'utf8')) : undefined; } catch { return undefined; } }, admin));
  withLoad('Land cover overlays (data/geo/landcover.json)', 'data/geo/landcover.json', (d) => checkLandcover(d, exists));
  {
    const sk = result();
    const [stars, cons, names] = ['data/sky/stars.json', 'data/sky/constellations.json', 'data/sky/names.json'].map((rel) => load(rel, sk));
    const c = checkSky(stars, cons, names);
    group('Night sky (data/sky/)', { errors: [...sk.errors, ...c.errors], warnings: c.warnings, info: c.info });
  }

  // Sources: registry files listed in index.json, refs collected from every JSON/GeoJSON under data/
  const sr = result();
  const index = load('data/sources/index.json', sr);
  const registries = {};
  if (index !== undefined && !(Array.isArray(index) && index.every((f) => typeof f === 'string'))) sr.errors.push('data/sources/index.json must be an array of file names');
  else for (const f of index ?? []) {
    if (f.startsWith('/') || f.includes('..')) { sr.errors.push(`index.json entry "${f}" must be a plain relative file name`); continue; }
    const reg = load(`data/sources/${f}`, sr);
    if (reg !== undefined) registries[f] = reg;
  }
  const refs = new Map();
  for (const rel of walkFiles('data', root, (f) => /\.(geo)?json$/.test(f))) {
    try { collectSourceRefs(JSON.parse(readFileSync(join(root, rel), 'utf8').replace(/^﻿/, '')), rel, refs); } catch { /* invalid JSON reported by its own group */ }
  }
  const unlisted = walkFiles('data/sources', root, (f) => f.endsWith('.json') && !f.endsWith('/index.json')).map((f) => f.slice('data/sources/'.length)).filter((f) => !(f in registries) && !(index ?? []).includes(f));
  for (const f of unlisted) sr.warnings.push(`data/sources/${f} is not listed in index.json (it will not be loaded)`);
  const s = checkSources(registries, refs);
  group('Sources (data/sources/)', { errors: [...sr.errors, ...s.errors], warnings: [...sr.warnings, ...s.warnings], info: s.info });

  const site = checkSite(root);
  for (const p of ['index.html', 'earth.html', 'sky.html', 'atlas.html', 'about.html', 'vendor/maplibre-gl/maplibre-gl.js']) if (!exists(p)) site.errors.unshift(`${p} is missing`);
  group('Site links and assets', site);

  const counts = countStatuses([stats, knowledge]);
  return { groups, counts };
}

export function formatReport({ groups, counts }, max = 25) {
  const lines = [];
  for (const g of groups) {
    const mark = g.errors.length ? '✖' : '✔';
    lines.push(`${mark} ${g.name} — ${g.errors.length} error(s), ${g.warnings.length} warning(s)${g.info?.length ? ` · ${g.info.join(' · ')}` : ''}`);
    for (const [list, sym] of [[g.errors, '✖'], [g.warnings, '⚠']]) {
      for (const m of list.slice(0, max)) lines.push(`    ${sym} ${m}`);
      if (list.length > max) lines.push(`    … ${list.length - max} more`);
    }
  }
  const errors = groups.reduce((n, g) => n + g.errors.length, 0), warnings = groups.reduce((n, g) => n + g.warnings.length, 0);
  lines.push('', `Data status: ${counts.verified} verified · ${counts.unverified} unverified · ${counts['needs-review']} needs-review`);
  lines.push(`${errors ? '✖' : '✔'} ${groups.length - groups.filter((g) => g.errors.length).length}/${groups.length} checks passed — ${errors} error(s), ${warnings} warning(s)`);
  return { text: lines.join('\n'), errors, warnings };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const root = resolve(process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), '..'));
  const { text, errors } = formatReport(runAll(root));
  console.log(text);
  process.exitCode = errors ? 1 : 0;
}
