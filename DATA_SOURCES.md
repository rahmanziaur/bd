# Data sources

Every dataset in `data/` is listed here with its source, licence, reference date and known limitations.
The machine-readable registries are in `data/sources/*.json`; every `source` id used in the data must
exist there (`npm run validate` enforces this). Accessed dates are 2026-11-30 unless stated.

Status of the data at the last validation: **2681 verified · 3 unverified · 9 needs review**
(run `npm run validate` for the current count; open items are listed in `research/review-queue.json`).

## Summary

| Dataset | File(s) | Source | Licence | Reference date |
|---|---|---|---|---|
| Admin register (8 divisions, 64 districts, Bangla names) | `data/admin.json` | Bangladesh National Portal; 2018 Cabinet spelling decision | Public government facts | 2018-04-02 |
| Upazila boundaries and register (507 upazilas, P-codes) | `data/geo/upazilas.geojson`, `data/upazilas.json` | [OCHA COD-AB Bangladesh v03](https://data.humdata.org/dataset/cod-ab-bgd), upstream BBS | CC BY-IGO | valid from 2023-05-21 |
| District and division boundaries, country outline | `data/geo/districts.geojson`, `divisions.geojson`, `country.geojson` | Dissolved from the upazila layer (same source), so all boundaries nest | CC BY-IGO | as above |
| Upazila mapped area | `data/stats/upazilas.json` | OCHA COD-AB v03 (`area_sqkm`) | CC BY-IGO | 2023 |
| Rivers (24 major rivers) | `data/geo/rivers.geojson` | OpenStreetMap via Overpass API | ODbL 1.0 — © OpenStreetMap contributors | 2026-11-30 |
| Other named rivers | `data/geo/waterways.geojson` | OpenStreetMap via Overpass API | ODbL 1.0 | 2026-11-30 |
| Lakes, reservoirs, haors, wetlands (≥ 1 km²) | `data/geo/waterbodies.geojson` | OpenStreetMap via Overpass API | ODbL 1.0 | 2026-11-30 |
| Roads (national N, regional R, zila Z) | `data/geo/roads.geojson` | OpenStreetMap via Overpass API | ODbL 1.0 | 2026-11-30 |
| Railways | `data/geo/railways.geojson` | OpenStreetMap via Overpass API | ODbL 1.0 | 2026-11-30 |
| Unions and wards (5,160) | `data/geo/unions/*.geojson` | [geoBoundaries gbOpen BGD ADM4](https://www.geoboundaries.org/api/current/gbOpen/BGD/ADM4/) (BBS/OCHA 2015) | CC BY 3.0 IGO | 2015 |
| Cities and towns (8 divisional, 64 district, 443 upazila HQs) | `data/geo/cities.geojson` | OCHA COD-AB v03 administrative capitals | CC BY-IGO | 2023 |
| Pourashava outlines (32, partial) | `data/geo/pourashavas.geojson` | OpenStreetMap via Overpass API | ODbL 1.0 | 2026-11-30 |
| Urban agglomerations (239) with modelled 2025 population | `data/geo/urban-centres.geojson` | [GHSL Urban Centre Database R2024A](https://human-settlement.emergency.copernicus.eu/ghs_ucdb_2024.php) (JRC) | CC BY 4.0 | 2025 |
| Tree cover and built-up overlays; tree / built-up % per division, district, upazila | `data/geo/treecover.png`, `builtup.png`, `data/stats/*.json` | [ESA WorldCover 2021 v200](https://esa-worldcover.org/en) | CC BY 4.0 | 2021 |
| Satellite imagery (Earth view only, loaded on request) | not stored | [Sentinel-2 cloudless 2016](https://s2maps.eu) by EOX | CC BY 4.0 | 2016 |
| Elevation (3D terrain only, loaded on request) | not stored | [AWS Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) (SRTM, GMTED2010, ETOPO1) | open data, attribution | — |
| Stars (8,404 to mag 6.5) | `data/sky/stars.json` | [Yale Bright Star Catalogue, 5th ed.](https://vizier.cfa.harvard.edu/viz-bin/VizieR?-source=V/50) via VizieR | Public domain | 1991 (J2000) |
| Constellation lines and names, IAU star names | `data/sky/constellations.json`, `stars.json` | [d3-celestial](https://github.com/ofrohn/d3-celestial) (Olaf Frohn) | BSD-3-Clause | 2015 |
| Bengali names of stars, constellations, planets, Hijri months | `data/sky/*.json` | Wikidata labels / Bengali Wikipedia titles | CC0 / CC BY-SA 4.0 | 2026-12-03 |
| Landmark locations (78 of 145 landmarks) | `data/geo/landmarks.geojson` | [Wikidata](https://www.wikidata.org/) coordinates (P625) | CC0 1.0 | 2026-11-30 |
| District/division population, households, urban share, literacy | `data/stats/districts.json`, `divisions.json` | BBS Population and Housing Census 2022, National Report Vol. I (final, Nov 2023), Tables 01, P02, P14 | BBS official statistics, free use with attribution | Census night 2022-06-14/15 |
| District areas | `data/stats/districts.json` | BBS Statistical Yearbook Bangladesh 2022, Table 2.02 | as above | 2011 (area basis) |
| National indicators (GDP, life expectancy, internet, electricity …) | `data/stats/national.json` | [World Bank WDI API](https://data.worldbank.org/country/BD) | CC BY 4.0 | WDI update 2026-11-11; values for 2024–2025 |
| Facts, summaries, landmarks | `data/knowledge/*.json` | Banglapedia (69 pages), English Wikipedia (60 articles) — 129 registry entries | Banglapedia © Asiatic Society of Bangladesh; Wikipedia CC BY-SA 4.0. All text is paraphrased, not copied. | Live pages, accessed 2026-11-30 |

## Limitations

### Boundaries
- OCHA COD-AB v03 (BBS boundaries valid from 2023-05-21), replacing the earlier geoBoundaries (2015) district layer.
  Coastlines, chars (river islands) and islands (Bhola, Hatiya, Sundarbans) are simplified (mapshaper Visvalingam,
  150 m interval, 4-decimal coordinates ≈ 11 m) and will not match current shorelines.
- Upazila names are English only (the dataset has no Bangla names), spelled as OCHA publishes them.
- **Not authoritative for legal or administrative use.**

### Upazila statistics
- **No upazila population yet.** OCHA's "2022" upazila table ([COD-PS](https://data.humdata.org/dataset/cod-ps-bgd))
  was evaluated and rejected: its totals do not reproduce the BBS census 2022 district figures already in
  `districts.json` (e.g. Bagerhat 1.34 M vs 1.61 M, Dhaka 18.1 M vs 14.7 M), so it is not census data. Upazila
  census figures should come from the BBS PHC 2022 Zila Reports via the research workflow.
- "Area (mapped)" is computed from the boundary polygons by OCHA, not an official BBS land area; density is derived.

### Roads, railways and water
- From volunteer-mapped OpenStreetMap: completeness, road numbers and names vary. Not for navigation.
- Road class follows the RHD number in OSM (N/R/Z); unnumbered roads are classed by OSM highway tag.
- Railways exclude sidings and yards; Dhaka Metro is not included.
- Only named water bodies of at least 1 km² are kept; haor and beel extents are seasonal.
- Rivers named only in Bangla in OSM are not in `waterways.geojson`.
- What an upazila panel lists as "on the map" is worked out in the browser from the simplified lines, so a road
  that only grazes a border may be listed or missed.

### Unions, cities and urban areas
- Unions are the 2015 BBS edition; they were assigned to 2023 upazilas by location, so union and upazila edges
  do not always coincide, and new upazilas (e.g. Eidgaon, Lalmai) show their 2015 unions. No union population is
  given (no reliable open source).
- City corporations are the 12 "City Corporation" units of the 2023 boundary set; district towns are the
  official headquarters points. Pourashava outlines exist in OpenStreetMap for only 32 of about 330 pourashavas
  (mostly Rangpur division), so most towns are shown as points only.
- GHSL urban centres follow a statistical definition (≥ 1,500 people/km² in contiguous 1 km cells). In dense
  Bangladesh they can be very large — "Dhaka" covers ~6,600 km² from Gazipur to Narayanganj and parts of Cumilla —
  and their 2025 population is a model estimate, labelled as such; it is not the city-corporation population.

### Tree cover and built-up
- ESA WorldCover 2021 at ≈80 m (percentages) and ≈450 m (overlay images); 77% overall accuracy. Village homestead
  groves count as tree cover where dense; tea gardens and orchards may be classed either way. Mangroves (the
  Sundarbans) count as tree cover and are excluded from the water-body layer.

### Earth view imagery
- Satellite tiles are a 2016 cloud-free mosaic and do not show newer construction or river changes. Terrain
  heights are exaggerated ×1.8. Both are fetched from third-party servers only when the visitor chooses those views.

### Night sky
- Positions are computed in the browser: Sun and Moon from Meeus, *Astronomical Algorithms* (Moon ≈ 0.05°), planets
  from JPL's approximate Keplerian elements (≈ 0.1°), with precession, refraction and lunar parallax. Tested against
  Meeus's worked examples and published new/full-moon times (within 15 minutes).
- Hijri months are **predicted**: day 1 follows the first evening when the crescent is at least 5° high and 10° from
  the Sun at sunset at the chosen place. This matched Bangladesh's announced starts of Ramadan, Shawwal and Dhu
  al-Hijjah 1446 within a day, but the official date is set by the National Moon Sighting Committee.
- Bengali names exist on Wikidata for only 16 of 173 named stars (84 of 89 constellations); others are shown in
  English only rather than invented. The catalogue stops at magnitude 6.5, so the telescope view shows no fainter stars.
- Qibla is the great-circle bearing to the Kaaba (21.4225° N, 39.8262° E) from the chosen point.

### Landmarks
- Only landmarks already in `data/knowledge/districts.json` are placed. A Wikidata coordinate is used only when it
  falls inside the landmark's own district (or offshore within 3 km of it) and its label names the same place;
  67 landmarks had no such match and are not on the map.
- Symbol kinds (heritage, place of worship, museum, natural site) are assigned from keywords, not from a source.

### Rivers
- Braided rivers (Jamuna, Padma, Meghna) migrate seasonally; lines are indicative.
- Gorai, Shitalakshya, Pasur and Tetulia were not found by name in OSM and are absent.
- "Brahmaputra" covers both the main channel and the Old Brahmaputra; the Ganges is labelled Padma inside Bangladesh.
- Bangla river names (`name_bn`) were added by the project, not taken from a cited source — **needs review**.
- The river file is a derivative database under ODbL; attribution is shown on the map.

### Statistics
- District/division populations are **enumerated** counts (not adjusted for the 2.75 % under-count). BBS publishes
  adjusted figures only for the nation and divisions; `national.json` holds both.
- The 2022 census widened the urban definition, so urban shares are not comparable with 2011.
- District areas date from 2011 and include rivers and forest; they differ from areas computed from the polygons.
- **Meherpur area is `needs-review`**: the yearbook gives 751.6 km² but BBS's published density implies ≈ 742 km².
- BBS PDFs were retrieved via Internet Archive copies because the BBS portal's certificate failed; official URLs are
  in the registry, archive URLs in `notes`.
- The census literacy table (P14) extracts with shifted rows; it was re-aligned and cross-checked against Table 3.2.20.
- World Bank values are revised with every release and recent years are often estimates.
- Wikipedia's district population table was **not** used (it cites the preliminary report and contains errors).

### Knowledge
- 7 items are `needs-review` (competing name-origin stories for Barishal, Pirojpur, Chandpur and Lalmonirhat; UNESCO
  year for Bagerhat; Chattogram Division founding year; Horinmari mango tree size) and 3 are `unverified`.
- UNESCO's site returned 403, so World Heritage dates are cited from Wikipedia.
- Official district portals (`<district>.gov.bd`) were not used yet; Moulvibazar has no Banglapedia page.
- Magura, Lakshmipur, Gopalganj, Sunamganj and Jhalokati have deliberately thin entries.
- Wikipedia articles change after the access date; facts were paraphrased from tool-extracted text, so human
  spot-checks against the cited pages are recommended.

## Updating

Follow `research/README.md`. Never overwrite a `verified` value without a source that supports the new value.
