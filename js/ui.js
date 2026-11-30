import { pointInGeometry, touchesPolygon, bboxOf } from './geo-util.js';
import { GLYPH } from './map.js';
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
  if (sel.type === 'upazila' || sel.type === 'landmark') return renderDetailPanel(panel, sel, data, { onSelect, onClose });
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
    const t = e.target.closest('[data-district], [data-division], [data-upazila], [data-landmark]');
    if (!t) return;
    const type = ['district', 'division', 'upazila', 'landmark'].find((k) => k in t.dataset);
    onSelect?.({ type, id: t.dataset[type] });
  };
  panel.querySelector('#panel-title').focus({ preventScroll: true });
}

const KIND_LABEL = { heritage: 'Heritage site', religious: 'Place of worship', museum: 'Museum', nature: 'Natural site', landmark: 'Landmark' };
const ROAD_ORDER = { national: 0, regional: 1, zila: 2 };
const linkCache = new Map();

/** What the map shows inside one upazila polygon (computed from the drawn geometry, cached). */
export function upazilaContents(id, layers) {
  if (linkCache.has(id)) return linkCache.get(id);
  const poly = layers?.upazilas?.features.find((f) => f.properties.id === id)?.geometry;
  if (!poly) return null;
  const box = bboxOf(poly);
  const hits = (fc) => (fc?.features ?? []).filter((f) => touchesPolygon(f.geometry, poly, box)).map((f) => f.properties);
  const out = {
    roads: hits(layers.roads).filter((p) => p.ref).sort((a, b) => ROAD_ORDER[a.class] - ROAD_ORDER[b.class] || a.ref.localeCompare(b.ref, 'en', { numeric: true })),
    railway: hits(layers.railways).length > 0,
    rivers: [...hits(layers.rivers), ...hits(layers.waterways)],
    water: hits(layers.waterbodies),
    landmarks: (layers.landmarks?.features ?? []).filter((f) => pointInGeometry(f.geometry.coordinates, poly)).map((f) => f.properties),
  };
  linkCache.set(id, out);
  return out;
}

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
    const c = upazilaContents(rec.id, layers);
    if (!c) body += '<p class="muted">Map layers are still loading…</p>';
    else {
      const list = (items, fn) => `<ul class="facts">${items.map((x) => `<li>${fn(x)}</li>`).join('')}</ul>`;
      body += `<h3>On the map</h3>`;
      body += c.roads.length ? `<p><strong>Highways and main roads:</strong> ${c.roads.map((r) => `<span class="road-tag road-tag-${esc(r.class)}" title="${esc(r.class)} road${r.label ? ': ' + esc(r.label) : ''}">${esc(r.ref)}</span>`).join(' ')} ${geoSrc(layers.roads)}</p>` : '<p class="muted">No numbered national, regional or zila road mapped here.</p>';
      body += `<p><strong>Railway:</strong> ${c.railway ? 'yes, a line passes through' : 'none mapped'} ${geoSrc(layers.railways)}</p>`;
      if (c.rivers.length) body += `<p><strong>Rivers:</strong> ${c.rivers.map((r) => esc(r.name) + (r.name_bn ? ` (<span lang="bn">${esc(r.name_bn)}</span>)` : '')).join(', ')} ${geoSrc(layers.waterways)}</p>`;
      if (c.water.length) body += `<p><strong>Water bodies:</strong> ${c.water.map((w) => esc(w.name)).join(', ')} ${geoSrc(layers.waterbodies)}</p>`;
      if (c.landmarks.length) body += `<p><strong>Landmarks:</strong></p>${list(c.landmarks, (l) => `<button type="button" class="linkish" data-landmark="${esc(l.id)}">${esc(GLYPH[l.kind] ?? '')} ${esc(l.name)}</button>`)}`;
      body += '<p class="muted small">Worked out from the simplified map lines, so very short crossings near a border may be listed or missed.</p>';
    }
    body += `<p class="muted small">Boundary ${geoSrc(layers?.upazilas)} · P-code ${esc(rec.pcode)}</p>`;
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
    if (score) scored.push({ e, score: score + (e.type === 'district' ? 0.1 : 0) });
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
  const pick = (i) => { const r = results[i]; if (!r) return; input.value = r.name; close(); onPick({ type: r.type, id: r.id }); };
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
