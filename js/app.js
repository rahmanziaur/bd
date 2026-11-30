// Entry point for index.html: wires data → map → UI → game.
import { loadAll, loadLayers } from './data.js';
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
  let current = null;

  const upazilasById = new Map((data.admin.upazilas ?? []).map((u) => [u.id, u]));
  const landmarkOf = (id) => data.layers?.landmarks?.features.find((f) => f.properties.id === id)?.properties;

  function select(sel, { fly = true } = {}) {
    map.clearHighlights('is-selected');
    map.clearHighlights('is-parent');
    map.clearUpazilaHighlights('is-selected');
    map.clearLandmarkHighlights('is-selected');
    if (!sel) {
      current = null;
      panel.hidden = true;
      map.showUpazilasOf(null);
      history.replaceState(null, '', location.pathname + location.search);
      return;
    }
    current = sel;
    if (sel.type === 'upazila') {
      const u = upazilasById.get(sel.id);
      map.highlight(u.district, 'is-parent');
      map.showUpazilasOf(u.district);
      map.highlightUpazila(sel.id, 'is-selected');
      if (fly) map.focusUpazila(sel.id);
    } else if (sel.type === 'landmark') {
      const lm = landmarkOf(sel.id);
      map.showUpazilasOf(lm.district);
      map.highlightLandmark(sel.id, 'is-selected');
      if (fly) map.focusLandmark(sel.id);
    } else if (sel.type === 'district') {
      map.highlight(sel.id, 'is-selected');
      map.showUpazilasOf(sel.id);
      if (fly) map.focus(sel.id);
    } else {
      map.showUpazilasOf(null);
      for (const d of data.admin.districts) if (d.division === sel.id) map.highlight(d.id, 'is-selected');
      if (fly) map.focusDivision(sel.id);
    }
    ui.renderPanel(panel, sel, data, { onSelect: select, onClose: () => select(null) });
    history.replaceState(null, '', `#${sel.type}=${sel.id}`);
  }

  map.on('upazilaclick', ({ id }) => select({ type: 'upazila', id }, { fly: false }));
  map.on('landmarkclick', ({ id }) => select({ type: 'landmark', id }, { fly: false }));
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

  ui.setupLenses({ toolbar: $('#lens-bar'), legend: $('#legend'), map, data });
  ui.setupSearch($('#search'), $('#search-results'), data.admin, (sel) => select(sel));
  if (map.ids.length) ui.setupMinimap($('#minimap'), map); else $('#minimap').hidden = true;

  $('#zoom-in').onclick = () => map.zoomBy(1.6);
  $('#zoom-out').onclick = () => map.zoomBy(1 / 1.6);
  $('#zoom-reset').onclick = () => map.reset();
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && current && !e.defaultPrevented) select(null);
    if (e.key === '/' && document.activeElement?.tagName !== 'INPUT') { e.preventDefault(); $('#search').focus(); }
  });

  // Deep links: #district=dhaka, #division=sylhet, #upazila=…, #landmark=…
  const m = /^#(district|division|upazila|landmark)=([a-z0-9-]+)$/.exec(location.hash);
  if (m && (m[1] === 'district' ? districtsById.has(m[2]) : m[1] === 'division' ? data.admin.divisions.some((d) => d.id === m[2]) : false)) {
    select({ type: m[1], id: m[2] });
  }

  // Detail layers load after the first paint; the map works without them.
  loadLayers('./data/').then((layers) => {
    data.layers = { ...layers, rivers: data.geo.rivers };
    map.addLayers(layers);
    ui.setupLayers($('#layers'), map);
    if (m?.[1] === 'upazila' && upazilasById.has(m[2])) select({ type: 'upazila', id: m[2] });
    else if (m?.[1] === 'landmark' && landmarkOf(m[2])) select({ type: 'landmark', id: m[2] });
    else if (current) select(current, { fly: false }); // re-render so the panel gains map links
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
