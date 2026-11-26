# Strava Integration for Rogger Enhancements: Design

**Date:** 2026-11-26
**Status:** draft for owner review
**Project:** `rogger2` (Chrome extension "Rogger Enhancements", currently v0.4.0 with spell check)

---

## 1. Intent and why

The owner wants to attach their Strava runs to workout logs on **rogger.co** (a social running-log site they don't control). Each attached run should show a route map, a per-mile split table and an elevation chart, and teammates who also have the extension should see them.

The work must support these two resume bullets, in the owner's words:

> Engineered a Python (FastAPI) REST backend with OAuth 2.0 token refresh and SQLite caching to ingest Strava API v3 activities and process high-resolution GPS, altitude, pace, and heart-rate streams in Pandas.

> Developed a Chrome MV3 extension for the running-log platform (rogger.co) to auto-fill workout logs and render interactive route maps, per-mile split tables, and elevation charts, adopted by 30+ teammates and alumni.

> **Note:** the owner later chose any free SQL database over SQLite, so the first bullet should read **"PostgreSQL caching"** once built. The quote above is the original wording.

So each named technology has to be genuinely used, not just present: FastAPI, OAuth 2.0 token refresh, SQL (PostgreSQL) caching, Strava API v3, and pandas processing of GPS, altitude, pace and heart-rate streams. The system also has to work for a real group of users, not just the owner.

## 2. Goals

1. **Connect Strava:** any extension user can connect their Strava account through Strava's own authorization screen.
2. **Attach latest run:** on rogger's new-workout page, a connected user can attach their latest Strava run with one click, which also **auto-fills** the log form.
3. **Run panel:** on any workout log that has an attached run, anyone with the extension sees:
   - an **interactive route map**;
   - a **per-mile split table** (pace, plus heart rate and elevation change per mile where available);
   - an **elevation chart**;
   - summary stats (distance, moving time, average pace, elevation gain, average heart rate).
4. **Viewers don't need Strava:** only the runner attaching a run must be connected.
5. **The existing spell check keeps working unchanged.**

## 3. Non-goals (for now)

- The workout-type classifier or any other ML. Explicitly deferred by the owner.
- Rendering run panels in rogger's home feed or on profile pages. Only individual workout pages are in scope; see section 7.
- Activity types other than runs (rides, swims and so on).
- Editing or deleting data on Strava. Read-only access.
- Compliance work on Strava's API Agreement. The owner has accepted this explicitly as a personal/testing project. Note that the agreement restricts showing one athlete's data to other users, which goal 3 does.
- Publishing to the Chrome Web Store *now*. Owner decision: start with a shared zip loaded unpacked; move to an unlisted Chrome Web Store listing later (see 6.9). Nothing in this design should block that move.

## 4. Anti-goals (failure even if it "works")

- **Breaking rogger:** the log form must always save normally, even if the backend is down, slow or the user isn't connected. Extension failures degrade to a message, never to a broken page.
- **Leaking secrets:** the Strava client secret and users' Strava tokens must never reach the browser.
- **Exposing a runner's home:** routes shown to other people must not reveal exactly where a run started and ended (see 6.5).
- **Slow pages:** the run panel must not delay rogger's page load or the editor. It loads after the page.
- **Hard-to-explain or bloated code:** the owner must be able to explain every design decision in interviews. Prefer simple, readable implementations over clever ones or heavy dependencies.

## 5. Constraints and facts

### Strava
- The owner's Strava API app has an **athlete capacity of 10** (free upgrade done). Going beyond 10 requires Strava's developer form, outside this project. The design must not assume more than 10 connected runners, though viewers are unlimited.
- Strava API v3 endpoints used:
  - `GET /athlete/activities` (list activities);
  - `GET /activities/{id}` (details, including `map.summary_polyline`);
  - `GET /activities/{id}/streams?keys=latlng,altitude,distance,time,heartrate,velocity_smooth&key_by_type=true`.
- OAuth scope: `activity:read_all` (so runs marked "only me" can be attached too).
- Access tokens expire after about 6 hours. They are refreshed with the refresh token, which may rotate and must be re-saved.
- Strava applies per-app rate limits (exact numbers in the app's settings page). The cache must make repeat views cost zero Strava calls.
- Strava allows one "Authorization Callback Domain" per app, plus `localhost` for development.

### Rogger (verified in the source, github.com/benvcutilli/rogger)
- **New workout page** is `/workouts/new`. Owner viewing their own workout is the edit page (`editentry.html`, editable editor). Others viewing a workout is `/workouts/<id>` (`viewentry.html`, read-only editor).
- **Form field IDs on the new-workout page:**
  - `#titleText`: title;
  - `#dateText`: date, format `yyyy.mm.dd`;
  - `#durationHours`, `#durationMinutes`, `#durationSeconds`;
  - `#distanceInput`;
  - `#shoeSelect`, `#typeSelect`;
  - the log body is a CodeMirror 5 editor over `#entryText`.
- **Distance is computed from the log text, not typed:**
  - rogger's `processLogDistance()` runs on every editor change;
  - it sums `+<number><unit>` tokens (e.g. `+5mi`, `+4x400m`) into `#distanceInput`, and computes pace from the duration fields;
  - the default unit for miles is `mi`.
- **The home feed and profile pages show log text as plain text** (`linebreaksbr`). Whatever reference the extension saves into the log must read sensibly as plain text.
- **The workout page doesn't expose the workout's ID in an obvious DOM element,** but the URL contains it. The design does not depend on the rogger workout ID (see 6.2).

### Extension (existing)
- Manifest V3.
- `content.js` runs in the page's MAIN world, which is needed to reach rogger's CodeMirror instance.
- `bridge.js` runs in the isolated world and passes the extension base URL to MAIN through a data attribute.
- Vendored libraries live under `vendor/`. **MV3 forbids remotely hosted code,** so Leaflet must be vendored. Map tile *images* from a tile server are fine.
- The extension is currently loaded unpacked. Its ID changes per install path unless the manifest has a fixed `key`. A stable ID is needed for the OAuth redirect (6.3) and for teammates.

### Project
- `rogger2` is not a git repository yet.

## 6. The design

### 6.1 Overall shape

```
rogger.co page
 ├─ content.js (MAIN world): CodeMirror access (spell check, insert text into the log)
 ├─ strava-ui.js (isolated world): buttons, run panel, Leaflet map, charts
 │        │ chrome.runtime messages
 │        ▼
 └─ background service worker: all calls to the backend; holds the session token
          │ HTTPS (JSON)
          ▼
Python backend (FastAPI + PostgreSQL)
 ├─ OAuth with Strava, token storage + refresh
 ├─ Strava API v3 ingestion, cached in PostgreSQL
 ├─ pandas processing → "run snapshot" JSON
 └─ serves snapshots to any extension
```

- MAIN world ↔ isolated world communication uses `window.postMessage` with a namespaced message type, as the existing bridge pattern already does.
- Isolated world ↔ service worker communication uses `chrome.runtime.sendMessage`.

### 6.2 How a log references a run (owner decided "viewable by others"; format is a design call)

- When a run is attached, the extension appends one line to the log text: the run's Strava URL, e.g. `https://www.strava.com/activities/12345678901`.
- This is the only link between a rogger log and a run. On any workout page, the extension finds Strava activity URLs in the log text and shows the run panel for the first one.
- *Why:* rogger stores only text. A URL reads sensibly in the plain-text feed, and people without the extension can still copy it to open the run on Strava.

### 6.3 Connecting Strava (OAuth 2.0)

1. The user clicks **Connect Strava**, which appears in the run area on the new-workout page.
2. The service worker calls `chrome.identity.launchWebAuthFlow` with `<backend>/auth/start?ext_redirect=https://<extension-id>.chromiumapp.org/`.
3. The backend redirects to Strava's authorization page (scope `activity:read_all`, with a `state` value to block cross-site forgery).
4. Strava redirects to `<backend>/auth/callback`. The backend then:
   - exchanges the code for tokens using the client secret, which lives only on the server in an environment variable;
   - stores the tokens;
   - creates a random **session token** and redirects to the `chromiumapp.org` URL with it.
5. The service worker saves the session token in `chrome.storage.local`, and sends it as `Authorization: Bearer <token>` on authenticated calls.

Other rules:
- The backend stores only a hash of the session token.
- **Disconnect** deletes the session and the user's Strava tokens server-side. The user's published snapshots remain viewable, unless they also choose to remove them (6.5).
- **Token refresh:** before any Strava call, if the access token expires within 5 minutes, the backend refreshes it and saves the new access and refresh tokens. If refresh fails (the user revoked access on Strava), the user is treated as disconnected and the UI shows **Connect Strava** again.
- The manifest gets a fixed `key` so the extension ID, and therefore the redirect URL, is stable for every install.
- **Redirect allowlist (security):** `/auth/start` only accepts an `ext_redirect` of the form `https://<id>.chromiumapp.org/` when `<id>` is one of the project's own extension IDs, configured in the env var `ALLOWED_EXTENSION_IDS`. Without this, any extension could start the flow and receive a user's session token. The `state` value ties the callback to the original `ext_redirect`.

### 6.4 Attaching a run on the new-workout page (owner decided)

- **The control:** a compact Strava bar above the log editor.
  - Not connected: shows **Connect Strava**.
  - Connected: shows **Add latest run**, plus a small dropdown of the 5 most recent runs. The dropdown handles doubles or an older run and is a design call.
- **When the user picks a run:**
  1. The backend fetches the run's details and streams (from cache if present), builds the snapshot (6.5), stores it and returns it. This is the "publish" step: attaching a run is what makes it viewable by others.
  2. **Auto-fill:**
     - **Title:** set to the Strava activity name, only if the title field is empty.
     - **Date:** set to the activity's local start date in `yyyy.mm.dd`.
     - **Duration:** hh, mm and ss set from the activity's **moving time**.
     - **Distance:** the extension inserts `+<miles to 2 decimals>mi` at the start of the log text, for example `+6.21mi `. Rogger's own code then fills `#distanceInput` and the pace label. The extension does not write `#distanceInput` directly, because rogger would recompute and overwrite it from the log text.
     - **Strava reference:** appended as the last line of the log (6.2).
     - Text insertion happens in the MAIN world through CodeMirror, so spell check and rogger's distance calculation behave normally.
  3. A preview of the run panel appears under the editor.
- **Shoe and workout type are not touched.**
- If the user attaches a different run, the extension replaces the previous Strava line and `+…mi` token it inserted, instead of adding a second set.

### 6.5 The run snapshot (backend, pandas)

**What gets stored:** one JSON document per attached activity, produced once when the run is attached and served as-is to every viewer:

```json
{
  "activity_id": 12345678901,
  "athlete_first_name": "Owen",
  "name": "Morning Run",
  "start_date_local": "2026-11-12T07:14:00",
  "distance_mi": 6.21,
  "moving_time_s": 2875,
  "elapsed_time_s": 2990,
  "avg_pace_s_per_mi": 463,
  "elevation_gain_ft": 312,
  "avg_heartrate": 151,
  "has_gps": true,
  "has_heartrate": true,
  "route": { "type": "LineString", "coordinates": [[-75.3051, 40.0094], ["…"]] },
  "elevation_profile": [[0.00, 310], [0.05, 312], ["…"]],
  "splits": [
    { "mile": 1, "distance_mi": 1.0, "time_s": 462, "pace_s_per_mi": 462, "avg_heartrate": 145, "elev_change_ft": 12 },
    { "mile": 7, "distance_mi": 0.21, "time_s": 95, "pace_s_per_mi": 452, "avg_heartrate": 160, "elev_change_ft": -3 }
  ]
}
```

The second split shows a partial final split.

**Processing steps, all in pandas/NumPy:**
1. **Load streams into a DataFrame** indexed by sample: `time`, `distance` (m), `lat`, `lng`, `altitude` (m), `heartrate`, `velocity_smooth`.
2. **Per-mile splits:**
   - Find the time at each whole-mile distance by linear interpolation on cumulative distance.
   - Split time is the difference between consecutive mile marks.
   - Average heart rate and elevation change are computed per split.
   - The final partial split is kept with its own distance; its pace is normalized per mile.
   - Splits use **elapsed stream time**, so a paused stretch inside a mile counts toward that mile. Summary stats use Strava's **moving time**. This matches what runners expect from a watch's lap splits.
3. **Elevation profile:** distance (mi) vs altitude (ft), downsampled to at most about 300 points. Elevation gain is Strava's `total_elevation_gain`, converted to feet.
4. **Route:**
   - Built from the `latlng` stream. If streams are missing, it falls back to decoding `map.summary_polyline`.
   - **Privacy trim:** the first and last **0.1 mi** of the route are removed before storing. This is a design call that keeps a runner's exact start and end point (often their home) out of what others see.
   - Simplified with **Ramer–Douglas–Peucker**, implemented in NumPy in the project for explainability, to about 300–500 points.
   - Output as a GeoJSON LineString with `[lng, lat]` coordinates.
5. **Missing data:** no GPS (treadmill) means `has_gps: false` and `route: null`, with stats and splits still produced from distance and time. No heart rate means `has_heartrate: false` and heart rate fields set to `null`.

**Visibility:** snapshots are viewable by anyone who knows the activity ID, because viewers aren't authenticated. The owner of a snapshot can delete it (`DELETE /snapshots/{id}`), after which viewers see "This run is no longer shared".

### 6.6 Backend API

| Method and path | Auth | Purpose |
|---|---|---|
| `GET /auth/start?ext_redirect=…` | none | Begin OAuth (6.3) |
| `GET /auth/callback` | none (Strava redirect) | Finish OAuth, issue session |
| `POST /auth/disconnect` | session | Delete session and Strava tokens |
| `GET /me` | session | Connected athlete's name, to confirm the connection |
| `GET /runs/recent?limit=5` | session | The user's most recent runs (id, name, date, distance, moving time) |
| `POST /snapshots/{activity_id}` | session, must own the activity | Fetch, process and store the snapshot, then return it |
| `GET /snapshots/{activity_id}` | none | Return a stored snapshot for any viewer |
| `DELETE /snapshots/{activity_id}` | session, owner only | Stop sharing a run |
| `GET /health` | none | Uptime check |

API rules:
- `GET /snapshots/{id}` sends cache headers so the browser and extension can cache it.
- CORS is not needed for the extension's service worker if the backend URL is in the extension's `host_permissions`.

### 6.7 PostgreSQL storage

- **`athletes`:** athlete id, first name, access token, refresh token, expiry, created and updated timestamps.
- **`sessions`:** session token hash, athlete id, created and last-seen timestamps.
- **`activities`:** activity id, athlete id, raw summary/detail JSON, fetched-at timestamp. This is the Strava response cache.
- **`streams`:** activity id, raw streams JSON, fetched-at timestamp. This is the Strava response cache.
- **`snapshots`:** activity id, athlete id, snapshot JSON, created timestamp.

Cache policy:
- Raw details and streams are fetched from Strava once per activity and reused.
- The recent-runs list is cached for 5 minutes per athlete.
- Repeat views of a snapshot never call Strava.

### 6.8 The run panel on workout pages (owner decided what's shown)

- **Where:** on any `/workouts/<id>` page or the owner's edit page whose log text contains a Strava activity URL, a panel appears directly below the log editor. It shows:
  - **Header:** run name, date, the runner's first name, and a "View on Strava" link.
  - **Stats row:** distance, moving time, average pace, elevation gain, average heart rate (hidden if missing).
  - **Map:** Leaflet with OpenStreetMap tiles and attribution. The route is drawn as a line, the view is fitted to the route, scroll-zoom is off until the map is clicked (so the page scrolls normally), and the map is hidden when there's no GPS.
  - **Elevation chart:** a hand-drawn SVG area chart of the elevation profile (distance on the x-axis, feet on the y-axis), with a hover readout of distance and elevation. This is a design call: a small SVG rather than a chart library keeps the extension light and the code explainable.
  - **Split table:** mile, pace (m:ss /mi), heart rate, and elevation change for each split, with the partial last split labeled with its distance.
- **States:**
  - loading (skeleton);
  - backend unreachable ("Couldn't load run data", with a retry button);
  - snapshot not found (only the "View on Strava" link is shown).
- **Styling:** fits rogger's look (its muted gray-purple header color and serif type), works at narrow widths, and doesn't shift rogger's layout while loading (reserved height).

### 6.9 Hosting and configuration

- **Development:** the backend runs on `http://localhost:8000`, and the extension's backend URL is set to localhost.
- **Production (owner: must be free; design call on platforms):**
  - **Backend on Vercel's free (Hobby) tier.** FastAPI is deployed as a Python serverless function, giving a public HTTPS URL with no always-on server. Render's free tier was rejected because it sleeps after about 15 minutes idle and takes 30–60 seconds to wake, which viewers would see as a stalled run panel.
  - **Database: Neon free Postgres.** Storage persists; compute scales to zero and wakes in about a second.
  - **Verify both free tiers' current limits at setup.** If either no longer fits, any free host for FastAPI plus any free hosted Postgres works without design changes.
  - **Serverless implications:**
    - No in-process state. All caching lives in Postgres, already the case in 6.7.
    - Open DB connections per request through Neon's pooled connection string.
    - Keep snapshot processing within the platform's function time limit (fetch plus pandas should be a few seconds).
    - Watch the bundle size with pandas and NumPy.
  - **Development:** run Uvicorn locally against a separate Neon branch, or a local Postgres (builder's call).
- **Extension distribution:**
  - **Now:** a shared zip, loaded unpacked, with a fixed manifest `key` so every install has the same extension ID. The owner keeps the private key file. It must not be committed or shared.
  - **Later:** an unlisted Chrome Web Store listing. The store assigns its own ID, which is then added to `ALLOWED_EXTENSION_IDS` (6.3). Both IDs work side by side during the transition.
  - Teammates using the zip update by re-downloading it. Keep the backend URL stable so old installs keep working.
- **Configuration:** the backend URL is a single constant in the extension, switchable between dev and prod.
- **Strava app settings:** the callback domain is the backend's domain. `localhost` works for development.
- **Backend secrets:** read from environment variables (`STRAVA_CLIENT_ID`, `STRAVA_CLIENT_SECRET`, `SESSION_SECRET`).

### 6.10 Tech choices

- **Backend:** Python 3.12, FastAPI, Uvicorn, httpx for Strava calls, pandas and NumPy for processing, `polyline` for decoding the summary polyline fallback, and **psycopg 3** for PostgreSQL. No ORM; plain SQL, with schema migrations as numbered `.sql` files applied by a small script. This keeps the "SQL caching" bullet concrete and explainable.
- **Extension:** vanilla JavaScript as now, vendored Leaflet, no build step.

### 6.11 Testing

**Backend (pytest):**
- unit tests for splits (including the partial last split and pauses), RDP simplification, the privacy trim, unit conversions, and missing GPS or heart rate;
- the token refresh path, with a mocked Strava HTTP layer;
- API tests with FastAPI's test client against recorded sample Strava responses (fixture JSON).

**Extension:**
- automated browser tests driven over the Chrome DevTools Protocol against local pages that mimic rogger's new and view pages. *Design call:* this harness doesn't exist in the repo yet (the earlier spell-check tests were throwaway scripts). Build it under `tests/e2e/` in Node with no extra dependencies (Node 22's built-in `WebSocket` and `fetch`). The mock pages load rogger's real CodeMirror 5.65.9 files and a faithful copy of rogger's `processLogDistance()`. The existing spell check gets a regression test there too;
- auto-fill must produce the right fields, and rogger's `processLogDistance()` must yield the right distance and pace;
- the panel must render from a fixture snapshot;
- the form must still save when the backend is down.

**Manual end-to-end:** on the real rogger.co with the owner's Strava account.

## 7. Left to the builder

- **Code layout:**
  - backend in a `backend/` folder inside `rogger2`;
  - extension files at the root as today, split into new files (`strava-ui.js`, `background.js`, and so on) as sensible.
- The exact Strava bar and panel styling, within section 6.8.
- RDP tolerance and downsampling targets, within the stated ranges.
- Retry and backoff details for Strava errors and rate-limit responses.
- How to structure messages between MAIN world, isolated world and service worker.
- Initializing git for the project (recommended before starting).
- **Later, not now:** small run cards in rogger's home feed and profile pages.

## 8. Decided by the owner

- Python FastAPI backend with OAuth 2.0 token refresh, SQL caching (any SQL database; free hosting required), Strava API v3, and pandas processing of GPS, altitude, pace and heart-rate streams.
- Extension distribution: a shared zip first, an unlisted Chrome Web Store listing later.
- Chrome MV3 extension that auto-fills workout logs and renders interactive route maps, per-mile split tables and elevation charts.
- On the new-workout page, the option to take the latest Strava run and put it in the log.
- Maps (run panels) are viewable by others who have the extension.
- Strava terms compliance is out of scope (personal/testing project).
- Strava app capacity is 10 athletes for now.
- The classifier is deferred; scope is the two bullets.
- No deadline pressure: build the full design properly, including the test suite.

## 9. Open questions for the owner

None outstanding. Design calls the owner should check while reading:
- the Strava URL line as the log-to-run link (6.2);
- the 5-run dropdown;
- auto-fill inserting `+X.XXmi` into the log text;
- splits on elapsed time;
- 0.1 mi privacy trim (6.5);
- the hand-drawn SVG elevation chart (6.8);
- Vercel plus Neon (6.9);
- the redirect allowlist (6.3);
- the test harness in `tests/e2e/` (6.11).
