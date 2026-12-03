<h1 align="center">DeshDarpan · দেশদর্পণ</h1>
<p align="center"><em>“Mirror of the country”: an interactive, game-like atlas of Bangladesh, from the 8 divisions down to 5,160 unions, from forests and rivers to the stars overhead.</em></p>

<p align="center">
  <a href="https://rahmanziaur.github.io/bd/"><strong>🌐 Open the live site</strong></a> ·
  <a href="https://rahmanziaur.github.io/bd/earth.html">🛰️ Earth view</a> ·
  <a href="https://rahmanziaur.github.io/bd/sky.html">🌙 Night sky</a> ·
  <a href="https://rahmanziaur.github.io/bd/atlas.html">📊 Atlas</a>
</p>

<p align="center"><img src="docs/screenshots/map-overview.jpg" alt="DeshDarpan map of Bangladesh: divisions in colour, roads, railways, rivers and city markers, with national population figures across the top" width="900"></p>

> **No server, no database, no backend.** DeshDarpan is a static site on GitHub Pages: plain HTML, CSS and JavaScript
> reading open data files. Every number and fact links to its source, and anything not yet checked is labelled.

---

## ✨ At a glance

| | Feature | What you get |
|---|---|---|
| 🗺️ | **Every level of government** | 8 divisions → 64 districts → 507 upazilas → 5,160 unions and wards, nested exactly, with English and Bangla names and search |
| 📊 | **Sourced statistics** | Population, households, urban share, literacy and density (Census 2022) for every division and district, shown as colour lenses |
| 🏙️ | **Cities and urban areas** | The capital, 7 other divisional cities, 12 city corporations and 64 district towns, each with its wider urban agglomeration (modelled 2025 population) and pourashava outlines where open data exists |
| 🌳 | **Forest and built-up land** | A tree-cover layer from deep green (forest, Sundarbans mangroves) to brown (few trees), plus built-up areas, with the % for every division, district and upazila |
| 🛣️ | **Infrastructure and water** | National, regional and zila roads, railways, 294 rivers, lakes, haors and beels |
| 🕌 | **Landmarks** | 78 heritage sites, places of worship, museums and natural sites placed from Wikidata, each with a sourced description |
| 🛰️ | **Earth view** | Satellite imagery, tilted 3D terrain and a globe, with the same boundaries, panels and tools |
| 🌙 | **Night sky** | Stars, constellations (English and Bengali), planets, a true-size Sun and Moon over any place in Bangladesh, organised by Hijri month |
| 🧭 | **Qibla and directions** | A compass with the Kaaba direction, plus straight-line distance and bearing between any points on the map or stars in the sky |
| 🎮 | **Learn by playing** | District challenges on the map and a Sky quest for children: find stars, name directions, measure in fists |
| 🔗 | **Share anything** | Every place, view and night has a link you can send |
| 📱 | **Works everywhere** | Phones, tablets and desktops; keyboard and screen-reader friendly |

---

## 📸 Tour

### The map: from division to union

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/map-upazila.jpg" alt="Madhupur upazila selected: panel with area, tree cover, built-up share, its seven unions, and the highways, rivers and landmarks inside it"></td>
    <td width="50%"><img src="docs/screenshots/map-union.jpg" alt="Alokdia union highlighted inside Madhupur upazila, with its area, roads and boundary source"></td>
  </tr>
  <tr>
    <td><b>Upazila panel:</b> area, tree cover and built-up share, its unions, and everything that runs through it (highways N4/N401, rivers with Bangla names, landmarks).</td>
    <td><b>Union level:</b> pick a union from the list or click it on the map to see its area and the roads crossing it.</td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/map-city.jpg" alt="Chattogram divisional city panel with city-corporation statistics and urban-area extent"></td>
    <td><img src="docs/screenshots/map-cities-list.jpg" alt="Cities and urban areas list: capital and divisional cities, city corporations with built-up shares, largest urban agglomerations and district towns"></td>
  </tr>
  <tr>
    <td><b>A city:</b> Chattogram's city corporation (37.5% built-up) inside its 519 km² urban agglomeration of about 5.2 million people (modelled).</td>
    <td><b>Cities list (◆):</b> divisional cities, all 12 city corporations, the largest urban agglomerations and the 64 district towns.</td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/map-treecover.jpg" alt="Tree cover overlay: Chittagong Hill Tracts, Sundarbans and Madhupur forest in deep green, farmland in olive and brown, cities in red"></td>
    <td><img src="docs/screenshots/map-measure.jpg" alt="Distance and direction tool showing 182 km heading east between two points"></td>
  </tr>
  <tr>
    <td><b>Tree cover:</b> green for forest and mangrove, brown for few trees, red for built-up land (ESA WorldCover 2021).</td>
    <td><b>Distance and direction (⟷):</b> click points for straight-line distance and the compass bearing of each leg.</td>
  </tr>
