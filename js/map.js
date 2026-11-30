// SVG map renderer: own equirectangular projection, pan/zoom via viewBox, no libraries.
// Paths are projected once at creation; zoom/pan only change the viewBox (cheap on mobile).

const NS = 'http://www.w3.org/2000/svg';
const K = Math.cos((23.7 * Math.PI) / 180); // shrink longitude at Bangladesh's mid-latitude
const S = 100; // user units per degree of latitude
const MAX_ZOOM = 40;
const LABEL_PX = 11;
const FALLBACK_BBOX = [88 * K * S, -26.7 * S, 92.7 * K * S, -20.5 * S];

export const project = ([lon, lat]) => [Math.round(lon * K * S * 100) / 100, Math.round(-lat * S * 100) / 100];

// Area-weighted centroid of a projected ring (shoelace).
export function ringCentroid(r) {
  let a = 0, cx = 0, cy = 0;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const f = r[j][0] * r[i][1] - r[i][0] * r[j][1];
    a += f;
    cx += (r[j][0] + r[i][0]) * f;
    cy += (r[j][1] + r[i][1]) * f;
  }
  if (!a) return { area: 0, x: r[0][0], y: r[0][1] };
  return { area: Math.abs(a / 2), x: cx / (3 * a), y: cy / (3 * a) };
}

// Polygon/MultiPolygon/LineString/MultiLineString → list of projected rings or lines.
export function projectGeometry(g) {
  if (!g) return { parts: [], closed: false, outers: [] };
  const P = (line) => line.map(project);
  switch (g.type) {
    case 'Polygon': return { parts: g.coordinates.map(P), closed: true, outers: [P(g.coordinates[0])] };
    case 'MultiPolygon': {
      const polys = g.coordinates.map((poly) => poly.map(P));
      return { parts: polys.flat(), closed: true, outers: polys.map((p) => p[0]) };
    }
    case 'LineString': return { parts: [P(g.coordinates)], closed: false, outers: [] };
    case 'MultiLineString': return { parts: g.coordinates.map(P), closed: false, outers: [] };
    default: return { parts: [], closed: false, outers: [] };
  }
}

const toPath = ({ parts, closed }) =>
  parts.filter((p) => p.length).map((p) => 'M' + p.map((c) => c.join(',')).join('L') + (closed ? 'Z' : '')).join('');

function bboxOf(parts) {
  const b = [Infinity, Infinity, -Infinity, -Infinity];
  for (const p of parts) for (const [x, y] of p) {
    if (x < b[0]) b[0] = x; if (y < b[1]) b[1] = y;
    if (x > b[2]) b[2] = x; if (y > b[3]) b[3] = y;
  }
  return b;
}
const union = (a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];

function el(tag, attrs, parent) {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null) n.setAttribute(k, v);
  if (parent) parent.appendChild(n);
  return n;
}

// Shape glyphs so landmark kinds differ by more than colour (legend in the Layers panel).
export const GLYPH = { heritage: '♜', religious: '✦', museum: '▣', nature: '▲', landmark: '●' };
export const CITY_GLYPH = { capital: '★', division: '◆', district: '■', upazila: '' };
const CITY_R = { capital: 10, division: 9, district: 6.5, upazila: 3.5 };
// Clickable things, in the order a click resolves them; each emits '<kind>click' with { id }.
const KINDS = ['district', 'upazila', 'union', 'landmark', 'city'];
const PICKABLE = KINDS.map((k) => '.' + k).join(', ');
const clickEvent = (t) => `${KINDS.find((k) => t.classList.contains(k))}click`;
export const unproject = ([x, y]) => [x / (K * S), -y / S];

const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

