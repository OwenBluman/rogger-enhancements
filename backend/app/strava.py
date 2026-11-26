"""Minimal Strava API v3 client (httpx)."""

from dataclasses import dataclass
from urllib.parse import urlencode

import httpx

AUTHORIZE_URL = "https://www.strava.com/oauth/authorize"
TOKEN_URL = "https://www.strava.com/oauth/token"
API = "https://www.strava.com/api/v3"
STREAM_KEYS = "latlng,altitude,distance,time,heartrate,velocity_smooth"


class StravaError(Exception):
    """Strava returned an unexpected error."""


class StravaAuthError(StravaError):
    """Tokens are invalid or access was revoked; the athlete must reconnect."""


class StravaRateLimited(StravaError):
    """Strava's rate limit was hit (HTTP 429)."""


class StravaNotFound(StravaError):
    """The requested activity or resource doesn't exist (HTTP 404)."""


@dataclass(frozen=True)
class TokenSet:
    access_token: str
    refresh_token: str
    expires_at: int
    athlete: dict | None


class StravaClient:
    def __init__(self, client_id: str, client_secret: str, http: httpx.Client | None = None):
        self.client_id = client_id
        self.client_secret = client_secret
        self.http = http or httpx.Client(timeout=15)

    # --- OAuth -------------------------------------------------------------

    def authorize_url(self, redirect_uri: str, state: str) -> str:
        params = {
            "client_id": self.client_id,
            "redirect_uri": redirect_uri,
            "response_type": "code",
            "approval_prompt": "auto",
            "scope": "activity:read_all",
            "state": state,
        }
        return f"{AUTHORIZE_URL}?{urlencode(params)}"

    def exchange_code(self, code: str) -> TokenSet:
        return self._token_request({"grant_type": "authorization_code", "code": code})

    def refresh(self, refresh_token: str) -> TokenSet:
        return self._token_request({"grant_type": "refresh_token", "refresh_token": refresh_token})

    def _token_request(self, form: dict) -> TokenSet:
        resp = self.http.post(TOKEN_URL, data={"client_id": self.client_id, "client_secret": self.client_secret, **form})
        if resp.status_code in (400, 401):
            raise StravaAuthError(resp.text)
        data = self._json(resp)
        return TokenSet(data["access_token"], data["refresh_token"], int(data["expires_at"]), data.get("athlete"))

    # --- API ---------------------------------------------------------------

    def list_activities(self, token: str, per_page: int = 30) -> list[dict]:
        return self._get(token, "/athlete/activities", {"per_page": per_page})

    def get_activity(self, token: str, activity_id: int) -> dict:
        return self._get(token, f"/activities/{activity_id}")

    def get_streams(self, token: str, activity_id: int) -> dict | None:
        """Streams keyed by type, or None if the activity has none (e.g. manual entry)."""
        try:
            return self._get(token, f"/activities/{activity_id}/streams", {"keys": STREAM_KEYS, "key_by_type": "true"})
        except StravaNotFound:
            return None

    def _get(self, token: str, path: str, params: dict | None = None):
        resp = self.http.get(API + path, params=params, headers={"Authorization": f"Bearer {token}"})
        if resp.status_code == 404:
            raise StravaNotFound(path)
        return self._json(resp)

    @staticmethod
    def _json(resp: httpx.Response):
        if resp.status_code == 401:
            raise StravaAuthError(resp.text)
        if resp.status_code == 429:
            raise StravaRateLimited(resp.text)
        if resp.status_code >= 400:
            raise StravaError(f"{resp.status_code}: {resp.text}")
        return resp.json()
