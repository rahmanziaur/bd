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
  const gDist = el('g', { class: 'districts' }, svg);
  const gRiv = el('g', { class: 'rivers', 'aria-hidden': 'true' }, svg);
  const gDiv = el('g', { class: 'division-borders', 'aria-hidden': 'true' }, svg);
  const gLab = el('g', { class: 'labels', 'aria-hidden': 'true' }, svg);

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
      downTarget = e.target.closest?.('.district');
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
      if (!moved && downTarget && e.type === 'pointerup') emit('districtclick', { id: downTarget.dataset.id });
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
  svg.addEventListener('keydown', (e) => {
    const t = e.target.closest?.('.district');
    if (t && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); emit('districtclick', { id: t.dataset.id }); }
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
  };
  apply();
  return api;
}
