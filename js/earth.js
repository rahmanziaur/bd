// Entry point for earth.html: MapLibre GL view (map, satellite, 3D terrain, globe) over the same data.
// Map view uses only this site's files. Satellite and terrain tiles are third-party and are requested
// only after the visitor picks one of those views (see the About page).
import { loadAll, loadLayers, loadUnions, loadUnionIndex } from './data.js';
import * as ui from './ui.js';
import { bboxOf, bboxOverlap } from './geo-util.js';
import { GLYPH, CITY_GLYPH } from './map.js';

const $ = (s) => document.querySelector(s);
const gl = window.maplibregl;
const EMPTY = { type: 'FeatureCollection', features: [] };
const HOME_BOUNDS = [[88.0, 20.6], [92.7, 26.65]]; // "zoom 1" in share links = the whole country, as in the 2D map
const NOTES = {
  satellite: 'Satellite imagery is loaded from EOX (Sentinel-2 cloudless 2016, CC BY 4.0) only while this view is on.',
  terrain: 'Satellite imagery (EOX) and elevation tiles (AWS Terrain Tiles) are loaded only while this view is on. Heights are exaggerated ×1.8 because Bangladesh is very flat.',
  globe: 'Satellite imagery is loaded from EOX (Sentinel-2 cloudless 2016, CC BY 4.0) only while this view is on.',
};

/** Label point for a polygon: centroid of its largest ring (good enough for labels). */
function labelPoint(g) {
  const polys = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
  let best = null;
  for (const [ring] of polys) {
    let a = 0, x = 0, y = 0;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const f = ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
      a += f; x += (ring[j][0] + ring[i][0]) * f; y += (ring[j][1] + ring[i][1]) * f;
    }
    if (a && (!best || Math.abs(a) > best.a)) best = { a: Math.abs(a), p: [x / (3 * a), y / (3 * a)] };
  }
  return best?.p ?? polys[0][0][0];
}

