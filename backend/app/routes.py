"""Athlete, runs, and snapshot endpoints."""

from fastapi import APIRouter, Depends
from fastapi.responses import JSONResponse
from psycopg.types.json import Jsonb

from app import cache, db, tokens
from app.auth import current_athlete
from app.deps import ApiError, get_now, get_strava_client  # noqa: F401  (re-exported for tests)
from app.processing.snapshot import build_snapshot
from app.strava import StravaAuthError, StravaClient

router = APIRouter()

SNAPSHOT_CACHE_CONTROL = "public, max-age=300"


def _access_token(conn, client: StravaClient, athlete_id: int, now: int) -> str:
    try:
        return tokens.valid_access_token(conn, client, athlete_id, now)
    except StravaAuthError:
        raise ApiError(401, "strava_disconnected")


def _with_strava(conn, athlete_id: int, call):
    """Run a Strava call; a 401 from Strava means access was revoked -> disconnect."""
    try:
        return call()
    except StravaAuthError:
        tokens.disconnect_athlete(conn, athlete_id)
        raise ApiError(401, "strava_disconnected")


def _first_name(conn, athlete_id: int) -> str:
    with conn.cursor() as cur:
        cur.execute("SELECT first_name FROM athletes WHERE id = %s", (athlete_id,))
        row = cur.fetchone()
    return row["first_name"] if row else ""


@router.get("/me")
def me(athlete_id: int = Depends(current_athlete), conn=Depends(db.get_conn)):
    return {"athlete_id": athlete_id, "first_name": _first_name(conn, athlete_id)}


@router.get("/runs/recent")
def runs_recent(
    athlete_id: int = Depends(current_athlete),
    conn=Depends(db.get_conn),
    client: StravaClient = Depends(get_strava_client),
    now: int = Depends(get_now),
):
    token = _access_token(conn, client, athlete_id, now)
    return _with_strava(conn, athlete_id, lambda: cache.recent_runs(conn, client, token, athlete_id, now))


@router.post("/snapshots/{activity_id}")
def publish_snapshot(
    activity_id: int,
    athlete_id: int = Depends(current_athlete),
    conn=Depends(db.get_conn),
    client: StravaClient = Depends(get_strava_client),
    now: int = Depends(get_now),
):
    """Fetch (or reuse cached) activity + streams, build the snapshot, and publish it."""
    token = _access_token(conn, client, athlete_id, now)
    activity = _with_strava(conn, athlete_id, lambda: cache.get_activity(conn, client, token, activity_id))
    if activity["athlete"]["id"] != athlete_id:
        raise ApiError(403, "forbidden")
    streams = _with_strava(conn, athlete_id, lambda: cache.get_streams(conn, client, token, activity_id))
    snapshot = build_snapshot(activity, streams, _first_name(conn, athlete_id))
    with conn.cursor() as cur:
        cur.execute(
            "INSERT INTO snapshots (activity_id, athlete_id, snapshot_json, created_at) VALUES (%s, %s, %s, %s)"
            " ON CONFLICT (activity_id) DO UPDATE SET snapshot_json = EXCLUDED.snapshot_json, created_at = EXCLUDED.created_at",
            (activity_id, athlete_id, Jsonb(snapshot), now),
        )
    return snapshot


@router.get("/snapshots/{activity_id}")
def get_snapshot(activity_id: int, conn=Depends(db.get_conn)):
    """Public: any extension user viewing a log can load its run."""
    with conn.cursor() as cur:
        cur.execute("SELECT snapshot_json FROM snapshots WHERE activity_id = %s", (activity_id,))
        row = cur.fetchone()
    if not row:
        raise ApiError(404, "not_found")
    return JSONResponse(row["snapshot_json"], headers={"Cache-Control": SNAPSHOT_CACHE_CONTROL})


@router.delete("/snapshots/{activity_id}")
def delete_snapshot(activity_id: int, athlete_id: int = Depends(current_athlete), conn=Depends(db.get_conn)):
    with conn.cursor() as cur:
        cur.execute("SELECT athlete_id FROM snapshots WHERE activity_id = %s", (activity_id,))
        row = cur.fetchone()
        if not row:
            raise ApiError(404, "not_found")
        if row["athlete_id"] != athlete_id:
            raise ApiError(403, "forbidden")
        cur.execute("DELETE FROM snapshots WHERE activity_id = %s", (activity_id,))
    return {}
