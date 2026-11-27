"""OAuth with Strava and extension sessions.

Flow: extension -> /auth/start -> Strava consent -> /auth/callback -> redirect to
https://<extension-id>.chromiumapp.org/#session=<token>, which chrome.identity hands
back to the extension. The client secret and Strava tokens never leave the server.
"""

import base64
import hashlib
import hmac
import re
import secrets
from urllib.parse import quote

from fastapi import APIRouter, Depends, Header
from fastapi.responses import RedirectResponse

from app import db, tokens
from app.config import Settings, get_settings
from app.deps import ApiError, get_now, get_strava_client
from app.strava import StravaAuthError, StravaClient

router = APIRouter()

STATE_TTL_S = 600
MIN_SECRET_LEN = 16  # an empty/short SESSION_SECRET would let anyone forge OAuth state
EXT_REDIRECT_RE = re.compile(r"^https://([a-p]{32})\.chromiumapp\.org/$")


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def _b64(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).decode().rstrip("=")


def _unb64(text: str) -> bytes:
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


def make_state(ext_redirect: str, secret: str, now: int) -> str:
    """Signed, expiring OAuth `state` that carries where to send the session afterwards."""
    payload = f"{ext_redirect}|{secrets.token_urlsafe(8)}|{now + STATE_TTL_S}".encode()
    sig = hmac.new(secret.encode(), payload, hashlib.sha256).digest()
    return f"{_b64(payload)}.{_b64(sig)}"


def read_state(state: str, secret: str, now: int) -> str:
    """Return the ext_redirect inside a valid state; raise ValueError if forged or expired."""
    try:
        payload_b64, sig_b64 = state.split(".")
        payload = _unb64(payload_b64)
        expected = hmac.new(secret.encode(), payload, hashlib.sha256).digest()
        if not hmac.compare_digest(expected, _unb64(sig_b64)):
            raise ValueError("bad signature")
        ext_redirect, _nonce, exp = payload.decode().rsplit("|", 2)
    except (ValueError, UnicodeDecodeError) as exc:
        raise ValueError("invalid state") from exc
    if now > int(exp):
        raise ValueError("state expired")
    return ext_redirect


def require_secret(settings: Settings) -> None:
    """Fail closed if SESSION_SECRET is missing or weak (forged state = stolen sessions)."""
    if len(settings.session_secret) < MIN_SECRET_LEN:
        raise ApiError(500, "misconfigured")


def is_allowed_redirect(ext_redirect: str, allowed_ids: tuple[str, ...]) -> bool:
    m = EXT_REDIRECT_RE.match(ext_redirect)
    return bool(m and m.group(1) in allowed_ids)


def new_session(conn, athlete_id: int, now: int) -> str:
    token = secrets.token_urlsafe(32)
    with conn.cursor() as cur:
        cur.execute(
            "INSERT INTO sessions (token_hash, athlete_id, created_at, last_seen_at) VALUES (%s, %s, %s, %s)",
            (hash_token(token), athlete_id, now, now),
        )
    return token


def current_athlete(
    authorization: str | None = Header(default=None),
    conn=Depends(db.get_conn),
    now: int = Depends(get_now),
) -> int:
    """Dependency: the athlete id for `Authorization: Bearer <session token>`, else 401."""
    if not authorization or not authorization.startswith("Bearer "):
        raise ApiError(401, "not_authenticated")
    with conn.cursor() as cur:
        cur.execute(
            "UPDATE sessions SET last_seen_at = %s WHERE token_hash = %s RETURNING athlete_id",
            (now, hash_token(authorization.removeprefix("Bearer "))),
        )
        row = cur.fetchone()
    if not row:
        raise ApiError(401, "not_authenticated")
    return row["athlete_id"]


@router.get("/auth/start")
def auth_start(
    ext_redirect: str,
    settings: Settings = Depends(get_settings),
    client: StravaClient = Depends(get_strava_client),
    now: int = Depends(get_now),
):
    require_secret(settings)
    if not is_allowed_redirect(ext_redirect, settings.allowed_extension_ids):
        raise ApiError(400, "bad_redirect")
    state = make_state(ext_redirect, settings.session_secret, now)
    return RedirectResponse(client.authorize_url(f"{settings.public_base_url}/auth/callback", state))


@router.get("/auth/callback")
def auth_callback(
    state: str,
    code: str | None = None,
    scope: str = "",
    error: str | None = None,
    settings: Settings = Depends(get_settings),
    client: StravaClient = Depends(get_strava_client),
    conn=Depends(db.get_conn),
    now: int = Depends(get_now),
):
    require_secret(settings)
    try:
        ext_redirect = read_state(state, settings.session_secret, now)
    except ValueError:
        raise ApiError(400, "bad_state")
    if not is_allowed_redirect(ext_redirect, settings.allowed_extension_ids):
        raise ApiError(400, "bad_redirect")  # defence in depth: re-check where the session goes
    if error or not code:
        return RedirectResponse(f"{ext_redirect}#error=access_denied")
    if "activity:read" not in scope:  # user unticked activity access on Strava's screen
        return RedirectResponse(f"{ext_redirect}#error=missing_scope")
    try:
        token_set = client.exchange_code(code)
    except StravaAuthError:
        return RedirectResponse(f"{ext_redirect}#error=exchange_failed")
    athlete = token_set.athlete or {}
    athlete_id, first_name = athlete["id"], athlete.get("firstname", "")
    with conn.cursor() as cur:
        cur.execute(
            "INSERT INTO athletes (id, first_name, access_token, refresh_token, expires_at, created_at, updated_at)"
            " VALUES (%s, %s, %s, %s, %s, %s, %s)"
            " ON CONFLICT (id) DO UPDATE SET first_name = EXCLUDED.first_name, access_token = EXCLUDED.access_token,"
            " refresh_token = EXCLUDED.refresh_token, expires_at = EXCLUDED.expires_at, updated_at = EXCLUDED.updated_at",
            (athlete_id, first_name, token_set.access_token, token_set.refresh_token, token_set.expires_at, now, now),
        )
    session = new_session(conn, athlete_id, now)
    return RedirectResponse(f"{ext_redirect}#session={session}&athlete={quote(first_name)}&athlete_id={athlete_id}")


@router.post("/auth/disconnect")
def auth_disconnect(athlete_id: int = Depends(current_athlete), conn=Depends(db.get_conn)):
    tokens.disconnect_athlete(conn, athlete_id)
    return {}
