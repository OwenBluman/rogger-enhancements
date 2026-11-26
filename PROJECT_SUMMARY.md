# Rogger Enhancements: Resume Project Summary

> **Update (2026-11-26):** implemented on branch `strava-integration`. Storage is **PostgreSQL** (Neon), not SQLite. Tests: 41 backend (pytest) and 26 extension (browser/unit). Your first resume bullet should say "PostgreSQL caching".

**For:** the agent tailoring the user's resume to Strava's *Software Engineering Intern, AI/ML Data Products* (Summer 2027). **Application deadline:** Nov 27, 2026, 5:00 PM PST.

**Framing:** the user will finish everything below before submitting, so it is written as completed work. If any piece is not finished at submission time, adjust or remove the related bullet.

---

## Project overview

**Rogger Enhancements** is a Chrome extension with a Python backend. It enriches **rogger.co**, an open-source social running-log site (https://github.com/benvcutilli/rogger, not owned by the user), with **Strava activity and Geo data** and **context-aware spell check**, without modifying the site's code.

Architecture:
- A **Python (FastAPI) backend** handles all Strava interaction: authentication, data fetching, geospatial processing and caching.
- It serves display-ready JSON (GeoJSON routes, per-mile splits, elevation profiles) to a lightweight **JavaScript extension**, which renders maps and stats directly on rogger's workout pages.

## Components

### 1. Strava data backend (Python)
- **OAuth 2.0** with Strava: authorization flow, secure storage of the client secret on the server, automatic access-token refresh.
- **Data ingestion** from Strava API v3: activity lists (`/athlete/activities`), activity details and high-resolution **GPS and sensor streams** (`latlng`, `altitude`, `distance`, `time`, `heartrate`, `velocity_smooth`) via `/activities/{id}/streams`.
- **Geospatial processing:**
  - decodes Strava's encoded polylines into **GeoJSON**;
  - simplifies routes with **Ramer–Douglas–Peucker**, cutting thousands of GPS points to a few hundred while keeping the shape, for fast map rendering.
- **Derived metrics with pandas:** per-mile splits and pace, an elevation profile (distance vs altitude), elevation gain, and unit conversion (metric → imperial).
- **Caching in PostgreSQL:** each activity and stream is fetched once. This keeps the backend within Strava's API rate limits and makes repeat views instant. Plain SQL with numbered migrations, no ORM.
- **REST API (FastAPI)** with clear JSON contracts. One example is `GET /activities?date=YYYY-MM-DD`, which returns route GeoJSON, splits, elevation profile and summary stats.
- Deployed over HTTPS on Vercel (serverless Python), with a Neon serverless Postgres database, both on free tiers; runs on localhost during development.

### 2. Chrome extension (JavaScript, Manifest V3)
- **Route maps on workout logs:** shows the day's Strava route on an interactive **Leaflet** map, with OpenStreetMap-based tiles, inside rogger's log page.
- **Stats panel:** distance, moving time, pace, elevation gain, average heart rate, a per-mile splits table and an elevation chart.
- **Auto-fill:** pre-fills distance and time in rogger's new-workout form from the matching Strava activity.
- **Clean separation of concerns:** a background service worker talks to the Python API (avoiding cross-origin issues), and content scripts render the UI on the page.

### 3. Context-aware spell check and autocorrect (JavaScript)
- **The problem:** native browser spell check fails in rogger's CodeMirror editor, which re-renders on every keystroke. Root-caused through DOM inspection and automated Chrome DevTools Protocol tests.
- **The model:** a custom **noisy-channel spelling model**:
  - keyboard-aware weighted edit distance;
  - a unigram and bigram language model with PMI context scoring;
  - domain adaptation for running vocabulary.
- **Behavior:** iMessage-style autocorrect with undo, and a right-click suggestions menu. `@usernames` and `+distances` are never touched.
- **Results against a Hunspell (Typo.js) baseline:**
  - top-1 suggestion accuracy rose from **45% to 97%**;
  - top-3 accuracy reached **100%**;
  - latency is about **20× lower** (220 ms → 10 ms per word);
  - autocorrect made **zero false corrections** on the evaluation and slang sets.
- Caveat for interviews: the weights are hand-tuned and the eval set is small (58 typos). Describe it as a statistical model, not deep learning.

## Suggested resume entry

**Rogger Enhancements**: Python, FastAPI, pandas, PostgreSQL, JavaScript, Chrome Extensions (MV3), Leaflet, Strava API

- Built a Python (FastAPI) backend that ingests Strava activity data through OAuth 2.0 and serves map-ready GeoJSON routes, per-mile splits and elevation profiles to a Chrome extension that enriches a social running-log site.
- Processed high-resolution GPS and sensor streams with pandas. Decoded and simplified routes with the Ramer–Douglas–Peucker algorithm, cutting map payloads to a few hundred points per activity while preserving shape.
- Designed a PostgreSQL caching layer and token-refresh flow to keep within Strava API rate limits, making repeat activity loads instant.
- Rendered interactive route maps and stats on workout pages with Leaflet, and auto-filled workout forms from matched Strava activities.
- Developed a context-aware spell check and autocorrect model (noisy-channel, bigram language model). It raised top-1 suggestion accuracy from 45% to 97% over a Hunspell baseline and cut latency about 20×.

*(Pick 3–4 bullets depending on space. The first two are the strongest match for the Data Products role.)*

**Optional add-on if the user also completes it:** a pandas/SQL analysis of their own activity history (mileage trends, pace vs heart rate, pace vs elevation), presented in a Jupyter notebook. It would directly match "Python, SQL, exploratory data analysis of fitness and Geo data."

## Mapping to the posting

| Posting asks for | Evidence |
|---|---|
| Python, pandas, NumPy | Strava backend; stream processing and split computation in pandas |
| SQL | PostgreSQL caching layer, schema migrations and queries |
| Exploring fitness and Geo data | GPS, elevation, pace and heart-rate streams; GeoJSON; route simplification |
| Data products: reliable, reusable, enriched datasets | Raw Strava data turned into clean, cached, display-ready JSON through a defined API |
| Server engineering | FastAPI REST API, OAuth 2.0, rate-limit-aware design, HTTPS deployment |
| Evaluation against baselines | Spell-check model vs Hunspell baseline (45% → 97% top-1) |
| Breaking problems into steps; clear communication | Staged architecture (auth → ingest → process → serve → render); documented design and results |
| Curiosity about improving the athlete experience | The whole project improves a running community's product with Strava data |

**Not covered by this project:** PyTorch/TensorFlow, scikit-learn, supervised learning with train/validation splits, and embeddings (a posting bonus). Draw evidence for these from the user's coursework or other projects.

## Notes for the resume agent
- **Interview readiness:** the project was built with an AI coding assistant (Claude Code), with the user directing the design and testing. The user should be ready to explain every design decision: why a backend is needed for OAuth, why GeoJSON, why simplify routes, how the caching works.
- **Strava API terms:** each athlete sees only their own data. This keeps the project within Strava's API agreement, which restricts showing one athlete's data to others. This is worth mentioning in an interview for a data role.
- **Please confirm with the user:** their school (Haverford is inferred from the browser profile) and expected graduation date. The posting requires May 2027, Dec 2027 or May 2028.
