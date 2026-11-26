"""FastAPI application entry point."""

from fastapi import FastAPI

app = FastAPI(title="Rogger Strava backend")


@app.get("/health")
def health() -> dict:
    return {"ok": True}
