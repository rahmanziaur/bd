import { pointInGeometry, touchesPolygon, bboxOf, pathLegs, compass } from './geo-util.js';
import { GLYPH, CITY_GLYPH } from './map.js';
// UI pieces shared by index.html (and partly atlas.html / about.html): formatting, source links,
// stat bar, lenses + legend, info panel, search, minimap, toasts. No framework; HTML strings are escaped.

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const PREFERRED = ['population', 'area_km2', 'density_per_km2', 'literacy_rate'];
export const PALETTE = ['#1d3f66', '#22687c', '#2e9480', '#8bbf5a', '#f0d550'];
export const CATEGORIES = ['history', 'culture', 'economy', 'education', 'infrastructure', 'geography', 'nature'];

// ---- formatting ----
function compactNum(v) {
  const abs = Math.abs(v);
  for (const [d, s] of [[1e12, 'T'], [1e9, 'B'], [1e6, 'M']]) {
    if (abs >= d) return +(v / d).toFixed(1) + s;
  }
  return v.toLocaleString('en-GB', { maximumFractionDigits: abs < 10 ? 2 : abs < 100 ? 1 : 0 });
}

export function formatValue(m, compact = true) {
  if (!m || m.value == null) return '—';
  const v = m.value;
  if (typeof v !== 'number') return String(v);
  const num = compact ? compactNum(v) : v.toLocaleString('en-GB', { maximumFractionDigits: 2 });
  const u = String(m.unit ?? '').toLowerCase();
  if (/usd|us\$|dollar/.test(u)) return '$' + num + (/capita/.test(u) ? ' per capita' : '');
  if (/percent|%/.test(u)) return v.toFixed(1) + '%';
  if (/per.*km|\/km/.test(u)) return num + '/km²';
  if (/km2|km²|sq/.test(u)) return num + ' km²';
  if (!u || /person|people|count|number|^n$/.test(u)) return num;
  return `${num} ${m.unit}`;
}

export const prettyKey = (k) => k.replace(/_km2$/, ' (km²)').replace(/_per_km2$/, ' per km²').replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());

/** Numeric metric keys used in a `{ id: { key: metric } }` stats object, preferred keys first. */
export function metricKeys(statsById) {
  const keys = new Set();
  for (const rec of Object.values(statsById || {})) {
    for (const [k, m] of Object.entries(rec || {})) if (typeof m?.value === 'number') keys.add(k);
  }
  return [...PREFERRED.filter((k) => keys.has(k)), ...[...keys].filter((k) => !PREFERRED.includes(k)).sort()];
}

export function metricLabel(key, statsById) {
  for (const rec of Object.values(statsById || {})) if (rec?.[key]?.label) return rec[key].label;
  return prettyKey(key);
}

const safeUrl = (u) => (/^https?:\/\//i.test(u ?? '') ? u : null);

export function sourceLink(sources, id, text = 'source') {
  const s = sources?.[id];
  if (!s) return `<span class="tag tag-warn" title="Source id “${esc(id)}” not in registry">source missing</span>`;
  const title = [s.title, s.publisher, s.licence && `Licence: ${s.licence}`, s.reference_date && `Reference: ${s.reference_date}`].filter(Boolean).join(' — ');
  const url = safeUrl(s.url);
  return url
    ? `<a class="src" href="${esc(url)}" target="_blank" rel="noopener noreferrer" title="${esc(title)}">${esc(text)}<span class="visually-hidden">: ${esc(s.title)} (opens in new tab)</span></a>`
    : `<span class="src" title="${esc(title)}">${esc(text)}</span>`;
}

export function statusTag(status) {
  if (status === 'verified') return '';
  if (status === 'needs-review') return '<span class="tag tag-review">needs review</span>';
  return '<span class="tag tag-warn">unverified</span>';
}

const provenance = (item, sources) =>
  `<span class="prov">${item?.derived ? '<span class="tag">derived</span>' : ''}${[item?.source].flat().map((id) => sourceLink(sources, id)).join(' ')}${statusTag(item?.status)}</span>`;

// ---- generic bits ----
export function showMessage(container, title, detail) {
  const div = document.createElement('div');
  div.className = 'map-msg';
  div.setAttribute('role', 'alert');
  div.innerHTML = `<strong>${esc(title)}</strong>${detail ? `<p>${esc(detail)}</p>` : ''}`;
  container.appendChild(div);
  return div;
}

let toastTimer = 0;
export function toast(msg) {
  const t = document.getElementById('toast');
  if (!t) return;
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 4000);
}

// ---- stat bar ----
export function renderStatBar(el, national, sources) {
  const entries = Object.entries(national || {}).filter(([, m]) => m && m.value != null);
  if (!entries.length) { el.innerHTML = '<span class="stat-empty">National statistics unavailable</span>'; return; }
  el.innerHTML = entries.map(([k, m]) => `
    <div class="stat" title="${esc(`${m.label || prettyKey(k)}: ${formatValue(m, false)}${m.year ? ` (${m.year})` : ''}`)}">
      <span class="stat-label">${esc(m.label || prettyKey(k))}${m.year ? ` <span class="year">${esc(m.year)}</span>` : ''}</span>
      <span class="stat-value">${esc(formatValue(m))}</span>
      ${provenance(m, sources)}
    </div>`).join('');
}

