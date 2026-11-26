import numpy as np

from app.processing import geo

MILE_M = 1609.344


def straight_line(n=201, miles=1.0):
    """Points due north from (40, -75) covering `miles`, with cumulative distance."""
    lat0, lng0 = 40.0, -75.0
    dlat = miles * MILE_M / 111_195.0  # metres per degree of latitude
    lat = np.linspace(lat0, lat0 + dlat, n)
    lng = np.full(n, lng0)
    latlng = np.column_stack([lat, lng])
    dist = np.concatenate([[0.0], np.cumsum(geo.haversine_m(lat[:-1], lng[:-1], lat[1:], lng[1:]))])
    return latlng, dist


def test_trim_removes_first_and_last_0_1_mi():
    latlng, dist = straight_line()
    kept = geo.trim_route(latlng, dist)
    kept_set = {tuple(k) for k in kept}
    kept_idx = [i for i, p in enumerate(latlng) if tuple(p) in kept_set]
    assert dist[kept_idx[0]] >= 160.9
    assert dist[kept_idx[-1]] <= dist[-1] - 160.9
    assert len(kept) < len(latlng)


def test_rdp_straight_line_collapses_to_endpoints():
    latlng, _ = straight_line()
    out = geo.rdp(latlng, epsilon=1e-7)
    assert len(out) == 2
    assert np.allclose(out[0], latlng[0]) and np.allclose(out[-1], latlng[-1])


def test_simplify_caps_points():
    rng = np.random.default_rng(0)
    t = np.linspace(0, 20 * np.pi, 5000)
    latlng = np.column_stack([40 + 0.01 * np.sin(t) + rng.normal(0, 1e-5, t.size), -75 + t / 1000])
    out = geo.simplify_route(latlng, max_points=500)
    assert 2 <= len(out) <= 500


def test_to_geojson_swaps_to_lng_lat():
    gj = geo.to_geojson(np.array([[40.123456, -75.654321], [40.2, -75.7]]))
    assert gj == {"type": "LineString", "coordinates": [[-75.65432, 40.12346], [-75.7, 40.2]]}


def test_short_route_trimmed_to_nothing_returns_none():
    latlng, dist = straight_line(n=20, miles=0.15)  # shorter than 0.2 mi
    assert geo.to_geojson(geo.trim_route(latlng, dist)) is None
