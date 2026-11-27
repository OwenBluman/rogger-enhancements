import hashlib
from urllib.parse import parse_qs, urlparse

import httpx
import pytest
from fastapi.testclient import TestClient

from app import auth, db
from app.config import Settings, get_settings
from app.main import app
from app.routes import get_now, get_strava_client
from app.strava import StravaClient
from tests.fake_strava import FakeStrava

NOW = 1_700_000_000
EXT_ID = "a" * 32
EXT_REDIRECT = f"https://{EXT_ID}.chromiumapp.org/"
SETTINGS = Settings("id", "secret", "test-session-secret-0123456789", "unused", (EXT_ID,), "http://testserver")


@pytest.fixture
def fake():
    return FakeStrava()


@pytest.fixture
def api(conn, fake):
    def test_conn():
        yield conn
        conn.commit()

    app.dependency_overrides = {
        db.get_conn: test_conn,
        get_settings: lambda: SETTINGS,
        get_strava_client: lambda: StravaClient("id", "secret", http=httpx.Client(transport=fake.transport())),
        get_now: lambda: NOW,
    }
    yield TestClient(app, follow_redirects=False)
    app.dependency_overrides = {}


def login(api) -> str:
    """Run the OAuth flow; return the session token handed to the extension."""
    start = api.get("/auth/start", params={"ext_redirect": EXT_REDIRECT})
    state = parse_qs(urlparse(start.headers["location"]).query)["state"][0]
    cb = api.get("/auth/callback", params={"code": "good-code", "state": state, "scope": "read,activity:read_all"})
    fragment = parse_qs(urlparse(cb.headers["location"]).fragment)
    return fragment["session"][0]


def bearer(token):
    return {"Authorization": f"Bearer {token}"}


def test_auth_start_rejects_unlisted_extension(api):
    resp = api.get("/auth/start", params={"ext_redirect": f"https://{'b' * 32}.chromiumapp.org/"})
    assert resp.status_code == 400
    assert resp.json() == {"error": "bad_redirect"}


def test_auth_start_redirects_to_strava(api):
    resp = api.get("/auth/start", params={"ext_redirect": EXT_REDIRECT})
    assert resp.status_code in (302, 307)
    url = urlparse(resp.headers["location"])
    q = parse_qs(url.query)
    assert url.netloc == "www.strava.com"
    assert q["scope"] == ["activity:read_all"]
    assert q["redirect_uri"] == ["http://testserver/auth/callback"]


def test_auth_flow_issues_session_and_stores_hash(api, conn):
    start = api.get("/auth/start", params={"ext_redirect": EXT_REDIRECT})
    state = parse_qs(urlparse(start.headers["location"]).query)["state"][0]
    cb = api.get("/auth/callback", params={"code": "good-code", "state": state, "scope": "read,activity:read_all"})
    loc = urlparse(cb.headers["location"])
    assert f"{loc.scheme}://{loc.netloc}{loc.path}" == EXT_REDIRECT
    fragment = parse_qs(loc.fragment)
    assert fragment["athlete"] == ["Owen"]
    assert fragment["athlete_id"] == ["111"]
    token = fragment["session"][0]
    with conn.cursor() as cur:
        cur.execute("SELECT token_hash FROM sessions")
        assert cur.fetchone()["token_hash"] == hashlib.sha256(token.encode()).hexdigest()


def test_auth_callback_rejects_tampered_state(api):
    resp = api.get("/auth/callback", params={"code": "good-code", "state": "garbage.sig"})
    assert resp.status_code == 400 and resp.json() == {"error": "bad_state"}


def test_auth_callback_user_denied(api):
    state = auth.make_state(EXT_REDIRECT, SETTINGS.session_secret, NOW)
    resp = api.get("/auth/callback", params={"error": "access_denied", "state": state})
    assert urlparse(resp.headers["location"]).fragment == "error=access_denied"


def test_auth_callback_missing_scope(api):
    state = auth.make_state(EXT_REDIRECT, SETTINGS.session_secret, NOW)
    resp = api.get("/auth/callback", params={"code": "good-code", "state": state, "scope": "read"})
    assert urlparse(resp.headers["location"]).fragment == "error=missing_scope"


def test_state_expires_after_10_minutes():
    state = auth.make_state(EXT_REDIRECT, "k", NOW)
    assert auth.read_state(state, "k", NOW + 599) == EXT_REDIRECT
    with pytest.raises(ValueError):
        auth.read_state(state, "k", NOW + 601)


def test_me_requires_session(api):
    assert api.get("/me").json() == {"error": "not_authenticated"}
    assert api.get("/me", headers=bearer("nope")).status_code == 401
    token = login(api)
    assert api.get("/me", headers=bearer(token)).json() == {"athlete_id": 111, "first_name": "Owen"}


