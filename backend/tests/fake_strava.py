"""An in-memory stand-in for Strava's API, served through httpx.MockTransport."""

import json
from pathlib import Path

import httpx

FIX = Path(__file__).parent / "fixtures"
ACTIVITY = json.loads((FIX / "activity_run.json").read_text())
STREAMS = json.loads((FIX / "streams_run.json").read_text())
RIDE = {**ACTIVITY, "id": 9002, "name": "Bike", "sport_type": "Ride", "type": "Ride",
        "start_date_local": "2026-11-13T09:00:00Z"}
OLDER_RUN = {**ACTIVITY, "id": 9000, "name": "Easy Run", "start_date_local": "2026-11-10T07:00:00Z"}


class FakeStrava:
    def __init__(self):
        self.calls: list[str] = []
        self.refresh_fails = False
        self.rate_limited = False
        self.unauthorized = False   # API calls answer 401 (token revoked on Strava)
        self.activities = [RIDE, ACTIVITY, OLDER_RUN]  # newest first, like Strava
        self.athlete = {"id": 111, "firstname": "Owen"}
        self.token_counter = 0

    def _tokens(self):
        self.token_counter += 1
        return {"access_token": f"access-{self.token_counter}", "refresh_token": f"refresh-{self.token_counter}",
                "expires_at": 2_000_000_000, "athlete": self.athlete}

    def handler(self, request: httpx.Request) -> httpx.Response:
        path = request.url.path
        self.calls.append(f"{request.method} {path}")
        if self.rate_limited:
            return httpx.Response(429, json={"message": "Rate Limit Exceeded"})
        if path == "/oauth/token":
            form = dict(httpx.QueryParams(request.content.decode()))
            if form.get("grant_type") == "refresh_token" and self.refresh_fails:
                return httpx.Response(400, json={"message": "Bad Request", "errors": [{"field": "refresh_token", "code": "invalid"}]})
            if form.get("grant_type") == "authorization_code" and form.get("code") != "good-code":
                return httpx.Response(400, json={"message": "Bad Request"})
            return httpx.Response(200, json=self._tokens())
        if self.unauthorized:
            return httpx.Response(401, json={"message": "Authorization Error"})
        if path == "/api/v3/athlete/activities":
            return httpx.Response(200, json=self.activities)
        if path.startswith("/api/v3/activities/"):
            parts = path.split("/")
            activity = next((a for a in self.activities if str(a["id"]) == parts[4]), None)
            if activity is None:
                return httpx.Response(404, json={"message": "Record Not Found"})
            if len(parts) == 6 and parts[5] == "streams":
                return httpx.Response(200, json=STREAMS)
            return httpx.Response(200, json=activity)
        return httpx.Response(404, json={"message": "unknown"})

    def transport(self) -> httpx.MockTransport:
        return httpx.MockTransport(self.handler)

    def count(self, prefix: str) -> int:
        return sum(1 for c in self.calls if c.startswith(prefix))
