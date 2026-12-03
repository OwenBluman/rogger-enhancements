"""Shared FastAPI dependencies (overridable in tests)."""

import time

from fastapi import Depends

from app.config import Settings, get_settings
from app.strava import StravaClient


def get_now() -> int:
    return int(time.time())


def get_strava_client(settings: Settings = Depends(get_settings)) -> StravaClient:
    return StravaClient(settings.strava_client_id, settings.strava_client_secret)


class ApiError(Exception):
    """Turned into a JSON response {"error": code} with the given status."""

    def __init__(self, status: int, code: str):
        self.status = status
        self.code = code
