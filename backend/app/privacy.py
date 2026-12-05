"""GET /privacy: the privacy policy linked from the Chrome Web Store listing.

Keep it true to the code: update it whenever what's stored, shared or deleted changes."""

from fastapi import APIRouter
from fastapi.responses import HTMLResponse

router = APIRouter()

UPDATED = "December 3, 2026"

PAGE = f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>rogger++ privacy policy</title>
<style>
  body {{ max-width: 720px; margin: 40px auto; padding: 0 16px; font: 16px/1.6 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; color: #222; background: #fff; }}
  h1 {{ font-size: 28px; margin-bottom: 4px; }}
  h2 {{ font-size: 19px; margin-top: 32px; }}
  .updated {{ color: #666; margin-top: 0; }}
  code {{ background: #f3f2f6; padding: 1px 4px; border-radius: 3px; }}
</style>
</head>
<body>
<h1>rogger++ privacy policy</h1>
<p class="updated">Last updated {UPDATED}</p>

<p>rogger++ is a Chrome extension that adds features to <a href="https://rogger.co">rogger.co</a>, a running log:
spell check, comment counts in the feed, and optional Strava run maps, splits and elevation charts.
It is an independent project, not made by rogger.co or Strava. This page explains what data it uses and where it goes.</p>

<h2>Features that stay in your browser</h2>
<ul>
  <li><b>Spell check</b> runs entirely in your browser. Your log text is never sent anywhere by rogger++.
      Words you add to the dictionary and your autocorrect setting are saved in your browser only.</li>
  <li><b>Comment counts</b> in the feed are found by your browser loading each workout's page on rogger.co,
      exactly as if you opened it. Nothing is sent to rogger++.</li>
</ul>

<h2>Strava features (only if you click Connect Strava)</h2>
<p>When you connect, Strava asks you to let rogger++ read your activities (<code>activity:read_all</code>).
The rogger++ service then stores, on its server:</p>
<ul>
  <li>your Strava athlete ID and first name;</li>
  <li>the Strava access and refresh tokens that let it read your activities (these never leave the server);</li>
  <li>a login for your browser, of which only a scrambled (hashed) copy is stored.</li>
</ul>
<p>When you choose a run to add to a workout log, the service fetches that activity from Strava, including its
GPS route, altitude, time, distance and heart rate, and keeps a copy so Strava isn't asked again.
Your list of recent runs is kept for a few minutes so the run picker loads quickly.</p>

<h2>What other people can see</h2>
<p>Adding a run to a log <b>shares a summary of that run</b>: its name and date, your first name, distance, time, pace,
elevation, average heart rate, per-mile splits, an elevation chart, and the route map with the first and last
0.1&nbsp;mile removed. Anyone using rogger++ who views that log sees it, and the summary can be fetched by anyone
who knows the Strava activity number. This applies even if the run is private ("Only you") on Strava, and it does
not apply Strava's privacy zones, so attach only runs you are happy to share. The run itself is saved in your log as
invisible characters; people without rogger++ see only your text.</p>

<h2>Other services involved</h2>
<ul>
  <li><b>Strava</b>: activity data is read through Strava's official API.</li>
  <li><b>Vercel</b> (hosting) and <b>Neon</b> (database), both in the United States, run the rogger++ service.</li>
  <li><b>OpenStreetMap</b>: map tiles are loaded from <code>tile.openstreetmap.org</code>, which sees your IP address
      and that the request came from rogger.co.</li>
</ul>
<p>Your data is <b>not sold</b>, not used for advertising, and not shared with anyone beyond what is described here.</p>

<h2>Removing your data</h2>
<ul>
  <li><b>Stop sharing</b> (shown under your own runs on rogger.co) deletes that run's shared summary.</li>
  <li><b>Disconnect</b> (in the Strava bar on a new workout) deletes your Strava tokens, your logins and the copies of
      your Strava activity data. Shared run summaries stay until you use Stop sharing on each one.</li>
  <li>You can also revoke access at any time in Strava under <b>Settings &rarr; My Apps</b>; rogger++ then deletes your
      tokens, logins and copied activity data the next time it tries to use them.</li>
  <li>To have everything deleted, including all your shared runs, contact the developer through the support link on
      the rogger++ Chrome Web Store listing.</li>
</ul>

<h2>Changes</h2>
<p>If this policy changes, the date at the top of this page will change too.</p>
</body>
</html>
"""


@router.get("/privacy", response_class=HTMLResponse)
def privacy() -> str:
    return PAGE
