import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import {
  checkAdmin, checkGeo, checkStats, checkDivisionTotals, checkKnowledge,
  checkSources, collectSourceRefs, checkSite, countStatuses, selfIntersection,
  checkUpazilaRegister, checkUpazilaTotals, checkLandmarkPlacement, checkCities, checkUnions, checkLandcover, checkSky,
} from '../scripts/validate.mjs';

const fixture = (name) => fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url));
const has = (list, re) => list.some((m) => re.test(m));

function makeAdmin() {
  const divisions = Array.from({ length: 8 }, (_, k) => ({ id: `div${k}`, name: `Div ${k}` }));
  const districts = Array.from({ length: 64 }, (_, i) => ({ id: `dist${i}`, name: `Dist ${i}`, division: `div${i % 8}` }));
  return { divisions, districts };
}

// Counter-clockwise closed square inside Bangladesh.
const square = (i, s = 0.05) => {
  const x = 88 + (i % 8) * 0.1, y = 21 + Math.floor(i / 8) * 0.1;
  return [[x, y], [x + s, y], [x + s, y + s], [x, y + s], [x, y]];
};
const fc = (features) => ({ type: 'FeatureCollection', features });
const poly = (id, ring, extra = {}) => ({ type: 'Feature', properties: { id, name: id, ...extra }, geometry: { type: 'Polygon', coordinates: [ring] } });
const districtsFc = (admin) => fc(admin.districts.map((d, i) => poly(d.id, square(i), { division: d.division })));

test('good admin passes', () => {
  assert.deepEqual(checkAdmin(makeAdmin()).errors, []);
});

test('7 divisions fails', () => {
  const a = makeAdmin();
  a.divisions.pop();
  assert.ok(has(checkAdmin(a).errors, /exactly 8 divisions/));
});

test('63 districts fails', () => {
  const a = makeAdmin();
  a.districts.pop();
  assert.ok(has(checkAdmin(a).errors, /exactly 64 districts/));
});

test('bad division reference fails', () => {
  const a = makeAdmin();
  a.districts[0].division = 'atlantis';
  assert.ok(has(checkAdmin(a).errors, /unknown division "atlantis"/));
});

test('duplicate and non-slug ids fail', () => {
  const a = makeAdmin();
  a.districts[1].id = 'dist0';
  a.districts[2].id = 'Dist 2';
  const { errors } = checkAdmin(a);
  assert.ok(has(errors, /duplicate district id "dist0"/));
  assert.ok(has(errors, /not a lowercase slug/));
});

test('good district GeoJSON passes', () => {
  const r = checkGeo(districtsFc(makeAdmin()), 'districts', makeAdmin());
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.warnings, []);
});

test('unclosed ring fails', () => {
  const admin = makeAdmin(), g = districtsFc(admin);
  g.features[0].geometry.coordinates[0].pop();
  assert.ok(has(checkGeo(g, 'districts', admin).errors, /not closed/));
});

test('missing / duplicated / wrong-division districts fail', () => {
  const admin = makeAdmin(), g = districtsFc(admin);
  g.features[1].properties.id = 'dist0';
  g.features[2].properties.division = 'div7';
  const { errors } = checkGeo(g, 'districts', admin);
  assert.ok(has(errors, /"dist0" appears 2 times/));
  assert.ok(has(errors, /missing 1 districts: dist1/));
  assert.ok(has(errors, /"dist2": properties.division/));
});

test('out-of-bbox, self-intersecting and zero-area rings fail; clockwise only warns', () => {
  const admin = makeAdmin(), g = districtsFc(admin);
  g.features[0].geometry.coordinates[0] = [[10, 10], [11, 10], [11, 11], [10, 10]];
  g.features[1].geometry.coordinates[0] = [[88, 21], [88.2, 21.1], [88.2, 21], [88, 21.2], [88, 21]]; // asymmetric bow-tie (non-zero area)
  g.features[2].geometry.coordinates[0] = [[88, 21], [88.1, 21], [88.2, 21], [88, 21]];
  g.features[3].geometry.coordinates[0] = square(3).reverse();
  const r = checkGeo(g, 'districts', admin);
  assert.ok(has(r.errors, /outside Bangladesh bbox/));
  assert.ok(has(r.errors, /"dist1".*self-intersection/));
  assert.ok(has(r.errors, /zero area/));
  assert.ok(!has(r.errors, /"dist3"/));
  assert.ok(has(r.warnings, /1 ring\(s\) not RFC 7946/));
});

