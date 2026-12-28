#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
build_kuwait_geojson.py
-----------------------
بيسحب بيانات الكويت من مصادر مفتوحة وينظفها ويدمجها في ملفات GeoJSON جاهزة:

  المباني            <- Overture Maps (آخر إصدار تلقائيًا) عبر DuckDB
  الشوارع            <- OpenStreetMap عبر Overpass (مقسّمة على مربعات لتفادي الـ timeout)
  العناوين           <- OpenStreetMap addr:* (أرقام المنازل المسجلة فقط)
  المحافظات/المناطق  <- OpenStreetMap عبر Overpass
  (اختياري) القطع    <- ملف GeoJSON رسمي من PACI لو عندك (--parcels)

المخرجات (في مجلد kuwait_geo/ افتراضيًا):
  buildings.geojson   مباني + المنطقة والمحافظة + إحداثيات المركز
  roads.geojson       الشوارع
  addresses.geojson   عناصر العناوين التي سجلها مساهمو OSM
  areas.geojson       المحافظات والمناطق
  kuwait_all.geojson  كل الطبقات مدموجة (عمود layer) - ملف كبير
  kuwait.pmtiles      لو tippecanoe مثبتة (للعرض السلس بـ MapLibre)

التثبيت:
  pip install duckdb geopandas shapely pyogrio requests osm2geojson pandas

التشغيل:
  python build_kuwait_geojson.py
  python build_kuwait_geojson.py --skip buildings          # بدون المباني
  python build_kuwait_geojson.py --release 2025-01-22.0    # إصدار Overture محدد
  python build_kuwait_geojson.py --parcels paci_parcels.geojson

