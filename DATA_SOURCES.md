# Data sources

Every dataset in `data/` is listed here with its source, licence, reference date and known limitations.
The machine-readable registries are in `data/sources/*.json`; every `source` id used in the data must
exist there (`npm run validate` enforces this). Accessed dates are 2026-11-30 unless stated.

Status of the data at the last validation: **1016 verified · 3 unverified · 9 needs review**
(run `npm run validate` for the current count; open items are listed in `research/review-queue.json`).

## Summary

| Dataset | File(s) | Source | Licence | Reference date |
|---|---|---|---|---|
| Admin register (8 divisions, 64 districts, Bangla names) | `data/admin.json` | Bangladesh National Portal; 2018 Cabinet spelling decision | Public government facts | 2018-04-02 |
| District boundaries | `data/geo/districts.geojson` | [geoBoundaries gbOpen BGD ADM2](https://www.geoboundaries.org/api/current/gbOpen/BGD/ADM2/) (BGD-ADM2-16705992), upstream BBS & OCHA ROAP via [HDX](https://data.humdata.org/dataset/administrative-boundaries-of-bangladesh-as-of-2015) | CC BY 3.0 IGO | 2015 boundaries; geoBoundaries year 2020 |
| Division boundaries, country outline | `data/geo/divisions.geojson`, `country.geojson` | Dissolved from the district layer (same source) | CC BY 3.0 IGO | as above |
| Rivers (24 major rivers) | `data/geo/rivers.geojson` | OpenStreetMap via Overpass API | ODbL 1.0 — © OpenStreetMap contributors | 2026-11-30 |
| District/division population, households, urban share, literacy | `data/stats/districts.json`, `divisions.json` | BBS Population and Housing Census 2022, National Report Vol. I (final, Nov 2023), Tables 01, P02, P14 | BBS official statistics, free use with attribution | Census night 2022-06-14/15 |
| District areas | `data/stats/districts.json` | BBS Statistical Yearbook Bangladesh 2022, Table 2.02 | as above | 2011 (area basis) |
| National indicators (GDP, life expectancy, internet, electricity …) | `data/stats/national.json` | [World Bank WDI API](https://data.worldbank.org/country/BD) | CC BY 4.0 | WDI update 2026-11-11; values for 2024–2025 |
| Facts, summaries, landmarks | `data/knowledge/*.json` | Banglapedia (69 pages), English Wikipedia (60 articles) — 129 registry entries | Banglapedia © Asiatic Society of Bangladesh; Wikipedia CC BY-SA 4.0. All text is paraphrased, not copied. | Live pages, accessed 2026-11-30 |

## Limitations

### Boundaries
- 2015 BBS edition. Coastlines, chars (river islands) and islands (Bhola, Hatiya, Sundarbans) are simplified
  (mapshaper Visvalingam, 200 m interval, 4-decimal coordinates ≈ 11 m) and will not match current shorelines.
- The 2015 India–Bangladesh enclave exchange may not be fully reflected.
- **Not authoritative for legal or administrative use.**
- geoBoundaries ships no P-codes for Bangladesh, so features carry slug ids only.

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
