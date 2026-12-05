from fastapi.testclient import TestClient

from app.main import app


def test_privacy_policy_page():
    resp = TestClient(app).get("/privacy")
    assert resp.status_code == 200
    assert resp.headers["content-type"].startswith("text/html")
    page = resp.text
    for must in ["rogger++", "Strava", "Disconnect", "Stop sharing", "not sold", "<title>"]:
        assert must in page, must
