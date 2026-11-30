# Bangladesh Civilisation

An interactive, game-like atlas of Bangladesh: 8 divisions, 64 districts, their upazilas, roads, railways,
rivers, water bodies, landmarks and sourced facts,
explored as a strategy-style map. Static site for GitHub Pages. No backend, no build step, no AI APIs,
no paid services, no runtime third-party requests.

## Architecture

```
index.html            Map game: stat bar, SVG map, lenses, district panel, game HUD
atlas.html            Dashboard: sortable tables and division summaries
about.html            About, credits, licences (links to DATA_SOURCES.md content)
css/style.css         Site styles; CSS custom properties for theme; mobile-first
css/game.css          Game HUD/challenge styles (uses the same custom properties)
js/data.js            loadAll(): fetches core JSON, merges source registries; loadLayers(): map detail layers
js/map.js             createMap(): SVG renderer (own projection, pan/zoom, no libraries)
js/ui.js              Stat bar, lenses, legend, layers control, info panels, search, toasts
js/geo-util.js        Pure lon/lat helpers (point-in-polygon, line-crosses-polygon) shared with scripts
js/app.js             Entry point for index.html: wires data + map + ui + game
js/atlas.js           Entry point for atlas.html
js/game-core.js       Pure game logic (no DOM): state, scoring, challenges, achievements
js/game-ui.js         initGame(): DOM for the game HUD and challenges; uses game-core
data/admin.json       Canonical register: divisions + districts (ids, names, Bangla names, parent)
data/upazilas.json    Generated upazila register (id, name, district, pcode); loadAll merges it into admin.upazilas
data/geo/*.geojson    country, divisions, districts, upazilas, rivers, waterways, waterbodies, roads,
                      railways, landmarks (WGS84, simplified)
data/stats/*.json     Statistics with per-value source references
data/knowledge/*.json Sourced facts per division / district
data/sources/*.json   Source registries (merged at load time; ids must be unique across files)
scripts/validate.mjs  Data + site validation (run in CI)
scripts/build-geo.mjs Rebuilds data/geo, upazilas.json, stats/upazilas.json from upstream (dev-only; mapshaper via npx)
scripts/build-landmarks.mjs  Places knowledge-file landmarks via Wikidata coordinates (dev-only)
scripts/research/     apply.mjs (proposals → data or review queue), report.mjs (→ research/FLAGGED.md)
research/             Data-maintenance workflow: proposals, review queue, changelog (see research/README.md)
.claude/agents/       bd-researcher: research subagent that only writes proposal files
tests/*.test.mjs      node:test unit tests
```

Data flow: `data.js` → `{admin, geo:{divisions,districts,rivers}, stats, knowledge, sources}` → `app.js`
passes it to `createMap`, `ui`, and `initGame`. After the first paint `loadLayers()` fetches
`{upazilas, roads, railways, waterways, waterbodies, landmarks}`; app.js hands them to `map.addLayers()`
and stores them as `data.layers` for the panels. Every layer is optional.

## Module contracts (keep stable)

- `js/data.js`: `export async function loadAll(base = 'data/')` → `{ admin, geo, stats, knowledge, sources }`;
  `export async function loadLayers(base = 'data/')` → `{ upazilas, roads, railways, waterways, waterbodies, landmarks }` (each null if missing).
  `sources` is the merged object of every file in `data/sources/` (listed in `data/sources/index.json`).
- `js/map.js`: `export function createMap(svg, geo, admin)` returns
  `{ on(event, fn), setFill(fnOrNull), highlight(id, className), clearHighlights(className), focus(id), reset(), getCentroid(id) }`.
  plus `addLayers(layers)`, `showUpazilasOf(districtIdOrNull)`, `highlightUpazila/clearUpazilaHighlights/focusUpazila`,
  `highlightLandmark/clearLandmarkHighlights/focusLandmark`, `setLayer(name, on)` (adds `hide-<name>` to the svg).
  Events: `'districtclick'`, `'districthover'`, `'upazilaclick'`, `'upazilahover'`, `'landmarkclick'` with payload
  `{ id }` (or null for hover). District paths carry `data-id` and `data-division`; upazila paths `data-id` and
  `data-district`; classes are additive. Upazilas are interactive only inside the district passed to `showUpazilasOf`.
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

- Vanilla ES modules, no frameworks, no bundler, no runtime dependencies. Dev tools via `npx` only.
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

## Testing requirements

Before every commit that touches data or code: `npm run validate && npm test` must pass.
`validate` checks: 8 divisions, 64 districts, district→division links, GeoJSON validity and
id coverage, duplicates/missing records, every source reference resolves, internal links and
referenced assets exist. CI runs the same on every push and PR; Pages deploys only if it passes.

## Research workflow

See `research/README.md`. Never overwrite a `verified` value without a source that supports the new
value; conflicts go to `research/review-queue.json` with status `needs-review` for a human.
