# Chrome Web Store listing: rogger++

Copy these into the Chrome Web Store developer dashboard
(https://chrome.google.com/webstore/devconsole). Keep them true to what the
extension does; update them, and the privacy policy (`backend/app/privacy.py`),
whenever that changes.

## Package

```sh
STORE=1 BACKEND_URL=https://rogger-strava.vercel.app scripts/package.sh
# -> dist/rogger-plus-plus-<version>-store.zip  (upload this one)
```

## Store listing tab

**Name:** rogger++ (from the manifest)

**Summary** (from the manifest description, max 132 characters):
> Quality-of-life improvements for rogger.co: spell check, plus Strava run maps, splits and elevation on workout logs.

**Description:**
> rogger++ adds features to rogger.co, the running log.
>
> • Smarter spell check in workout logs and comments: typos are underlined once you finish a word, right-click for suggestions, and common slips are fixed automatically. @usernames and distances like +5mi are never flagged.
> • Strava runs on your logs: connect Strava, then add your latest run (or one of your last five) to a new workout. rogger++ fills in the title, date, time and distance, and shows an interactive route map, stats, an elevation chart and per-mile splits under the log.
> • Teammates with rogger++ see your run's map and splits too, without connecting Strava themselves. People without the extension just see your text.
> • Comment counts in the home feed, next to rogger's "updated" tag.
>
> rogger++ is an independent project; it isn't made by rogger.co or Strava. Strava features are optional and only start when you click Connect Strava. You can stop sharing any run, or disconnect Strava, at any time.

**Category:** Productivity (or "Social & Communication")

**Language:** English

**Icon:** `icons/icon-128.png`

**Screenshots** (1280×800): take them on rogger.co, then fit them:
```sh
python3 scripts/store-screenshot.py ~/Desktop/Screenshot*.png   # -> docs/store/screenshot-*.png
```
Suggested shots: (1) a workout page with the run panel (map, stats, splits); (2) the new-workout page with the Strava bar after adding a run; (3) the feed with the Strava run chip and a comment-count tag; (4) a spell-check suggestion menu.

## Privacy practices tab

**Single purpose:**
> Improve the rogger.co running log: spell check for logs and comments, comment counts in the feed, and optional Strava run maps, splits and elevation charts on workout logs.

**Permission justifications:**
- **identity**: Used only for "Connect Strava": opens Strava's sign-in page (chrome.identity.launchWebAuthFlow) so the user can authorize reading their activities.
- **storage**: Keeps the user's rogger++ login (a random session token) in chrome.storage.local so they stay connected to Strava between visits.
- **Host permission https://rogger-strava.vercel.app/\***: The extension's own backend, which talks to Strava's API, processes runs into maps, splits and elevation charts, and serves shared run summaries.
- **Content scripts on rogger.co**: All features run on rogger.co pages: spell check in the log and comment editors, the Strava bar and run panel on workout pages, and chips and comment counts in the feed.

**Remote code:** No, I am not using remote code. (All JavaScript is in the package; the backend only returns JSON data.)

**Data usage: what the extension collects** (check these):
- **Personally identifiable information**: the user's Strava first name and athlete ID (shown with shared runs).
- **Health information**: heart rate from Strava runs (average heart rate and per-mile heart rate in shared run summaries).
- **Authentication information**: Strava OAuth tokens (stored server-side only) and a hashed rogger++ session token.
- **Location**: GPS routes of the Strava runs the user chooses to attach.

Leave unchecked: financial info, personal communications (spell check runs locally; log text is not sent anywhere), web history, user activity, website content.

**Certify all three:**
- I do not sell or transfer user data to third parties, outside of the approved use cases.
- I do not use or transfer user data for purposes that are unrelated to my item's single purpose.
- I do not use or transfer user data to determine creditworthiness or for lending purposes.

**Privacy policy URL:** https://rogger-strava.vercel.app/privacy

## Distribution tab

**Visibility:** Unlisted

**Regions:** All regions (or just your country)

## After the store assigns the extension ID

The store item gets its own extension ID (visible in the dashboard as soon as the
draft exists, before review). Strava sign-in only works for allowed IDs, so add it
next to the current one and redeploy:

```sh
cd backend
printf %s "ppjdnbfjhanfhfgldabmamnnccnonppg,<store id>" | npx vercel env add ALLOWED_EXTENSION_IDS production --force
npx vercel deploy --prod
```

Also update `ALLOWED_EXTENSION_IDS` in `backend/.env` so it matches.
