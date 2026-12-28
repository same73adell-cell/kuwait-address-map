#!/usr/bin/env python3
"""Validate the Kuwait map's bundled data manifests and GeoJSON files.

Uses only Python's standard library. Run from any directory:
    python3 scripts/validate_data.py
"""
from __future__ import annotations

import json
import math
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


class ValidationError(Exception):
    pass


def load_json(relative_path: str):
    path = ROOT / relative_path
    try:
        with path.open(encoding="utf-8") as source:
            return json.load(source)
    except FileNotFoundError as exc:
        raise ValidationError(f"Missing required file: {relative_path}") from exc
    except json.JSONDecodeError as exc:
        raise ValidationError(
            f"Invalid JSON in {relative_path}:{exc.lineno}:{exc.colno}: {exc.msg}"
        ) from exc


def require(condition: bool, message: str) -> None:
    if not condition:
        raise ValidationError(message)


def validate_geojson(relative_path: str, expected_count: int | None = None) -> int:
    data = load_json(relative_path)
    require(data.get("type") == "FeatureCollection", f"{relative_path}: expected FeatureCollection")
    features = data.get("features")
    require(isinstance(features, list), f"{relative_path}: features must be an array")
    if expected_count is not None:
        require(len(features) == expected_count,
                f"{relative_path}: manifest says {expected_count} features, found {len(features)}")

    for index, feature in enumerate(features):
        require(isinstance(feature, dict), f"{relative_path}: feature {index} is not an object")
        geometry = feature.get("geometry")
        require(isinstance(geometry, dict), f"{relative_path}: feature {index} has no geometry")
        require(geometry.get("type") in {"Point", "MultiPoint", "LineString", "MultiLineString",
                                          "Polygon", "MultiPolygon", "GeometryCollection"},
                f"{relative_path}: feature {index} has unsupported geometry type")
        props = feature.get("properties")
        require(props is None or isinstance(props, dict),
                f"{relative_path}: feature {index} properties must be an object or null")
    return len(features)


def validate() -> dict[str, int]:
    coverage = load_json("data/coverage.json")
    block_table = load_json("data/block-table.json")
    address_index = load_json("data/address-index.json")
    buildings = load_json("buildings/index.json")
    area_boundaries = load_json("areas.geojson")

    for label, manifest in (("coverage", coverage), ("block table", block_table),
                            ("address index", address_index), ("building index", buildings)):
        require(isinstance(manifest.get("generated"), str), f"{label}: missing generation date")
        require(isinstance(manifest.get("areas"), dict), f"{label}: areas must be an object")
    for label, manifest in (("coverage", coverage), ("block table", block_table),
                            ("address index", address_index)):
        require(bool(manifest.get("license")), f"{label}: missing licence/attribution")
        require(bool(manifest.get("source_osm")), f"{label}: missing OSM source metadata")

    boundary_count = validate_geojson("areas.geojson")
    require(boundary_count > 0, "areas.geojson: no area boundaries found")
    # areas.geojson contains many OSM area features (including subareas and
    # multipart pieces), not one PACI feature per coverage-area record.
    require(len(coverage["areas"]) > 0, "coverage: no PACI area records found")

    building_count = 0
    listed_files: set[str] = set()
    for area_id, entry in buildings["areas"].items():
        require(isinstance(entry, dict), f"buildings index area {area_id}: expected object")
        relative_path = entry.get("file")
        require(isinstance(relative_path, str) and relative_path.startswith("buildings/"),
                f"buildings index area {area_id}: invalid relative file path")
        require(relative_path not in listed_files, f"buildings index repeats file {relative_path}")
        listed_files.add(relative_path)
        file_count = validate_geojson(relative_path, entry.get("buildings"))
        building_count += file_count
        require(isinstance(entry.get("bytes"), int) and entry["bytes"] >= 0,
                f"buildings index area {area_id}: invalid byte count")

    actual_files = {str(path.relative_to(ROOT)) for path in (ROOT / "buildings").glob("*.geojson")}
    unlisted = actual_files - listed_files
    missing = listed_files - actual_files
    require(not missing, "Building index points to missing files: " + ", ".join(sorted(missing)))
    require(not unlisted, "Unlisted building GeoJSON files: " + ", ".join(sorted(unlisted)))

    address_areas = address_index["areas"]
    for area_id, area in address_areas.items():
        origin = area.get("o")
        require(isinstance(origin, list) and len(origin) == 2,
                f"address index area {area_id}: expected [latitude, longitude] origin")
        lat, lon = origin
        require(all(isinstance(x, (int, float)) and math.isfinite(x) for x in (lat, lon)),
                f"address index area {area_id}: origin must be finite numbers")
        require(28.0 <= lat <= 31.5 and 46.0 <= lon <= 49.0,
                f"address index area {area_id}: coordinates outside Kuwait bounds")
        require(isinstance(area.get("b"), dict), f"address index area {area_id}: blocks must be an object")

    for area_id in block_table["areas"]:
        require(area_id in coverage["areas"], f"block table references unknown area id {area_id}")
    for area_id in address_areas:
        require(area_id in coverage["areas"], f"address index references unknown area id {area_id}")
    for area_id in buildings["areas"]:
        require(area_id in coverage["areas"] or area_id == "0",
                f"building index references unknown area id {area_id}")

    return {
        "area_boundary_features_osm": boundary_count,
        "coverage_areas": len(coverage["areas"]),
        "areas_with_block_data": len(block_table["areas"]),
        "areas_with_address_data": len(address_areas),
        "building_files": len(listed_files),
        "building_footprints": building_count,
    }


def main() -> int:
    try:
        summary = validate()
    except (ValidationError, TypeError, KeyError, ValueError) as exc:
        print(f"DATA VALIDATION FAILED: {exc}", file=sys.stderr)
        return 1
    print("Kuwait map data validation passed")
    for label, value in summary.items():
        print(f"  {label.replace('_', ' ')}: {value:,}")
    print("Coverage counts describe records in the bundled datasets; they do not imply completeness or official address verification.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