export function createMap(svg, geo, admin) {
  const listeners = {};
  const emit = (ev, payload) => (listeners[ev] || []).forEach((fn) => {
    try { fn(payload); } catch (e) { console.error(e); }
  });
  const districtsById = new Map(admin.districts.map((d) => [d.id, d]));
  const divisionsById = new Map(admin.divisions.map((d) => [d.id, d]));

  svg.replaceChildren();
  svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  svg.classList.add('map');
  // Drawing order, bottom to top. Detail layers are filled later by addLayers().
  const gDist = el('g', { class: 'districts' }, svg);
  const gOver = el('g', { class: 'overlays', 'aria-hidden': 'true' }, svg);
  const gUrban = el('g', { class: 'urban', 'aria-hidden': 'true' }, svg);
  const gUpz = el('g', { class: 'upazilas' }, svg);
  const gUni = el('g', { class: 'unions' }, svg);
  const gWater = el('g', { class: 'waterbodies', 'aria-hidden': 'true' }, svg);
  const gWays = el('g', { class: 'waterways', 'aria-hidden': 'true' }, svg);
  const gRiv = el('g', { class: 'rivers', 'aria-hidden': 'true' }, svg);
  const gRoads = el('g', { class: 'roads', 'aria-hidden': 'true' }, svg);
  const gRail = el('g', { class: 'railways', 'aria-hidden': 'true' }, svg);
  const gDiv = el('g', { class: 'division-borders', 'aria-hidden': 'true' }, svg);
  const gCity = el('g', { class: 'cities' }, svg);
  const gLm = el('g', { class: 'landmarks' }, svg);
  const gLab = el('g', { class: 'labels', 'aria-hidden': 'true' }, svg);
  const gMeasure = el('g', { class: 'measure', 'aria-hidden': 'true' }, svg);
  // Sub-units shown inside a selected parent: upazilas of a district, unions of an upazila.
  const units = { upazila: new Map(), union: new Map() }; // id → { path, bbox, label, need, parent, active, shown }
  const unitGroup = { upazila: gUpz, union: gUni };
  const marks = { landmark: new Map(), city: new Map() }; // id → { g, x, y }
  const areas = new Map(); // urban-centre / pourashava id → path
  let measuring = false;

  const features = new Map(); // id → { path, bbox, centroid, label, need, shown }
  let full = null;

  for (const f of geo?.districts?.features ?? []) {
    const id = f.properties?.id;
    const d = districtsById.get(id);
    if (!d) { console.warn('[map] district feature not in admin.json:', id); continue; }
    const pg = projectGeometry(f.geometry);
    if (!pg.parts.length) continue;
    const bbox = bboxOf(pg.parts);
    full = full ? union(full, bbox) : bbox;
    const largest = pg.outers.map(ringCentroid).sort((a, b) => b.area - a.area)[0];
    const division = divisionsById.get(d.division);
    const path = el('path', {
      d: toPath(pg), class: 'district', 'data-id': id, 'data-division': d.division,
      tabindex: 0, role: 'button', 'aria-label': `${d.name}, ${division?.name ?? d.division} Division`,
    }, gDist);
    const label = el('text', { x: largest.x.toFixed(2), y: largest.y.toFixed(2), class: 'label', 'data-id': id }, gLab);
    label.textContent = d.name;
    // px/unit scale at which the name fits inside the district's bbox width
    const need = (d.name.length * LABEL_PX * 0.58) / Math.max(bbox[2] - bbox[0], 0.01);
    features.set(id, { path, bbox, centroid: { x: largest.x, y: largest.y }, label, need, shown: true });
  }

  for (const f of geo?.rivers?.features ?? []) {
    const pg = projectGeometry(f.geometry);
    const d = toPath(pg);
    if (!d) continue;
    const name = f.properties?.name ?? f.properties?.id;
    el('path', { d, class: 'river-glow' + (pg.closed ? ' river-area' : '') }, gRiv);
    const p = el('path', { d, class: 'river' + (pg.closed ? ' river-area' : ''), 'data-name': name }, gRiv);
    if (name) el('title', {}, p).textContent = name;
  }

  for (const f of geo?.divisions?.features ?? []) {
    const pg = projectGeometry(f.geometry);
    if (pg.parts.length) el('path', { d: toPath(pg), class: 'division-border', 'data-division': f.properties?.id }, gDiv);
  }

  full = full || FALLBACK_BBOX;
  const pad = (full[2] - full[0]) * 0.04;
  const home = { x: full[0] - pad, y: full[1] - pad, w: full[2] - full[0] + 2 * pad, h: full[3] - full[1] + 2 * pad };
  const aspect = home.w / home.h;
  let view = { ...home };

  // ---- view rendering ----
  let rect = svg.getBoundingClientRect();
  const scale = () => Math.min(rect.width / view.w, rect.height / view.h) || 1;
  let raf = 0;
  function apply() {
    raf = 0;
    svg.setAttribute('viewBox', `${view.x} ${view.y} ${view.w} ${view.h}`);
    const s = scale();
    gLab.setAttribute('font-size', (LABEL_PX / s).toFixed(3));
    for (const f of features.values()) {
      const show = s >= f.need;
      if (show !== f.shown) { f.shown = show; f.label.style.display = show ? '' : 'none'; }
    }
    for (const map of Object.values(units)) for (const u of map.values()) {
      const show = u.active && s >= u.need;
      if (show !== u.shown) { u.shown = show; u.label.style.display = show ? '' : 'none'; }
    }
    const k = (1 / s).toFixed(4);
    for (const map of Object.values(marks)) for (const m of map.values()) m.g.setAttribute('transform', `translate(${m.x} ${m.y}) scale(${k})`);
    gMeasure.setAttribute('data-k', k);
    for (const c of gMeasure.querySelectorAll('circle')) c.setAttribute('r', (5 / s).toFixed(4));
    const zoom = home.w / view.w; // CSS shows minor roads and rivers only when zoomed in
    svg.dataset.z = zoom >= 6 ? 2 : zoom >= 2.5 ? 1 : 0;
    emit('viewchange', { view: { ...view }, home: { ...home } });
  }
  const render = () => { if (!raf) raf = requestAnimationFrame(apply); };
  new ResizeObserver(() => { rect = svg.getBoundingClientRect(); render(); }).observe(svg);

  function clamp(v) {
    const w = Math.min(Math.max(v.w, home.w / MAX_ZOOM), home.w * 1.25);
    const h = w / aspect;
    const cx = Math.min(Math.max(v.x + v.w / 2, home.x), home.x + home.w);
    const cy = Math.min(Math.max(v.y + v.h / 2, home.y), home.y + home.h);
    return { x: cx - w / 2, y: cy - h / 2, w, h };
  }
  function toUser(clientX, clientY) {
    const s = scale();
    return {
      x: view.x + (clientX - rect.left - (rect.width - view.w * s) / 2) / s,
      y: view.y + (clientY - rect.top - (rect.height - view.h * s) / 2) / s,
    };
  }
  function zoomAt(factor, ux, uy) {
    const next = clamp({ ...view, w: view.w / factor });
    const r = next.w / view.w;
    view = clamp({ x: ux - (ux - view.x) * r, y: uy - (uy - view.y) * r, w: next.w, h: next.h });
    render();
  }

  let anim = 0;
  function animateTo(target) {
    cancelAnimationFrame(anim);
    target = clamp(target);
    if (reducedMotion()) { view = target; render(); return; }
    const from = { ...view }, t0 = performance.now(), dur = 450;
    const step = (now) => {
      const t = Math.min((now - t0) / dur, 1);
      const e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
      for (const k of ['x', 'y', 'w', 'h']) view[k] = from[k] + (target[k] - from[k]) * e;
      apply();
      if (t < 1) anim = requestAnimationFrame(step);
    };
    anim = requestAnimationFrame(step);
  }
  function fitBox(b) {
    const w = Math.max(b[2] - b[0], (b[3] - b[1]) * aspect) * 1.7;
    return { x: (b[0] + b[2] - w) / 2, y: (b[1] + b[3] - w / aspect) / 2, w, h: w / aspect };
  }

  // ---- pointer: drag pan, pinch zoom, tap select ----
  const pts = new Map();
  let downTarget = null, moved = false, startPt = null, pinch = null;
  svg.addEventListener('pointerdown', (e) => {
    if (e.button > 0) return;
    cancelAnimationFrame(anim);
    rect = svg.getBoundingClientRect();
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.size === 1) {
      downTarget = measuring ? null : e.target.closest?.(PICKABLE);
      moved = false;
      startPt = { x: e.clientX, y: e.clientY };
    } else pinch = null;
    try { svg.setPointerCapture(e.pointerId); } catch { /* synthetic events */ }
  });
  svg.addEventListener('pointermove', (e) => {
    const prev = pts.get(e.pointerId);
    if (!prev) return;
    const cur = { x: e.clientX, y: e.clientY };
    if (!moved && Math.hypot(cur.x - startPt.x, cur.y - startPt.y) > 5) { moved = true; svg.classList.add('dragging'); }
    const s = scale();
    if (pts.size === 1 && moved) {
      view = clamp({ ...view, x: view.x - (cur.x - prev.x) / s, y: view.y - (cur.y - prev.y) / s });
      render();
    }
    pts.set(e.pointerId, cur);
    if (pts.size === 2) {
      const [a, b] = [...pts.values()];
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, dist = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinch) {
        view = clamp({ ...view, x: view.x - (mid.x - pinch.mid.x) / s, y: view.y - (mid.y - pinch.mid.y) / s });
        const u = toUser(mid.x, mid.y);
        zoomAt(dist / (pinch.dist || dist), u.x, u.y);
      }
      pinch = { mid, dist };
      moved = true;
    }
  });
  const end = (e) => {
    if (!pts.delete(e.pointerId)) return;
    pinch = null;
    if (pts.size === 0) {
      svg.classList.remove('dragging');
      if (!moved && e.type === 'pointerup') {
        if (measuring) { const u = toUser(e.clientX, e.clientY); emit('mapclick', { lonlat: unproject([u.x, u.y]) }); }
        else if (downTarget) emit(clickEvent(downTarget), { id: downTarget.dataset.id });
      }
      downTarget = null;
    }
  };
  svg.addEventListener('pointerup', end);
  svg.addEventListener('pointercancel', end);
  svg.addEventListener('wheel', (e) => {
    e.preventDefault();
    cancelAnimationFrame(anim);
    rect = svg.getBoundingClientRect();
    const dy = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1);
    const u = toUser(e.clientX, e.clientY);
    zoomAt(Math.exp(-dy * 0.0015), u.x, u.y);
  }, { passive: false });

  // ---- hover + keyboard ----
  let hovered = null;
  const setHover = (id) => { if (id !== hovered) { hovered = id; emit('districthover', { id }); } };
  gDist.addEventListener('pointerover', (e) => { if (!pts.size) setHover(e.target.closest('.district')?.dataset.id ?? null); });
  gDist.addEventListener('pointerleave', () => setHover(null));
  gDist.addEventListener('focusin', (e) => setHover(e.target.dataset.id ?? null));
  gDist.addEventListener('focusout', () => setHover(null));
  for (const [kind, g] of Object.entries(unitGroup)) {
    let last = null;
    const set = (id) => { if (id !== last) { last = id; emit(`${kind}hover`, { id }); } };
    g.addEventListener('pointerover', (e) => { if (!pts.size) set(e.target.closest('.' + kind)?.dataset.id ?? null); });
    g.addEventListener('pointerleave', () => set(null));
    g.addEventListener('focusin', (e) => set(e.target.dataset.id ?? null));
    g.addEventListener('focusout', () => set(null));
  }
  svg.addEventListener('keydown', (e) => {
    const t = e.target.closest?.(PICKABLE);
    if (t && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); emit(clickEvent(t), { id: t.dataset.id }); }
    else if (e.key === '+' || e.key === '=') api.zoomBy(1.5);
    else if (e.key === '-') api.zoomBy(1 / 1.5);
  });

  const api = {
    svg,
    ids: [...features.keys()],
    on(event, fn) { (listeners[event] ||= []).push(fn); return api; },
    setFill(fn) {
      for (const [id, f] of features) f.path.style.fill = fn ? (fn(id) ?? 'var(--nodata)') : '';
    },
    highlight(id, className) { features.get(id)?.path.classList.add(className); },
    clearHighlights(className) {
      for (const f of features.values()) f.path.classList.remove(className);
    },
    focus(id) { const f = features.get(id); if (f) animateTo(fitBox(f.bbox)); },
    focusDivision(divId) {
      const boxes = [...features.values()].filter((f) => f.path.dataset.division === divId).map((f) => f.bbox);
      if (boxes.length) animateTo(fitBox(boxes.reduce(union)));
    },
    reset() { animateTo(home); },
    zoomBy(factor) { zoomAt(factor, view.x + view.w / 2, view.y + view.h / 2); },
    getView: () => ({ ...view }),
    setView(v) { animateTo({ ...view, ...v }); },
    getCentroid(id) { const c = features.get(id)?.centroid; return c ? { ...c } : null; },

    // ---- detail layers (upazilas, unions, roads, rail, water, landmarks, cities, overlays) ----
    addLayers(L) { addLayers(L); apply(); },
    /** Adds union outlines (one district file at a time; repeats are ignored). */
    addUnions(fc) { addUnits('union', fc, 'upazila', (p) => `${p.name} union`); apply(); },
    /** Makes the sub-units of one parent (or none: null) visible, clickable and focusable. */
    showUnitsOf(kind, parentId) {
      for (const u of units[kind].values()) {
        const on = u.parent === parentId;
        if (on === u.active) continue;
        u.active = on;
        u.path.classList.toggle('is-active', on);
        u.path.setAttribute('tabindex', on ? 0 : -1);
      }
      render();
    },
    showUpazilasOf(districtId) { api.showUnitsOf('upazila', districtId); },
    highlightUnit(kind, id, className) { units[kind].get(id)?.path.classList.add(className); },
    clearUnitHighlights(kind, className) { for (const u of units[kind].values()) u.path.classList.remove(className); },
    focusUnit(kind, id) { const u = units[kind].get(id); if (u) animateTo(fitBox(u.bbox)); },
    highlightUpazila(id, className) { api.highlightUnit('upazila', id, className); },
    clearUpazilaHighlights(className) { api.clearUnitHighlights('upazila', className); },
    focusUpazila(id) { api.focusUnit('upazila', id); },
    highlightMarker(kind, id, className) { marks[kind].get(id)?.g.classList.add(className); },
    clearMarkerHighlights(kind, className) { for (const m of marks[kind].values()) m.g.classList.remove(className); },
    focusMarker(kind, id, span = 6) { const m = marks[kind].get(id); if (m) animateTo(fitBox([m.x - span, m.y - span, m.x + span, m.y + span])); },
    highlightLandmark(id, className) { api.highlightMarker('landmark', id, className); },
    clearLandmarkHighlights(className) { api.clearMarkerHighlights('landmark', className); },
    focusLandmark(id) { api.focusMarker('landmark', id); },
    highlightArea(id, className) { areas.get(id)?.classList.add(className); },
    clearAreaHighlights(className) { for (const p of areas.values()) p.classList.remove(className); },
    focusArea(id) { const p = areas.get(id); if (p) animateTo(fitBox(p.__bbox)); },
    setLayer(name, on) { svg.classList.toggle(`hide-${name}`, !on); svg.classList.toggle(`show-${name}`, on); },
    /** Raster overlay (PNG in plain lon/lat), bounds = [west, south, east, north]. */
    addOverlay(name, href, [w, s, e, n]) {
      const [x0, y0] = project([w, n]), [x1, y1] = project([e, s]);
      el('image', { href, x: x0, y: y0, width: (x1 - x0).toFixed(3), height: (y1 - y0).toFixed(3), preserveAspectRatio: 'none', class: `overlay overlay-${name}` }, gOver);
    },
    // ---- measuring: map clicks emit 'mapclick' { lonlat } instead of selecting ----
    setMeasuring(on) { measuring = on; svg.classList.toggle('is-measuring', on); },
    drawMeasure(points) {
      gMeasure.replaceChildren();
      if (!points.length) return;
      const xy = points.map(project);
      if (xy.length > 1) {
        el('path', { d: 'M' + xy.map((p) => p.join(',')).join('L'), class: 'measure-casing' }, gMeasure);
        el('path', { d: 'M' + xy.map((p) => p.join(',')).join('L'), class: 'measure-line' }, gMeasure);
      }
      const r = (5 / scale()).toFixed(4);
      for (const [x, y] of xy) el('circle', { cx: x, cy: y, r, class: 'measure-pt' }, gMeasure);
    },
    /** Centre and zoom (1 = whole country) for share links. */
    getCenter() {
      const [lon, lat] = unproject([view.x + view.w / 2, view.y + view.h / 2]);
      return { lon: +lon.toFixed(4), lat: +lat.toFixed(4), zoom: +(home.w / view.w).toFixed(2) };
    },
    setCenter({ lon, lat, zoom }, animate = false) {
      const [x, y] = project([lon, lat]);
      const w = home.w / Math.max(zoom || 1, 0.8);
      const v = { x: x - w / 2, y: y - w / aspect / 2, w, h: w / aspect };
      if (animate) animateTo(v); else { view = clamp(v); render(); }
    },
  };

  function addUnits(kind, fc, parentKey, describe) {
    const map = units[kind];
    for (const f of fc?.features ?? []) {
      const p = f.properties ?? {};
      const pg = projectGeometry(f.geometry);
      if (!p.id || !pg.parts.length || map.has(p.id)) continue;
      const bbox = bboxOf(pg.parts);
      const c = pg.outers.map(ringCentroid).sort((a, b) => b.area - a.area)[0];
      const path = el('path', {
        d: toPath(pg), class: kind, 'data-id': p.id, [`data-${parentKey}`]: p[parentKey],
        tabindex: -1, role: 'button', 'aria-label': describe(p),
      }, unitGroup[kind]);
      const label = el('text', { x: c.x.toFixed(2), y: c.y.toFixed(2), class: `label label-${kind}` }, gLab);
      label.textContent = p.name;
      label.style.display = 'none';
      const need = (p.name.length * LABEL_PX * 0.58) / Math.max(bbox[2] - bbox[0], 0.01);
      map.set(p.id, { path, bbox, label, need, parent: p[parentKey], active: false, shown: false });
    }
  }

  function marker(kind, f, cls, label, glyph, r) {
    const p = f.properties ?? {};
    if (!p.id || f.geometry?.type !== 'Point' || marks[kind].has(p.id)) return;
    const [x, y] = project(f.geometry.coordinates);
    const g = el('g', { class: cls, 'data-id': p.id, tabindex: 0, role: 'button', 'aria-label': label }, kind === 'city' ? gCity : gLm);
    el('title', {}, g).textContent = p.name;
    el('circle', { r }, g);
    if (glyph) el('text', { class: 'mk-glyph', 'text-anchor': 'middle', 'dominant-baseline': 'central' }, g).textContent = glyph;
    if (kind === 'city') el('text', { class: 'city-label', x: r + 3, 'dominant-baseline': 'central' }, g).textContent = p.name;
    marks[kind].set(p.id, { g, x, y });
  }

  function addLayers(L) {
    const paths = (g, fc, cls) => {
      for (const f of fc?.features ?? []) {
        const d = toPath(projectGeometry(f.geometry));
        if (d) el('path', { d, class: cls(f.properties ?? {}) }, g);
      }
    };
    paths(gWater, L.waterbodies, () => 'waterbody');
    paths(gWays, L.waterways, () => 'waterway');
    paths(gRoads, L.roads, (p) => `road-casing road-${p.class}`);
    paths(gRoads, L.roads, (p) => `road road-${p.class}`);
    paths(gRail, L.railways, () => 'rail-base');
    paths(gRail, L.railways, () => 'rail-dash');

    addUnits('upazila', L.upazilas, 'district', (p) => `${p.name} upazila, ${districtsById.get(p.district)?.name ?? p.district} District`);
    for (const [fc, cls] of [[L.urbanCentres, 'urban-centre'], [L.pourashavas, 'pourashava']]) {
      for (const f of fc?.features ?? []) {
        const pg = projectGeometry(f.geometry);
        if (!pg.parts.length) continue;
        const path = el('path', { d: toPath(pg), class: cls, 'data-id': f.properties.id }, gUrban);
        path.__bbox = bboxOf(pg.parts);
        areas.set(f.properties.id, path);
      }
    }
    for (const f of L.cities?.features ?? []) {
      const k = f.properties.kind;
      marker('city', f, `city city-${k}`, `${f.properties.name}, ${k === 'upazila' ? 'upazila town' : k === 'district' ? 'district town' : k === 'capital' ? 'capital city' : 'divisional city'}`, CITY_GLYPH[k], CITY_R[k]);
    }
    for (const f of L.landmarks?.features ?? []) {
      const p = f.properties ?? {};
      marker('landmark', f, `landmark lm-${p.kind ?? 'landmark'}`, `${p.name}, landmark`, GLYPH[p.kind] ?? GLYPH.landmark, 8);
    }
  }
  apply();
  return api;
}
