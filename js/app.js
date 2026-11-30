// Entry point for index.html: wires data → map → UI → game.
import { loadAll, loadLayers, loadUnions, loadUnionIndex } from './data.js';
import { createMap } from './map.js';
import * as ui from './ui.js';

const $ = (s) => document.querySelector(s);

async function main() {
  const stage = $('#map-stage');
  let data;
  try {
    data = await loadAll('./data/');
  } catch (err) {
    console.error(err);
    $('#stat-bar').innerHTML = '<span class="stat-empty">Statistics unavailable</span>';
    ui.showMessage(stage, 'Data loading failed', 'The core register (data/admin.json) could not be loaded. Please reload, or check that the site is served over HTTP.');
    return;
  }

  ui.renderStatBar($('#stat-bar'), data.stats.national, data.sources);
  const map = createMap($('#map'), data.geo, data.admin);
  if (!map.ids.length) {
    ui.showMessage(stage, 'Map data failed to load', 'District boundaries are unavailable. Search and the information panel still work.');
  } else if (data.missing.length) {
    ui.toast(`Some data could not be loaded (${data.missing.length} file${data.missing.length > 1 ? 's' : ''}).`);
  }

  const panel = $('#info-panel');
  const districtsById = new Map(data.admin.districts.map((d) => [d.id, d]));
  const upazilasById = new Map((data.admin.upazilas ?? []).map((u) => [u.id, u]));
  const props = (layer, id) => data.layers?.[layer]?.features.find((f) => f.properties.id === id)?.properties;
  data.unions = new Map();          // union id → feature (filled per district as needed)
  data.unionsByUpazila = new Map(); // upazila id → [union properties]
  let current = null;

  /** Loads and draws the unions of one district once; resolves when they are on the map. */
  const unionsDone = new Map();
  function ensureUnions(districtId) {
    if (!unionsDone.has(districtId)) {
      unionsDone.set(districtId, loadUnions(districtId, './data/').then((fc) => {
        if (!fc) return;
        map.addUnions(fc);
        for (const f of fc.features) {
          data.unions.set(f.properties.id, f);
          const list = data.unionsByUpazila.get(f.properties.upazila) ?? [];
          list.push(f.properties);
          data.unionsByUpazila.set(f.properties.upazila, list);
        }
      }));
    }
    return unionsDone.get(districtId);
  }

  const render = (sel) => {
    if (sel.type === 'cities') ui.renderCitiesPanel(panel, data, { onSelect: select, onClose: () => select(null) });
    else ui.renderPanel(panel, sel, data, { onSelect: select, onClose: () => select(null) });
  };

  function select(sel, { fly = true } = {}) {
    if (sel?.type === 'area') { // "show extent" links: highlight an urban area without changing the panel
      map.clearAreaHighlights('is-selected');
      map.highlightArea(sel.id, 'is-selected');
      map.focusArea(sel.id);
      return;
    }
    for (const c of ['is-selected', 'is-parent']) { map.clearHighlights(c); map.clearUnitHighlights('upazila', c); }
    map.clearUnitHighlights('union', 'is-selected');
    map.clearMarkerHighlights('landmark', 'is-selected');
    map.clearMarkerHighlights('city', 'is-selected');
    map.clearAreaHighlights('is-selected');
    if (!sel) {
      current = null;
      panel.hidden = true;
      map.showUpazilasOf(null);
      map.showUnitsOf('union', null);
      history.replaceState(null, '', location.pathname + location.search);
      return;
    }
    current = sel;
    let district = null, upazila = null;
    if (sel.type === 'union') {
      const u = data.unions.get(sel.id)?.properties;
      if (!u) return;
      ({ district, upazila } = u);
      map.highlight(district, 'is-parent');
      map.highlightUnit('upazila', upazila, 'is-parent');
      map.highlightUnit('union', sel.id, 'is-selected');
      if (fly) map.focusUnit('union', sel.id);
    } else if (sel.type === 'upazila') {
      ({ district } = upazilasById.get(sel.id));
      upazila = sel.id;
      map.highlight(district, 'is-parent');
      map.highlightUpazila(sel.id, 'is-selected');
      if (fly) map.focusUpazila(sel.id);
    } else if (sel.type === 'landmark') {
      district = props('landmarks', sel.id)?.district;
      map.highlightLandmark(sel.id, 'is-selected');
      if (fly) map.focusLandmark(sel.id);
    } else if (sel.type === 'city') {
      const c = props('cities', sel.id);
      if (!c) return;
      district = c.district;
      map.highlightMarker('city', sel.id, 'is-selected');
      if (c.city_corporation) map.highlightUnit('upazila', c.city_corporation, 'is-parent');
      if (c.urban_centre) map.highlightArea(c.urban_centre, 'is-selected');
      if (fly) { if (c.city_corporation) map.focusUpazila(c.city_corporation); else map.focusMarker('city', sel.id, 8); }
    } else if (sel.type === 'district') {
      district = sel.id;
      map.highlight(sel.id, 'is-selected');
      if (fly) map.focus(sel.id);
    } else if (sel.type === 'division') {
      for (const d of data.admin.districts) if (d.division === sel.id) map.highlight(d.id, 'is-selected');
      if (fly) map.focusDivision(sel.id);
    }
    map.showUpazilasOf(district);
    map.showUnitsOf('union', upazila);
    if (district) {
      ensureUnions(district).then(() => {
        if (current !== sel) return;
        map.showUnitsOf('union', upazila);
        if (sel.type === 'upazila') render(sel); // the panel gains its union list
      });
    }
    render(sel);
    if (sel.type !== 'cities') history.replaceState(null, '', `#${sel.type}=${sel.id}`);
  }

  map.on('upazilaclick', ({ id }) => select({ type: 'upazila', id }, { fly: false }));
  map.on('unionclick', ({ id }) => select({ type: 'union', id }, { fly: false }));
  map.on('landmarkclick', ({ id }) => select({ type: 'landmark', id }, { fly: false }));
  map.on('cityclick', ({ id }) => select({ type: 'city', id }, { fly: false }));
  map.on('districtclick', ({ id }) => {
    if (current?.type === 'district' && current.id === id) return;
    select({ type: 'district', id }, { fly: false });
  });

  const readout = $('#hover-readout');
  map.on('districthover', ({ id }) => {
    const d = districtsById.get(id);
    readout.textContent = d ? `${d.name} · ${d.name_bn}` : '';
  });
  map.on('upazilahover', ({ id }) => {
    const u = upazilasById.get(id);
    readout.textContent = u ? `${u.name} upazila · ${districtsById.get(u.district)?.name}` : '';
  });
  map.on('unionhover', ({ id }) => {
    const u = data.unions.get(id)?.properties;
    readout.textContent = u ? `${u.name} union · ${upazilasById.get(u.upazila)?.name}, ${districtsById.get(u.district)?.name}` : '';
  });

  ui.setupLenses({ toolbar: $('#lens-bar'), legend: $('#legend'), map, data });
  const search = ui.setupSearch($('#search'), $('#search-results'), data.admin, async (sel) => {
    if (sel.type === 'union') { await ensureUnions(sel.district); }
    select({ type: sel.type, id: sel.id });
  });
  // Unions join the search on first use (5,000+ names, fetched only when someone searches).
  $('#search').addEventListener('focus', () => {
    loadUnionIndex('./data/').then((list) => search.add(list.map((u) => ({
      type: 'union', id: u.id, district: u.district, name: u.name, aliases: [],
      hint: `Union · ${upazilasById.get(u.upazila)?.name ?? ''}, ${districtsById.get(u.district)?.name ?? ''}`,
    }))));
  }, { once: true });
  if (map.ids.length) ui.setupMinimap($('#minimap'), map); else $('#minimap').hidden = true;

  $('#zoom-in').onclick = () => map.zoomBy(1.6);
  $('#zoom-out').onclick = () => map.zoomBy(1 / 1.6);
  $('#zoom-reset').onclick = () => map.reset();
  $('#cities-btn').onclick = () => select({ type: 'cities', id: 'all' });
  ui.setupMeasure({ button: $('#measure-btn'), box: $('#measure-box'), map });
  const viewHash = () => {
    const c = map.getCenter();
    const sel = current && current.type !== 'cities' ? `${current.type}=${current.id}&` : '';
    return `#${sel}at=${c.lon},${c.lat},${c.zoom}`;
  };
  ui.setupShare($('#share-btn'), () => location.href.split('#')[0] + viewHash());
  const earth = $('#earth-link');
  const syncEarth = () => { earth.href = `earth.html${viewHash()}`; };
  earth.addEventListener('pointerdown', syncEarth);
  earth.addEventListener('focus', syncEarth);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && current && !e.defaultPrevented) select(null);
    if (e.key === '/' && document.activeElement?.tagName !== 'INPUT') { e.preventDefault(); $('#search').focus(); }
  });

  // Deep links: #district=dhaka, #upazila=…, #union=…, #city=…, #landmark=…, plus &at=lon,lat,zoom
  const link = ui.parseHash(location.hash);
  if (link.at) map.setCenter(link.at);
  const s0 = link.sel;
  if (s0?.type === 'district' && districtsById.has(s0.id)) select(s0, { fly: !link.at });
  else if (s0?.type === 'division' && data.admin.divisions.some((d) => d.id === s0.id)) select(s0, { fly: !link.at });

  // Detail layers load after the first paint; the map works without them.
  loadLayers('./data/').then(async (layers) => {
    data.layers = { ...layers, rivers: data.geo.rivers };
    map.addLayers(layers);
    if (layers.landcover) {
      const lc = layers.landcover;
      map.addOverlay('treecover', `data/geo/${lc.treecover.image}`, lc.bounds);
      map.addOverlay('builtup', `data/geo/${lc.builtup.image}`, lc.bounds);
    }
    ui.setupLayers($('#layers'), map);
    const fly = { fly: !link.at };
    if (s0?.type === 'upazila' && upazilasById.has(s0.id)) select(s0, fly);
    else if (s0?.type === 'landmark' && props('landmarks', s0.id)) select(s0, fly);
    else if (s0?.type === 'city' && props('cities', s0.id)) select(s0, fly);
    else if (s0?.type === 'union') {
      const u = (await loadUnionIndex('./data/')).find((x) => x.id === s0.id);
      if (u) { await ensureUnions(u.district); select(s0, fly); }
    } else if (current) select(current, { fly: false }); // re-render so the panel gains map links
  }).catch((err) => console.warn('[app] map layers unavailable:', err));

  // The game is optional: if its module is missing or throws, the atlas keeps working.
  try {
    const { initGame } = await import('./game-ui.js');
    initGame({ map, data, root: $('#game-panel'), hud: $('#game-hud') });
  } catch (err) {
    console.warn('[app] game module unavailable:', err);
  }
}

main().catch((err) => {
  console.error(err);
  ui.showMessage($('#map-stage'), 'Something went wrong', err.message);
});
