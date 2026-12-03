"""Access-token lifecycle: refresh before expiry, disconnect when Strava says no."""

from app.strava import StravaAuthError, StravaClient

REFRESH_MARGIN_S = 300  # refresh if the token expires within 5 minutes


def disconnect_athlete(conn, athlete_id: int) -> None:
    """Forget an athlete's Strava tokens, log out all their sessions and delete their cached
    raw Strava data (committed immediately). Shared run snapshots stay until the owner uses
    Stop sharing (DELETE /snapshots/{id})."""
    with conn.cursor() as cur:
        cur.execute("DELETE FROM sessions WHERE athlete_id = %s", (athlete_id,))
        cur.execute("DELETE FROM streams WHERE activity_id IN (SELECT id FROM activities WHERE athlete_id = %s)", (athlete_id,))
        cur.execute("DELETE FROM activities WHERE athlete_id = %s", (athlete_id,))
        cur.execute("DELETE FROM recent_runs WHERE athlete_id = %s", (athlete_id,))
        cur.execute(
            "UPDATE athletes SET access_token = NULL, refresh_token = NULL, expires_at = NULL WHERE id = %s",
            (athlete_id,),
        )
    conn.commit()


def valid_access_token(conn, client: StravaClient, athlete_id: int, now: int) -> str:
    """Return a usable access token, refreshing (and saving rotated tokens) if needed.

    Raises StravaAuthError — after disconnecting the athlete — if there are no tokens
    or Strava rejects the refresh (e.g. the athlete revoked access).
    """
    with conn.cursor() as cur:
        cur.execute("SELECT access_token, refresh_token, expires_at FROM athletes WHERE id = %s", (athlete_id,))
        row = cur.fetchone()
    if not row or not row["refresh_token"]:
        raise StravaAuthError("not connected")
    if row["expires_at"] - now >= REFRESH_MARGIN_S:
        return row["access_token"]
    try:
        fresh = client.refresh(row["refresh_token"])
    except StravaAuthError:
        disconnect_athlete(conn, athlete_id)
        raise
    with conn.cursor() as cur:
        cur.execute(
            "UPDATE athletes SET access_token = %s, refresh_token = %s, expires_at = %s, updated_at = %s WHERE id = %s",
            (fresh.access_token, fresh.refresh_token, fresh.expires_at, now, athlete_id),
        )
    conn.commit()
    return fresh.access_token
