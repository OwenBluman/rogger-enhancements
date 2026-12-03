"""Regenerate the synthetic Strava fixtures: python tests/fixtures/make_fixtures.py

A 2.5 mi run at a constant 480 s/mi, sampled every 5 s, with a 60 s pause inside
mile 2 (time advances, distance doesn't). Heart rate rises 140 -> 160; altitude
climbs 0 -> 30 m at the halfway point and returns to 0.
"""

import json
from pathlib import Path

import numpy as np
import polyline

MILE_M = 1609.344
HERE = Path(__file__).parent

speed = MILE_M / 480.0  # m/s
total_m = 2.5 * MILE_M
pause_at_m, pause_s = 1.5 * MILE_M, 60

times, dists = [], []
t, d, paused = 0, 0.0, False
while d < total_m:
    times.append(t)
    dists.append(round(d, 1))
    t += 5
    if not paused and d >= pause_at_m:
        paused = True
        for _ in range(pause_s // 5):  # stopped: time moves, distance doesn't
            times.append(t)
            dists.append(round(d, 1))
            t += 5
    d = min(d + speed * 5, total_m)
times.append(t)
dists.append(round(total_m, 1))

dist = np.array(dists)
frac = dist / total_m
lat = 40.0 + (dist / 111_195.0) * 0.6          # north-east-ish line
lng = -75.0 + (dist / 85_000.0) * 0.8
altitude = np.round(30 * (1 - np.abs(2 * frac - 1)), 1)
heartrate = np.round(140 + 20 * frac).astype(int)

streams = {
    "time": {"data": times},
    "distance": {"data": dists},
    "latlng": {"data": [[round(a, 6), round(b, 6)] for a, b in zip(lat, lng)]},
    "altitude": {"data": altitude.tolist()},
    "heartrate": {"data": heartrate.tolist()},
    "velocity_smooth": {"data": [0.0 if i and dists[i] == dists[i - 1] else round(speed, 2) for i in range(len(dists))]},
}
activity = {
    "id": 9001,
    "name": "Morning Run",
    "sport_type": "Run",
    "type": "Run",
    "start_date_local": "2026-11-12T07:14:00Z",
    "distance": round(total_m, 1),
    "moving_time": 1200,
    "elapsed_time": 1260,
    "total_elevation_gain": 30.0,
    "average_heartrate": 150.2,
    "athlete": {"id": 111},
    "map": {"summary_polyline": polyline.encode(list(zip(lat[::10], lng[::10])), 5)},
}
(HERE / "streams_run.json").write_text(json.dumps(streams))
(HERE / "activity_run.json").write_text(json.dumps(activity, indent=2))
print(f"{len(times)} samples, {times[-1]} s elapsed")
