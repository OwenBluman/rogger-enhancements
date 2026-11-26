"""Per-mile splits and elevation profile from Strava streams (pandas)."""

import numpy as np
import pandas as pd

MILE_M = 1609.344
M_TO_FT = 3.28084
MIN_PARTIAL_MI = 0.05  # drop a final partial split shorter than this


def streams_to_frame(streams: dict) -> pd.DataFrame:
    """Strava `key_by_type=true` streams -> one row per sample.

    Columns: time (s), distance (m), lat, lng, altitude (m), heartrate. Missing streams are NaN.
    """
    n = len(streams.get("time", {}).get("data", []))

    def col(key):
        data = streams.get(key, {}).get("data")
        return np.asarray(data, dtype=float) if data and len(data) == n else np.full(n, np.nan)

    latlng = streams.get("latlng", {}).get("data")
    if latlng and len(latlng) == n:
        lat, lng = np.asarray(latlng, dtype=float).T
    else:
        lat = lng = np.full(n, np.nan)
    return pd.DataFrame({
        "time": col("time"),
        "distance": col("distance"),
        "lat": lat,
        "lng": lng,
        "altitude": col("altitude"),
        "heartrate": col("heartrate"),
    })


def _interp(df: pd.DataFrame, column: str, at_m: float) -> float:
    """Value of `column` at distance `at_m`, interpolated between samples.

    While stopped, distance repeats; keeping the last sample of each repeated distance
    makes a pause count toward the mile it happened in (like a watch's lap time).
    """
    d = df.drop_duplicates("distance", keep="last").dropna(subset=[column])
    if d.empty:
        return float("nan")
    return float(np.interp(at_m, d["distance"], d[column]))


def compute_splits(df: pd.DataFrame) -> list[dict]:
    """Splits per whole mile (elapsed time), plus a final partial split if >= 0.05 mi."""
    df = df.dropna(subset=["time", "distance"])
    if df.empty:
        return []
    total_m = float(df["distance"].iloc[-1])
    marks = list(np.arange(MILE_M, total_m, MILE_M))
    if (total_m - (marks[-1] if marks else 0.0)) / MILE_M >= MIN_PARTIAL_MI:
        marks.append(total_m)
    has_hr = df["heartrate"].notna().any()
    has_alt = df["altitude"].notna().any()

    result, start_m = [], 0.0
    for i, end_m in enumerate(marks, start=1):
        time_s = _interp(df, "time", end_m) - _interp(df, "time", start_m)
        dist_mi = (end_m - start_m) / MILE_M
        in_split = df[(df["distance"] > start_m) & (df["distance"] <= end_m)]
        hr = in_split["heartrate"].mean() if has_hr else np.nan
        elev = (_interp(df, "altitude", end_m) - _interp(df, "altitude", start_m)) * M_TO_FT if has_alt else np.nan
        result.append({
            "mile": i,
            "distance_mi": round(dist_mi, 2),
            "time_s": int(round(time_s)),
            "pace_s_per_mi": int(round(time_s / dist_mi)),
            "avg_heartrate": None if np.isnan(hr) else int(round(hr)),
            "elev_change_ft": None if np.isnan(elev) else int(round(elev)),
        })
        start_m = end_m
    return result


def elevation_profile(df: pd.DataFrame, max_points: int = 300) -> list[list[float]]:
    """[distance_mi, altitude_ft] pairs, evenly downsampled to at most `max_points`."""
    d = df.dropna(subset=["distance", "altitude"])
    if d.empty:
        return []
    idx = np.unique(np.linspace(0, len(d) - 1, min(max_points, len(d))).round().astype(int))
    rows = d.iloc[idx]
    return [[round(dist / MILE_M, 2), int(round(alt * M_TO_FT))] for dist, alt in zip(rows["distance"], rows["altitude"])]
