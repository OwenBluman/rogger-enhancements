# Deploying rogger++

The project has two parts:
- **Backend** (`backend/`): Python FastAPI, hosted free on **Vercel**, with a free **Neon** Postgres database.
- **Extension** (repo root): shared with teammates as a zip they load unpacked.

Extension ID (fixed by the manifest `key`): **`ppjdnbfjhanfhfgldabmamnnccnonppg`**.
Chrome Web Store ID (store installs): **`hilcjegklfojdibnnfhlhnmbfphhniad`**. Both are in `ALLOWED_EXTENSION_IDS`.
The private key behind that ID lives at `~/.config/rogger-enhancements/key.pem`, outside the extension folder (Chrome warns about a key file inside an unpacked extension). Keep it safe and private, and back it up somewhere private: `scripts/make-key.sh` prints the manifest key and ID from it.

---

## 1. Database: Neon (free)

1. Sign up at https://neon.tech and create a project (region near you, Postgres 16).
2. Open **Connect** and copy the **pooled** connection string (its host contains `-pooler`). It looks like
   `postgresql://user:pass@ep-xxx-pooler.us-east-2.aws.neon.tech/neondb?sslmode=require`.
3. Create the tables, from `backend/`:
   ```sh
   DATABASE_URL='<pooled connection string>' .venv/bin/python -m app.db migrate
   ```
   Keep the quotes: the string contains `&`, which the shell would otherwise misread.
   It should print `migrations applied`.

## 2. Backend: Vercel (free Hobby plan)

1. Sign up at https://vercel.com.
2. From `backend/`, link and deploy:
   ```sh
   cd backend
   npx vercel link          # create a new project, e.g. "rogger-strava"
   npx vercel --prod        # first deploy; note the URL, e.g. https://rogger-strava.vercel.app
   ```
3. In the Vercel dashboard, go to **Project → Settings → Environment Variables** and add these (Production):

   | Name | Value |
   |---|---|
   | `STRAVA_CLIENT_ID` | from https://www.strava.com/settings/api |
   | `STRAVA_CLIENT_SECRET` | from the same page (never put this in the extension) |
   | `SESSION_SECRET` | at least 16 characters (the backend refuses logins otherwise): output of `python3 -c "import secrets; print(secrets.token_urlsafe(32))"` |
   | `DATABASE_URL` | the Neon pooled connection string |
   | `ALLOWED_EXTENSION_IDS` | `ppjdnbfjhanfhfgldabmamnnccnonppg` |
   | `PUBLIC_BASE_URL` | your Vercel URL, e.g. `https://rogger-strava.vercel.app` (no trailing slash) |

4. Redeploy so the variables take effect: `npx vercel --prod`.
5. Check: `curl https://<your-app>.vercel.app/health` should return `{"ok":true}`.

Notes:
- Vercel detects the FastAPI app on its own; there is no `vercel.json` (an old catch-all rewrite to `/api/index` now breaks routing).
- `backend/.vercelignore` keeps `.env`, `.env.local`, tests and the virtualenv out of uploads.
- Live deployment: **https://rogger-strava.vercel.app** (Vercel project `rogger-strava`).

## 3. Strava app settings

At https://www.strava.com/settings/api, set **Authorization Callback Domain** to your Vercel domain, e.g. `rogger-strava.vercel.app` (domain only, no `https://`).

- **Athlete capacity:** currently 10. Each teammate who connects Strava uses one slot. Viewers who only look at maps don't. To go past 10, submit Strava's developer program form.

## 4. Package the extension for teammates

```sh
BACKEND_URL=https://<your-app>.vercel.app scripts/package.sh
# -> dist/rogger-plus-plus-<version>.zip
```

The zip points at the production backend and never includes `key.pem`, tests, the backend or docs.

**Teammates install it like this:**
1. Unzip it somewhere permanent. Chrome loads the extension from that folder, so don't delete it.
2. Open `chrome://extensions` and turn on **Developer mode** (top right).
3. Click **Load unpacked** and select the `rogger-plus-plus` folder.
4. Open https://rogger.co/workouts/new and click **Connect Strava** in the bar above the log box.

**To update:** build a new zip, have teammates replace the folder's contents, then click the reload icon on the extension card. Keep the backend URL stable so older installs keep working.

## Releasing updates

