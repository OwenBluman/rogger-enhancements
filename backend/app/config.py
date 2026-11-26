"""Settings read from environment variables (never hard-code secrets)."""

import os
from dataclasses import dataclass


@dataclass(frozen=True)
class Settings:
    strava_client_id: str
    strava_client_secret: str
    session_secret: str
    database_url: str
    allowed_extension_ids: tuple[str, ...]
    public_base_url: str


def get_settings() -> Settings:
    ids = os.environ.get("ALLOWED_EXTENSION_IDS", "")
    return Settings(
        strava_client_id=os.environ.get("STRAVA_CLIENT_ID", ""),
        strava_client_secret=os.environ.get("STRAVA_CLIENT_SECRET", ""),
        session_secret=os.environ.get("SESSION_SECRET", ""),
        database_url=os.environ.get("DATABASE_URL", ""),
        allowed_extension_ids=tuple(i.strip() for i in ids.split(",") if i.strip()),
        public_base_url=os.environ.get("PUBLIC_BASE_URL", "http://localhost:8000").rstrip("/"),
    )
