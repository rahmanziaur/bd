# DeshDarpan - দেশদর্পণ

An interactive, game-like atlas of Bangladesh: 8 divisions, 64 districts, 507 upazilas, 5,160 unions, cities and
urban areas, roads, railways, rivers, water bodies, tree cover, landmarks and sourced facts, explored as a
strategy-style 2D map, an Earth view (satellite, 3D terrain, globe) and a Night-sky view (stars, constellations,
planets, Moon by Hijri month, Qibla). Static site for GitHub Pages. No backend,
no build step, no AI APIs, no paid services.

**Third-party requests — the one exception.** Everything is served from this repository. The only runtime
requests to other hosts are the Earth view's satellite tiles (EOX, Sentinel-2 cloudless 2016) and elevation tiles
(AWS Terrain Tiles), and they are made only after the visitor picks Satellite, 3D terrain or Globe. Their
endpoints live in `data/geo/basemaps.json` and their sources in the registry. Never add a third-party request to
the 2D map, the Atlas or About, or to the Earth view's default Map mode.

## Architecture

```
index.html            Map game: stat bar, SVG map, lenses, panels, measure/share tools, game HUD
earth.html            Earth view: MapLibre GL (vendored) with Map / Satellite / 3D terrain / Globe modes
sky.html              Night sky from any place in Bangladesh: canvas planetarium, Hijri month, Qibla, Sky quest
atlas.html            Dashboard: sortable tables and division summaries
about.html            About, credits, licences (links to DATA_SOURCES.md content)
css/style.css         Site styles; CSS custom properties for theme; mobile-first
css/game.css          Game HUD/challenge styles (uses the same custom properties)
css/earth.css         Earth view controls, HTML labels and markers
css/sky.css           Night-sky controls and sheets
js/data.js            loadAll(): fetches core JSON, merges source registries; loadLayers(): map detail layers
js/map.js             createMap(): SVG renderer (own projection, pan/zoom, no libraries)
js/ui.js              Stat bar, lenses, legend, layers control, info panels (division → union, city, landmark),
                      cities list, search, measure tool, share links (parseHash), toasts — shared by both maps
js/geo-util.js        Pure lon/lat helpers (point-in-polygon, line-crosses-polygon, haversine, bearing) shared with scripts
js/app.js             Entry point for index.html: wires data + map + ui + game
js/earth.js           Entry point for earth.html: MapLibre style built from the same data files; reuses ui.js panels
js/atlas.js           Entry point for atlas.html
js/astro.js           Pure astronomy (no DOM): sidereal time, precession, Sun/Moon (Meeus), planets (JPL elements),
                      refraction, parallax, new/full moon, Hijri month by crescent visibility, Kaaba position
js/sky.js             Entry point for sky.html: stereographic canvas renderer, controls, challenges
js/game-core.js       Pure game logic (no DOM): state, scoring, challenges, achievements
js/game-ui.js         initGame(): DOM for the game HUD and challenges; uses game-core
data/admin.json       Canonical register: divisions + districts (ids, names, Bangla names, parent)
data/upazilas.json    Generated upazila register (id, name, district, pcode); loadAll merges it into admin.upazilas
data/geo/*.geojson    country, divisions, districts, upazilas, rivers, waterways, waterbodies, roads, railways,
                      landmarks, cities, urban-centres, pourashavas (WGS84, simplified)
data/geo/unions/      one GeoJSON per district (<district>.geojson) + index.json for search; loaded on demand
data/geo/*.png        treecover.png, builtup.png overlays; bounds and legend in landcover.json
data/geo/basemaps.json  the opt-in third-party tile services used by the Earth view
data/sky/             stars.json (Bright Star Catalogue to mag 6.5 + names), constellations.json, names.json
vendor/maplibre-gl/   MapLibre GL JS 5.24.1 (BSD-3-Clause), checked against the npm tarball; do not edit
data/stats/*.json     Statistics with per-value source references
data/knowledge/*.json Sourced facts per division / district
data/sources/*.json   Source registries (merged at load time; ids must be unique across files)
scripts/validate.mjs  Data + site validation (run in CI)
scripts/build-*.mjs, build-landcover.py   Dev-only data builds (see "Rebuilding data" below)
scripts/research/     apply.mjs (proposals → data or review queue), report.mjs (→ research/FLAGGED.md)
research/             Data-maintenance workflow: proposals, review queue, changelog (see research/README.md)
.claude/agents/       bd-researcher: research subagent that only writes proposal files
tests/*.test.mjs      node:test unit tests
```

