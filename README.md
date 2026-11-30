# Bangladesh Civilisation

An interactive, strategy-game-styled atlas of Bangladesh: explore 8 divisions and 64 districts on a map,
switch data lenses (population, density, literacy, area …), read sourced facts, and play challenges to
discover every district.

**Live site:** https://rahmanziaur.github.io/bd/

- **Map** (`index.html`): pan/zoom SVG map, rivers, lenses, search in English or Bangla, district panels.
- **Atlas** (`atlas.html`): division cards and a sortable table of all 64 districts.
- **About** (`about.html`): how to play, data sources and licences.

Pure static HTML/CSS/JavaScript — no backend, no AI APIs, no tracking, no external requests at runtime.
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