def test_recent_runs(api):
    token = login(api)
    runs = api.get("/runs/recent", headers=bearer(token)).json()
    assert [r["id"] for r in runs] == [9001, 9000]


def test_post_snapshot_builds_and_stores(api, fake):
    token = login(api)
    resp = api.post("/snapshots/9001", headers=bearer(token))
    assert resp.status_code == 200
    snap = resp.json()
    assert snap["activity_id"] == 9001 and snap["athlete_first_name"] == "Owen"
    assert len(snap["splits"]) == 3
    # Viewing it later costs no Strava calls.
    before = len(fake.calls)
    assert api.get("/snapshots/9001").json() == snap
    assert len(fake.calls) == before


def test_post_snapshot_not_owner_403(api, fake):
    fake.activities.append({**fake.activities[1], "id": 7777, "athlete": {"id": 999}})
    token = login(api)
    resp = api.post("/snapshots/7777", headers=bearer(token))
    assert resp.status_code == 403 and resp.json() == {"error": "forbidden"}


def test_post_snapshot_unknown_activity_404(api):
    token = login(api)
    assert api.post("/snapshots/424242", headers=bearer(token)).json() == {"error": "not_found"}


def test_get_snapshot_public_with_cache_header(api):
    token = login(api)
    api.post("/snapshots/9001", headers=bearer(token))
    resp = api.get("/snapshots/9001")  # no session needed
    assert resp.status_code == 200
    assert "max-age" in resp.headers["cache-control"]


def test_get_missing_snapshot_404(api):
    resp = api.get("/snapshots/123")
    assert resp.status_code == 404 and resp.json() == {"error": "not_found"}


def test_delete_snapshot_owner_only(api, conn):
    token = login(api)
    api.post("/snapshots/9001", headers=bearer(token))
    with conn.cursor() as cur:
        cur.execute("UPDATE snapshots SET athlete_id = 999")
    conn.commit()
    assert api.delete("/snapshots/9001", headers=bearer(token)).status_code == 403
    with conn.cursor() as cur:
        cur.execute("UPDATE snapshots SET athlete_id = 111")
    conn.commit()
    assert api.delete("/snapshots/9001", headers=bearer(token)).json() == {}
    assert api.get("/snapshots/9001").status_code == 404


def test_revoked_refresh_returns_strava_disconnected(api, conn, fake):
    token = login(api)
    with conn.cursor() as cur:
        cur.execute("UPDATE athletes SET expires_at = %s", (NOW - 1,))
    conn.commit()
    fake.refresh_fails = True
    resp = api.get("/runs/recent", headers=bearer(token))
    assert resp.status_code == 401 and resp.json() == {"error": "strava_disconnected"}
    assert api.get("/me", headers=bearer(token)).status_code == 401  # session gone


def test_revoked_access_token_returns_strava_disconnected(api, fake):
    token = login(api)
    fake.unauthorized = True
    resp = api.get("/runs/recent", headers=bearer(token))
    assert resp.json() == {"error": "strava_disconnected"}


def test_rate_limited_returns_503(api, fake):
    token = login(api)
    fake.rate_limited = True
    resp = api.get("/runs/recent", headers=bearer(token))
    assert resp.status_code == 503 and resp.json() == {"error": "rate_limited"}


def test_disconnect_deletes_tokens_keeps_snapshots(api, conn):
    token = login(api)
    api.post("/snapshots/9001", headers=bearer(token))
    assert api.post("/auth/disconnect", headers=bearer(token)).json() == {}
    assert api.get("/me", headers=bearer(token)).status_code == 401
    assert api.get("/snapshots/9001").status_code == 200
    with conn.cursor() as cur:
        cur.execute("SELECT access_token FROM athletes WHERE id = 111")
        assert cur.fetchone()["access_token"] is None


def test_auth_refuses_to_run_without_a_strong_session_secret(api):
    weak = Settings("id", "secret", "", "unused", (EXT_ID,), "http://testserver")
    app.dependency_overrides[get_settings] = lambda: weak
    start = api.get("/auth/start", params={"ext_redirect": EXT_REDIRECT})
    assert start.status_code == 500 and start.json() == {"error": "misconfigured"}
    forged = auth.make_state("https://attacker.example/", "", NOW)
    cb = api.get("/auth/callback", params={"code": "good-code", "state": forged, "scope": "activity:read_all"})
    assert cb.status_code == 500 and cb.json() == {"error": "misconfigured"}


def test_callback_rejects_validly_signed_state_with_unlisted_redirect(api):
    state = auth.make_state("https://attacker.example/", SETTINGS.session_secret, NOW)
    resp = api.get("/auth/callback", params={"code": "good-code", "state": state, "scope": "activity:read_all"})
    assert resp.status_code == 400 and resp.json() == {"error": "bad_redirect"}
