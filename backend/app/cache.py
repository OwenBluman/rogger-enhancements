"""Postgres cache in front of Strava: each activity/stream is fetched from Strava once."""

import time

from psycopg.types.json import Jsonb

from app.strava import StravaClient

MILE_M = 1609.344
RECENT_RUNS_TTL_S = 300
RUN_TYPES = {"Run", "TrailRun", "VirtualRun"}
RECENT_RUNS_LIMIT = 5


def get_activity(conn, client: StravaClient, token: str, activity_id: int) -> dict:
    with conn.cursor() as cur:
        cur.execute("SELECT detail_json FROM activities WHERE id = %s", (activity_id,))
        row = cur.fetchone()
        if row:
            return row["detail_json"]
        detail = client.get_activity(token, activity_id)
        cur.execute(
            "INSERT INTO activities (id, athlete_id, detail_json, fetched_at) VALUES (%s, %s, %s, %s)"
            " ON CONFLICT (id) DO NOTHING",
            (activity_id, detail["athlete"]["id"], Jsonb(detail), int(time.time())),
        )
    return detail


def get_streams(conn, client: StravaClient, token: str, activity_id: int) -> dict | None:
    with conn.cursor() as cur:
        cur.execute("SELECT streams_json FROM streams WHERE activity_id = %s", (activity_id,))
        row = cur.fetchone()
        if row:
            return row["streams_json"]
        streams = client.get_streams(token, activity_id)
        cur.execute(
            "INSERT INTO streams (activity_id, streams_json, fetched_at) VALUES (%s, %s, %s)"
            " ON CONFLICT (activity_id) DO NOTHING",
            (activity_id, Jsonb(streams) if streams is not None else None, int(time.time())),
        )
    return streams


def _summary(activity: dict) -> dict:
    return {
        "id": activity["id"],
        "name": activity.get("name", ""),
        "start_date_local": activity.get("start_date_local", "").rstrip("Z"),
        "distance_mi": round(activity["distance"] / MILE_M, 2),
        "moving_time_s": activity["moving_time"],
    }


def recent_runs(conn, client: StravaClient, token: str, athlete_id: int, now: int) -> list[dict]:
    """The athlete's newest runs (max 5), cached for 5 minutes."""
    with conn.cursor() as cur:
        cur.execute("SELECT runs_json, fetched_at FROM recent_runs WHERE athlete_id = %s", (athlete_id,))
        row = cur.fetchone()
        if row and now - row["fetched_at"] < RECENT_RUNS_TTL_S:
            return row["runs_json"]
        activities = client.list_activities(token)
        runs = [_summary(a) for a in activities if a.get("sport_type", a.get("type")) in RUN_TYPES]
        runs = sorted(runs, key=lambda r: r["start_date_local"], reverse=True)[:RECENT_RUNS_LIMIT]
        cur.execute(
            "INSERT INTO recent_runs (athlete_id, runs_json, fetched_at) VALUES (%s, %s, %s)"
            " ON CONFLICT (athlete_id) DO UPDATE SET runs_json = EXCLUDED.runs_json, fetched_at = EXCLUDED.fetched_at",
            (athlete_id, Jsonb(runs), now),
        )
    return runs
