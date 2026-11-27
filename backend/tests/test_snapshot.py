import json
from pathlib import Path

from app.processing.snapshot import build_snapshot

FIX = Path(__file__).parent / "fixtures"
ACTIVITY = json.loads((FIX / "activity_run.json").read_text())
STREAMS = json.loads((FIX / "streams_run.json").read_text())

KEYS = {"activity_id", "athlete_id", "athlete_first_name", "name", "start_date_local", "distance_mi", "moving_time_s",
        "elapsed_time_s", "avg_pace_s_per_mi", "elevation_gain_ft", "avg_heartrate", "has_gps",
        "has_heartrate", "route", "elevation_profile", "splits"}


def test_snapshot_schema_and_units():
    snap = build_snapshot(ACTIVITY, STREAMS, "Owen")
    assert set(snap) == KEYS
    assert snap["activity_id"] == 9001
    assert snap["athlete_first_name"] == "Owen"
    assert snap["athlete_id"] == 111  # owner, so the extension can offer "Stop sharing"
    assert snap["start_date_local"] == "2026-11-12T07:14:00"
    assert snap["distance_mi"] == 2.5
    assert snap["moving_time_s"] == 1200 and snap["elapsed_time_s"] == 1260
    assert snap["avg_pace_s_per_mi"] == 480          # moving time / distance
    assert snap["elevation_gain_ft"] == 98
    assert snap["avg_heartrate"] == 150
    assert snap["has_gps"] and snap["has_heartrate"]
    assert snap["route"]["type"] == "LineString"
    assert 2 <= len(snap["route"]["coordinates"]) <= 500
    assert len(snap["elevation_profile"]) <= 300
    assert len(snap["splits"]) == 3


def test_snapshot_route_is_privacy_trimmed():
    snap = build_snapshot(ACTIVITY, STREAMS, "Owen")
    first_lng, first_lat = snap["route"]["coordinates"][0]
    start_lat, start_lng = STREAMS["latlng"]["data"][0]
    assert (first_lat, first_lng) != (round(start_lat, 5), round(start_lng, 5))


def test_snapshot_treadmill_no_gps():
    streams = {k: v for k, v in STREAMS.items() if k != "latlng"}
    activity = {**ACTIVITY, "map": {"summary_polyline": ""}}
    snap = build_snapshot(activity, streams, "Owen")
    assert snap["route"] is None
    assert snap["has_gps"] is False
    assert len(snap["splits"]) == 3


def test_snapshot_without_streams_uses_summary_polyline():
    snap = build_snapshot(ACTIVITY, None, "Owen")
    assert snap["has_gps"] is True
    assert snap["route"] is not None
    assert snap["splits"] == [] and snap["elevation_profile"] == []
    assert snap["has_heartrate"] is False