async function main() {
  let data;
  try {
    data = await loadAll('./data/');
  } catch (err) {
    ui.showMessage($('#map-stage'), 'Data loading failed', err.message);
    return;
  }
  if (!gl) { ui.showMessage($('#map-stage'), 'Earth view unavailable', 'The map engine did not load. Try the 2D map instead.'); return; }
  const [layers, basemaps] = await Promise.all([loadLayers('./data/'), fetch('data/geo/basemaps.json').then((r) => r.json()).catch(() => null)]);
  // Tile services come from data/geo/basemaps.json (documented in the source registry).
  const SAT = basemaps && { type: 'raster', tiles: basemaps.satellite.tiles, tileSize: basemaps.satellite.tileSize, maxzoom: basemaps.satellite.maxzoom, attribution: basemaps.satellite.attribution };
  const DEM = basemaps && { type: 'raster-dem', tiles: basemaps.terrain.tiles, encoding: basemaps.terrain.encoding, tileSize: basemaps.terrain.tileSize, maxzoom: basemaps.terrain.maxzoom, attribution: basemaps.terrain.attribution };
  const EXAGGERATION = basemaps?.terrain.exaggeration ?? 1.5;
  for (const r of document.querySelectorAll('input[name="view"]')) if (r.value !== 'map' && !SAT) r.disabled = true;
  data.layers = { ...layers, rivers: data.geo.rivers };
  data.unions = new Map();
  data.unionsByUpazila = new Map();

  const container = $('#earth');
  const css = getComputedStyle(document.documentElement);
  const divColor = ['match', ['get', 'division'], ...data.admin.divisions.flatMap((d) => [d.id, css.getPropertyValue(`--div-${d.id}`).trim() || '#3a4450']), '#3a4450'];
  const width = () => container.clientWidth || 1000;
  const link = ui.parseHash(location.hash);
  const loading = ui.showMessage($('#map-stage'), 'Loading map layers…', '');

  const lc = layers.landcover;
  const lcCoords = lc && [[lc.bounds[0], lc.bounds[3]], [lc.bounds[2], lc.bounds[3]], [lc.bounds[2], lc.bounds[1]], [lc.bounds[0], lc.bounds[1]]];
  const src = (d) => ({ type: 'geojson', data: d ?? EMPTY });
  const line = (id, source, paint, extra = {}) => ({ id, type: 'line', source, paint, layout: { 'line-join': 'round', 'line-cap': 'round' }, ...extra });
  const style = {
    version: 8,
    sources: {
      divisions: src(data.geo.divisions), districts: src(data.geo.districts), upazilas: src(layers.upazilas), unions: src(),
      rivers: src(data.geo.rivers), waterways: src(layers.waterways), waterbodies: src(layers.waterbodies),
      roads: src(layers.roads), railways: src(layers.railways), urban: src(layers.urbanCentres), pourashavas: src(layers.pourashavas),
      selection: src(), measure: src(),
      ...(lc ? { treecover: { type: 'image', url: `data/geo/${lc.treecover.image}`, coordinates: lcCoords }, builtup: { type: 'image', url: `data/geo/${lc.builtup.image}`, coordinates: lcCoords } } : {}),
    },
    layers: [
      { id: 'background', type: 'background', paint: { 'background-color': '#061423' } },
      { id: 'district-fill', type: 'fill', source: 'districts', paint: { 'fill-color': divColor, 'fill-opacity': 0.85 } },
      ...(lc ? [{ id: 'treecover', type: 'raster', source: 'treecover', layout: { visibility: 'none' }, paint: { 'raster-opacity': 0.9, 'raster-fade-duration': 0 } },
        { id: 'builtup', type: 'raster', source: 'builtup', layout: { visibility: 'none' }, paint: { 'raster-opacity': 0.95, 'raster-fade-duration': 0 } }] : []),
      { id: 'water-fill', type: 'fill', source: 'waterbodies', paint: { 'fill-color': '#5cc8ff', 'fill-opacity': 0.5 } },
      { id: 'urban-fill', type: 'fill', source: 'urban', paint: { 'fill-color': '#ff788c', 'fill-opacity': 0.12 } },
      line('urban-line', 'urban', { 'line-color': '#ff8fa3', 'line-width': 1.4, 'line-dasharray': [3, 2] }),
      { id: 'pourashava-fill', type: 'fill', source: 'pourashavas', paint: { 'fill-color': '#ffd166', 'fill-opacity': 0.15 } },
      line('pourashava-line', 'pourashavas', { 'line-color': '#ffd166', 'line-width': 1 }),
      { id: 'union-hit', type: 'fill', source: 'unions', minzoom: 9.5, paint: { 'fill-color': '#000', 'fill-opacity': 0 } },
      line('union-line', 'unions', { 'line-color': 'rgba(230,245,255,.6)', 'line-width': 0.7, 'line-dasharray': [2, 2] }, { minzoom: 9.5 }),
      { id: 'upazila-hit', type: 'fill', source: 'upazilas', minzoom: 7.5, paint: { 'fill-color': '#000', 'fill-opacity': 0 } },
      line('upazila-line', 'upazilas', { 'line-color': 'rgba(255,255,255,.55)', 'line-width': 0.8, 'line-dasharray': [3, 2] }, { minzoom: 7.5 }),
      line('district-line', 'districts', { 'line-color': 'rgba(6,16,26,.9)', 'line-width': ['interpolate', ['linear'], ['zoom'], 5, 0.6, 10, 1.6] }),
      line('division-line', 'divisions', { 'line-color': '#efe3bd', 'line-width': ['interpolate', ['linear'], ['zoom'], 5, 1.5, 10, 3] }),
      line('waterway', 'waterways', { 'line-color': '#6cc4ef', 'line-width': 1 }, { minzoom: 8 }),
      line('river-glow', 'rivers', { 'line-color': 'rgba(92,200,255,.3)', 'line-width': 5 }),
      line('river', 'rivers', { 'line-color': '#7fd6ff', 'line-width': 1.4 }),
      line('road-zila-case', 'roads', { 'line-color': 'rgba(10,16,24,.75)', 'line-width': 2.4 }, { minzoom: 9, filter: ['==', ['get', 'class'], 'zila'] }),
      line('road-zila', 'roads', { 'line-color': '#f4f1e8', 'line-width': 1 }, { minzoom: 9, filter: ['==', ['get', 'class'], 'zila'] }),
      line('road-regional-case', 'roads', { 'line-color': 'rgba(10,16,24,.75)', 'line-width': 3.2 }, { filter: ['==', ['get', 'class'], 'regional'] }),
      line('road-regional', 'roads', { 'line-color': '#ffd166', 'line-width': 1.5 }, { filter: ['==', ['get', 'class'], 'regional'] }),
      line('road-national-case', 'roads', { 'line-color': 'rgba(10,16,24,.8)', 'line-width': 4.2 }, { filter: ['==', ['get', 'class'], 'national'] }),
      line('road-national', 'roads', { 'line-color': '#ff9a3c', 'line-width': 2.3 }, { filter: ['==', ['get', 'class'], 'national'] }),
      line('rail-base', 'railways', { 'line-color': '#1b1b1b', 'line-width': 3.4 }),
      { id: 'rail-dash', type: 'line', source: 'railways', paint: { 'line-color': '#f2f2f2', 'line-width': 1.8, 'line-dasharray': [3, 3] } },
      { id: 'selection-fill', type: 'fill', source: 'selection', paint: { 'fill-color': '#f0d550', 'fill-opacity': 0.18 } },
      line('selection-line', 'selection', { 'line-color': '#f0d550', 'line-width': 3 }),
      line('measure-line', 'measure', { 'line-color': '#ffe066', 'line-width': 3, 'line-dasharray': [2, 1.5] }, { filter: ['==', ['geometry-type'], 'LineString'] }),
      { id: 'measure-pt', type: 'circle', source: 'measure', filter: ['==', ['geometry-type'], 'Point'], paint: { 'circle-radius': 5, 'circle-color': '#ffe066', 'circle-stroke-color': '#000', 'circle-stroke-width': 1.5 } },
    ],
  };

  const map = new gl.Map({
    container, style, bounds: HOME_BOUNDS, fitBoundsOptions: { padding: 20 },
    pitch: Number(link.params.pitch) || 0, bearing: Number(link.params.bearing) || 0,
    maxPitch: 80, attributionControl: { compact: true, customAttribution: 'Boundaries: BBS/OCHA · Roads, rivers © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> · Land cover: ESA WorldCover 2021 · Urban: GHSL' },
  });
  map.addControl(new gl.NavigationControl({ visualizePitch: true }), 'bottom-right');
  map.addControl(new gl.ScaleControl({ unit: 'metric' }), 'bottom-left');
  map.addControl(new gl.FullscreenControl(), 'bottom-right');
  // Share-link zoom is relative to the whole-country view, so links mean the same in 2D and here.
  const homeZ = map.getZoom();
  const toGl = (z) => homeZ + Math.log2(Math.max(z, 0.3));
  const fromGl = (Z) => +(2 ** (Z - homeZ)).toFixed(2);
  if (link.at) map.jumpTo({ center: [link.at.lon, link.at.lat], zoom: toGl(link.at.zoom) });
  await new Promise((r) => map.once('load', r));
  loading.remove();

  // ---- views ----
  const note = $('#view-note');
  let view = 'map';
  function setView(v, { animate = true } = {}) {
    view = v;
    const imagery = v !== 'map';
    if (imagery && !SAT) return;
    if (imagery && !map.getSource('satellite')) {
      map.addSource('satellite', SAT);
      map.addLayer({ id: 'satellite', type: 'raster', source: 'satellite', paint: { 'raster-fade-duration': 200 } }, 'district-fill');
    }
    if (map.getLayer('satellite')) map.setLayoutProperty('satellite', 'visibility', imagery ? 'visible' : 'none');
    map.setPaintProperty('district-fill', 'fill-opacity', imagery ? 0 : 0.85); // stays clickable
    map.setPaintProperty('district-line', 'line-color', imagery ? 'rgba(255,255,255,.55)' : 'rgba(6,16,26,.9)');
    map.setPaintProperty('water-fill', 'fill-opacity', imagery ? 0.15 : 0.5); // let the imagery show through
    map.setPaintProperty('urban-fill', 'fill-opacity', imagery ? 0.05 : 0.12);
    if (v === 'terrain') {
      if (!map.getSource('dem')) map.addSource('dem', DEM);
      map.setTerrain({ source: 'dem', exaggeration: EXAGGERATION });
      if (animate && map.getPitch() < 30) map.easeTo({ pitch: 60, bearing: map.getBearing() || -15, duration: 900 });
    } else {
      map.setTerrain(null);
      if (animate && v !== 'globe' && map.getPitch() > 0 && v === 'map') map.easeTo({ pitch: 0, bearing: 0, duration: 600 });
    }
    map.setProjection({ type: v === 'globe' ? 'globe' : 'mercator' });
    if (v === 'globe' && animate) map.easeTo({ zoom: Math.min(map.getZoom(), 3.2), pitch: 0, duration: 1200 });
    map.setSky(v === 'globe' || v === 'terrain'
      ? { 'sky-color': '#0b2a4a', 'horizon-color': '#6fa8dc', 'fog-color': '#a7c7e7', 'sky-horizon-blend': 0.5, 'horizon-fog-blend': 0.6, 'fog-ground-blend': 0.4, 'atmosphere-blend': ['interpolate', ['linear'], ['zoom'], 0, 1, 6, 0.6, 9, 0] }
      : {});
    note.hidden = !imagery;
    note.textContent = NOTES[v] ?? '';
    for (const r of document.querySelectorAll('input[name="view"]')) r.checked = r.value === v;
  }
  for (const r of document.querySelectorAll('input[name="view"]')) r.addEventListener('change', () => setView(r.value));
  if (['satellite', 'terrain', 'globe'].includes(link.params.view)) setView(link.params.view, { animate: false });

  // ---- HTML labels and markers (no glyph server needed) ----
  const markers = [];
  const addMarker = (lngLat, html, cls, onClick, label) => {
    const el = document.createElement(onClick ? 'button' : 'div');
    el.className = `gl-mark ${cls}`;
    el.innerHTML = html;
    if (onClick) {
      el.type = 'button';
      el.setAttribute('aria-label', label);
      el.addEventListener('click', (e) => { e.stopPropagation(); onClick(); });
    } else el.setAttribute('aria-hidden', 'true');
    markers.push(new gl.Marker({ element: el, anchor: onClick ? 'center' : 'center' }).setLngLat(lngLat).addTo(map));
  };
  for (const f of data.geo.divisions?.features ?? []) addMarker(labelPoint(f.geometry), ui.esc(f.properties.name), 'gl-label gl-division');
  for (const f of data.geo.districts?.features ?? []) addMarker(labelPoint(f.geometry), ui.esc(data.admin.districts.find((d) => d.id === f.properties.id)?.name ?? ''), 'gl-label gl-district');
  for (const f of layers.cities?.features ?? []) {
    const p = f.properties;
    addMarker(f.geometry.coordinates, `<span class="dot" aria-hidden="true">${CITY_GLYPH[p.kind] || ''}</span><span class="txt">${ui.esc(p.name)}</span>`, `gl-city gl-city-${p.kind}`,
      () => select({ type: 'city', id: p.id }), `${p.name}, ${p.kind} town`);
  }
  for (const f of layers.landmarks?.features ?? []) {
    const p = f.properties;
    addMarker(f.geometry.coordinates, `<span aria-hidden="true">${GLYPH[p.kind] ?? GLYPH.landmark}</span>`, `gl-landmark lm-${p.kind}`,
      () => select({ type: 'landmark', id: p.id }), `${p.name}, landmark`);
  }
  const zoomClass = () => { const z = map.getZoom(); container.dataset.zl = z < 5.2 ? 'far' : z < 6.6 ? 'lo' : z < 9 ? 'mid' : 'hi'; };
  map.on('zoom', zoomClass);
  zoomClass();

  // ---- layer switches (same list and saved choices as the 2D map) ----
  const LAYER_MAP = {
    landmarks: { dom: 'gl-landmark' }, cities: { dom: 'gl-city' },
    'roads-national': { gl: ['road-national', 'road-national-case'] }, 'roads-regional': { gl: ['road-regional', 'road-regional-case'] },
    'roads-zila': { gl: ['road-zila', 'road-zila-case'] }, rail: { gl: ['rail-base', 'rail-dash'] }, rivers: { gl: ['river', 'river-glow'] },
    waterways: { gl: ['waterway'] }, water: { gl: ['water-fill'] }, urban: { gl: ['urban-fill', 'urban-line'] },
    pourashavas: { gl: ['pourashava-fill', 'pourashava-line'] }, treecover: { gl: ['treecover'] }, builtup: { gl: ['builtup'] },
    upazilas: { zoom: ['upazila-line', 'upazila-hit'] },
  };
  const adapter = {
    setLayer(name, on) {
      const m = LAYER_MAP[name];
      if (!m) return;
      for (const id of m.gl ?? []) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
      if (m.dom) container.classList.toggle(`hide-${m.dom}`, !on);
      if (m.zoom) for (const id of m.zoom) map.setLayerZoomRange(id, on ? 0 : 7.5, 24); // "all upazila borders" shows them at every zoom
      if (name === 'treecover') map.setPaintProperty('district-fill', 'fill-opacity', view !== 'map' ? 0 : on ? 0.1 : 0.85);
    },
  };
  ui.setupLayers($('#layers'), adapter);

  // ---- unions: loaded per district, kept in one source ----
  const unionsDone = new Map();
  function ensureUnions(districtId) {
    if (!unionsDone.has(districtId)) {
      unionsDone.set(districtId, loadUnions(districtId, './data/').then((fc) => {
        if (!fc) return;
        for (const f of fc.features) {
          data.unions.set(f.properties.id, f);
          const list = data.unionsByUpazila.get(f.properties.upazila) ?? [];
          list.push(f.properties);
          data.unionsByUpazila.set(f.properties.upazila, list);
        }
        map.getSource('unions').setData({ type: 'FeatureCollection', features: [...data.unions.values()] });
      }));
    }
    return unionsDone.get(districtId);
  }
  const districtBoxes = (data.geo.districts?.features ?? []).map((f) => [f.properties.id, bboxOf(f.geometry)]);
  map.on('moveend', () => {
    if (map.getZoom() < 9.5) return;
    const b = map.getBounds();
    const view4 = [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()];
    for (const [id, box] of districtBoxes) if (bboxOverlap(box, view4)) ensureUnions(id);
  });

  // ---- selection ----
  const panel = $('#info-panel');
  let current = null;
  const findFeature = (sel) => {
    const pick = (fc, id) => fc?.features.find((f) => f.properties.id === id);
    switch (sel.type) {
      case 'division': return pick(data.geo.divisions, sel.id);
      case 'district': return pick(data.geo.districts, sel.id);
      case 'upazila': return pick(layers.upazilas, sel.id);
      case 'union': return data.unions.get(sel.id);
      case 'landmark': return pick(layers.landmarks, sel.id);
      case 'city': return pick(layers.cities, sel.id);
      case 'area': return pick(layers.urbanCentres, sel.id) ?? pick(layers.pourashavas, sel.id);
      default: return null;
    }
  };
  const fly = (f) => {
    if (!f) return;
    if (f.geometry.type === 'Point') { map.flyTo({ center: f.geometry.coordinates, zoom: Math.max(map.getZoom(), 12.5), essential: true }); return; }
    const b = bboxOf(f.geometry);
    map.fitBounds([[b[0], b[1]], [b[2], b[3]]], { padding: { top: 70, bottom: 40, left: 40, right: panel.hidden ? 40 : Math.min(420, width() / 2) }, pitch: map.getPitch(), bearing: map.getBearing(), duration: 900 });
  };
  async function select(sel, { flyTo = true } = {}) {
    if (!sel) {
      current = null;
      panel.hidden = true;
      map.getSource('selection').setData(EMPTY);
      history.replaceState(null, '', location.pathname + location.search);
      return;
    }
    if (sel.type === 'union' && !data.unions.has(sel.id)) {
      const u = (await loadUnionIndex('./data/')).find((x) => x.id === sel.id);
      if (u) await ensureUnions(u.district);
    }
    const f = findFeature(sel);
    if (sel.type === 'area') { map.getSource('selection').setData(f ?? EMPTY); fly(f); return; }
    current = sel;
    if (sel.type === 'cities') ui.renderCitiesPanel(panel, data, { onSelect: select, onClose: () => select(null) });
    else ui.renderPanel(panel, sel, data, { onSelect: select, onClose: () => select(null) });
    const district = f?.properties?.district ?? (sel.type === 'district' ? sel.id : null);
    if (district) ensureUnions(district).then(() => { if (current === sel && sel.type === 'upazila') ui.renderPanel(panel, sel, data, { onSelect: select, onClose: () => select(null) }); });
    map.getSource('selection').setData(f && f.geometry.type !== 'Point' ? f : EMPTY);
    if (flyTo) fly(f);
    if (sel.type !== 'cities') history.replaceState(null, '', `#${sel.type}=${sel.id}`);
  }

  // ---- clicks: pick the finest level that is drawn at this zoom ----
  const bus = {};
  const emit = (ev, p) => (bus[ev] ?? []).forEach((fn) => fn(p));
  let measuring = false;
  map.on('click', (e) => {
    if (measuring) { emit('mapclick', { lonlat: [e.lngLat.lng, e.lngLat.lat] }); return; }
    for (const [layer, type] of [['union-hit', 'union'], ['upazila-hit', 'upazila'], ['district-fill', 'district']]) {
      if (!map.getLayer(layer)) continue;
      const hit = map.queryRenderedFeatures(e.point, { layers: [layer] })[0];
      if (hit) { select({ type, id: hit.properties.id }, { flyTo: false }); return; }
    }
  });
  for (const l of ['union-hit', 'upazila-hit', 'district-fill']) {
    map.on('mouseenter', l, () => { if (!measuring) map.getCanvas().style.cursor = 'pointer'; });
    map.on('mouseleave', l, () => { if (!measuring) map.getCanvas().style.cursor = ''; });
  }

  // ---- tools: measure, share, cities, back to 2D ----
  ui.setupMeasure({
    button: $('#measure-btn'), box: $('#measure-box'),
    map: {
      on(ev, fn) { (bus[ev] ??= []).push(fn); },
      setMeasuring(v) { measuring = v; map.getCanvas().style.cursor = v ? 'crosshair' : ''; },
      drawMeasure(points) {
        map.getSource('measure').setData({ type: 'FeatureCollection', features: [
          ...(points.length > 1 ? [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: points } }] : []),
          ...points.map((p) => ({ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: p } })),
        ] });
      },
    },
  });
  const viewHash = () => {
    const c = map.getCenter();
    const sel = current && current.type !== 'cities' ? `${current.type}=${current.id}&` : '';
    const cam = view === 'map' ? '' : `&view=${view}`;
    const tilt = map.getPitch() > 1 ? `&pitch=${Math.round(map.getPitch())}` : '';
    const turn = Math.abs(map.getBearing()) > 1 ? `&bearing=${Math.round(map.getBearing())}` : '';
    return `#${sel}at=${c.lng.toFixed(4)},${c.lat.toFixed(4)},${fromGl(map.getZoom())}${cam}${tilt}${turn}`;
  };
  ui.setupShare($('#share-btn'), () => location.href.split('#')[0] + viewHash());
  $('#atlas-btn').onclick = () => {
    const h = viewHash().replace(/&(view|pitch|bearing)=[^&]*/g, '');
    location.href = `index.html${h}`;
  };
  $('#cities-btn').onclick = () => select({ type: 'cities', id: 'all' });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && current && !e.defaultPrevented) select(null); });

  // ---- search (divisions, districts, upazilas; unions added on first use) ----
  const search = ui.setupSearch($('#search'), $('#search-results'), data.admin, async (sel) => {
    if (sel.type === 'union') await ensureUnions(sel.district);
    select({ type: sel.type, id: sel.id });
  });
  const upName = new Map(data.admin.upazilas.map((u) => [u.id, u.name]));
  const dName = new Map(data.admin.districts.map((d) => [d.id, d.name]));
  $('#search').addEventListener('focus', () => {
    loadUnionIndex('./data/').then((list) => search.add(list.map((u) => ({
      type: 'union', id: u.id, district: u.district, name: u.name, aliases: [], hint: `Union · ${upName.get(u.upazila) ?? ''}, ${dName.get(u.district) ?? ''}`,
    }))));
  }, { once: true });

  if (link.sel) select(link.sel, { flyTo: !link.at });
}

main().catch((err) => {
  console.error(err);
  ui.showMessage($('#map-stage'), 'Something went wrong', err.message);
});
