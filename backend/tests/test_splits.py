import json
from pathlib import Path

from app.processing import splits

FIX = Path(__file__).parent / "fixtures"


def load_streams():
    return json.loads((FIX / "streams_run.json").read_text())


def test_splits_constant_pace():
    result = splits.compute_splits(splits.streams_to_frame(load_streams()))
    assert [s["mile"] for s in result] == [1, 2, 3]
    assert [s["time_s"] for s in result] == [480, 540, 240]   # pause counts toward mile 2
    assert result[0]["distance_mi"] == 1.0
    assert result[2]["distance_mi"] == 0.5
    assert result[2]["pace_s_per_mi"] == 480
    assert all(isinstance(s["avg_heartrate"], int) for s in result)
    assert result[0]["elev_change_ft"] > 0 and result[2]["elev_change_ft"] < 0


def test_splits_without_heartrate_gives_none():
    streams = load_streams()
    del streams["heartrate"]
    result = splits.compute_splits(splits.streams_to_frame(streams))
    assert all(s["avg_heartrate"] is None for s in result)


def test_elevation_profile_capped_and_in_feet():
    profile = splits.elevation_profile(splits.streams_to_frame(load_streams()), max_points=300)
    assert 2 <= len(profile) <= 300
    assert profile[0][0] == 0.0 and profile[-1][0] == 2.5
    assert max(alt for _, alt in profile) == 98  # 30 m ≈ 98 ft