test('selfIntersection ignores the closing vertex and duplicate points', () => {
  assert.equal(selfIntersection([[0, 0], [1, 0], [1, 0], [1, 1], [0, 1], [0, 0]]), null);
});

test('divisions need exactly the 8 ids; rivers need id + name', () => {
  const admin = makeAdmin();
  const divs = fc(admin.divisions.slice(1).map((d, i) => poly(d.id, square(i))));
  assert.ok(has(checkGeo(divs, 'divisions', admin).errors, /missing 1 divisions: div0/));
  const line = (id, name) => ({ type: 'Feature', properties: { id, name }, geometry: { type: 'LineString', coordinates: [[89, 23], [90, 23.5]] } });
  assert.deepEqual(checkGeo({ ...fc([line('padma', 'Padma')]), source: 'osm' }, 'rivers', admin).errors, []);
  assert.ok(has(checkGeo(fc([line('padma', 'Padma')]), 'rivers', admin).errors, /missing top-level "source"/));
  const bad = checkGeo(fc([line('padma', 'Padma'), line('padma', '')]), 'rivers', admin).errors;
  assert.ok(has(bad, /appears 2 times/) && has(bad, /missing properties.name/));
});

test('not a FeatureCollection fails cleanly', () => {
  assert.ok(has(checkGeo({ type: 'Feature' }, 'rivers', makeAdmin()).errors, /FeatureCollection/));
});

const metric = (value, extra = {}) => ({ value, label: 'X', unit: 'u', year: 2022, source: 's1', status: 'verified', ...extra });

test('stats: good passes; unknown id, bad status, bare value, derived density mismatch fail', () => {
  const admin = makeAdmin();
  const good = { dist0: { population: metric(1000), area_km2: metric(10), density_per_km2: metric(100, { derived: true }) } };
  const r = checkStats(good, 'districts', admin);
  assert.deepEqual(r.errors, []);
  assert.ok(has(r.warnings, /coverage: 63\/64/));
  const bad = {
    nowhere: {},
    dist0: { population: metric(1000), area_km2: metric(10), density_per_km2: metric(150, { derived: true }) },
    dist1: { population: 5, literacy_rate: metric(70, { status: 'maybe' }) },
  };
  const { errors } = checkStats(bad, 'districts', admin);
  assert.ok(has(errors, /unknown district id "nowhere"/));
  assert.ok(has(errors, /density_per_km2.*differs/));
  assert.ok(has(errors, /dist1.population: metric must be an object/));
  assert.ok(has(errors, /status "maybe"/));
});

test('stats: division population off by >2% from district sum warns', () => {
  const admin = makeAdmin();
  const dist = Object.fromEntries(admin.districts.map((d) => [d.id, { population: metric(100) }]));
  const div = { div0: { population: metric(800) }, div1: { population: metric(1000) } };
  const r = checkDivisionTotals(div, dist, admin);
  assert.equal(r.warnings.length, 1);
  assert.match(r.warnings[0], /div1/);
});

test('knowledge: good passes; duplicate fact, bad category, missing fields fail', () => {
  const admin = makeAdmin();
  const fact = (text, category = 'history') => ({ category, text, source: 's1', status: 'unverified' });
  const good = { div0: { summary: { text: 'S', source: 's1', status: 'verified' }, facts: [fact('A'), fact('B')], landmarks: [{ name: 'L', text: 'T', source: 's1', status: 'needs-review' }] } };
  assert.deepEqual(checkKnowledge(good, 'divisions', admin).errors, []);
  const bad = { div0: { summary: { text: 'S' }, facts: [fact('Same text'), fact('same  TEXT '), fact('C', 'sport')] } };
  const { errors } = checkKnowledge(bad, 'divisions', admin);
  assert.ok(has(errors, /duplicate text/));
  assert.ok(has(errors, /category "sport"/));
  assert.ok(has(errors, /div0.summary: missing "source"/));
  assert.deepEqual(countStatuses(good), { verified: 1, unverified: 2, 'needs-review': 1 });
});

