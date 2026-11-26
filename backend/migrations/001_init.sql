-- Connected Strava athletes and their OAuth tokens (server-side only).
CREATE TABLE athletes (
    id             BIGINT PRIMARY KEY,          -- Strava athlete id
    first_name     TEXT NOT NULL DEFAULT '',
    access_token   TEXT,
    refresh_token  TEXT,
    expires_at     BIGINT,                      -- epoch seconds
    created_at     BIGINT NOT NULL,
    updated_at     BIGINT NOT NULL
);

-- Extension sessions. Only a SHA-256 hash of the token is stored.
CREATE TABLE sessions (
    token_hash    TEXT PRIMARY KEY,
    athlete_id    BIGINT NOT NULL REFERENCES athletes(id) ON DELETE CASCADE,
    created_at    BIGINT NOT NULL,
    last_seen_at  BIGINT NOT NULL
);

-- Cache of raw Strava responses, fetched once per activity.
CREATE TABLE activities (
    id           BIGINT PRIMARY KEY,
    athlete_id   BIGINT NOT NULL,
    detail_json  JSONB NOT NULL,
    fetched_at   BIGINT NOT NULL
);

CREATE TABLE streams (
    activity_id   BIGINT PRIMARY KEY,
    streams_json  JSONB,                        -- NULL = Strava has no streams
    fetched_at    BIGINT NOT NULL
);

-- Short-lived cache of each athlete's recent runs list.
CREATE TABLE recent_runs (
    athlete_id  BIGINT PRIMARY KEY,
    runs_json   JSONB NOT NULL,
    fetched_at  BIGINT NOT NULL
);

-- Published run snapshots, served to any viewer.
CREATE TABLE snapshots (
    activity_id    BIGINT PRIMARY KEY,
    athlete_id     BIGINT NOT NULL,
    snapshot_json  JSONB NOT NULL,
    created_at     BIGINT NOT NULL
);