// ---- lenses + legend ----
export function quantileBreaks(values, n = PALETTE.length) {
  const v = [...values].sort((a, b) => a - b);
  const breaks = [];
  for (let i = 1; i < n; i++) breaks.push(v[Math.min(v.length - 1, Math.floor((i * v.length) / n))]);
  return [...new Set(breaks)];
}
export const classOf = (value, breaks) => breaks.filter((b) => value >= b).length;

export function setupLenses({ toolbar, legend, map, data, onChange }) {
  const statsD = data.stats.districts;
  const lenses = [{ key: 'divisions', label: 'Divisions' }, ...metricKeys(statsD).map((k) => ({ key: k, label: metricLabel(k, statsD) }))];
  toolbar.innerHTML = lenses.map((l) => `<button type="button" class="lens-btn" data-lens="${esc(l.key)}" aria-pressed="false">${esc(l.label)}</button>`).join('');

  function activate(key) {
    for (const b of toolbar.querySelectorAll('.lens-btn')) b.setAttribute('aria-pressed', String(b.dataset.lens === key));
    if (key === 'divisions') {
      map.setFill(null);
      legend.innerHTML = `<h2 class="legend-title">Divisions</h2><ul>${data.admin.divisions.map((d) =>
        `<li><span class="swatch div-${esc(d.id)}"></span>${esc(d.name)} <span lang="bn">${esc(d.name_bn)}</span></li>`).join('')}</ul>`;
    } else {
      const metric = (id) => statsD?.[id]?.[key];
      const vals = data.admin.districts.map((d) => metric(d.id)?.value).filter((v) => typeof v === 'number');
      const breaks = quantileBreaks(vals);
      map.setFill((id) => { const v = metric(id)?.value; return typeof v === 'number' ? PALETTE[classOf(v, breaks)] : null; });
      const sample = data.admin.districts.map((d) => metric(d.id)).find(Boolean) || {};
      const lo = Math.min(...vals), hi = Math.max(...vals);
      const edges = [lo, ...breaks, hi];
      const fmt = (v) => formatValue({ ...sample, value: v });
      const label = lenses.find((l) => l.key === key).label;
      const srcIds = [...new Set(data.admin.districts.map((d) => metric(d.id)?.source).filter(Boolean))];
      legend.innerHTML = `<h2 class="legend-title">${esc(label)}${sample.year ? ` <span class="year">${esc(sample.year)}</span>` : ''}</h2>
        <ul>${edges.slice(0, -1).map((e, i) => `<li><span class="swatch" style="background:${PALETTE[i]}"></span>${esc(fmt(e))} – ${esc(fmt(edges[i + 1]))}</li>`).join('')}
        <li><span class="swatch swatch-nodata"></span>No data (${data.admin.districts.length - vals.length})</li></ul>
        <p class="legend-src">${srcIds.slice(0, 3).map((s) => sourceLink(data.sources, s)).join(' ')}</p>`;
    }
    onChange?.(key);
  }
  toolbar.addEventListener('click', (e) => { const b = e.target.closest('.lens-btn'); if (b) activate(b.dataset.lens); });
  activate('divisions');
  return { activate, lenses };
}

// ---- info panel ----
function metricsHtml(rec, sources) {
  const rows = Object.entries(rec || {}).filter(([, m]) => m && m.value != null);
  if (!rows.length) return '<p class="muted">No sourced statistics yet.</p>';
  return `<dl class="metrics">${rows.map(([k, m]) => `
    <div class="metric"><dt>${esc(m.label || prettyKey(k))}</dt>
      <dd><span class="metric-value">${esc(formatValue(m, false))}</span>${m.year ? ` <span class="year">${esc(m.year)}</span>` : ''} ${provenance(m, sources)}</dd></div>`).join('')}</dl>`;
}

function knowledgeHtml(k, sources, located = new Map()) {
  if (!k) return '<p class="muted">No sourced facts yet.</p>';
  let html = '';
  if (k.summary?.text) html += `<p class="summary">${esc(k.summary.text)} ${provenance(k.summary, sources)}</p>`;
  const facts = k.facts || [];
  const cats = [...CATEGORIES, ...new Set(facts.map((f) => f.category).filter((c) => !CATEGORIES.includes(c)))];
  for (const c of cats) {
    const list = facts.filter((f) => f.category === c);
    if (list.length) html += `<h3>${esc(prettyKey(c))}</h3><ul class="facts">${list.map((f) => `<li>${esc(f.text)} ${provenance(f, sources)}</li>`).join('')}</ul>`;
  }
  if (k.landmarks?.length) {
    html += `<h3>Landmarks</h3><ul class="facts">${k.landmarks.map((l) => `<li>${located.has(l.name) ? `<button type="button" class="linkish lm-link" data-landmark="${esc(located.get(l.name))}" title="Show on map"><strong>${esc(l.name)}</strong> <span aria-hidden="true">⌖</span></button>` : `<strong>${esc(l.name)}</strong>`}${l.text ? ` — ${esc(l.text)}` : ''} ${provenance(l, sources)}</li>`).join('')}</ul>`;
  }
  return html || '<p class="muted">No sourced facts yet.</p>';
}

