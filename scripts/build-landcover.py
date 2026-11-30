"""Builds tree-cover and built-up overlays, per-area land-cover shares and GHSL urban centres (dev-only).

Run:  .cache/venv/Scripts/python scripts/build-landcover.py   (see scripts/requirements-dev.txt)
Reads ESA WorldCover 2021 Cloud-Optimised GeoTIFFs and the GHSL Urban Centre Database over HTTPS,
fetching only the bytes needed (GDAL /vsicurl/). Writes:
  data/geo/treecover.png, data/geo/builtup.png, data/geo/landcover.json   (overlay images + bounds)
  data/geo/urban-centres.geojson                                          (GHSL urban centres)
  tree_cover_pct / built_up_pct metrics in data/stats/{divisions,districts,upazilas}.json
"""
import json
import math
import re
from pathlib import Path

import numpy as np
import pyogrio.raw
import rasterio
from PIL import Image
from rasterio.env import Env
from rasterio.features import rasterize
from rasterio.transform import from_origin
from rasterio.warp import transform_geom

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
WC = "/vsicurl/https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/ESA_WorldCover_10m_2021_v200_{tile}_Map.tif"
GHSL = ("/vsizip//vsicurl/https://jeodpp.jrc.ec.europa.eu/ftp/jrc-opendata/GHSL/GHS_UCDB_GLOBE_R2024A/"
        "GHS_UCDB_GLOBE_R2024A/V1-1/GHS_UCDB_GLOBE_R2024A_V1_1.zip/GHS_UCDB_GLOBE_R2024A.gpkg")
GHSL_LAYER = "GHS_UCDB_THEME_GENERAL_CHARACTERISTICS_GLOBE_R2024A"