ملحوظة: حدود القطع (Blocks/Parcels) الرسمية بيانات PACI وغير متاحة كبيانات مفتوحة كاملة،
وOSM فيه تغطية جزئية فقط. استخدم --parcels لو حصلت على الملف الرسمي.
"""

import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time

import requests

# حدود تقريبية تشمل الكويت (غرب، جنوب، شرق، شمال)
BBOX = (46.50, 28.50, 48.60, 30.20)

OVERPASS_ENDPOINTS = [
    "https://overpass-api.de/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
    "https://overpass.private.coffee/api/interpreter",
]


# ----------------------------------------------------------------------------
# أدوات مساعدة
# ----------------------------------------------------------------------------
def log(msg):
    print(f"[{time.strftime('%H:%M:%S')}] {msg}", flush=True)


def overpass(query, cache_path=None, retries=4):
    """ينفذ استعلام Overpass مع إعادة المحاولة وتخزين النتيجة مؤقتًا."""
    if cache_path and os.path.exists(cache_path):
        with open(cache_path, encoding="utf-8") as f:
            return json.load(f)
    last_err = None
    for attempt in range(retries):
        for url in OVERPASS_ENDPOINTS:
            try:
                r = requests.post(
                    url,
                    data={"data": query},
                    headers={"User-Agent": "Kuwait-Address-Map-data-builder/1.0"},
                    timeout=(20, 900),
                )
                if r.status_code == 200:
                    data = r.json()
                    if not isinstance(data, dict) or not isinstance(data.get("elements"), list):
                        last_err = f"{url} -> response has no elements array"
                        continue
                    if cache_path:
                        os.makedirs(os.path.dirname(os.path.abspath(cache_path)), exist_ok=True)
                        with open(cache_path, "w", encoding="utf-8") as f:
                            json.dump(data, f)
                    return data
                last_err = f"{url} -> HTTP {r.status_code}"
                if r.status_code == 429 and r.headers.get("Retry-After", "").isdigit():
                    wait = min(int(r.headers["Retry-After"]), 300)
                    log(f"  حدّ طلبات Overpass؛ انتظار {wait} ثانية حسب تعليمات الخادم")
                    time.sleep(wait)
            except Exception as e:  # noqa: BLE001
                last_err = f"{url} -> {e}"
        wait = 15 * (attempt + 1)
        log(f"  فشل ({last_err}). إعادة المحاولة بعد {wait} ثانية...")
        time.sleep(wait)
    raise RuntimeError(f"Overpass failed: {last_err}")


def osm_to_gdf(data, keep_tags=()):
    """يحوّل رد Overpass إلى GeoDataFrame بعد دمج العلاقات إلى مضلعات."""
    import geopandas as gpd
    import osm2geojson
    from shapely.geometry import shape

    fc = osm2geojson.json2geojson(data)
    rows, geoms = [], []
    for ft in fc.get("features", []):
        geom = ft.get("geometry")
        if not geom:
            continue
        props = ft.get("properties", {}) or {}
        tags = props.get("tags", {}) or {}
        row = {
            "osm_type": props.get("type"),
            "osm_id": props.get("id"),
            "name": tags.get("name"),
            "name_ar": tags.get("name:ar"),
            "name_en": tags.get("name:en"),
        }
        for t in keep_tags:
            row[t] = tags.get(t)
        rows.append(row)
        geoms.append(shape(geom))
    return gpd.GeoDataFrame(rows, geometry=geoms, crs="EPSG:4326")


def write_geojson(gdf, path):
    if gdf is None or gdf.empty:
        log(f"  (لا توجد بيانات) تخطي {path}")
        return
    directory = os.path.dirname(os.path.abspath(path))
    os.makedirs(directory, exist_ok=True)
    fd, temporary_path = tempfile.mkstemp(prefix=".geojson-", suffix=".tmp", dir=directory)
    os.close(fd)
    try:
        gdf.to_file(temporary_path, driver="GeoJSON")
        with open(temporary_path, "r", encoding="utf-8") as check:
            json.load(check)
        os.replace(temporary_path, path)
    finally:
        if os.path.exists(temporary_path):
            os.unlink(temporary_path)
    size = os.path.getsize(path) / 1e6
    log(f"  تم الحفظ: {path}  ({len(gdf):,} عنصر، {size:,.1f} MB)")


# ----------------------------------------------------------------------------
# 1) حدود الكويت
# ----------------------------------------------------------------------------
def get_kuwait_boundary(cache_dir):
    import geopandas as gpd

    log("تحميل حدود الكويت...")
    q = '[out:json][timeout:120];rel["ISO3166-1"="KW"]["admin_level"="2"];out geom;'
    data = overpass(q, os.path.join(cache_dir, "kw_boundary.json"))
    gdf = osm_to_gdf(data)
    gdf = gdf[gdf.geometry.geom_type.isin(["Polygon", "MultiPolygon"])]
    if gdf.empty:
        raise RuntimeError("تعذر الحصول على حدود الكويت من OSM")
    boundary = gdf.geometry.union_all()
    return gpd.GeoDataFrame(geometry=[boundary], crs="EPSG:4326")


# ----------------------------------------------------------------------------
# 2) المحافظات والمناطق
# ----------------------------------------------------------------------------
def get_areas(cache_dir):
    log("تحميل المحافظات والمناطق من OSM...")
    q = """
    [out:json][timeout:300];
    area["ISO3166-1"="KW"]->.k;
    (
      rel["boundary"="administrative"]["admin_level"~"^(4|5|6|7|8|9|10)$"](area.k);
      rel["place"~"^(suburb|neighbourhood|quarter|block)$"](area.k);
      way["place"~"^(suburb|neighbourhood|quarter|block)$"](area.k);
    );
    out geom;
    """
    data = overpass(q, os.path.join(cache_dir, "areas.json"))
    gdf = osm_to_gdf(data, keep_tags=("admin_level", "place", "boundary"))
    gdf = gdf[gdf.geometry.geom_type.isin(["Polygon", "MultiPolygon"])].copy()
    gdf = gdf[gdf["name"].notna() | gdf["name_ar"].notna() | gdf["name_en"].notna()]

    def kind(row):
        lvl = str(row.get("admin_level") or "")
        if lvl in ("4", "5"):
            return "governorate"
        if row.get("place") == "block":
            return "block"
        return "area"

    gdf["kind"] = gdf.apply(kind, axis=1)
    gdf["layer"] = "areas"
    # مفتاح عرض موحّد للاسم
    gdf["label"] = gdf["name_ar"].fillna(gdf["name"]).fillna(gdf["name_en"])
    gdf = gdf.drop_duplicates(subset=["osm_type", "osm_id"]).reset_index(drop=True)
    log(f"  محافظات: {(gdf.kind == 'governorate').sum()} | "
        f"مناطق: {(gdf.kind == 'area').sum()} | قطع: {(gdf.kind == 'block').sum()}")
    return gdf


# ----------------------------------------------------------------------------
# 3) الشوارع (مقسمة على مربعات)
# ----------------------------------------------------------------------------
def get_roads(cache_dir, boundary, nx=4, ny=4):
    import geopandas as gpd
    import pandas as pd

    log("تحميل الشوارع من OSM (على مربعات)...")
    w, s, e, n = BBOX
    xs = [w + (e - w) * i / nx for i in range(nx + 1)]
    ys = [s + (n - s) * j / ny for j in range(ny + 1)]
    parts = []
    excl = "proximity|construction|razed|abandoned|platform|bus_stop|elevator|corridor|proposed"
    total = nx * ny
    k = 0
    for i in range(nx):
        for j in range(ny):
            k += 1
            bb = f"{ys[j]},{xs[i]},{ys[j+1]},{xs[i+1]}"
            q = (f'[out:json][timeout:300][bbox:{bb}];'
                 f'way["highway"]["highway"!~"^({excl})$"];out geom;')
            data = overpass(q, os.path.join(cache_dir, f"roads_{i}_{j}.json"))
            if not data.get("elements"):
                log(f"  مربع {k}/{total}: فارغ")
                continue
            g = osm_to_gdf(data, keep_tags=("highway", "ref", "oneway", "lanes",
                                            "maxspeed", "surface"))
            parts.append(g)
            log(f"  مربع {k}/{total}: {len(g):,} شارع")
            time.sleep(2)  # رفق بالخادم
    if not parts:
        return gpd.GeoDataFrame()
    roads = pd.concat(parts, ignore_index=True)
    roads = roads[roads.geometry.geom_type.isin(["LineString", "MultiLineString"])]
    roads = roads.drop_duplicates(subset=["osm_id"]).reset_index(drop=True)
    roads = gpd.GeoDataFrame(roads, geometry="geometry", crs="EPSG:4326")
    # قص على حدود الكويت (استبعاد العراق/السعودية)
    mask = roads.geometry.representative_point().within(boundary.geometry.iloc[0])
    roads = roads[mask].copy()
    roads["layer"] = "roads"
    log(f"  إجمالي الشوارع داخل الكويت: {len(roads):,}")
    return roads


# ----------------------------------------------------------------------------
# 3b) عناوين OSM المسجلة (ليست سجلاً رسمياً)
# ----------------------------------------------------------------------------
def get_addresses(cache_dir, boundary, nx=4, ny=4):
    import geopandas as gpd
    import pandas as pd

    log("تحميل العناوين المسجلة في OSM (على مربعات)...")
    w, s, e, n = BBOX
    xs = [w + (e - w) * i / nx for i in range(nx + 1)]
    ys = [s + (n - s) * j / ny for j in range(ny + 1)]
    parts = []
    total = nx * ny
    for i in range(nx):
        for j in range(ny):
            k = i * ny + j + 1
            bb = f"{ys[j]},{xs[i]},{ys[j+1]},{xs[i+1]}"
            q = (f'[out:json][timeout:300][bbox:{bb}];'
                 f'(node["addr:housenumber"];way["addr:housenumber"];'
                 f'relation["addr:housenumber"];);out geom;')
            data = overpass(q, os.path.join(cache_dir, f"addresses_{i}_{j}.json"))
            if not data.get("elements"):
                log(f"  مربع العناوين {k}/{total}: فارغ")
                continue
            g = osm_to_gdf(data, keep_tags=(
                "addr:housenumber", "addr:street", "addr:place", "addr:block",
                "addr:postcode", "addr:city", "addr:unit", "addr:flats",
                "addr:floor", "addr:door", "addr:district", "addr:suburb",
            ))
            parts.append(g)
            log(f"  مربع العناوين {k}/{total}: {len(g):,} عنصر")
            time.sleep(2)

    if not parts:
        return gpd.GeoDataFrame()
    addresses = pd.concat(parts, ignore_index=True)
    addresses = addresses[addresses.geometry.notna() & ~addresses.geometry.is_empty]
    addresses = addresses.drop_duplicates(subset=["osm_type", "osm_id"]).reset_index(drop=True)
    addresses = gpd.GeoDataFrame(addresses, geometry="geometry", crs="EPSG:4326")
    representative = addresses.geometry.representative_point()
    addresses = addresses[representative.within(boundary.geometry.iloc[0])].copy()
    representative = addresses.geometry.representative_point()
    addresses["lon"] = representative.x.round(6)
    addresses["lat"] = representative.y.round(6)
    addresses["house_number"] = addresses["addr:housenumber"]
    addresses["layer"] = "addresses"
    log(f"  إجمالي عناصر العناوين داخل الكويت: {len(addresses):,}")
    return addresses


# ----------------------------------------------------------------------------
# 4) المباني (Overture Maps)
# ----------------------------------------------------------------------------
def latest_overture_release():
    try:
        r = requests.get("https://stac.overturemaps.org/catalog.json", timeout=60)
        r.raise_for_status()
        return r.json()["latest"]
    except Exception as e:  # noqa: BLE001
        raise RuntimeError(
            "تعذر معرفة آخر إصدار لـ Overture تلقائيًا. "
            "مرّر الإصدار يدويًا بـ --release (شوف https://docs.overturemaps.org/release-calendar)"
        ) from e


def get_buildings(release, boundary):
    import duckdb
    import geopandas as gpd

    release = release or latest_overture_release()
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}\.\d+", release):
        raise ValueError("إصدار Overture غير صالح؛ استخدم الصيغة YYYY-MM-DD.N")
    log(f"تحميل المباني من Overture Maps (الإصدار {release})... قد ياخد وقت")
    w, s, e, n = BBOX
    con = duckdb.connect()
    con.execute("INSTALL spatial; LOAD spatial; INSTALL httpfs; LOAD httpfs;")
    con.execute("SET s3_region='us-west-2';")
    path = f"s3://overturemaps-us-west-2/release/{release}/theme=buildings/type=building/*"
    df = con.execute(f"""
        SELECT id,
               names.primary AS name,
               class, subtype, height, num_floors,
               ST_AsText(geometry) AS wkt
        FROM read_parquet('{path}', hive_partitioning=1)
        WHERE bbox.xmin <= {e} AND bbox.xmax >= {w}
          AND bbox.ymin <= {n} AND bbox.ymax >= {s}
    """).fetchdf()
    log(f"  عدد المباني داخل الـ bbox: {len(df):,}")
    gdf = gpd.GeoDataFrame(
        df.drop(columns=["wkt"]),
        geometry=gpd.GeoSeries.from_wkt(df["wkt"]),
        crs="EPSG:4326",
    )
    mask = gdf.geometry.representative_point().within(boundary.geometry.iloc[0])
    gdf = gdf[mask].copy()
    gdf = gdf[gdf.geometry.is_valid & ~gdf.geometry.is_empty]
    gdf["layer"] = "buildings"
    log(f"  بعد القص على حدود الكويت: {len(gdf):,}")
    return gdf


# ----------------------------------------------------------------------------
# 5) الدمج: ربط كل مبنى بالمنطقة والمحافظة + الإحداثيات
# ----------------------------------------------------------------------------
def enrich_buildings(buildings, areas):
    import geopandas as gpd

    log("ربط المباني بالمناطق والمحافظات + حساب الإحداثيات...")
    pts = buildings.copy()
    pts["geometry"] = buildings.geometry.representative_point()
    pts["lon"] = pts.geometry.x.round(6)
    pts["lat"] = pts.geometry.y.round(6)

    def join_kind(kind, col):
        sub = areas[areas.kind == kind][["label", "geometry"]].rename(columns={"label": col})
        if sub.empty:
            return None
        j = gpd.sjoin(pts[["geometry"]], sub, how="left", predicate="within")
        j = j[~j.index.duplicated(keep="first")]
        return j[col]

    out = buildings.copy()
    out["lon"], out["lat"] = pts["lon"], pts["lat"]
    for kind, col in (("area", "area_name"), ("governorate", "governorate"), ("block", "block")):
        s = join_kind(kind, col)
        if s is not None:
            out[col] = s
    return out


def add_parcels(path):
    import geopandas as gpd
    if not os.path.isfile(path):
        raise FileNotFoundError(f"ملف القطع غير موجود: {path}")
    log(f"قراءة ملف القطع: {path}")
    g = gpd.read_file(path)
    if g.crs is None:
        raise ValueError("ملف القطع لا يعرّف نظام الإحداثيات (CRS)؛ لا يمكن تحويله بأمان")
    g = g.to_crs(4326)
    if g.empty:
        raise ValueError("ملف القطع لا يحتوي على عناصر")
    g = g[g.geometry.notna() & ~g.geometry.is_empty & g.geometry.is_valid].copy()
    if g.empty:
        raise ValueError("ملف القطع لا يحتوي على أشكال هندسية صالحة")
    g["layer"] = "parcels"
    return g


# ----------------------------------------------------------------------------
# main
# ----------------------------------------------------------------------------
def main():
    ap = argparse.ArgumentParser(description="Build Kuwait GeoJSON layers")
    ap.add_argument("--out", default="kuwait_geo", help="مجلد المخرجات")
    ap.add_argument("--release", default=None, help="إصدار Overture (افتراضي: الأحدث)")
    ap.add_argument("--skip", nargs="*", default=[],
                    choices=["buildings", "roads", "areas", "addresses"], help="طبقات تتخطاها")
    ap.add_argument("--parcels", default=None, help="ملف قطع رسمي GeoJSON/Shapefile (اختياري)")
    ap.add_argument("--no-combine", action="store_true", help="لا تنتج kuwait_all.geojson")
    ap.add_argument("--grid-x", type=int, default=4, help="عدد أعمدة مربعات استعلام الشوارع (افتراضي 4)")
    ap.add_argument("--grid-y", type=int, default=4, help="عدد صفوف مربعات استعلام الشوارع (افتراضي 4)")
    args = ap.parse_args()
    if args.grid_x < 1 or args.grid_y < 1 or args.grid_x * args.grid_y > 100:
        ap.error("--grid-x و--grid-y يجب أن يكونا موجبين ومجموع المربعات لا يتجاوز 100")

    try:
        import geopandas as gpd  # noqa: F401
        import pandas as pd
    except ImportError:
        sys.exit("ثبّت المكتبات: pip install duckdb geopandas shapely pyogrio requests osm2geojson pandas")

    os.makedirs(args.out, exist_ok=True)
    cache = os.path.join(args.out, "_cache")
    os.makedirs(cache, exist_ok=True)

    boundary = get_kuwait_boundary(cache)
    layers = []

    areas = get_areas(cache)  # مطلوبة لربط المباني حتى لو تخطيت حفظها
    if "areas" not in args.skip:
        write_geojson(areas, os.path.join(args.out, "areas.geojson"))
        layers.append(areas)

    if "roads" not in args.skip:
        roads = get_roads(cache, boundary, nx=args.grid_x, ny=args.grid_y)
        write_geojson(roads, os.path.join(args.out, "roads.geojson"))
        layers.append(roads)

    if "addresses" not in args.skip:
        addresses = get_addresses(cache, boundary, nx=args.grid_x, ny=args.grid_y)
        write_geojson(addresses, os.path.join(args.out, "addresses.geojson"))
        layers.append(addresses)

    if "buildings" not in args.skip:
        b = get_buildings(args.release, boundary)
        b = enrich_buildings(b, areas)
        write_geojson(b, os.path.join(args.out, "buildings.geojson"))
        layers.append(b)

    if args.parcels:
        p = add_parcels(args.parcels)
        write_geojson(p, os.path.join(args.out, "parcels.geojson"))
        layers.append(p)

    if layers and not args.no_combine:
        log("دمج كل الطبقات في ملف واحد...")
        import geopandas as gpd
        allg = gpd.GeoDataFrame(pd.concat(layers, ignore_index=True), crs="EPSG:4326")
        combined = os.path.join(args.out, "kuwait_all.geojson")
        write_geojson(allg, combined)

        if shutil.which("tippecanoe"):
            log("tippecanoe موجودة، جاري إنتاج PMTiles...")
            subprocess.run(
                ["tippecanoe", "-o", os.path.join(args.out, "kuwait.pmtiles"),
                 "-zg", "--drop-densest-as-needed", "--extend-zooms-if-still-dropping",
                 "--force", combined],
                check=True,
            )
        else:
            log("لإنتاج PMTiles للعرض السلس ثبّت tippecanoe ثم شغّل:\n"
                f"  tippecanoe -o {args.out}/kuwait.pmtiles -zg "
                f"--drop-densest-as-needed --force {args.out}/kuwait_all.geojson")

    log("تم. الملفات في: " + os.path.abspath(args.out))


if __name__ == "__main__":
    main()