/** sel = { type: 'district' | 'division', id }. onSelect(sel) is called for in-panel navigation. */
export function renderPanel(panel, sel, data, { onSelect, onClose } = {}) {
  if (['upazila', 'landmark', 'union', 'city'].includes(sel.type)) return renderDetailPanel(panel, sel, data, { onSelect, onClose });
  const { admin, stats, knowledge, sources } = data;
  const isDiv = sel.type === 'division';
  const rec = (isDiv ? admin.divisions : admin.districts).find((x) => x.id === sel.id);
  if (!rec) return;
  const division = isDiv ? rec : admin.divisions.find((d) => d.id === rec.division);
  const sub = isDiv
    ? `Division · ${admin.districts.filter((d) => d.division === rec.id).length} districts`
    : `District · <button type="button" class="linkish" data-division="${esc(division?.id)}">${esc(division?.name)} Division</button>`;
  const upzList = isDiv ? [] : (admin.upazilas ?? []).filter((u) => u.district === rec.id);
  const upazilas = upzList.length ? `<h3>Upazilas (${upzList.length})</h3><ul class="chips">${upzList.map((u) =>
    `<li><button type="button" class="chip" data-upazila="${esc(u.id)}">${esc(u.name)}</button></li>`).join('')}</ul>` : '';
  const located = new Map((data.layers?.landmarks?.features ?? []).filter((f) => !isDiv && f.properties.district === rec.id).map((f) => [f.properties.name, f.properties.id]));
  const districts = isDiv
    ? `<h3>Districts</h3><ul class="chips">${admin.districts.filter((d) => d.division === rec.id).map((d) =>
        `<li><button type="button" class="chip" data-district="${esc(d.id)}">${esc(d.name)}</button></li>`).join('')}</ul>` : '';
  panel.innerHTML = `
    <div class="panel-head div-accent-${esc(division?.id)}">
      <div>
        <h2 id="panel-title" tabindex="-1">${esc(rec.name)} <span lang="bn" class="bn">${esc(rec.name_bn)}</span></h2>
        <p class="panel-sub">${sub}</p>
        ${rec.aliases?.length ? `<p class="muted small">Also: ${esc(rec.aliases.join(', '))}</p>` : ''}
      </div>
      <button type="button" class="icon-btn panel-close" aria-label="Close panel">×</button>
    </div>
    <div class="panel-body">
      <h3>Statistics</h3>
      ${metricsHtml((isDiv ? stats.divisions : stats.districts)?.[rec.id], sources)}
      ${upazilas}
      ${knowledgeHtml((isDiv ? knowledge.divisions : knowledge.districts)?.[rec.id], sources, located)}
      ${districts}
    </div>`;
  wirePanel(panel, { onSelect, onClose });
}

function wirePanel(panel, { onSelect, onClose }) {
  panel.hidden = false;
  panel.querySelector('.panel-close').onclick = () => onClose?.();
  panel.onclick = (e) => {
    const t = e.target.closest('[data-district], [data-division], [data-upazila], [data-landmark], [data-union], [data-city], [data-area]');
    if (!t) return;
    const type = ['district', 'division', 'upazila', 'landmark', 'union', 'city', 'area'].find((k) => k in t.dataset);
    onSelect?.({ type, id: t.dataset[type] });
  };
  panel.querySelector('#panel-title').focus({ preventScroll: true });
}

const KIND_LABEL = { heritage: 'Heritage site', religious: 'Place of worship', museum: 'Museum', nature: 'Natural site', landmark: 'Landmark' };
const ROAD_ORDER = { national: 0, regional: 1, zila: 2 };
const linkCache = new Map();

/** What the map shows inside one polygon (computed from the drawn geometry, cached by key). */
export function areaContents(key, poly, layers) {
  if (linkCache.has(key)) return linkCache.get(key);
  if (!poly || !layers) return null;
  const box = bboxOf(poly);
  const hits = (fc) => (fc?.features ?? []).filter((f) => touchesPolygon(f.geometry, poly, box)).map((f) => f.properties);
  const out = {
    roads: hits(layers.roads).filter((p) => p.ref).sort((a, b) => ROAD_ORDER[a.class] - ROAD_ORDER[b.class] || a.ref.localeCompare(b.ref, 'en', { numeric: true })),
    railway: hits(layers.railways).length > 0,
    rivers: [...hits(layers.rivers), ...hits(layers.waterways)],
    water: hits(layers.waterbodies),
    landmarks: (layers.landmarks?.features ?? []).filter((f) => pointInGeometry(f.geometry.coordinates, poly)).map((f) => f.properties),
  };
  linkCache.set(key, out);
  return out;
}
export const upazilaContents = (id, layers) => areaContents(`upazila:${id}`, layers?.upazilas?.features.find((f) => f.properties.id === id)?.geometry, layers);

