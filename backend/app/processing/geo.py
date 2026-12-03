"""Route geometry: distances, privacy trimming, simplification, GeoJSON.

Coordinates are (lat, lng) rows in degrees, as Strava's `latlng` stream gives them.
"""

import numpy as np

EARTH_RADIUS_M = 6_371_000.0
PRIVACY_TRIM_M = 160.934  # 0.1 mile


def haversine_m(lat1, lng1, lat2, lng2) -> np.ndarray:
    """Great-circle distance in metres (vectorised)."""
    lat1, lng1, lat2, lng2 = map(np.radians, (lat1, lng1, lat2, lng2))
    a = np.sin((lat2 - lat1) / 2) ** 2 + np.cos(lat1) * np.cos(lat2) * np.sin((lng2 - lng1) / 2) ** 2
    return 2 * EARTH_RADIUS_M * np.arcsin(np.sqrt(a))


def cumulative_distance_m(latlng: np.ndarray) -> np.ndarray:
    """Distance from the first point to each point, following the route."""
    if len(latlng) == 0:
        return np.array([])
    steps = haversine_m(latlng[:-1, 0], latlng[:-1, 1], latlng[1:, 0], latlng[1:, 1])
    return np.concatenate([[0.0], np.cumsum(steps)])


def trim_route(latlng: np.ndarray, distance_m: np.ndarray, trim_m: float = PRIVACY_TRIM_M) -> np.ndarray:
    """Drop the first and last `trim_m` metres so a runner's start/end (often home) isn't shown."""
    if len(latlng) == 0:
        return latlng
    total = distance_m[-1]
    keep = (distance_m >= trim_m) & (distance_m <= total - trim_m)
    return latlng[keep]


def _perpendicular_distances(points: np.ndarray, start: np.ndarray, end: np.ndarray) -> np.ndarray:
    """Distance of each point from the line start→end, in a locally flat projection (degrees)."""
    scale = np.cos(np.radians(start[0]))  # shrink longitude so degrees are comparable
    p = points * [1.0, scale]
    a = start * [1.0, scale]
    b = end * [1.0, scale]
    ab = b - a
    length = np.hypot(*ab)
    if length == 0:
        return np.hypot(*(p - a).T)
    return np.abs(ab[0] * (p[:, 1] - a[1]) - ab[1] * (p[:, 0] - a[0])) / length


def rdp(points: np.ndarray, epsilon: float) -> np.ndarray:
    """Ramer–Douglas–Peucker simplification (iterative). Always keeps both endpoints.

    Recursively keeps the point farthest from the line between a segment's endpoints
    whenever it is farther than `epsilon`; everything closer is dropped.
    """
    n = len(points)
    if n < 3:
        return points
    keep = np.zeros(n, dtype=bool)
    keep[0] = keep[-1] = True
    stack = [(0, n - 1)]
    while stack:
        lo, hi = stack.pop()
        if hi - lo < 2:
            continue
        d = _perpendicular_distances(points[lo + 1 : hi], points[lo], points[hi])
        i = int(np.argmax(d))
        if d[i] > epsilon:
            mid = lo + 1 + i
            keep[mid] = True
            stack.append((lo, mid))
            stack.append((mid, hi))
    return points[keep]


def simplify_route(latlng: np.ndarray, max_points: int = 500) -> np.ndarray:
    """Simplify with the smallest RDP tolerance that yields at most `max_points` points."""
    if len(latlng) <= max_points:
        return latlng
    lo, hi = 0.0, float(np.ptp(latlng, axis=0).max()) or 1e-3
    best = rdp(latlng, hi)
    for _ in range(30):  # binary search on epsilon
        mid = (lo + hi) / 2
        candidate = rdp(latlng, mid)
        if len(candidate) <= max_points:
            best, hi = candidate, mid
        else:
            lo = mid
    return best


def to_geojson(latlng: np.ndarray) -> dict | None:
    """GeoJSON LineString ([lng, lat] order, 5 decimals ≈ 1 m), or None if too short to draw."""
    if len(latlng) < 2:
        return None
    coords = [[round(float(lng), 5), round(float(lat), 5)] for lat, lng in latlng]
    return {"type": "LineString", "coordinates": coords}