Data flow: `data.js` → `{admin, geo:{divisions,districts,rivers}, stats, knowledge, sources}` → `app.js`
passes it to `createMap`, `ui`, and `initGame`. After the first paint `loadLayers()` fetches
`{upazilas, roads, railways, waterways, waterbodies, landmarks, cities, urbanCentres, pourashavas, landcover}`;
app.js hands them to `map.addLayers()` / `map.addOverlay()` and stores them as `data.layers` for the panels.
Unions load per district (`loadUnions`) when a district or upazila is selected; the union search index loads on
first search focus. `earth.js` loads the same files. Every layer is optional.
Share links: `#<type>=<id>&at=<lon>,<lat>,<zoom>` where zoom 1 = whole country in both maps; the Earth view adds
`&view=satellite|terrain|globe&pitch=&bearing=`.

## Module contracts (keep stable)

- `js/data.js`: `export async function loadAll(base = 'data/')` → `{ admin, geo, stats, knowledge, sources }`;
  `loadLayers(base)` → the layer object above (each null if missing); `loadUnions(districtId)`, `loadUnionIndex()`.
  `sources` is the merged object of every file in `data/sources/` (listed in `data/sources/index.json`).
- `js/map.js`: `export function createMap(svg, geo, admin)` returns
  `{ on(event, fn), setFill(fnOrNull), highlight(id, className), clearHighlights(className), focus(id), reset(), getCentroid(id) }`.
  plus `addLayers(layers)`, `addUnions(fc)`, `addOverlay(name, href, bounds)`, `showUnitsOf('upazila'|'union', parentIdOrNull)`
  (`showUpazilasOf` is a shortcut), `highlightUnit/clearUnitHighlights/focusUnit(kind, …)`, `highlightMarker/
  clearMarkerHighlights/focusMarker('landmark'|'city', …)`, `highlightArea/clearAreaHighlights/focusArea` (urban areas,
  pourashavas), `setLayer(name, on)` (toggles `hide-<name>` / `show-<name>` on the svg), `setMeasuring(on)`,
  `drawMeasure(points)`, `getCenter()`, `setCenter({lon,lat,zoom})`.
  Events: `'<kind>click'` for district, upazila, union, landmark, city; `'districthover'`, `'upazilahover'`,
  `'unionhover'`; `'mapclick' { lonlat }` while measuring; `'viewchange'`. Payload `{ id }` (null for hover).
  Sub-units are interactive only inside the parent passed to `showUnitsOf`. The Earth view implements the small
  adapter subset ui.js needs (`setLayer`, `on`, `setMeasuring`, `drawMeasure`).
- `js/game-ui.js`: `export function initGame({ map, data, root, hud })` — `root` is `#game-panel`,
  `hud` is `#game-hud`. It may listen to map events but must not replace them.
- `js/game-core.js`: pure functions only, importable in Node for tests. State is a plain object;
  persistence (`localStorage`, wrapped in try/catch) lives in game-ui.js.

## Data standards

- Ids: lowercase ASCII slugs from `data/admin.json`. Never key data by display name.
- Exactly 8 divisions and 64 districts; every district has exactly one valid `division`; every upazila one valid
  `district`, and every district at least one upazila. Upazila ids are slugs of the name, suffixed `-<district>` only
  where a name repeats. `data/upazilas.json` is generated — rebuild, don't hand-edit.
- GeoJSON: RFC 7946, WGS84 lon/lat, coordinates rounded to 4 decimals (~11 m), polygons valid,
  each feature `properties: { id, name, division? , district?, pcode? }`. Districts, divisions and country are the
  dissolve of upazilas, so boundaries nest. Layer files (rivers, roads, …) carry a top-level `source`; roads have
  `class` ∈ national|regional|zila; landmarks are Points with `kind` ∈ heritage|religious|museum|nature|landmark,
  `district`, `wikidata`, `source`, and must lie inside their district and name a landmark in the knowledge file.