function contentsHtml(c, layers, geoSrc) {
  if (!c) return '<p class="muted">Map layers are still loading…</p>';
  const list = (items, fn) => `<ul class="facts">${items.map((x) => `<li>${fn(x)}</li>`).join('')}</ul>`;
  let html = '<h3>On the map</h3>';
  html += c.roads.length ? `<p><strong>Highways and main roads:</strong> ${c.roads.map((r) => `<span class="road-tag road-tag-${esc(r.class)}" title="${esc(r.class)} road${r.label ? ': ' + esc(r.label) : ''}">${esc(r.ref)}</span>`).join(' ')} ${geoSrc(layers.roads)}</p>` : '<p class="muted">No numbered national, regional or zila road mapped here.</p>';
  html += `<p><strong>Railway:</strong> ${c.railway ? 'yes, a line passes through' : 'none mapped'} ${geoSrc(layers.railways)}</p>`;
  if (c.rivers.length) html += `<p><strong>Rivers:</strong> ${c.rivers.map((r) => esc(r.name) + (r.name_bn ? ` (<span lang="bn">${esc(r.name_bn)}</span>)` : '')).join(', ')} ${geoSrc(layers.waterways)}</p>`;
  if (c.water.length) html += `<p><strong>Water bodies:</strong> ${c.water.map((w) => esc(w.name)).join(', ')} ${geoSrc(layers.waterbodies)}</p>`;
  if (c.landmarks.length) html += `<p><strong>Landmarks:</strong></p>${list(c.landmarks, (l) => `<button type="button" class="linkish" data-landmark="${esc(l.id)}">${esc(GLYPH[l.kind] ?? '')} ${esc(l.name)}</button>`)}`;
  return html + '<p class="muted small">Worked out from the simplified map lines, so very short crossings near a border may be listed or missed.</p>';
}

const chips = (items, attr) => `<ul class="chips">${items.map((x) => `<li><button type="button" class="chip" data-${attr}="${esc(x.id)}">${esc(x.name)}</button></li>`).join('')}</ul>`;
const CITY_KIND = { capital: 'Capital city', division: 'Divisional city', district: 'District town', upazila: 'Upazila town' };
const fmt = (n) => Number(n).toLocaleString('en-GB');

const nameBn = (p) => (p.name_bn ? ` <span lang="bn" class="bn">${esc(p.name_bn)}</span>` : '');