</table>

### Earth view: satellite, 3D terrain and globe

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/earth-terrain.jpg" alt="3D terrain view of the Chittagong Hill Tracts with Rangamati district selected and its statistics panel"></td>
    <td width="50%"><img src="docs/screenshots/earth-globe.jpg" alt="Globe view showing Bangladesh in South Asia between the Himalaya and the Bay of Bengal"></td>
  </tr>
  <tr>
    <td><b>3D terrain:</b> the Chittagong Hill Tracts in relief, with Rangamati selected (88.8% tree cover).</td>
    <td><b>Globe:</b> Bangladesh in context, between the Himalaya and the Bay of Bengal.</td>
  </tr>
</table>

### Night sky over Bangladesh

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/sky-hijri.jpg" alt="Hijri month grid for Ramadan 1446 with moon phases per day and Amavasya and Purnima buttons, over the night sky with Orion and Taurus"></td>
    <td width="50%"><img src="docs/screenshots/sky-telescope.jpg" alt="Telescope view of the waxing gibbous Moon, 70% lit, with direction, height, size and distance"></td>
  </tr>
  <tr>
    <td><b>Hijri month:</b> every day with its Moon phase and date, plus one-tap Amavasya (অমাবস্যা) and Purnima (পূর্ণিমা).</td>
    <td><b>Telescope view (🔭):</b> the Moon at its true size and phase: 70% lit, 31.2′ across, 382,792 km away.</td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/sky-qibla.jpg" alt="Facing west with the Kaaba marker on the horizon labelled Qibla 278 degrees and কিবলা"></td>
    <td><img src="docs/screenshots/sky-quest.jpg" alt="Sky quest asking a child to find a star, over Orion, Sirius and Canis Major with English and Bengali names"></td>
  </tr>
  <tr>
    <td><b>Qibla:</b> tap the compass to face the Kaaba; the marker sits on the horizon at the exact bearing.</td>
    <td><b>Sky quest (★):</b> find a star, choose which way to face, or count fists between stars, and build a score.</td>
  </tr>
</table>

### On a phone, and the Atlas

<table>
  <tr>
    <td width="22%"><img src="docs/screenshots/mobile-map.jpg" alt="Phone view of Khulna divisional city panel"></td>
    <td width="22%"><img src="docs/screenshots/mobile-sky.jpg" alt="Phone view of the night sky over Chattogram with Orion, Taurus and Jupiter"></td>
    <td width="56%"><img src="docs/screenshots/atlas.jpg" alt="Atlas page with division cards and a sortable table of all 64 districts"></td>
  </tr>
  <tr>
    <td>Map on a phone</td>
    <td>Sky on a phone</td>
    <td><b>Atlas:</b> division cards and a sortable, filterable table of all 64 districts with sources.</td>
  </tr>
</table>

---

## 🧭 How to use

### 🗺️ Map (`index.html`)
1. **Explore:** drag to pan, scroll or pinch to zoom, **⌂** to reset. Press <kbd>/</kbd> to search in English or Bangla (unions included).
2. **Drill down:** click a **division → district → upazila → union**. Each panel shows sourced statistics, facts and what lies inside.
3. **Recolour:** the lenses along the bottom shade districts by population, density, literacy, tree cover, built-up area and more.
4. **Layers (☰):** switch landmarks, roads by class, railways, rivers, water bodies, cities, urban areas, pourashavas, **tree cover** and **built-up** on or off.
5. **Cities (◆):** jump to any divisional city, city corporation or district town.
6. **Measure (⟷):** click points for distance and bearing; **Undo**, **Clear**, **Done** or <kbd>Esc</kbd>.
7. **Share (⤴):** copies a link to exactly this place and view.
8. **Challenges:** discover all 64 districts and unite the 8 divisions.

### 🛰️ Earth (`earth.html`)
- Choose **Map**, **Satellite**, **3D terrain** or **Globe**. Right-drag (or two-finger drag) to tilt and rotate.
- Search, panels, Cities, Measure and Share work as on the map; **2D** returns to the flat map at the same place.
- Map mode uses only this site's data. Satellite and terrain tiles load from EOX and AWS **only** when you pick those views.

### 🌙 Sky (`sky.html`)
1. **Where (⌖):** pick any of 507 towns, type latitude and longitude, or use **My location** (stays on your device).
2. **When (☾):** choose a Hijri month and day, a date, or **Amavasya / Purnima**. Use the slider for **6 pm–6 am**, or **▶** to play the night.
3. **Look around:** drag, scroll or pinch to zoom, arrow keys. **👁 / 🔭** switches naked-eye and telescope views; **⛶** goes full screen.
4. **Learn:** tap any star or planet for its name (English and Bengali), direction and height. **☰** lists what's up now and sets how dark your sky is (city, town or village).
5. **Qibla:** tap the compass (bottom right) to face the Kaaba.
6. **Angles (∠):** tap two objects to see how far apart they are, in degrees and in fists at arm's length.
7. **Sky quest (★):** challenges for children, with a score kept on this device.

