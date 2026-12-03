"""Build the "run snapshot": the processed, display-ready JSON every viewer receives."""

import numpy as np
import polyline

from app.processing import geo, splits

MILE_M = splits.MILE_M
M_TO_FT = splits.M_TO_FT


def _route(activity: dict, df) -> tuple[bool, dict | None]:
    """(has_gps, GeoJSON route) — from the GPS stream, else Strava's summary polyline."""
    gps = df[["lat", "lng"]].dropna().to_numpy() if df is not None else np.empty((0, 2))
    if len(gps) == 0:
        encoded = (activity.get("map") or {}).get("summary_polyline") or ""
        gps = np.asarray(polyline.decode(encoded), dtype=float) if encoded else np.empty((0, 2))
    if len(gps) == 0:
        return False, None
    trimmed = geo.trim_route(gps, geo.cumulative_distance_m(gps))
    return True, geo.to_geojson(geo.simplify_route(trimmed, max_points=500))


def build_snapshot(activity: dict, streams: dict | None, athlete_first_name: str) -> dict:
    df = splits.streams_to_frame(streams) if streams else None
    distance_mi = activity["distance"] / MILE_M
    has_gps, route = _route(activity, df)
    avg_hr = activity.get("average_heartrate")
    return {
        "activity_id": activity["id"],
        "athlete_id": activity["athlete"]["id"],  # owner: lets the extension offer "Stop sharing"
        "athlete_first_name": athlete_first_name,
        "name": activity.get("name", ""),
        "start_date_local": activity.get("start_date_local", "").rstrip("Z"),
        "distance_mi": round(distance_mi, 2),
        "moving_time_s": activity["moving_time"],
        "elapsed_time_s": activity["elapsed_time"],
        "avg_pace_s_per_mi": int(round(activity["moving_time"] / distance_mi)) if distance_mi else None,
        "elevation_gain_ft": int(round(activity.get("total_elevation_gain", 0) * M_TO_FT)),
        "avg_heartrate": int(round(avg_hr)) if avg_hr else None,
        "has_gps": has_gps,
        "has_heartrate": bool(df is not None and df["heartrate"].notna().any()),
        "route": route,
        "elevation_profile": splits.elevation_profile(df) if df is not None else [],
        "splits": splits.compute_splits(df) if df is not None else [],
    }
