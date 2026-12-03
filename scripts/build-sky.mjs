// Builds the night-sky data (dev-only). Run: node scripts/build-sky.mjs
// - Stars: Yale Bright Star Catalogue, 5th ed. (BSC5, Hoffleit & Warren 1991; public domain) via the VizieR
//   ASU service (CfA mirror), J2000 positions, V magnitude, B−V colour.
// - Constellation lines, IAU names and label points: d3-celestial by Olaf Frohn (BSD-3-Clause).
// - Proper star names: d3-celestial starnames.json (IAU WGSN names), matched to BSC5 by HD number.
// - Bengali names: Wikidata labels / Bengali Wikipedia titles (CC0 / CC BY-SA), only when they are clean Bengali
//   words; otherwise none (never guessed).
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const ROOT = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const CACHE = join(ROOT, '.cache');
const OUT = join(ROOT, 'data', 'sky');
const UA = { 'User-Agent': 'bd-atlas-build/1.0 (static site data build)' };
const VIZIER = 'https://vizier.cfa.harvard.edu/viz-bin/asu-tsv?-source=V/50/catalog&-out=HR&-out=Name&-out=HD&-out=RAJ2000&-out=DEJ2000&-out=Vmag&-out=B-V&-out.max=10000';
const D3C = 'https://raw.githubusercontent.com/ofrohn/d3-celestial/master/data/';
const STAR_LIMIT = 6.5;   // whole catalogue (naked-eye limit ≈ 6)
const NAME_LIMIT = 3.2;   // label stars this bright or brighter

async function cached(file, url, opts) {
  const p = join(CACHE, file);
  for (let i = 0; !existsSync(p); i++) {
    const res = await fetch(url, { headers: UA, ...opts }).catch((e) => ({ ok: false, status: e.cause?.code ?? e.message }));
    if (res.ok) { writeFileSync(p, await res.text()); break; }
    if (i > 4) throw new Error(`${url.slice(0, 120)}: ${res.status}`);
    await new Promise((r) => setTimeout(r, 5000 * (i + 1))); // Wikidata query service is often busy
  }
  return readFileSync(p, 'utf8');
}

/** Bengali label of the Wikidata item behind each English Wikipedia title: Map<title, bn>. */
async function bnByEnwiki(file, titles) {
  const out = new Map();
  for (let i = 0; i < titles.length; i += 50) {
    const batch = titles.slice(i, i + 50);
    const url = `https://www.wikidata.org/w/api.php?action=wbgetentities&sites=enwiki&titles=${encodeURIComponent(batch.join('|'))}&props=labels|sitelinks&languages=bn|en&sitefilter=bnwiki|enwiki&format=json&redirects=yes`;
    const ents = JSON.parse(await cached(`${file}-${i}.json`, url)).entities ?? {};
    for (const e of Object.values(ents)) {
      const title = e.sitelinks?.enwiki?.title;
      const bn = cleanBn(e.labels?.bn?.value) ?? cleanBn(e.sitelinks?.bnwiki?.title);
      if (title && bn) out.set(title, bn);
    }
  }
  return out;
}
const sparql = async (file, q) => JSON.parse(await cached(file, `https://query.wikidata.org/sparql?query=${encodeURIComponent(q)}`, { headers: { ...UA, Accept: 'application/sparql-results+json' } })).results.bindings;

// Clean Bengali: Bengali letters and spaces only (rejects auto-transliterated catalogue codes such as "২ম্যাস জে…").
const cleanBn = (s) => {
  const t = (s ?? '').replace(/\s*\(.*?\)\s*/g, '').trim();
  return /^[ঀ-৥ৰ-৿\s]+$/.test(t) ? t : null;
};
assert.equal(cleanBn('অভিজিৎ (তারা)'), 'অভিজিৎ');
assert.equal(cleanBn('২ম্যাস জে১০০৮২২২৯+১১৫৮০১৮'), null);
assert.equal(cleanBn('Sirius'), null);

const hms = (s) => { const [h, m, x] = s.trim().split(/\s+/).map(Number); return (h + m / 60 + x / 3600) * 15; };
const dms = (s) => { const t = s.trim(); const sign = t.startsWith('-') ? -1 : 1; const [d, m, x] = t.replace(/^[+-]/, '').split(/\s+/).map(Number); return sign * (d + m / 60 + x / 3600); };
assert.ok(Math.abs(hms('06 45 08.9') - 101.287) < 0.001 && Math.abs(dms('-16 42 58') + 16.716) < 0.001);

mkdirSync(OUT, { recursive: true });

