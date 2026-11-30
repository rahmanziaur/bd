// Data loader: fetches every JSON file the site uses and merges the source registries.
// admin.json is required; everything else is optional so the UI can degrade gracefully.

async function getJSON(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res.json();
}

export async function loadAll(base = 'data/') {
  const missing = [];
  const optional = (path, fallback) =>
    getJSON(base + path).catch((err) => {
      console.warn('[data] optional file not loaded:', err.message);
      missing.push(path);
      return fallback;
    });

  const [admin, upazilas, divisions, districts, rivers, national, statDiv, statDist, statUpz, knowDiv, knowDist, index] =
    await Promise.all([
      getJSON(base + 'admin.json'),
      optional('upazilas.json', { upazilas: [] }),
      optional('geo/divisions.geojson', null),
      optional('geo/districts.geojson', null),
      optional('geo/rivers.geojson', null),
      optional('stats/national.json', {}),
      optional('stats/divisions.json', {}),
      optional('stats/districts.json', {}),
      optional('stats/upazilas.json', {}),
      optional('knowledge/divisions.json', {}),
      optional('knowledge/districts.json', {}),
      optional('sources/index.json', ['admin.json']),
    ]);

  const registries = await Promise.all(index.map((f) => optional('sources/' + f, {})));
  const sources = {};
  for (const reg of registries) {
    for (const [id, src] of Object.entries(reg)) {
      if (id in sources) console.warn('[data] duplicate source id:', id);
      sources[id] = src;
    }
  }

  admin.upazilas = upazilas.upazilas ?? [];
  return {
    admin,
    geo: { divisions, districts, rivers },
    stats: { national, divisions: statDiv, districts: statDist, upazilas: statUpz },
    knowledge: { divisions: knowDiv, districts: knowDist },
    sources,
    missing,
  };
}

/** Map detail layers, fetched after the first render. Every file is optional (null when missing). */
export async function loadLayers(base = 'data/') {
  const names = ['upazilas', 'roads', 'railways', 'waterways', 'waterbodies', 'landmarks'];
  const files = await Promise.all(names.map((n) => getJSON(`${base}geo/${n}.geojson`).catch((err) => {
    console.warn('[data] layer not loaded:', err.message);
    return null;
  })));
  return Object.fromEntries(names.map((n, i) => [n, files[i]]));
}
