import httpx
import pytest

from app import cache, tokens
from app.strava import StravaAuthError, StravaClient, StravaRateLimited
from tests.fake_strava import FakeStrava

NOW = 1_700_000_000


@pytest.fixture
def fake():
    return FakeStrava()


@pytest.fixture
def client(fake):
    return StravaClient("id", "secret", http=httpx.Client(transport=fake.transport()))


def add_athlete(conn, expires_at):
    with conn.cursor() as cur:
        cur.execute(
            "INSERT INTO athletes (id, first_name, access_token, refresh_token, expires_at, created_at, updated_at)"
            " VALUES (111, 'Owen', 'old-access', 'old-refresh', %s, %s, %s)", (expires_at, NOW, NOW))
        cur.execute("INSERT INTO sessions (token_hash, athlete_id, created_at, last_seen_at) VALUES ('h', 111, %s, %s)", (NOW, NOW))
    conn.commit()


def test_valid_token_not_refreshed_when_fresh(conn, client, fake):
    add_athlete(conn, NOW + 3600)
    assert tokens.valid_access_token(conn, client, 111, NOW) == "old-access"
    assert fake.count("POST /oauth/token") == 0


def test_refresh_when_expiring_saves_rotated_tokens(conn, client, fake):
    add_athlete(conn, NOW + 100)  # expires within 5 minutes
    assert tokens.valid_access_token(conn, client, 111, NOW) == "access-1"
    with conn.cursor() as cur:
        cur.execute("SELECT access_token, refresh_token, expires_at FROM athletes WHERE id = 111")
        row = cur.fetchone()
    assert row == {"access_token": "access-1", "refresh_token": "refresh-1", "expires_at": 2_000_000_000}


def test_refresh_failure_disconnects_athlete(conn, client, fake):
    add_athlete(conn, NOW - 10)
    fake.refresh_fails = True
    with pytest.raises(StravaAuthError):
        tokens.valid_access_token(conn, client, 111, NOW)
    conn.rollback()  # deletion must already be committed
    with conn.cursor() as cur:
        cur.execute("SELECT access_token FROM athletes WHERE id = 111")
        assert cur.fetchone()["access_token"] is None
        cur.execute("SELECT count(*) AS n FROM sessions WHERE athlete_id = 111")
        assert cur.fetchone()["n"] == 0


def test_activity_and_streams_fetched_once(conn, client, fake):
    for _ in range(2):
        assert cache.get_activity(conn, client, "tok", 9001)["id"] == 9001
        assert "latlng" in cache.get_streams(conn, client, "tok", 9001)
    assert fake.count("GET /api/v3/activities/9001") == 2  # one detail + one streams call total


def test_recent_runs_filters_and_caches_5_min(conn, client, fake):
    runs = cache.recent_runs(conn, client, "tok", 111, NOW)
    assert [r["id"] for r in runs] == [9001, 9000]          # the ride is excluded
    assert runs[0] == {"id": 9001, "name": "Morning Run", "start_date_local": "2026-11-12T07:14:00",
                       "distance_mi": 2.5, "moving_time_s": 1200}
    cache.recent_runs(conn, client, "tok", 111, NOW + 299)
    assert fake.count("GET /api/v3/athlete/activities") == 1
    cache.recent_runs(conn, client, "tok", 111, NOW + 301)
    assert fake.count("GET /api/v3/athlete/activities") == 2


def test_429_raises_rate_limited(client, fake):
    fake.rate_limited = True
    with pytest.raises(StravaRateLimited):
        client.list_activities("tok")


def test_401_from_api_raises_auth_error(client, fake):
    fake.unauthorized = True
    with pytest.raises(StravaAuthError):
        client.get_activity("tok", 9001)


def test_missing_streams_returns_none(conn, client, fake):
    assert client.get_streams("tok", 424242) is None