test('sources: good passes; unknown source id fails; unreferenced warns; http and duplicates fail', () => {
  const entry = { title: 'T', publisher: 'P', url: 'https://example.org/', licence: 'CC BY 4.0', reference_date: '2022', accessed: '2026-11-30' };
  const refs = collectSourceRefs({ a: { source: 's1' }, b: [{ via: ['s2'] }] }, 'data/x.json');
  assert.deepEqual(checkSources({ 'a.json': { s1: entry, s2: entry } }, refs).errors, []);

  const unknown = checkSources({ 'a.json': { s1: entry, s3: entry } }, refs);
  assert.ok(has(unknown.errors, /unknown source "s2" referenced in data\/x.json/));
  assert.ok(has(unknown.warnings, /"s3".*never referenced/));

  const bad = checkSources({ 'a.json': { s1: { ...entry, url: 'http://x' } }, 'b.json': { s1: entry, s2: {} } }, refs).errors;
  assert.ok(has(bad, /url must be https/));
  assert.ok(has(bad, /defined in both a.json and b.json/));
  assert.ok(has(bad, /"s2": missing "licence"/));
});

test('site: good fixture passes', () => {
  assert.deepEqual(checkSite(fixture('site-good')).errors, []);
});

test('site: broken link, wrong case, root-absolute, external script, bad anchor, bad import fail', () => {
  const { errors } = checkSite(fixture('site-broken'));
  assert.ok(has(errors, /"missing.html".*does not exist/));
  assert.ok(has(errors, /"assets\/Logo.png".*does not exist/), 'case-sensitive check');
  assert.ok(has(errors, /root-absolute path "\/css\/style.css"/));
  assert.ok(has(errors, /external resource "https:\/\/cdn.example.com/));
  assert.ok(has(errors, /anchor "#nowhere"/));
  assert.ok(has(errors, /js\/app.js.*nope.js/));
  assert.ok(has(errors, /README.md.*docs\/missing.md/));
});

test('upazila register: good passes; unknown district, duplicate id and empty district fail', () => {
  const admin = makeAdmin();
  const upazilas = admin.districts.map((d, i) => ({ id: `u${i}`, name: `U ${i}`, district: d.id, pcode: `BD${i}` }));
  assert.deepEqual(checkUpazilaRegister({ source: 's', upazilas }, admin).errors, []);
  const bad = checkUpazilaRegister({ source: 's', upazilas: [...upazilas.slice(1), { id: 'u1', name: 'x', district: 'nowhere' }] }, admin).errors;
  assert.ok(has(bad, /duplicate upazila id "u1"/) && has(bad, /unknown district/) && has(bad, /"dist0" has no upazilas/));
});

test('upazila geometry must match the register; district totals vs upazilas warn when >2% off', () => {
  const admin = { ...makeAdmin(), upazilas: [{ id: 'u0', name: 'U', district: 'dist0' }] };
  assert.deepEqual(checkGeo(fc([poly('u0', square(0), { district: 'dist0' })]), 'upazilas', admin).errors, []);
  const bad = checkGeo(fc([poly('u0', square(0), { district: 'dist1' }), poly('zz', square(1))]), 'upazilas', admin).errors;
  assert.ok(has(bad, /≠ register "dist0"/) && has(bad, /"zz" is not a upazila id/));
  const metric = (v) => ({ population: { label: 'P', value: v, unit: 'p', year: 2022, source: 's', status: 'verified' } });
  assert.equal(checkUpazilaTotals({ dist0: metric(100) }, { u0: metric(101) }, admin).warnings.length, 0);
  assert.equal(checkUpazilaTotals({ dist0: metric(100) }, { u0: metric(90) }, admin).warnings.length, 1);
});

test('landmarks: points need kind, district and source, and must lie inside their district', () => {
  const admin = makeAdmin();
  const pt = (id, coords, p = {}) => ({ type: 'Feature', properties: { id, name: id, kind: 'heritage', district: 'dist0', source: 's', ...p }, geometry: { type: 'Point', coordinates: coords } });
  const inside = [88.02, 21.02];
  assert.deepEqual(checkGeo({ ...fc([pt('a', inside)]), source: 's' }, 'landmarks', admin).errors, []);
  const bad = checkGeo({ ...fc([pt('b', inside, { kind: 'castle', district: 'x' })]), source: 's' }, 'landmarks', admin).errors;
  assert.ok(has(bad, /kind "castle"/) && has(bad, /unknown district/));
  const knowledge = { dist0: { landmarks: [{ name: 'a' }] } };
  const placed = checkLandmarkPlacement(fc([pt('a', inside), pt('far', [92, 26])]), districtsFc(admin), knowledge);
  assert.ok(has(placed.errors, /"far" lies outside/) && !has(placed.errors, /"a"/));
  assert.ok(has(placed.warnings, /"far" has no matching entry/));
});

test('roads need a known class', () => {
  const admin = makeAdmin();
  const road = (cls) => ({ type: 'Feature', properties: { id: 'n1', name: 'N1', class: cls }, geometry: { type: 'LineString', coordinates: [[89, 23], [90, 23.5]] } });
  assert.deepEqual(checkGeo({ ...fc([road('national')]), source: 's' }, 'roads', admin).errors, []);
  assert.ok(has(checkGeo({ ...fc([road('motorway')]), source: 's' }, 'roads', admin).errors, /class "motorway"/));
});

test('cities: needs 8 divisional and 64 district headquarters and valid urban-centre links', () => {
  const pt = (id, kind, extra = {}) => ({ type: 'Feature', properties: { id, name: id, kind, district: 'dist0', ...extra }, geometry: { type: 'Point', coordinates: [90, 23] } });
  const good = { features: [pt('cap', 'capital', { urban_centre: 'u1' }), ...Array.from({ length: 7 }, (_, i) => pt(`d${i}`, 'division')), ...Array.from({ length: 56 }, (_, i) => pt(`z${i}`, 'district'))] };
  const urban = { features: [{ properties: { id: 'u1' } }] };
  assert.deepEqual(checkCities(good, urban).errors, []);
  const bad = checkCities({ features: [...good.features.slice(1), pt('x', 'upazila', { urban_centre: 'nope' })] }, urban).errors;
  assert.ok(has(bad, /8 divisional/) && has(bad, /64 district/) && has(bad, /urban_centre "nope"/));
});

test('unions: every district file present, parents consistent, index matches', () => {
  const admin = { ...makeAdmin(), upazilas: [] };
  admin.upazilas = admin.districts.map((d, i) => ({ id: `u${i}`, name: `U${i}`, district: d.id }));
  const files = Object.fromEntries(admin.districts.map((d, i) => [`data/geo/unions/${d.id}.geojson`,
    { type: 'FeatureCollection', source: 's', features: [poly(`n${i}`, square(i), { upazila: `u${i}`, district: d.id })] }]));
  files['data/geo/unions/index.json'] = { unions: admin.districts.map((d, i) => [`n${i}`, 'x', `u${i}`, d.id]) };
  assert.deepEqual(checkUnions((rel) => files[rel], admin).errors, []);
  files['data/geo/unions/dist1.geojson'].features[0].properties.upazila = 'u0'; // belongs to dist0
  delete files['data/geo/unions/dist2.geojson'];
  const errs = checkUnions((rel) => files[rel], admin).errors;
  assert.ok(has(errs, /do not belong to file dist1/) && has(errs, /dist2.geojson is missing/) && has(errs, /index.json lists 64/));
});

test('land cover: bounds and overlay images are checked', () => {
  const lc = { source: 's', bounds: [88, 20.5, 92.7, 26.7], treecover: { image: 't.png' }, builtup: { image: 'b.png' } };
  assert.deepEqual(checkLandcover(lc, () => true).errors, []);
  const errs = checkLandcover({ ...lc, bounds: [92, 20, 88, 26] }, (rel) => rel.endsWith('t.png')).errors;
  assert.ok(has(errs, /bounds must be/) && has(errs, /builtup image/));
});

test('night sky: catalogue size, sorted rows, names resolve, 88 constellations, 12 months', () => {
  const rows = Array.from({ length: 5000 }, (_, i) => [i % 360, 0, i / 1000, 0.5, i + 1]);
  const stars = { stars: rows, names: { list: [{ hr: 1, en: 'A', bn: 'আ' }] } };
  const cons = { constellations: Array.from({ length: 88 }, (_, i) => ({ id: `c${i}`, en: `C${i}`, label: [10, 10], lines: [[[1, 1], [2, 2]]] })) };
  const names = { months: Array.from({ length: 12 }, (_, i) => ({ n: i + 1, en: `M${i}` })), bodies: Object.fromEntries(['sun', 'moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn'].map((k) => [k, { en: k }])) };
  assert.deepEqual(checkSky(stars, cons, names).errors, []);
  const bad = checkSky({ stars: rows.slice(0, 10).reverse(), names: { list: [{ hr: 99999, en: 'X', bn: 'HR 1' }] } }, { constellations: [] }, { months: [], bodies: {} }).errors;
  assert.ok(has(bad, /≥ 5,000/) && has(bad, /sorted brightest first/) && has(bad, /HR 99999/) && has(bad, /plain Bengali/) && has(bad, /88 IAU/) && has(bad, /12 Hijri months/));
});
