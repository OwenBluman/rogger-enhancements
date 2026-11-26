# Strava Integration Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** a FastAPI and Postgres backend that ingests Strava runs and publishes processed "run snapshots", plus extension features that auto-fill rogger's new-workout form and render the run panel (map, splits, elevation) on workout pages.

**Architecture:**
- The backend (`backend/`) handles OAuth, token refresh, a Strava response cache in Postgres, and pandas/NumPy processing into snapshot JSON.
- The extension adds:
  - a background service worker that does all backend calls;
  - an isolated-world UI script (Strava bar and run panel, with vendored Leaflet);
  - an editor bridge in the existing MAIN-world `content.js`.

**Tech Stack:**
- Backend: Python 3.12, FastAPI, httpx, pandas, NumPy, polyline, psycopg 3, pytest.
- Extension: Chrome MV3, vanilla JS, Leaflet 1.9.4.
- E2E tests: Node 22 (built-in `WebSocket` and `fetch`) driving Chrome over the DevTools Protocol.

**Spec:** `docs/superpowers/specs/2026-11-26-strava-integration-design.md`

## Global Constraints

- **Hosting:** must be free. Backend on Vercel Hobby, database on Neon Postgres. No in-process state; all caching lives in Postgres.
- **Secrets:** the Strava client secret and users' tokens never reach the browser. Session tokens are stored hashed (SHA-256).
- **Strava scope:** `activity:read_all`. Read-only access.
- **Rogger must not break:** rogger's form must save normally whatever the backend's state is. Extension errors degrade to a message.
- **Privacy trim:** remove the first and last 0.1 mi (160.934 m) of every route.
- **Units:** 1 mi = 1609.344 m; 1 m = 3.28084 ft.
- **Size limits:** route simplified to at most 500 points; elevation profile at most 300 points.
- **Splits vs summary time:** splits use elapsed stream time; summary pace uses moving time.
- **OAuth redirect allowlist:** `ALLOWED_EXTENSION_IDS` (comma-separated); `ext_redirect` must equal `https://<id>.chromiumapp.org/`.
- **Recent-runs cache:** 5 minutes per athlete. Activity details and streams are fetched once per activity.
- **Libraries in the extension:** MV3 forbids remote code, so Leaflet is vendored. Map tiles come from OpenStreetMap, with attribution.
- **Never commit:** `key.pem` (the extension's private key) or `.env`.

## Review Focus

1. **Revoked or expired Strava refresh token:** the API returns 401 `{"error":"strava_disconnected"}`, and the UI shows "Connect Strava" again, never a 500 (Task 6).
2. **A route trimmed to nothing** (run shorter than 0.2 mi, or no GPS/heart rate): the snapshot has `route: null` and still includes stats and splits (Task 3).
3. **Re-attaching a run:** the previously inserted `+X.XXmi ` token and Strava line are replaced, not duplicated. If the user already deleted them, the attach still works (Task 9).
4. **Backend unreachable:**
   - on the new page, the bar shows an error and the form still saves;
   - on the view page, the panel shows "Couldn't load run data" with a Retry button (Tasks 9, 10).
5. **Odd Strava URLs in the log:** several URLs, query strings, or `/activities/abc`. Only the first URL with a numeric ID is used, and malformed ones are ignored (Task 10).

---

### Task 1: Repo, backend scaffold, config, health check

**Files:**
- Create:
  - `.gitignore`
  - `backend/requirements.txt`
  - `backend/app/__init__.py`
  - `backend/app/config.py`
  - `backend/app/main.py`
  - `backend/tests/test_health.py`
  - `backend/pytest.ini`

**Interfaces:**
- Produces:
  - `config.Settings` (frozen dataclass): `strava_client_id`, `strava_client_secret`, `session_secret`, `database_url`, `allowed_extension_ids: tuple[str, ...]`, `public_base_url`.
  - `config.get_settings() -> Settings`, which reads the env vars `STRAVA_CLIENT_ID`, `STRAVA_CLIENT_SECRET`, `SESSION_SECRET`, `DATABASE_URL`, `ALLOWED_EXTENSION_IDS` and `PUBLIC_BASE_URL`.
  - `main.app`: the FastAPI instance.

- [ ] Step 1: `git init`. Add a `.gitignore` covering `key.pem`, `.env`, `__pycache__/`, `.venv/`, `node_modules/`, `dist/` and `.pytest_cache/`. Commit the existing extension as the first commit.
- [ ] Step 2: Create a venv in `backend/.venv` and install the requirements: fastapi, uvicorn, httpx, pandas, numpy, polyline, `psycopg[binary]`, pytest.
- [ ] Step 3: Test `test_health_ok`: `GET /health` returns 200 `{"ok": true}`. Run it and confirm it fails.
- [ ] Step 4: Implement `/health` and `get_settings()`. Run the test and confirm it passes. Commit.

### Task 2: Postgres layer and migrations

**Files:**
- Create:
  - `backend/migrations/001_init.sql`
  - `backend/app/db.py`
  - `backend/tests/conftest.py`
  - `backend/tests/test_db.py`

**Interfaces:**
- Produces:
  - `db.connect(url: str) -> psycopg.Connection`, using a `dict_row` row factory with autocommit off.
  - `db.migrate(conn) -> None`, which applies `migrations/*.sql` in order and tracks them in a `schema_migrations` table.
  - `db.get_conn()`, a FastAPI dependency that yields a connection and commits on success.
  - Test fixture `conn`: a fresh schema per test against `TEST_DATABASE_URL`.

**Tables** (spec 6.7, plus `recent_runs` for the 5-minute cache). `*_json` columns are JSONB; times are epoch-second integers unless noted.
- `athletes`: `id` (bigint primary key), `first_name`, `access_token`, `refresh_token`, `expires_at`, `created_at`, `updated_at`.
- `sessions`: `token_hash` (text primary key), `athlete_id` (foreign key, `ON DELETE CASCADE`), `created_at`, `last_seen_at`.
- `activities`: `id` (primary key), `athlete_id`, `detail_json`, `fetched_at`.
- `streams`: `activity_id` (primary key), `streams_json` (nullable), `fetched_at`.
- `recent_runs`: `athlete_id` (primary key), `runs_json`, `fetched_at`.
- `snapshots`: `activity_id` (primary key), `athlete_id`, `snapshot_json`, `created_at`.

- [ ] Step 1: Install Postgres locally for tests: `brew install postgresql@16 && brew services start postgresql@16 && createdb rogger_test`. Set `TEST_DATABASE_URL=postgresql:///rogger_test`.
- [ ] Step 2: Test `test_migrate_creates_tables_idempotently`: running `migrate` twice gives no error, and all 6 tables exist. Confirm it fails.
- [ ] Step 3: Implement. Confirm the test passes. Commit.

### Task 3: Geo processing (NumPy)

**Files:**
- Create: `backend/app/processing/__init__.py`, `backend/app/processing/geo.py`, `backend/tests/test_geo.py`

**Interfaces:**
- Produces:
  - `haversine_m(lat1, lng1, lat2, lng2) -> np.ndarray`
  - `trim_route(latlng: np.ndarray, distance_m: np.ndarray, trim_m: float = 160.934) -> np.ndarray`: keeps points with `distance_m >= trim_m` and `<= total - trim_m`.
  - `rdp(points: np.ndarray, epsilon: float) -> np.ndarray`: iterative Ramer–Douglas–Peucker that always keeps the endpoints.
  - `simplify_route(latlng: np.ndarray, max_points: int = 500) -> np.ndarray`: if there are more points than the limit, binary-search `epsilon` until the result has at most `max_points` points.
  - `to_geojson(latlng: np.ndarray) -> dict | None`: `{"type": "LineString", "coordinates": [[lng, lat], ...]}` with coordinates rounded to 5 decimals, or `None` if fewer than 2 points.

- [ ] Step 1: Tests:
  - `test_trim_removes_first_and_last_0_1_mi`: a straight 1 mi line; the kept distance range is within [160.9, 1448.4] m.
  - `test_rdp_straight_line_collapses_to_endpoints`
  - `test_simplify_caps_points`: 5,000 noisy points give at most 500.
  - `test_to_geojson_swaps_to_lng_lat`
  - `test_short_route_trimmed_to_nothing_returns_none` (Review Focus 2).

  Confirm they fail.
- [ ] Step 2: Implement. Confirm the tests pass. Commit.

### Task 4: Splits, elevation profile and snapshot builder (pandas)

**Files:**
- Create:
  - `backend/app/processing/splits.py`
  - `backend/app/processing/snapshot.py`
  - `backend/tests/fixtures/activity_run.json`
  - `backend/tests/fixtures/streams_run.json`
  - `backend/tests/test_splits.py`
  - `backend/tests/test_snapshot.py`

**Interfaces:**
- Consumes: Task 3's functions.
- Produces:
  - `streams_to_frame(streams: dict) -> pd.DataFrame`: columns `time`, `distance`, `lat`, `lng`, `altitude`, `heartrate`. Missing streams become NaN columns. The input is Strava `key_by_type=true` output.
  - `compute_splits(df) -> list[dict]`: keys `mile`, `distance_mi` (2 decimals), `time_s`, `pace_s_per_mi` (int), `avg_heartrate` (int or None), `elev_change_ft` (int or None). Splits are found by interpolating time and altitude at each whole-mile distance. The final partial split is kept only if it is at least 0.05 mi.
  - `elevation_profile(df, max_points: int = 300) -> list[list[float]]`: `[distance_mi (2 decimals), altitude_ft (int)]`.
  - `build_snapshot(activity: dict, streams: dict | None, athlete_first_name: str) -> dict`: exactly the spec 6.5 schema.
    - `has_gps` / `has_heartrate` reflect the streams.
    - Route fallback: if there's no `latlng` stream, decode `activity["map"]["summary_polyline"]`. The privacy trim is approximated by cumulative haversine distance.

- [ ] Step 1: Write the fixtures. A synthetic 2.5 mi run at a constant 480 s/mi:
  - one sample every 5 s;
  - a 60 s pause inside mile 2 (time advances, distance doesn't);
  - heart rate rising from 140 to 160;
  - altitude climbing 0 → 30 m and back down.
  - `activity_run.json`: Strava-shaped, with `id`, `name`, `start_date_local`, `distance`, `moving_time`, `elapsed_time`, `total_elevation_gain`, `average_heartrate`, `sport_type: "Run"`, `athlete.id`, `map.summary_polyline`.
- [ ] Step 2: Tests:
  - `test_splits_constant_pace`: `[480, 540, 240]` s, the last split's `distance_mi == 0.5`, and its `pace_s_per_mi == 480`.
  - `test_splits_without_heartrate_gives_none`
  - `test_snapshot_schema_and_units`: `distance_mi`, `avg_pace_s_per_mi = round(moving_time / distance_mi)`, feet conversion, `route` has at most 500 coordinates, the profile has at most 300 points.
  - `test_snapshot_treadmill_no_gps`: `route` is None and `has_gps` is False.

  Confirm they fail.
- [ ] Step 3: Implement. Confirm the tests pass. Commit.

### Task 5: Strava client, token refresh and cache

**Files:**
- Create:
  - `backend/app/strava.py`
  - `backend/app/tokens.py`
  - `backend/app/cache.py`
  - `backend/tests/fake_strava.py`
  - `backend/tests/test_strava_tokens_cache.py`

**Interfaces:**
- Produces:
  - `TokenSet(access_token: str, refresh_token: str, expires_at: int, athlete: dict | None)`
  - `StravaError`, `StravaAuthError(StravaError)`, `StravaRateLimited(StravaError)`
  - `StravaClient(client_id, client_secret, http: httpx.Client | None = None)` with methods:
    - `authorize_url(redirect_uri, state) -> str`
    - `exchange_code(code) -> TokenSet`
    - `refresh(refresh_token) -> TokenSet`
    - `list_activities(token, per_page=30) -> list[dict]`
    - `get_activity(token, activity_id) -> dict`
    - `get_streams(token, activity_id) -> dict | None` (None on 404)
  - `tokens.valid_access_token(conn, client, athlete_id: int, now: int) -> str`: refreshes if `expires_at - now < 300` and saves the rotated tokens. If the refresh fails with `StravaAuthError`, it deletes the athlete's sessions and tokens, then re-raises.
  - `cache.get_activity(conn, client, token, activity_id) -> dict`
  - `cache.get_streams(conn, client, token, activity_id) -> dict | None`
  - `cache.recent_runs(conn, client, token, athlete_id, now) -> list[dict]`: returns `{id, name, start_date_local, distance_mi, moving_time_s}`. Keeps `sport_type` in {Run, TrailRun, VirtualRun}, newest first, at most 5. Cached 5 minutes.
  - `fake_strava.make_transport(...) -> httpx.MockTransport`: serves the Task 4 fixtures and records call counts.

- [ ] Step 1: Tests:
  - `test_refresh_when_expiring_saves_rotated_tokens`
  - `test_refresh_failure_disconnects_athlete`
  - `test_activity_and_streams_fetched_once` (the second call makes 0 HTTP requests)
  - `test_recent_runs_filters_and_caches_5_min`
  - `test_429_raises_rate_limited`

  Confirm they fail.
- [ ] Step 2: Implement. Confirm the tests pass. Commit.

### Task 6: Auth and API routes

**Files:**
- Create: `backend/app/auth.py`, `backend/app/routes.py`, `backend/tests/test_api.py`
- Modify: `backend/app/main.py`

**Interfaces:**
- Consumes: Tasks 2–5.
- Produces the HTTP API from spec 6.6:
  - Error bodies: `{"error": <code>}` with codes `not_authenticated` (401), `strava_disconnected` (401), `forbidden` (403), `not_found` (404), `rate_limited` (503), `strava_error` (502).
  - `auth.make_state(ext_redirect, secret, now) -> str`: HMAC-SHA256 over `ext_redirect|nonce|exp` with a 10-minute expiry. `auth.read_state(state, secret, now) -> str` raises `ValueError` if the state is invalid or expired.
  - `auth.current_athlete`: a dependency that reads `Authorization: Bearer <token>` and returns the athlete id.
  - The callback redirects to `ext_redirect + "#session=<token>&athlete=<first_name>"`.
  - `app.dependency_overrides` lets tests inject the fake Strava client and the `now` clock.

- [ ] Step 1: Tests:
  - `test_auth_start_rejects_unlisted_extension`
  - `test_auth_flow_issues_session_and_stores_hash`
  - `test_me_requires_session`
  - `test_recent_runs`
  - `test_post_snapshot_builds_and_stores`
  - `test_post_snapshot_not_owner_403`
  - `test_get_snapshot_public_with_cache_header`
  - `test_get_missing_snapshot_404`
  - `test_delete_snapshot_owner_only`
  - `test_revoked_refresh_returns_strava_disconnected` (Review Focus 1)
  - `test_disconnect_deletes_tokens_keeps_snapshots`

  Confirm they fail.
- [ ] Step 2: Implement. Confirm the tests pass. Commit.

### Task 7: Extension background and manifest

**Files:**
- Create: `config.js`, `background.js`, `scripts/make-key.sh`
- Modify: `manifest.json`

**Interfaces:**
- Produces the message API (`chrome.runtime.sendMessage({type, ...})` returns `{ok: true, data}` or `{ok: false, error: {code, message}}`):
  - `strava:status` → `{connected: boolean, firstName?: string}`
  - `strava:connect` → same shape as status
  - `strava:disconnect` → `{}`
  - `strava:recentRuns` → `RunSummary[]`
  - `strava:attach {activityId}` → `Snapshot`
  - `strava:getSnapshot {activityId}` → `Snapshot | null`
  - Error codes: `not_connected`, `backend_unreachable`, `not_found`, `rate_limited`, `strava_error`. A 401 `strava_disconnected` clears the stored session and returns `not_connected`.
- `config.js` sets `self.ROGGER_CONFIG = {backendUrl}` and is imported by `background.js` via `importScripts`.
- Manifest changes:
  - `background.service_worker`;
  - `permissions: ["identity", "storage"]`;
  - `host_permissions` for the backend URLs;
  - a fixed `key` from `scripts/make-key.sh`, which generates `key.pem` and prints the public key and extension ID;
  - content scripts: isolated-world `vendor/leaflet/leaflet.js` and `strava-ui.js`, plus CSS `vendor/leaflet/leaflet.css` and `strava-ui.css`.
  - Version 0.5.0.

- [ ] Step 1: Implement. Verify by loading the unpacked extension: `chrome://extensions` shows the ID printed by the script and no errors. Commit (without `key.pem`).

### Task 8: E2E harness, editor bridge, spell check skips URLs

**Files:**
- Create:
  - `tests/e2e/cdp.mjs`
  - `tests/e2e/run.mjs`
  - `tests/e2e/pages/new.html`
  - `tests/e2e/pages/view.html`
  - `tests/e2e/pages/rogger-mock.js`
  - `tests/e2e/pages/chrome-stub.js`
  - `tests/e2e/vendor/codemirror/` (copied 5.65.9 `lib/codemirror.js` and `addon/mode/simple.js`)
- Modify: `content.js`

**Interfaces:**
- Produces:
  - **MAIN-world editor bridge**, using `window.postMessage` with `source: "rogger-ext"`:
    - `editor:applyAttachment {id, distanceMi, activityUrl}`: replaces any leading `+<n>mi ` token and any `https://www.strava.com/activities/<n>` line previously inserted by the extension, then inserts `+<distanceMi.toFixed(2)>mi ` at the start and `\n<activityUrl>` at the end. Uses origin `+strava`.
    - `editor:getText {id}`.
    - Both reply with `editor:result {id, ok, text?}`.
  - **Spell check skips URLs:** the token regex consumes `https?://\S+` first.
  - **Mock pages:**
    - `rogger-mock.js` reproduces rogger's `#titleText`, `#dateText`, duration inputs, `#distanceInput`, `#distanceLabel`, CodeMirror on `#entryText`, and a faithful reimplementation of `processLogDistance()`.
    - `chrome-stub.js` defines `chrome.runtime.sendMessage`, backed by `window.__fake` (`mode: "ok" | "down" | "disconnected"`, fixture runs and snapshot).
  - **`run.mjs`** runs every `tests/e2e/*.test.mjs` and prints pass/fail per test.

- [ ] Step 1: Tests:
  - `spellcheck.test.mjs`: typos are flagged, while usernames, distances and URLs are not.
  - `bridge.test.mjs`: applying an attachment twice leaves exactly one token and one URL (Review Focus 3).

  Confirm they fail.
- [ ] Step 2: Implement. Confirm `node tests/e2e/run.mjs` passes. Commit.

### Task 9: Strava bar and auto-fill on the new-workout page

**Files:**
- Create: `strava-ui.js` (new-page part), `strava-ui.css`, `format.js`, `tests/e2e/newpage.test.mjs`
- Modify: `manifest.json` (add `format.js` before `strava-ui.js`)

**Interfaces:**
- Consumes: Task 7 messages, Task 8 bridge.
- Produces:
  - **`format.js`** (global `RoggerFormat`): `pace(sPerMi) -> "m:ss"`, `duration(s) -> "h:mm:ss" | "m:ss"`, `miles(mi) -> "6.21"`, `hms(s) -> {h, m, s}`.
  - **The bar**, inserted before `.CodeMirror` on `/workouts/new`:
    - Not connected: **Connect Strava**.
    - Connected: **Add latest run** plus a `<select>` of up to 5 runs labeled `"Nov 12 · Morning Run · 6.21 mi"`, and a small "Disconnect" link.
  - **Attach** calls `strava:attach`, then the bridge's `applyAttachment`. It sets:
    - the title only if empty;
    - `#dateText` to `yyyy.mm.dd`;
    - hh/mm/ss from `moving_time_s`, firing `input` events so rogger recomputes pace.

    It then renders the panel preview (Task 10's `renderRunPanel`).
  - **Errors** show inline in the bar and never block the form.

- [ ] Step 1: Tests:
  - `connect_button_when_disconnected`
  - `attach_autofills_fields_and_distance`: `#distanceInput` equals `"6.21"` via the mock `processLogDistance`, and the title is filled.
  - `attach_does_not_overwrite_title`
  - `backend_down_shows_error_form_still_submits` (Review Focus 4)

  Confirm they fail.
- [ ] Step 2: Implement. Confirm the tests pass. Commit.

### Task 10: Run panel on workout pages

**Files:**
- Create: `run-panel.js`, `elevation-chart.js`, `vendor/leaflet/` (Leaflet 1.9.4 `leaflet.js`, `leaflet.css`, `LICENSE` from cdnjs), `tests/e2e/viewpage.test.mjs`
- Modify: `strava-ui.js` (view/edit pages), `manifest.json`

**Interfaces:**
- Produces:
  - `RoggerPanel.findActivityId(text: string) -> string | null`: the first `strava.com/activities/(\d+)`.
  - `RoggerPanel.renderRunPanel(container, snapshot)`. Layout per spec 6.8:
    - header with "View on Strava";
    - stats row;
    - a Leaflet map with the route polyline and start/end circle markers, fitted to bounds, with scroll-zoom enabled only after a click;
    - the elevation chart;
    - the split table.
  - `RoggerPanel.renderState(container, "loading" | "error" | "missing", {onRetry, activityUrl})`.
  - `RoggerElevation.render(container, profile)`: an SVG area chart with a hover readout of `"2.31 mi · 342 ft"`.
- On `/workouts/<id>` pages, after the editor renders, the extension reads the text through `editor:getText`, finds the ID, calls `strava:getSnapshot`, and renders the result.

- [ ] Step 1: Tests:
  - `find_activity_id_cases`: multiple URLs, a query string, `/activities/abc` (Review Focus 5).
  - `panel_renders_map_stats_splits_chart` from a fixture snapshot (Leaflet container present, 3 split rows, an SVG path).
  - `no_gps_hides_map`
  - `backend_down_shows_retry_then_recovers`
  - `missing_snapshot_shows_strava_link_only`

  Confirm they fail.
- [ ] Step 2: Implement. Confirm the tests pass. Commit.

### Task 11: Deploy and package

**Files:**
- Create: `backend/api/index.py` (`from app.main import app`), `backend/vercel.json`, `scripts/package.sh` (zips the extension without `key.pem`, tests or backend), `docs/DEPLOY.md`
- Modify: `config.js` (production URL), `PROJECT_SUMMARY.md` (SQLite → PostgreSQL)

- [ ] Step 1, owner steps listed in `docs/DEPLOY.md`:
  - create a Neon project and copy its pooled connection string;
  - create a Vercel project from `backend/`, with env vars set;
  - set Strava's callback domain to the Vercel domain.
- [ ] Step 2: Run migrations against Neon (`python -m app.db migrate`). Verify `GET https://<app>/health` returns `{"ok":true}`.
- [ ] Step 3: Manual end-to-end check on rogger.co: connect, add latest run (fields filled, distance correct), save, open the log as another account with the extension (panel renders), stop the backend (form still saves). Commit and package.
