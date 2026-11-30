// Locates the landmarks already listed in data/knowledge/districts.json on Wikidata (dev-only).
// Run: node scripts/build-landmarks.mjs   Needs network on first run; responses cached in .cache/.
// A coordinate is kept only if placedInDistrict() accepts it (inside its own district, or offshore
// within 3 km of it); others are
// reported and left off the map (never guessed).
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { placedInDistrict } from '../js/geo-util.js';

const ROOT = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const CACHE = join(ROOT, '.cache', 'wikidata.json');
const API = 'https://www.wikidata.org/w/api.php';
const UA = { 'User-Agent': 'bd-atlas-build/1.0 (static site data build)' };

const read = (p) => JSON.parse(readFileSync(join(ROOT, p), 'utf8'));
const cache = existsSync(CACHE) ? JSON.parse(readFileSync(CACHE, 'utf8')) : {};
async function api(params) {
  const key = new URLSearchParams(params).toString();
  if (!cache[key]) {
    for (let i = 0; ; i++) {
      await new Promise((r) => setTimeout(r, 1200)); // stay well under Wikidata's anonymous rate limit
      const res = await fetch(`${API}?${key}&format=json&maxlag=5`, { headers: UA });
      if (res.ok) { cache[key] = await res.json(); break; }
      if (i > 6) throw new Error(`Wikidata HTTP ${res.status}`);
      await new Promise((r) => setTimeout(r, 1000 * (Number(res.headers.get('retry-after')) || 10 * (i + 1))));
    }
    writeFileSync(CACHE, JSON.stringify(cache));
  }
  return cache[key];
}

// Icon group from the landmark's name and Wikidata description (first match wins).
const KINDS = [
  ['religious', /mosque|masjid|temple|mandir|church|cathedral|monastery|vihara|pagoda|shrine|mazar|dargah|akhra|kiyang|math\b/i],
  ['museum', /museum|gallery|library/i],
  ['heritage', /fort|palace|zamindar|rajbari|bari\b|ruin|archaeolog|mound|mahasthan|kuthi|monument|memorial|minar|tomb|mausoleum|jadughar|building|gate|bridge|heritage|house/i],
  ['nature', /beach|island|char\b|forest|sundarban|park|sanctuary|reserve|hill|lake|haor|beel|waterfall|river|tea|garden|eco|falls|sea|baor|wetland|valley/i],
];
const kindOf = (s) => KINDS.find(([, re]) => re.test(s))?.[0] ?? 'landmark';
// A Wikidata label/alias names the same place when it contains every word of our name (ignoring a
// parenthetical and "'s") and adds only generic words: "Wari-Bateshwar ruins" yes, "Jamuna Bridge
// West Bank Eco-Park" no.
const GENERIC = new Set(['the', 'of', 'and', 'museum', 'ruins', 'forest', 'reserved', 'reserve', 'east', 'west', 'wildlife', 'sanctuary',
  'upazila', 'union', 'national', 'park', 'eco', 'beach', 'sea', 'waterfall', 'waterfalls', 'mosque', 'temple', 'fort', 'palace', 'complex', 'island', 'lake']);
const words = (s) => (s ?? '').normalize('NFKD').toLowerCase().replace(/\(.*?\)/g, ' ').replace(/['’]s\b/g, '').split(/[^a-z0-9]+/).filter(Boolean);
function sameName(name, label) {
  const n = words(name), l = words(label);
  if (!l.length) return false;
  const joined = l.join('');
  return n.every((w) => joined.includes(w)) && l.every((w) => n.includes(w) || GENERIC.has(w) || n.join('').includes(w));
}
// Self-check of the rule above on real cases seen during the build.
for (const [n, l, ok] of [['Wari-Bateshwar', 'Wari-Bateshwar ruins', true], ['Madhutila Ecopark', 'Madhutila Eco Park', true],
  ["St Martin's Island", "St. Martin's Island", true], ['Jamuna Bridge', 'Jamuna Bridge West Bank Eco-Park', false],
  ['Garo Hills (Bakshiganj)', 'Shrine of Shah Kamal', false], ['Patenga sea beach', 'Patenga Sea Beach Road', false]]) {
  assert.equal(sameName(n, l), ok, `sameName(${n}, ${l})`);
}
const slug = (s) => s.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

const districts = new Map(read('data/geo/districts.geojson').features.map((f) => [f.properties.id, f.geometry]));
const knowledge = read('data/knowledge/districts.json');
const features = [], missed = [];

for (const [district, k] of Object.entries(knowledge)) {
  for (const lm of k.landmarks ?? []) {
    const geom = districts.get(district);
    const others = [...districts].filter(([id]) => id !== district).map(([, g]) => g);
    // hits: [{ id, text? }] where text is the alias the label search matched on
    const pick = async (hits) => {
      if (!hits.length) return null;
      const ents = (await api({ action: 'wbgetentities', ids: hits.map((h) => h.id).join('|'), props: 'claims|labels|descriptions', languages: 'en|bn' })).entities ?? {};
      for (const { id, text } of hits) {
        if (![ents[id]?.labels?.en?.value, text].some((t) => sameName(lm.name, t))) continue;
        const c = ents[id]?.claims?.P625?.[0]?.mainsnak?.datavalue?.value;
        if (!c) continue;
        const pt = [Math.round(c.longitude * 1e4) / 1e4, Math.round(c.latitude * 1e4) / 1e4];
        if (placedInDistrict(pt, geom, others)) return { e: ents[id], pt };
      }
      return null;
    };
    const label = (await api({ action: 'wbsearchentities', search: lm.name, language: 'en', limit: '7', type: 'item' })).search ?? [];
    let found = await pick(label.map((h) => ({ id: h.id, text: h.match?.text })));
    if (!found) {
      // Full-text fallback, limited to items in Bangladesh (P17 = Q902) that have coordinates.
      const q = lm.name.replace(/\(.*?\)/g, ' ').replace(/['’]s\b/g, '').trim();
      const text = (await api({ action: 'query', list: 'search', srsearch: `${q} haswbstatement:P17=Q902 haswbstatement:P625`, srlimit: '5' })).query?.search ?? [];
      found = await pick(text.map((h) => ({ id: h.title })));
    }
    if (!found) { missed.push(`${district}: ${lm.name}`); continue; }
    const { e, pt } = found;
    const desc = e.descriptions?.en?.value ?? '';
    features.push({
      type: 'Feature',
      properties: {
        id: `${district}-${slug(lm.name)}`, name: lm.name,
        ...(e.labels?.bn?.value ? { name_bn: e.labels.bn.value } : {}),
        district, kind: kindOf(`${lm.name} ${desc}`), wikidata: e.id, source: 'wikidata-landmarks',
      },
      geometry: { type: 'Point', coordinates: pt },
    });
  }
}

features.sort((a, b) => a.properties.id.localeCompare(b.properties.id));
mkdirSync(join(ROOT, 'data', 'geo'), { recursive: true });
writeFileSync(join(ROOT, 'data', 'geo', 'landmarks.geojson'), JSON.stringify({ type: 'FeatureCollection', source: 'wikidata-landmarks', features }));
console.log(`landmarks.geojson: ${features.length} located, ${missed.length} not located (left off the map):`);
for (const m of missed) console.log(`  - ${m}`);