- Every statistic is an object, never a bare number:
  `{ "value": 1234, "unit": "persons", "year": 2022, "source": "<source id>", "status": "verified" }`.
  Metric objects also carry a human `label` (e.g. "Population"); `derived: true` marks values computed
  from other sourced values (e.g. density), with `source` naming the inputs' source.
- Stats files: `data/stats/national.json` `{ <metricKey>: metric }`; `data/stats/divisions.json` and
  `data/stats/districts.json`, `data/stats/upazilas.json` `{ <id>: { <metricKey>: metric } }`. Shared keys: `population`,
  `area_km2`, `density_per_km2`, `literacy_rate` (percent). Extra keys allowed; the UI is generic.
- Knowledge files: `data/knowledge/divisions.json` / `districts.json`
  `{ <id>: { summary: {text, source, status}, facts: [fact], landmarks: [{name, text, source, status}] } }`.
- Every fact: `{ "category": "history|culture|economy|education|infrastructure|geography|nature",
  "text": "...", "source": "<source id>", "status": "verified" }`.
- `status` ∈ `verified` (checked against the cited source) · `unverified` (plausible, not yet checked)
  · `needs-review` (conflicting or uncertain — human must decide). The UI labels non-verified items.
- Every `source` id must exist in a registry under `data/sources/` with `title, publisher, url,
  licence, reference_date, accessed`.
- No value without a source. Missing data is `null` or absent — never guessed.

## Coding conventions

- Vanilla ES modules, no frameworks, no bundler. The only runtime library is the vendored MapLibre GL JS
  (Earth view only); upgrade it by replacing the files and checking them against the npm tarball's integrity.
  Dev tools via `npx`; raster and GeoPackage processing via the Python venv in `scripts/requirements-dev.txt`.
- All asset paths relative (`./data/...`, never `/data/...`) so the site works under `/<repo>/` on Pages.
- File names lowercase; paths are case-sensitive on Pages.
- UI copy in British English; Bangla names shown alongside English where available.
- Accessibility: semantic HTML, `lang`, labelled controls, keyboard access to districts (focusable
  paths / search), visible focus, colour is never the only signal, `prefers-reduced-motion` respected,
  WCAG AA contrast.
- Wrap every `localStorage` access in try/catch; the site must work without it.
- Keep functions small; comment only the non-obvious why.

## Development

```
python -m http.server 8000      # or: npx http-server -c-1  → http://localhost:8000
npm run validate                # data + links + assets
npm test                        # unit tests (node:test)
```

ES modules need an HTTP server; opening files via `file://` will not work.

### Rebuilding data (dev-only, network on first run, downloads cached in `.cache/`)

Run in this order — later steps read earlier outputs:

```
node scripts/build-geo.mjs                         # upazilas → districts/divisions/country, OSM layers, upazila register
python -m venv .cache/venv && .cache/venv/Scripts/pip install -r scripts/requirements-dev.txt   # once
.cache/venv/Scripts/python scripts/build-landcover.py   # tree/built-up overlays + % metrics, GHSL urban centres
node scripts/build-unions.mjs                      # unions per district + search index
node scripts/build-places.mjs                      # cities/towns, pourashavas, cleans urban centres
node scripts/build-landmarks.mjs                   # landmark points from Wikidata
node scripts/build-sky.mjs                         # stars, constellation lines, Bengali sky names (independent of the rest)
```

`build-geo` merges into `stats/upazilas.json` (keeps the land-cover metrics); `build-landcover.py` rewrites only
its own metric keys in the stats files.

## Testing requirements

Before every commit that touches data or code: `npm run validate && npm test` must pass.
`validate` checks: 8 divisions, 64 districts, district→division links, the upazila register, union files and
index, 8 divisional + 64 district headquarters, GeoJSON validity and id coverage for every layer, landmark and
land-cover placement, night-sky catalogue/lines/names, duplicates/missing records, every source reference resolves, internal links and
referenced assets exist (including earth.html and the vendored map engine). CI runs the same on every push and PR; Pages deploys only if it passes.

## Research workflow

See `research/README.md`. Never overwrite a `verified` value without a source that supports the new
value; conflicts go to `research/review-queue.json` with status `needs-review` for a human.