1. Develop on a branch, testing as you go (`node tests/e2e/run.mjs`, backend `pytest`).
2. `scripts/release.sh 0.7.2` (any version higher than the current one): runs all tests, sets the version, builds
   `dist/rogger-plus-plus-<v>.zip` (teammates) and `dist/rogger-plus-plus-<v>-store.zip` (Web Store), and refreshes
   your installed live copy. Then `git commit -am "release 0.7.2"`.
3. **Zip users:** send the new zip; they replace their folder's contents and click reload on the extension card.
   **Store users:** dashboard → Package → Upload new package → Submit for review; Chrome auto-updates installs after
   approval. Don't upload while a review is pending (it restarts the review).
4. **Backend changes** go live immediately (`cd backend && npx vercel deploy --prod`), with no store review. Keep
   them compatible with the previous extension version, which some people run for a few hours after a store update.

## 5. Manual end-to-end check (on the real site)

- [ ] On `rogger.co/workouts/new`, the Strava bar appears above the log box with **Connect Strava**.
- [ ] **Connect Strava** opens Strava's consent page. After authorizing, the bar shows **Add latest run** and your last runs.
- [ ] **Add latest run** fills in the title (if empty), date, hh/mm/ss and the miles box (with pace), and shows a small **Strava run** chip one blank line below the log text. A preview panel appears below. (The run is saved in the log as invisible characters, not a link.)
- [ ] On the home feed, that post shows the **Strava run** chip below its text.
- [ ] With the extension turned off, the post (feed and workout page) shows only your text: no link, no chip, no extra lines.
- [ ] Feed posts with comments show a blue **N comments** tag next to the date (beside rogger's red *updated* tag); clicking it opens the workout's comments.
- [ ] Typing a distance such as `+1mi cooldown` in the log adds to the run's distance in the miles box instead of replacing it.
- [ ] Save. The saved workout page shows the panel: map, stats, elevation chart, splits.
- [ ] Open that workout as a **different rogger account** with the extension. The panel shows there too, without connecting Strava.
- [ ] Spell check still works.
- [ ] Map tiles actually load on rogger.co (if the map stays grey, rogger's Content-Security-Policy is blocking tile.openstreetmap.org).
- [ ] Your **own** saved workout (the edit page) shows the panel and a **Stop sharing** link; clicking it hides the run for everyone. Other people's workouts show no Stop sharing link.
- [ ] Stop the backend (or use a wrong `BACKEND_URL` build). The bar says the log will still save, and saving works.

## 6. Local development

```sh
brew services start postgresql@16 && createdb rogger_dev
cd backend
python3 -m venv .venv && .venv/bin/pip install -r requirements-dev.txt
export DATABASE_URL=postgresql:///rogger_dev STRAVA_CLIENT_ID=... STRAVA_CLIENT_SECRET=... \
       SESSION_SECRET=local-dev-secret-change-me ALLOWED_EXTENSION_IDS=ppjdnbfjhanfhfgldabmamnnccnonppg PUBLIC_BASE_URL=http://localhost:8000
.venv/bin/python -m app.db migrate
.venv/bin/uvicorn app.main:app --reload --port 8000
```

- `config.js` points at `http://localhost:8000` by default. Load the repo folder unpacked in Chrome.
- Strava always allows `localhost` as a callback during development.

**Tests:**
```sh
createdb rogger_test                       # once
backend/.venv/bin/pytest -q backend        # backend: 43 tests
node tests/e2e/run.mjs                     # extension: 56 browser/unit tests
```

## 7. Unlisted Chrome Web Store listing

Everything to paste into the store dashboard (description, permission reasons, privacy answers),
plus the packaging command and the post-upload extension-ID step, is in **`docs/store/LISTING.md`**.
Privacy policy: https://rogger-strava.vercel.app/privacy (`backend/app/privacy.py`).

In short:
1. Pay the one-time $5 developer fee at https://chrome.google.com/webstore/devconsole and create a new item.
2. Upload `dist/rogger-plus-plus-<version>-store.zip` from `STORE=1 BACKEND_URL=... scripts/package.sh` (no `"key"` field; the store assigns its own ID).
3. Fill in the listing and privacy tabs from `docs/store/LISTING.md`; set visibility to **Unlisted**.
4. Add the store's extension ID to `ALLOWED_EXTENSION_IDS` (keeping the current one) and redeploy, then submit for review.