function renderDetailPanel(panel, sel, data, opts) {
  const { admin, stats, knowledge, sources, layers } = data;
  const geoSrc = (fc) => (fc?.source ? sourceLink(sources, fc.source) : '');
  let rec, district, title, sub, body = '';
  if (sel.type === 'upazila') {
    rec = admin.upazilas?.find((u) => u.id === sel.id);
    if (!rec) return;
    district = admin.districts.find((d) => d.id === rec.district);
    title = esc(rec.name);
    sub = `Upazila · <button type="button" class="linkish" data-district="${esc(district?.id)}">${esc(district?.name)} District</button>`;
    body += `<h3>Statistics</h3>${metricsHtml(stats.upazilas?.[rec.id], sources)}`;
    const unions = data.unionsByUpazila?.get(rec.id);
    body += unions?.length ? `<h3>Unions and wards (${unions.length})</h3>${chips(unions, 'union')}` : '<p class="muted small">Loading unions…</p>';
    body += contentsHtml(upazilaContents(rec.id, layers), layers, geoSrc);
    body += `<p class="muted small">Boundary ${geoSrc(layers?.upazilas)} · P-code ${esc(rec.pcode)}</p>`;
  } else if (sel.type === 'union') {
    const f = data.unions?.get(sel.id);
    if (!f) return;
    rec = f.properties;
    district = admin.districts.find((d) => d.id === rec.district);
    const up = admin.upazilas.find((u) => u.id === rec.upazila);
    title = esc(rec.name);
    sub = `Union / ward · <button type="button" class="linkish" data-upazila="${esc(up?.id)}">${esc(up?.name)}</button>, <button type="button" class="linkish" data-district="${esc(district?.id)}">${esc(district?.name)} District</button>`;
    body += `<h3>Statistics</h3><dl class="metrics"><div class="metric"><dt>Area (mapped)</dt><dd><span class="metric-value">${esc(rec.area_km2)} km²</span> <span class="tag">derived</span>${sourceLink(sources, 'geoboundaries-bgd-adm4')}</dd></div></dl>`;
    body += contentsHtml(areaContents(`union:${rec.id}`, f.geometry, layers), layers, geoSrc);
    body += `<p class="muted small">Boundary ${sourceLink(sources, 'geoboundaries-bgd-adm4')} (2015 edition, so its edges may not match the 2023 upazila outline exactly).</p>`;
  } else if (sel.type === 'city') {
    const f = layers?.cities?.features.find((x) => x.properties.id === sel.id);
    if (!f) return;
    rec = f.properties;
    district = admin.districts.find((d) => d.id === rec.district);
    title = `${esc(CITY_GLYPH[rec.kind] || '•')} ${esc(rec.name)}`;
    sub = `${esc(CITY_KIND[rec.kind])} · <button type="button" class="linkish" data-district="${esc(district?.id)}">${esc(district?.name)} District</button>`;
    body += cityHtml(rec, f, data, geoSrc);
  } else {
    const f = layers?.landmarks?.features.find((x) => x.properties.id === sel.id);
    if (!f) return;
    rec = f.properties;
    district = admin.districts.find((d) => d.id === rec.district);
    const up = layers.upazilas?.features.find((u) => u.properties.district === rec.district && pointInGeometry(f.geometry.coordinates, u.geometry))?.properties;
    title = `${esc(GLYPH[rec.kind] ?? '')} ${esc(rec.name)}${nameBn(rec)}`;
    sub = `${esc(KIND_LABEL[rec.kind] ?? 'Landmark')} · ${up ? `<button type="button" class="linkish" data-upazila="${esc(up.id)}">${esc(up.name)}</button>, ` : ''}<button type="button" class="linkish" data-district="${esc(district?.id)}">${esc(district?.name)} District</button>`;
    const k = knowledge.districts?.[rec.district]?.landmarks?.find((l) => l.name === rec.name);
    if (k?.text) body += `<p class="summary">${esc(k.text)} ${provenance(k, sources)}</p>`;
    const [lon, lat] = f.geometry.coordinates;
    body += `<p class="muted small">Location ${lat.toFixed(4)}° N, ${lon.toFixed(4)}° E from <a href="https://www.wikidata.org/wiki/${esc(rec.wikidata)}" target="_blank" rel="noopener">Wikidata ${esc(rec.wikidata)}</a> ${sourceLink(sources, rec.source)}</p>`;
  }
  const division = admin.divisions.find((d) => d.id === district?.division);
  panel.innerHTML = `
    <div class="panel-head div-accent-${esc(division?.id)}">
      <div>
        <h2 id="panel-title" tabindex="-1">${title}</h2>
        <p class="panel-sub">${sub}</p>
      </div>
      <button type="button" class="icon-btn panel-close" aria-label="Close panel">×</button>
    </div>
    <div class="panel-body">${body}</div>`;
  wirePanel(panel, opts);
}

function cityHtml(rec, f, data, geoSrc) {
  const { admin, stats, sources, layers } = data;
  let html = '';
  const cc = rec.city_corporation && admin.upazilas.find((u) => u.id === rec.city_corporation);
  const host = cc ?? admin.upazilas.find((u) => u.id === rec.upazila);
  if (cc) {
    html += `<h3>City corporation</h3><p><button type="button" class="linkish" data-upazila="${esc(cc.id)}">${esc(cc.name)}</button></p>`;
    html += metricsHtml(stats.upazilas?.[cc.id], sources);
  } else if (host) {
    html += `<h3>Upazila</h3><p><button type="button" class="linkish" data-upazila="${esc(host.id)}">${esc(host.name)}</button></p>`;
    html += metricsHtml(stats.upazilas?.[host.id], sources);
  }
  const pou = layers.pourashavas?.features?.find((p) => pointInGeometry(f.geometry.coordinates, p.geometry));
  if (pou) html += `<h3>Pourashava (municipality)</h3><p>${esc(pou.properties.name)} · ${esc(pou.properties.area_km2)} km² mapped ${geoSrc(layers.pourashavas)} <button type="button" class="linkish" data-area="${esc(pou.properties.id)}">show outline</button></p>`;
  const uc = rec.urban_centre && layers.urbanCentres?.features?.find((u) => u.properties.id === rec.urban_centre)?.properties;
  if (uc) {
    html += `<h3>Urban area</h3><p>Part of the <strong>${esc(uc.name)}</strong> urban agglomeration: ${fmt(uc.area_km2)} km² of continuous dense settlement,
      about <strong>${fmt(Math.round(uc.population_2025 / 1000) * 1000)}</strong> people in 2025 <span class="tag tag-warn">modelled</span> ${geoSrc(layers.urbanCentres)}
      <button type="button" class="linkish" data-area="${esc(uc.id)}">show extent</button></p>`;
    if (uc.other_names && uc.other_names !== uc.name) html += `<p class="muted small">Takes in: ${esc(uc.other_names.split(';').map((x) => x.trim()).filter((x) => x && x !== uc.name).slice(0, 12).join(', '))}</p>`;
    html += '<p class="muted small">GHSL urban centres are contiguous 1 km cells with at least 1,500 people per km²; population is a satellite-based model, not a census count.</p>';
  }
  const [lon, lat] = f.geometry.coordinates;
  html += `<p class="muted small">Headquarters point ${lat.toFixed(4)}° N, ${lon.toFixed(4)}° E ${geoSrc(layers.cities)} · <a href="sky.html#at=${lon},${lat}">Night sky from here</a></p>`;
  return html;
}

