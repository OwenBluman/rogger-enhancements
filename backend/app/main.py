"""FastAPI application entry point."""

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

from app import auth, privacy, routes
from app.deps import ApiError
from app.strava import StravaError, StravaNotFound, StravaRateLimited

app = FastAPI(title="rogger++ Strava backend")
app.include_router(auth.router)
app.include_router(routes.router)
app.include_router(privacy.router)


@app.exception_handler(ApiError)
def api_error(_request: Request, exc: ApiError):
    return JSONResponse({"error": exc.code}, status_code=exc.status)


@app.exception_handler(StravaError)
def strava_error(_request: Request, exc: StravaError):
    if isinstance(exc, StravaRateLimited):
        return JSONResponse({"error": "rate_limited"}, status_code=503)
    if isinstance(exc, StravaNotFound):
        return JSONResponse({"error": "not_found"}, status_code=404)
    return JSONResponse({"error": "strava_error"}, status_code=502)


@app.get("/health")
def health() -> dict:
    return {"ok": True}