// ---- stars ----
const rows = (await cached('bsc5.tsv', VIZIER)).split(/\r?\n/).filter((l) => /^\s*\d+\t/.test(l));
const stars = [];
for (const l of rows) {
  const [hr, , hd, ra, dec, v, bv] = l.split('\t');
  if (!ra.trim() || !v.trim()) continue; // a few BSC entries are novae/non-stellar with no position or magnitude
  const mag = Number(v);
  if (mag > STAR_LIMIT) continue;
  stars.push({ hr: Number(hr), hd: Number(hd) || null, ra: hms(ra), dec: dms(dec), mag, bv: bv.trim() ? Number(bv) : null });
}
stars.sort((a, b) => a.mag - b.mag);
console.log(`stars: ${stars.length} to mag ${STAR_LIMIT}`);

// ---- proper names (IAU WGSN via d3-celestial), matched by HD ----
const starnames = JSON.parse(await cached('d3c-starnames.json', D3C + 'starnames.json'));
const nameByHd = new Map();
for (const s of Object.values(starnames)) {
  const hd = Number(String(s.hd ?? '').replace(/^HD\s*/, ''));
  if (hd && s.name) nameByHd.set(hd, s.name);
}
const named = stars.filter((s) => s.mag <= NAME_LIMIT && nameByHd.has(s.hd));
// Polaris is fainter than the limit but is the one star everyone should find.
for (const s of stars) if (s.hd === 8890 && !named.includes(s)) named.push(s);
const codes = named.map((s) => `"HR ${s.hr}"`).join(' ');
const bnRows = await sparql('wd-star-bn.json', `SELECT ?code ?bn ?wiki ?penEn ?pbn ?pwiki WHERE { VALUES ?code { ${codes} } ?item wdt:P528 ?code .
  OPTIONAL { ?item rdfs:label ?bn FILTER(lang(?bn)="bn") }
  OPTIONAL { ?w schema:about ?item; schema:isPartOf <https://bn.wikipedia.org/>; schema:name ?wiki }
  OPTIONAL { ?parent wdt:P527 ?item . ?parent rdfs:label ?penEn FILTER(lang(?penEn)="en")
    OPTIONAL { ?parent rdfs:label ?pbn FILTER(lang(?pbn)="bn") }
    OPTIONAL { ?w2 schema:about ?parent; schema:isPartOf <https://bn.wikipedia.org/>; schema:name ?pwiki } } }`);
const bnByHr = new Map();
for (const b of bnRows) {
  const hr = Number(b.code.value.replace('HR ', ''));
  const en = nameByHd.get(named.find((s) => s.hr === hr)?.hd);
  // the parent counts only when it is the same named object (e.g. "Sirius" system for Sirius A), not a constellation
  const parentSame = b.penEn && en && b.penEn.value.toLowerCase() === en.toLowerCase();
  const bn = cleanBn(b.bn?.value) ?? cleanBn(b.wiki?.value) ?? (parentSame ? cleanBn(b.pbn?.value) ?? cleanBn(b.pwiki?.value) : null);
  if (bn && !bnByHr.has(hr)) bnByHr.set(hr, bn);
}
// Second route for well-known stars: the item behind the English Wikipedia article (e.g. "Sirius").
const missing = named.filter((s) => !bnByHr.has(s.hr)).map((s) => nameByHd.get(s.hd) ?? 'Polaris');
const viaWiki = await bnByEnwiki('wd-star-enwiki', [...new Set(missing.flatMap((n) => [n, `${n} (star)`]))]);
for (const s of named) {
  const en = nameByHd.get(s.hd) ?? 'Polaris';
  const bn = viaWiki.get(en) ?? viaWiki.get(`${en} (star)`);
  if (!bnByHr.has(s.hr) && bn) bnByHr.set(s.hr, bn);
}
const names = named.map((s) => ({ hr: s.hr, en: nameByHd.get(s.hd) ?? 'Polaris', ...(bnByHr.has(s.hr) ? { bn: bnByHr.get(s.hr) } : {}) }))
  .sort((a, b) => a.en.localeCompare(b.en));
console.log(`star names: ${names.length} (${names.filter((n) => n.bn).length} with a Bengali name)`);

writeFileSync(join(OUT, 'stars.json'), JSON.stringify({
  source: 'bsc5-vizier',
  _comment: 'J2000 positions. fields: ra (deg), dec (deg), V mag, B−V (null if unknown), HR number. Sorted brightest first.',
  stars: stars.map((s) => [+s.ra.toFixed(4), +s.dec.toFixed(4), s.mag, s.bv, s.hr]),
  names: { source: ['d3-celestial', 'wikidata-sky-names'], list: names },
}));

// ---- constellations ----
const lines = JSON.parse(await cached('d3c-constellations.lines.json', D3C + 'constellations.lines.json'));
const cons = JSON.parse(await cached('d3c-constellations.json', D3C + 'constellations.json'));
const conBn = await sparql('wd-con-bn.json', `SELECT ?en ?bn ?wiki WHERE { ?c wdt:P31 wd:Q8928 ; rdfs:label ?en FILTER(lang(?en)="en")
  OPTIONAL { ?c rdfs:label ?bn FILTER(lang(?bn)="bn") }
  OPTIONAL { ?w schema:about ?c; schema:isPartOf <https://bn.wikipedia.org/>; schema:name ?wiki } }`);