OV = 8                      # read the 1/8 overview: 80 m pixels (WorldCover is 10 m)
PX = 3 / (36000 // OV)      # degrees per pixel
BBOX = (88.0, 20.5, 92.7, 26.7)  # lon/lat window to process
DISPLAY = 6                 # overlay pixel = 6 × 80 m ≈ 480 m
TREE = (10, 95)             # tree cover, mangroves
BUILT, WATER = 50, 80


def load(rel):
    return json.loads((DATA / rel).read_text(encoding="utf-8"))


def save(rel, obj, indent=None):
    (DATA / rel).write_text(json.dumps(obj, ensure_ascii=False, indent=indent) + ("\n" if indent else ""), encoding="utf-8")


def mosaic():
    """WorldCover classes on a regular lon/lat grid covering BBOX."""
    w = round((BBOX[2] - BBOX[0]) / PX)
    h = round((BBOX[3] - BBOX[1]) / PX)
    out = np.zeros((h, w), dtype=np.uint8)
    for lat in (18, 21, 24):
        for lon in (87, 90):
            tile = f"N{lat:02d}E{lon:03d}"
            try:
                with rasterio.open(WC.format(tile=tile)) as src:
                    a = src.read(1, out_shape=(src.height // OV, src.width // OV))
            except rasterio.errors.RasterioIOError:
                print(f"  {tile}: no tile (open sea)")
                continue
            # paste the tile into the window: tile origin (lon, lat + 3) at top-left
            col0 = round((lon - BBOX[0]) / PX)
            row0 = round((BBOX[3] - (lat + 3)) / PX)
            r0, c0 = max(row0, 0), max(col0, 0)
            r1, c1 = min(row0 + a.shape[0], h), min(col0 + a.shape[1], w)
            if r1 > r0 and c1 > c0:
                out[r0:r1, c0:c1] = a[r0 - row0:r1 - row0, c0 - col0:c1 - col0]
            print(f"  {tile}: read {a.shape[1]}×{a.shape[0]}")
    return out


def ramp(f):
    """Tree-cover fraction 0..1 → RGB: brown (little or none) → olive → deep green (dense)."""
    stops = [(0.0, (150, 110, 70)), (0.15, (190, 160, 95)), (0.35, (160, 175, 85)), (0.6, (80, 150, 70)), (1.0, (20, 95, 45))]
    rgb = np.zeros(f.shape + (3,), dtype=np.float32)
    for (x0, c0), (x1, c1) in zip(stops, stops[1:]):
        m = (f >= x0) & (f <= x1)
        t = ((f - x0) / (x1 - x0))[m][:, None]
        rgb[m] = np.array(c0) + t * (np.array(c1) - np.array(c0))
    return rgb.astype(np.uint8)


def block_mean(a, k):
    h, w = (a.shape[0] // k) * k, (a.shape[1] // k) * k
    return a[:h, :w].reshape(h // k, k, w // k, k).mean(axis=(1, 3))


def overlays(classes, country):
    land = country.astype(np.float32)
    tree = np.isin(classes, TREE).astype(np.float32) * land
    built = (classes == BUILT).astype(np.float32) * land
    water = (classes == WATER).astype(np.float32) * land
    inside = block_mean(land, DISPLAY)
    with np.errstate(invalid="ignore", divide="ignore"):
        tf = np.nan_to_num(block_mean(tree, DISPLAY) / inside)
        bf = np.nan_to_num(block_mean(built, DISPLAY) / inside)
        wf = np.nan_to_num(block_mean(water, DISPLAY) / inside)
    visible = (inside > 0.5) & (wf < 0.6)
    t_rgba = np.dstack([ramp(tf), np.where(visible, 215, 0).astype(np.uint8)])
    Image.fromarray(t_rgba, "RGBA").save(DATA / "geo" / "treecover.png", optimize=True)
    b_alpha = np.where((inside > 0.5) & (bf > 0.05), np.clip(60 + bf * 195, 0, 255), 0).astype(np.uint8)
    b_rgba = np.dstack([np.full(bf.shape, 235, np.uint8), np.full(bf.shape, 80, np.uint8), np.full(bf.shape, 95, np.uint8), b_alpha])
    Image.fromarray(b_rgba, "RGBA").save(DATA / "geo" / "builtup.png", optimize=True)
    h, w = tf.shape
    bounds = [BBOX[0], BBOX[3] - h * DISPLAY * PX, BBOX[0] + w * DISPLAY * PX, BBOX[3]]  # west, south, east, north
    save("geo/landcover.json", {
        "source": "esa-worldcover-2021",
        "bounds": [round(b, 6) for b in bounds],
        "pixel_m": round(DISPLAY * PX * 111320),
        "treecover": {"image": "treecover.png", "legend": [[0, "#966e46", "No trees"], [0.35, "#a0af55", "Some trees"], [1, "#145f2d", "Dense forest / mangrove"]]},
        "builtup": {"image": "builtup.png", "legend": [[0.05, "#eb505f", "Built-up"]]},
    }, indent=1)
    print(f"overlays: {w}×{h} px at ~{round(DISPLAY * PX * 111320)} m")


def shares(classes, transform):
    """Exact tree / built-up share of each upazila from the 80 m grid; districts and divisions are sums."""
    upz = load("geo/upazilas.geojson")["features"]
    ids = [f["properties"]["id"] for f in upz]
    labels = rasterize(((f["geometry"], i + 1) for i, f in enumerate(upz)), out_shape=classes.shape, transform=transform, dtype=np.int32)
    n = len(ids) + 1
    total = np.bincount(labels.ravel(), minlength=n)
    tree = np.bincount(labels.ravel(), weights=np.isin(classes, TREE).ravel(), minlength=n)
    built = np.bincount(labels.ravel(), weights=(classes == BUILT).ravel(), minlength=n)
    reg = {u["id"]: u for u in load("upazilas.json")["upazilas"]}
    admin = load("admin.json")
    div_of = {d["id"]: d["division"] for d in admin["districts"]}
    sums = {"upazilas": {}, "districts": {}, "divisions": {}}
    for i, uid in enumerate(ids, start=1):
        dist = reg[uid]["district"]
        for kind, key in (("upazilas", uid), ("districts", dist), ("divisions", div_of[dist])):
            s = sums[kind].setdefault(key, [0, 0, 0])
            s[0] += total[i]; s[1] += tree[i]; s[2] += built[i]
    for kind, by in sums.items():
        stats = load(f"stats/{kind}.json")
        for key, (tot, tr, bu) in by.items():
            rec = stats.setdefault(key, {})
            for mk, val, label in (("tree_cover_pct", tr, "Tree cover"), ("built_up_pct", bu, "Built-up area")):
                rec[mk] = {"label": label, "value": round(100 * val / tot, 1) if tot else None, "unit": "%", "year": 2021,
                           "source": "esa-worldcover-2021", "status": "verified", "derived": True,
                           "note": "Share of the mapped area classed as " + ("tree cover or mangrove" if mk == "tree_cover_pct" else "built-up") + " in ESA WorldCover 2021 (80 m overview)."}
        save(f"stats/{kind}.json", stats, indent=1)
    print("shares: added tree_cover_pct and built_up_pct to divisions, districts, upazilas")


def slug(s):
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")


def urban_centres():
    meta, _, geoms, fields = pyogrio.raw.read(GHSL, layer=GHSL_LAYER, return_fids=False)
    names = [f.lstrip("﻿") for f in meta["fields"]]
    clean = lambda v: v.lstrip("﻿") if isinstance(v, str) else v  # GHSL text values carry a BOM
    col = {n: [clean(v) for v in fields[i]] for i, n in enumerate(names)}
    crs = meta["crs"]
    feats, seen = [], {}
    for i in range(len(geoms)):
        if col["GC_CNT_GAD_2025"][i] != "Bangladesh":
            continue
        g = transform_geom(crs, "EPSG:4326", _wkb_to_geojson(geoms[i]), precision=4)
        name = col["GC_UCN_MAI_2025"][i] or "Unnamed"
        base = slug(name) or "urban-centre"
        seen[base] = seen.get(base, 0) + 1
        feats.append({"type": "Feature", "properties": {
            "id": base if seen[base] == 1 else f"{base}-{seen[base]}", "name": name,
            "other_names": col["GC_UCN_LIS_2025"][i] or "",
            "area_km2": round(float(col["GC_UCA_KM2_2025"][i]), 1),
            "population_2025": int(round(float(col["GC_POP_TOT_2025"][i]))),
        }, "geometry": g})
    feats.sort(key=lambda f: -f["properties"]["population_2025"])
    (DATA / "geo" / "urban-centres.geojson").write_text(json.dumps({"type": "FeatureCollection", "source": "ghsl-ucdb-r2024a", "features": feats}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"urban centres: {len(feats)} (largest: {', '.join(f['properties']['name'] for f in feats[:5])})")


def _wkb_to_geojson(wkb):
    from shapely import wkb as swkb  # noqa: imported lazily; only needed here
    return swkb.loads(bytes(wkb)).__geo_interface__


if __name__ == "__main__":
    import sys
    with Env(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", GDAL_HTTP_MAX_RETRY="5", GDAL_HTTP_RETRY_DELAY="2"):
        if sys.argv[1:] == ["urban"]:  # rebuild only the urban centres
            urban_centres()
            sys.exit()
        transform = from_origin(BBOX[0], BBOX[3], PX, PX)
        print("WorldCover:")
        classes = mosaic()
        country = rasterize([load("geo/country.geojson")["features"][0]["geometry"]], out_shape=classes.shape, transform=transform, dtype=np.uint8)
        overlays(classes, country)
        shares(classes, transform)
        urban_centres()