### 🔗 Share-link format
`#<type>=<id>&at=<lon>,<lat>,<zoom>`, e.g. `index.html#union=madhupur-alokdia`, `earth.html#district=rangamati&view=terrain&pitch=60`,
`sky.html#at=90.41,23.81&d=2025-03-14&t=180&m=eye` (`t` = minutes after 18:00).

---

## 🔎 Data you can trust

- **Sources everywhere:** each value carries its source (BBS Census 2022, OCHA, ESA, JRC, OpenStreetMap, Wikidata, Banglapedia, the Yale Bright Star Catalogue…) and a status: *verified*, *unverified* or *needs review*.
- **Nothing guessed:** missing data stays blank. For example, upazila population is left out because the only open table didn't match the census.
- **Checked automatically:** `npm run validate` checks 29 groups (8 divisions, 64 districts, every boundary, link and source) and 79 unit tests cover the logic, including astronomy tested against published values. GitHub Actions runs both before every deploy.
- **Limitations are documented** in [DATA_SOURCES.md](DATA_SOURCES.md). Boundaries are illustrative, not legal; Hijri dates are predicted and may differ by a day from the official announcement.

---

## 🛠️ For developers

```bash
python -m http.server 8000     # then open http://localhost:8000  (ES modules need HTTP, not file://)
npm run validate               # data, geometry, sources, links and assets
npm test                       # unit tests (node:test)
```

- **No build step, no runtime dependencies** except the vendored [MapLibre GL JS](https://maplibre.org/) for the Earth view.
- **Rebuilding data** is dev-only and documented step by step in [CLAUDE.md](CLAUDE.md#rebuilding-data-dev-only-network-on-first-run-downloads-cached-in-cache).
- **Project docs:** [CLAUDE.md](CLAUDE.md) (architecture, conventions, data standards), [DATA_SOURCES.md](DATA_SOURCES.md) (sources, licences, limitations), [research/README.md](research/README.md) (data-maintenance workflow: proposals → review queue → validated data).

```
index.html · earth.html · sky.html · atlas.html · about.html
js/      map.js (SVG map) · earth.js (MapLibre) · sky.js + astro.js (planetarium) · ui.js (shared panels/tools) · data.js
data/    admin + upazila registers · geo/ (boundaries, layers, unions/) · stats/ · knowledge/ · sky/ · sources/
scripts/ validate.mjs · build-*.mjs · build-landcover.py · research/
```

---

## 🙏 Development credits

**Idea and solution:** [Ziaur Rahman](https://rahmanziaur.github.io/)

**Built with:** Claude Opus 5.5 (Anthropic) in [Claude Code](https://claude.com/claude-code), acting as the architect, GIS and
knowledge researchers, front-end and game developers, and QA. Ziaur Rahman set the direction and reviewed each stage.
The repository went from an empty repo (30 November 2026, 09:52) to the map, atlas, research workflow, upazilas,
unions, cities, tree cover and Earth view by 15:09 the same day; the night-sky view followed on 3 December 2026.

**Inspiration:** Andrej Karpathy's interactive Civilisation-style map of the United States. DeshDarpan is an original
Bangladesh project built from open Bangladeshi and global data.

**Data and software, with thanks:**
- Bangladesh Bureau of Statistics (Census 2022, Statistical Yearbook) · UN OCHA ROAP and HDX (boundaries) · geoBoundaries (unions)
- OpenStreetMap contributors (roads, railways, rivers, water, pourashavas) · Wikidata and Wikipedia contributors · Banglapedia (Asiatic Society of Bangladesh)
- ESA WorldCover 2021 (land cover) · European Commission JRC Global Human Settlement Layer (urban centres) · World Bank WDI
- EOX Sentinel-2 cloudless 2016 (satellite imagery, contains modified Copernicus Sentinel data) · AWS Terrain Tiles (Mapzen)
- Yale Bright Star Catalogue (Hoffleit & Warren) via CDS VizieR · d3-celestial (Olaf Frohn) · Jean Meeus, *Astronomical Algorithms* · NASA JPL approximate planetary elements
- MapLibre GL JS · mapshaper · osmtogeojson · GDAL/rasterio

## 📄 Licence

Code: MIT. Data keeps its own licences, listed in full in [DATA_SOURCES.md](DATA_SOURCES.md): boundaries CC BY-IGO / CC BY 3.0 IGO
(BBS, OCHA), OpenStreetMap ODbL, ESA WorldCover, GHSL, EOX 2016 imagery and World Bank CC BY 4.0, Wikidata CC0,
Wikipedia CC BY-SA, the Bright Star Catalogue public domain, d3-celestial BSD-3, BBS statistics with attribution.