/** List of cities by tier: capital and divisional cities, city corporations, district towns. */
export function renderCitiesPanel(panel, data, opts) {
  const { admin, layers, stats, sources } = data;
  const cities = layers?.cities?.features.map((f) => f.properties) ?? [];
  const row = (c) => `<li><button type="button" class="chip" data-city="${esc(c.id)}">${esc(CITY_GLYPH[c.kind] || '')} ${esc(c.name)}</button></li>`;
  const corps = admin.upazilas.filter((u) => /City Corporation$/.test(u.name));
  const ucs = (layers?.urbanCentres?.features ?? []).slice(0, 12).map((f) => f.properties);
  panel.innerHTML = `
    <div class="panel-head"><div><h2 id="panel-title" tabindex="-1">Cities and urban areas</h2>
      <p class="panel-sub">8 divisional cities · ${corps.length} city corporations · 64 district towns</p></div>
      <button type="button" class="icon-btn panel-close" aria-label="Close panel">×</button></div>
    <div class="panel-body">
      <h3>Capital and divisional cities</h3><ul class="chips">${cities.filter((c) => c.kind === 'capital' || c.kind === 'division').map(row).join('')}</ul>
      <h3>City corporations</h3>${chips(corps.map((u) => ({ id: u.id, name: u.name.replace(/ City Corporation$/, '') })), 'upazila')}
      <p class="muted small">Built-up share: ${corps.map((u) => `${esc(u.name.replace(/ City Corporation$/, ''))} ${stats.upazilas?.[u.id]?.built_up_pct?.value ?? '—'}%`).join(' · ')} ${sourceLink(sources, 'esa-worldcover-2021')}</p>
      <h3>Largest urban agglomerations (GHSL 2025, modelled)</h3>
      <ol class="facts">${ucs.map((u) => `<li><button type="button" class="linkish" data-area="${esc(u.id)}">${esc(u.name)}</button> — ${fmt(u.area_km2)} km², ≈ ${fmt(Math.round(u.population_2025 / 1e4) / 100)} million ${sourceLink(sources, 'ghsl-ucdb-r2024a')}</li>`).join('')}</ol>
      <h3>District towns</h3><ul class="chips">${cities.filter((c) => c.kind === 'district').map(row).join('')}</ul>
    </div>`;
  wirePanel(panel, opts);
}

// ---- layers control ----
export const LAYERS = [
  ['landmarks', 'Landmarks', 'lm', true],
  ['roads-national', 'National highways (N)', 'road-national', true],
  ['roads-regional', 'Regional roads (R)', 'road-regional', true],
  ['roads-zila', 'Zila roads (Z, when zoomed in)', 'road-zila', true],
  ['rail', 'Railways', 'rail', true],
  ['rivers', 'Major rivers', 'river', true],
  ['waterways', 'Other rivers (when zoomed in)', 'waterway', true],
  ['water', 'Lakes, haors and wetlands', 'waterbody', true],
  ['upazilas', 'All upazila borders', 'upazila', false],
  ['cities', 'Cities and towns', 'city', true],
  ['urban', 'Urban agglomerations (GHSL)', 'urban', true],
  ['pourashavas', 'Pourashava outlines (partial)', 'pourashava', true],
  ['treecover', 'Tree cover: green forest → brown bare', 'treecover', false],
  ['builtup', 'Built-up areas', 'builtup', false],
];
const LAYER_KEY = 'bdciv.layers.v1';

export function setupLayers(container, map) {
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(LAYER_KEY)) || {}; } catch { /* storage unavailable */ }
  const state = Object.fromEntries(LAYERS.map(([id, , , def]) => [id, saved[id] ?? def]));
  container.innerHTML = `<details class="layers-panel">
    <summary class="icon-btn layers-btn" aria-label="Map layers" title="Map layers">☰</summary>
    <fieldset><legend>Map layers</legend>
    ${LAYERS.map(([id, label, sw]) => `<label><input type="checkbox" data-layer="${id}"${state[id] ? ' checked' : ''}> <span class="swatch sw-${sw}" aria-hidden="true">${sw === 'lm' ? '♜' : ''}</span> ${esc(label)}</label>`).join('')}
    <div class="legend-landcover"><div class="ramp" aria-hidden="true"></div><div class="ramp-labels"><span>No trees</span><span>Some</span><span>Dense forest / mangrove</span></div>
      <p class="muted small">Tree cover from ESA WorldCover 2021 (~450 m grid).</p></div>
    <p class="muted small lm-key" aria-label="Landmark symbols">${Object.entries(KIND_LABEL).map(([k, v]) => `<span><span aria-hidden="true">${GLYPH[k]}</span> ${esc(v)}</span>`).join(' ')}</p>
    </fieldset></details>`;
  const apply = () => { for (const [id, on] of Object.entries(state)) map.setLayer(id, on); };
  container.addEventListener('change', (e) => {
    const id = e.target.dataset.layer;
    if (!id) return;
    state[id] = e.target.checked;
    apply();
    try { localStorage.setItem(LAYER_KEY, JSON.stringify(state)); } catch { /* storage unavailable */ }
  });
  apply();
}

