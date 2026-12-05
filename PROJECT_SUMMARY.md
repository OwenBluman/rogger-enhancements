# rogger++: project summary for resume tailoring

**For:** an agent updating the user's resume (originally targeting Strava's *Software Engineering Intern, AI/ML Data Products*, Summer 2027).
**Status (Dec 4, 2026):** built, tested and live. The backend is deployed and the extension has been submitted to the Chrome Web Store as an unlisted listing (in review). Teammates can already use it via a shared zip.

## What it is
**rogger++** is a Chrome extension plus a Python backend that adds features to **rogger.co**, an open-source social running-log site the user doesn't own (https://github.com/benvcutilli/rogger). It changes nothing on rogger's servers; everything runs in the browser and on the user's own backend.

## What was built

**Python backend (FastAPI) on Vercel, with PostgreSQL (Neon)**
- **Strava OAuth 2.0:**
  - HMAC-signed, expiring state parameter;
  - an allowlist of extension IDs;
  - session tokens stored only as SHA-256 hashes;
  - automatic access-token refresh with rotation (5-minute safety margin);
  - when Strava revokes access, the athlete's tokens and cached data are deleted.
- **Strava API v3 ingestion:** activity lists, activity details and high-resolution streams (GPS `latlng`, altitude, distance, time, heart rate).
- **Stream processing in Pandas/NumPy:**
  - per-mile splits, computed by interpolating on elapsed time so pauses are handled;
  - pace, elevation gain and an elevation profile;
  - route simplification with Ramer–Douglas–Peucker (at most 500 points);
  - a 0.1-mile privacy trim at each end of the route;
  - GeoJSON output.
- **PostgreSQL caching:**
  - each activity and its streams are fetched from Strava once;
  - the recent-runs list is cached for 5 minutes;
  - plain SQL with versioned migrations, keeping within Strava's rate limits.
- **REST endpoints** for login, recent runs and shared run "snapshots" (create, read publicly, delete for the owner), plus a privacy-policy page.

**Chrome extension (Manifest V3, JavaScript)**
- **One-click attach** of the user's latest Strava run (or one of the last 5) to a new rogger workout. It auto-fills the title, date, duration and distance, and recalculates pace in rogger's format.
- **Run panel on workout pages:**
  - an interactive **Leaflet** route map;
  - stats;
  - a hoverable SVG **elevation chart**;
  - a **per-mile splits table**.

  Teammates with the extension see it too, without connecting Strava. The owner can "Stop sharing" a run.
- **Invisible run reference:** the run is stored in the log text as zero-width Unicode characters. People without the extension see clean text; people with it see a "Strava run" chip.
- **Feed improvements:**
  - Strava run chips on posts;
  - comment-count tags, found by fetching workout pages in the background (at most 3 at a time).
- **Context-aware spell check and autocorrect** in rogger's CodeMirror editor, where native browser spell check fails:
  - a noisy-channel model with keyboard-aware weighted edit distance;
  - a unigram/bigram language model with context scoring;
  - running-specific vocabulary.

  Against a Hunspell (Typo.js) baseline, top-1 suggestion accuracy went from **45% to 97%** (58-typo eval set) and latency fell about **20×**. The weights are hand-tuned; it's a statistical model, not deep learning.

**Engineering and delivery**
- Test-driven throughout:
  - **45 backend tests** (pytest against a real PostgreSQL database);
  - **56 extension tests** run in headless Chrome through a custom Chrome DevTools Protocol harness with no dependencies.
- Debugged real-site issues:
  - map tiles blocked by rogger's referrer policy;
  - a Vercel routing change;
  - a packaging bug.

  Each was found, root-caused and fixed with a regression test.
- **Deployment and release:**
  - free-tier deployment on Vercel and Neon;
  - a manifest-driven packaging script;
  - a one-command release script (tests, version bump, builds);
  - a Chrome Web Store submission with a written privacy policy and data-use disclosures.

## Tech
Python, FastAPI, Pandas, NumPy, PostgreSQL (psycopg), httpx, JavaScript, Chrome Extensions (MV3), Leaflet, CodeMirror, OAuth 2.0, Strava API v3, Vercel, Neon, pytest, Chrome DevTools Protocol.

## Suggested resume bullets
- Engineered a Python (FastAPI) REST backend with OAuth 2.0 token refresh and PostgreSQL caching to ingest Strava API v3 activities and process high-resolution GPS, altitude, pace and heart-rate streams in Pandas into GeoJSON routes, per-mile splits and elevation profiles.
- Developed a Chrome MV3 extension for the running-log platform rogger.co that auto-fills workout logs and renders interactive route maps, per-mile split tables and elevation charts, adopted by **[N]** teammates and alumni.
- Built a context-aware spell checker (noisy-channel model with bigram language model) for the site's editor, raising top-1 suggestion accuracy from 45% to 97% over a Hunspell baseline with about 20× lower latency.
- Shipped with test-driven development (100+ automated tests, including headless-Chrome end-to-end tests), serverless deployment on Vercel/Neon and a Chrome Web Store release.

## Notes for the resume agent
- **Adoption number:** the user's goal is 30+ teammates and alumni, but the extension is just launching. Ask the user for the real install count, which the Chrome Web Store dashboard shows, before using a number.
- **Storage is PostgreSQL, not SQLite.** Older drafts of the bullets said SQLite.
- **Data sharing:** runs a user attaches are visible to teammates using the extension. Earlier notes saying "each athlete sees only their own data" are wrong.
- **Built with an AI coding assistant** (Claude Code), with the user directing the design, testing on the live site and deploying. The user should be ready to explain the key decisions:
  - why a backend is needed (keeping OAuth secrets off the client);
  - caching and rate limits;
  - route simplification;
  - the invisible marker.
- **Not covered by this project:** PyTorch/TensorFlow, scikit-learn, supervised learning or embeddings. Take evidence for those from other work.
- **Confirm with the user:** their school (Haverford is inferred from the run location and browser profile) and graduation date.
