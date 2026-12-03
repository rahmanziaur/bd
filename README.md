# DeshDarpan - দেশদর্পণ

An interactive, strategy-game-styled atlas of Bangladesh: explore 8 divisions and 64 districts on a map,
switch data lenses (population, density, literacy, area …), read sourced facts, and play challenges to
discover every district.

**Live site:** https://rahmanziaur.github.io/bd/

- **Map** (`index.html`): pan/zoom SVG map of divisions, districts, upazilas and unions; cities, roads, railways,
  rivers, tree cover; lenses, search in English or Bangla, distance/direction tool, share links.
- **Earth** (`earth.html`): satellite, 3D terrain and globe views (MapLibre GL, served from this repo; imagery is
  loaded from EOX/AWS only when you pick those views).
- **Sky** (`sky.html`): the night sky from any place in Bangladesh — stars and constellations with Bengali names,
  planets, the Moon by Hijri month (Amavasya/Purnima), true-size Sun and Moon, naked-eye and telescope views, Qibla
  compass, angle/direction between objects, and a Sky quest for children.
- **Atlas** (`atlas.html`): division cards and a sortable table of all 64 districts.
- **About** (`about.html`): how to play, data sources and licences.

Pure static HTML/CSS/JavaScript — no backend, no AI APIs, no tracking. No external requests at runtime except the opt-in satellite/terrain tiles of the Earth view.
Every figure and fact links to its source; anything not yet checked is labelled.

## Run locally

```
python -m http.server 8000     # then open http://localhost:8000
npm run validate               # data + link checks
npm test                       # unit tests
```

## Project docs

- [CLAUDE.md](CLAUDE.md) — architecture, conventions, data standards, testing requirements
- [DATA_SOURCES.md](DATA_SOURCES.md) — sources, licences, reference dates, limitations
- [research/README.md](research/README.md) — data-maintenance workflow (proposals → review queue → validated data)

## Licence

Code: MIT. Data: see [DATA_SOURCES.md](DATA_SOURCES.md) — boundaries CC BY 3.0 IGO (geoBoundaries/BBS/OCHA),
rivers ODbL (© OpenStreetMap contributors), World Bank indicators CC BY 4.0, BBS statistics with attribution.