// ---- search (ARIA combobox) ----
const norm = (s) => String(s ?? '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').trim();

export function buildSearchIndex(admin) {
  const divName = Object.fromEntries(admin.divisions.map((d) => [d.id, d.name]));
  const distName = Object.fromEntries(admin.districts.map((d) => [d.id, d.name]));
  return [
    ...admin.divisions.map((d) => ({ type: 'division', id: d.id, name: d.name, name_bn: d.name_bn, aliases: d.aliases || [], hint: 'Division' })),
    ...admin.districts.map((d) => ({ type: 'district', id: d.id, name: d.name, name_bn: d.name_bn, aliases: d.aliases || [], hint: `${divName[d.division]} Division` })),
    ...(admin.upazilas ?? []).map((u) => ({ type: 'upazila', id: u.id, name: u.name, aliases: [], hint: `Upazila · ${distName[u.district]}` })),
  ];
}

const TYPE_RANK = { division: 0.12, district: 0.1, upazila: 0.05, union: 0 };
export function searchIndex(index, query, limit = 8) {
  const q = norm(query);
  if (!q) return [];
  const scored = [];
  for (const e of index) {
    const names = [e.name, ...e.aliases].map(norm);
    let score = 0;
    if (names.some((n) => n === q) || e.name_bn === query.trim()) score = 4;
    else if (names.some((n) => n.startsWith(q)) || e.name_bn?.startsWith(query.trim())) score = 3;
    else if (names.some((n) => n.includes(q)) || e.name_bn?.includes(query.trim())) score = 2;
    if (score) scored.push({ e, score: score + (TYPE_RANK[e.type] ?? 0) });
  }
  return scored.sort((a, b) => b.score - a.score || a.e.name.localeCompare(b.e.name)).slice(0, limit).map((s) => s.e);
}

export function setupSearch(input, list, admin, onPick) {
  const index = buildSearchIndex(admin);
  let results = [], active = -1;
  const close = () => { list.hidden = true; input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant'); active = -1; };
  function draw() {
    list.innerHTML = results.length
      ? results.map((r, i) => `<li role="option" id="sr-${i}" aria-selected="${i === active}" data-i="${i}">
          <span>${esc(r.name)} <span lang="bn">${esc(r.name_bn)}</span></span><span class="muted small">${esc(r.hint)}</span></li>`).join('')
      : '<li class="muted small" role="option" aria-disabled="true">No matches</li>';
    list.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    if (active >= 0) input.setAttribute('aria-activedescendant', `sr-${active}`); else input.removeAttribute('aria-activedescendant');
  }
  const pick = (i) => { const r = results[i]; if (!r) return; input.value = r.name; close(); onPick({ type: r.type, id: r.id, district: r.district }); };
  input.addEventListener('input', () => { results = searchIndex(index, input.value); active = results.length ? 0 : -1; input.value.trim() ? draw() : close(); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (list.hidden) { results = searchIndex(index, input.value); if (!results.length) return; }
      active = (active + (e.key === 'ArrowDown' ? 1 : -1) + results.length) % results.length;
      draw();
    } else if (e.key === 'Enter') { e.preventDefault(); pick(Math.max(active, 0)); }
    else if (e.key === 'Escape') { if (!list.hidden) { e.stopPropagation(); close(); } else input.value = ''; }
  });
  list.addEventListener('pointerdown', (e) => { const li = e.target.closest('[data-i]'); if (li) { e.preventDefault(); pick(+li.dataset.i); } });
  input.addEventListener('blur', () => setTimeout(close, 100));
  return { add(entries) { index.push(...entries); } };
}

