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

  const [admin, divisions, districts, rivers, national, statDiv, statDist, knowDiv, knowDist, index] =
    await Promise.all([
      getJSON(base + 'admin.json'),
      optional('geo/divisions.geojson', null),
      optional('geo/districts.geojson', null),
      optional('geo/rivers.geojson', null),
      optional('stats/national.json', {}),
      optional('stats/divisions.json', {}),
      optional('stats/districts.json', {}),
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

  return {
    admin,
    geo: { divisions, districts, rivers },
    stats: { national, divisions: statDiv, districts: statDist },
    knowledge: { divisions: knowDiv, districts: knowDist },
    sources,
    missing,
  };
}