const bnByCon = new Map();
for (const b of conBn) {
  const bn = cleanBn(b.bn?.value) ?? cleanBn(b.wiki?.value);
  if (bn && !bnByCon.has(b.en.value)) bnByCon.set(b.en.value, bn);
}
// IAU names ("Leo", "Scorpius"); d3-celestial's "en" field is an everyday translation ("Lion").
const iau = (c) => c.properties.name;
const conMissing = cons.features.map(iau).filter((n) => !bnByCon.has(n));
const conWiki = await bnByEnwiki('wd-con-enwiki2', conMissing.flatMap((n) => [n, `${n} (constellation)`]));
for (const n of conMissing) { const bn = conWiki.get(`${n} (constellation)`) ?? conWiki.get(n); if (bn) bnByCon.set(n, bn); }
const toRa = (x) => +(((x % 360) + 360) % 360).toFixed(3); // d3-celestial uses −180..180
const constellations = lines.features.map((f) => {
  const meta = cons.features.find((c) => c.id === f.id);
  const en = meta?.properties.name ?? f.id;
  const [lra, ldec] = meta?.geometry?.coordinates ?? [0, 0];
  return {
    id: f.id, en, ...(bnByCon.has(en) ? { bn: bnByCon.get(en) } : {}),
    label: [toRa(lra), +ldec.toFixed(3)], rank: Number(meta?.properties.rank ?? 3),
    lines: f.geometry.coordinates.map((line) => line.map(([x, y]) => [toRa(x), +y.toFixed(3)])),
  };
});
console.log(`constellations: ${constellations.length} (${constellations.filter((c) => c.bn).length} with a Bengali name)`);
writeFileSync(join(OUT, 'constellations.json'), JSON.stringify({ source: ['d3-celestial', 'wikidata-sky-names'], constellations }));

// ---- Sun, Moon, planets, Hijri months: Bengali names from Wikidata ----
const BODIES = { sun: 'Q525', moon: 'Q405', mercury: 'Q308', venus: 'Q313', mars: 'Q111', jupiter: 'Q319', saturn: 'Q193', uranus: 'Q324', neptune: 'Q332' };
// Islamic months: found by their Wikidata description ("1st month of the Islamic calendar"), not hard-coded ids.
const MONTH_EN = ['Muharram', 'Safar', "Rabi' al-Awwal", "Rabi' al-Thani", 'Jumada al-Awwal', 'Jumada al-Thani', 'Rajab', "Sha'ban", 'Ramadan', 'Shawwal', "Dhu al-Qa'dah", 'Dhu al-Hijjah'];
const ORD = ['1st|first', '2nd|second', '3rd|third', '4th|fourth', '5th|fifth', '6th|sixth', '7th|seventh', '8th|eighth', '9th|ninth', '10th|tenth', '11th|eleventh', '12th|twelfth'];
const MONTHS = [];
for (const [i, en] of MONTH_EN.entries()) {
  const hits = JSON.parse(await cached(`wd-month-${i + 1}.json`, `https://www.wikidata.org/w/api.php?action=wbsearchentities&search=${encodeURIComponent(en)}&language=en&limit=10&format=json`)).search ?? [];
  const hit = hits.find((h) => new RegExp(`^(${ORD[i]}) month of the Islamic (lunar )?calendar`, 'i').test(h.description ?? ''));
  if (!hit) throw new Error(`no Wikidata item for month ${i + 1} (${en})`);
  MONTHS.push(hit.id);
}
const ids = [...Object.values(BODIES), ...MONTHS].map((q) => `wd:${q}`).join(' ');
const labelRows = await sparql('wd-body-bn2.json', `SELECT ?i ?en ?bn WHERE { VALUES ?i { ${ids} } ?i rdfs:label ?en FILTER(lang(?en)="en") OPTIONAL { ?i rdfs:label ?bn FILTER(lang(?bn)="bn") } }`);
const lab = new Map(labelRows.map((b) => [b.i.value.split('/').pop(), { en: b.en.value, bn: cleanBn(b.bn?.value) }]));
const bodies = Object.fromEntries(Object.entries(BODIES).map(([k, q]) => [k, { en: k[0].toUpperCase() + k.slice(1), ...(lab.get(q)?.bn ? { bn: lab.get(q).bn } : {}), wikidata: q }]));
const months = MONTHS.map((q, i) => ({ n: i + 1, en: MONTH_EN[i], ...(lab.get(q)?.bn ? { bn: lab.get(q).bn } : {}), wikidata: q }));
console.log('months:', months.map((m) => `${m.en}${m.bn ? '/' + m.bn : ''}`).join(', '));
console.log('bodies:', Object.values(bodies).map((b) => `${b.en}${b.bn ? '/' + b.bn : ''}`).join(', '));
writeFileSync(join(OUT, 'names.json'), JSON.stringify({ source: 'wikidata-sky-names', bodies, months }, null, 1) + '\n');