// ---- distance and direction ----
/** Measure tool: click points on the map; shows great-circle legs with bearings. */
export function setupMeasure({ button, box, map }) {
  let points = [];
  const on = () => button.getAttribute('aria-pressed') === 'true';
  const draw = () => {
    map.drawMeasure(points);
    const { legs, totalKm } = pathLegs(points);
    const km = (v) => (v < 10 ? v.toFixed(2) : v < 100 ? v.toFixed(1) : Math.round(v).toLocaleString('en-GB'));
    box.innerHTML = `<h2>Distance and direction</h2>
      ${points.length < 2 ? '<p class="muted small">Click the map to add points. Each click adds a leg.</p>'
        : `<p><span class="measure-total">${km(totalKm)} km</span> <span class="muted small">(${km(totalKm * 0.621371)} mi) straight line</span></p>
           <ol class="measure-legs">${legs.map((l, i) => `<li><span>Leg ${i + 1}: ${km(l.km)} km</span><span>${Math.round(l.bearing)}° ${compass(l.bearing)}</span></li>`).join('')}</ol>
           ${points.length === 2 ? `<p class="muted small">From ${fmtPt(points[0])} heading ${compass(legs[0].bearing)} to ${fmtPt(points[1])}</p>` : ''}`}
      <p class="muted small">Great-circle distance on the WGS84 sphere; bearings are initial, from true north. Not road distance.</p>
      <div class="measure-actions"><button type="button" class="btn" data-act="undo"${points.length ? '' : ' disabled'}>Undo</button>
        <button type="button" class="btn" data-act="clear"${points.length ? '' : ' disabled'}>Clear</button>
        <button type="button" class="btn" data-act="done">Done</button></div>`;
  };
  const fmtPt = ([lon, lat]) => `${lat.toFixed(4)}° N, ${lon.toFixed(4)}° E`;
  const set = (v) => {
    button.setAttribute('aria-pressed', String(v));
    map.setMeasuring(v);
    box.hidden = !v;
    if (v) draw(); else { points = []; map.drawMeasure([]); }
  };
  button.addEventListener('click', () => set(!on()));
  box.addEventListener('click', (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'undo') points.pop();
    if (act === 'clear') points = [];
    if (act === 'done') return set(false);
    if (act) draw();
  });
  map.on('mapclick', ({ lonlat }) => { if (on()) { points.push(lonlat); draw(); } });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && on()) { e.preventDefault(); set(false); } });
  map.on('viewchange', () => { if (points.length) map.drawMeasure(points); });
}

// ---- sharing ----
/**
 * "#district=dhaka&at=90.4,23.8,6&view=terrain" → { sel: { type, id } | null, at: { lon, lat, zoom } | null, params }.
 * zoom is in atlas units (1 = whole country) so links work in both the 2D and the Earth view.
 */
export function parseHash(hash) {
  const out = { sel: null, at: null, params: {} };
  for (const part of hash.replace(/^#/, '').split('&')) {
    const [k, v = ''] = part.split('=');
    if (k === 'at') {
      const [lon, lat, zoom] = v.split(',').map(Number);
      if ([lon, lat].every(Number.isFinite)) out.at = { lon, lat, zoom: Number.isFinite(zoom) ? zoom : 1 };
    } else if (/^(district|division|upazila|union|landmark|city)$/.test(k) && /^[a-z0-9-]+$/.test(v)) out.sel = { type: k, id: v };
    else if (/^[a-z]+$/.test(k) && /^[a-z0-9.-]*$/.test(v)) out.params[k] = v;
  }
  return out;
}

/** Share button: native share sheet where available, otherwise copies the link. */
export function setupShare(button, getUrl) {
  button.addEventListener('click', async () => {
    const url = getUrl();
    try {
      if (navigator.share) { await navigator.share({ title: document.title, url }); return; }
      await navigator.clipboard.writeText(url);
      toast('Link to this view copied.');
    } catch (err) {
      if (err?.name === 'AbortError') return; // the user closed the share sheet
      toast(`Copy this link: ${url}`);
    }
  });
}

// ---- minimap ----
export function setupMinimap(container, map) {
  const NS = 'http://www.w3.org/2000/svg';
  const mini = document.createElementNS(NS, 'svg');
  mini.setAttribute('aria-hidden', 'true');
  const g = document.createElementNS(NS, 'g');
  for (const p of map.svg.querySelectorAll('.districts .district, .division-borders path')) {
    const c = document.createElementNS(NS, 'path');
    c.setAttribute('d', p.getAttribute('d'));
    c.setAttribute('class', p.classList.contains('district') ? 'mini-district div-' + p.dataset.division : 'mini-border');
    g.appendChild(c);
  }
  const box = document.createElementNS(NS, 'rect');
  box.setAttribute('class', 'mini-view');
  mini.append(g, box);
  container.appendChild(mini);
  map.on('viewchange', ({ view, home }) => {
    mini.setAttribute('viewBox', `${home.x} ${home.y} ${home.w} ${home.h}`);
    const x = Math.max(view.x, home.x), y = Math.max(view.y, home.y);
    box.setAttribute('x', x); box.setAttribute('y', y);
    box.setAttribute('width', Math.max(0, Math.min(view.x + view.w, home.x + home.w) - x));
    box.setAttribute('height', Math.max(0, Math.min(view.y + view.h, home.y + home.h) - y));
    container.classList.toggle('zoomed', view.w < home.w * 0.95);
  });
  mini.addEventListener('click', (e) => {
    const r = mini.getBoundingClientRect(), vb = mini.viewBox.baseVal, v = map.getView();
    const s = Math.min(r.width / vb.width, r.height / vb.height);
    const ux = vb.x + (e.clientX - r.left - (r.width - vb.width * s) / 2) / s;
    const uy = vb.y + (e.clientY - r.top - (r.height - vb.height * s) / 2) / s;
    map.setView({ x: ux - v.w / 2, y: uy - v.h / 2 });
  });
}
