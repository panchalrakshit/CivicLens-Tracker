"""Auth + role bifurcation tests: citizen vs secret authority admin."""
import uuid

from fastapi.testclient import TestClient

from app.main import app
from tests.conftest import make_image


def _citizen(c):
    ident = f"citizen-{uuid.uuid4().hex[:8]}@example.com"
    r = c.post("/api/auth/register",
               json={"name": "Test Citizen", "identifier": ident, "password": "secret123"})
    assert r.status_code == 201, r.text
    return ident, r.json()


def test_register_login_me_and_duplicate():
    with TestClient(app) as c:
        ident, data = _citizen(c)
        assert data["user"]["role"] == "citizen"
        headers = {"Authorization": f"Bearer {data['token']}"}
        me = c.get("/api/auth/me", headers=headers)
        assert me.status_code == 200 and me.json()["identifier"] == ident
        dup = c.post("/api/auth/register",
                     json={"name": "Again", "identifier": ident, "password": "secret123"})
        assert dup.status_code == 409
        ok = c.post("/api/auth/login", json={"identifier": ident, "password": "secret123"})
        assert ok.status_code == 200 and ok.json()["user"]["role"] == "citizen"
        bad = c.post("/api/auth/login", json={"identifier": ident, "password": "wrong-pass"})
        assert bad.status_code == 401
        invalid = c.post("/api/auth/register",
                         json={"name": "X", "identifier": "not-an-email", "password": "secret123"})
        assert invalid.status_code == 422


def test_guest_can_browse_but_not_act():
    with TestClient(app) as c:
        assert c.get("/api/feed").status_code == 200
        assert c.get("/api/auth/me").status_code == 401
        assert c.post("/api/reports", files={"file": ("s.png", make_image(), "image/png")}).status_code == 401
        assert c.post("/api/predict", files={"file": ("s.png", make_image(), "image/png")}).status_code == 401
        assert c.get("/api/my/reports").status_code == 401


def test_citizen_blocked_from_authority_endpoints():
    with TestClient(app) as c:
        _ident, data = _citizen(c)
        h = {"Authorization": f"Bearer {data['token']}"}
        assert c.get("/api/reports/export.csv", headers=h).status_code == 403
        assert c.get("/api/priority-queue", headers=h).status_code == 403
        assert c.get("/api/analytics/areas", headers=h).status_code == 403
        assert c.get("/api/reports", headers=h).status_code == 403
        assert c.patch("/api/reports/1", json={"status": "resolved"}, headers=h).status_code == 403
        assert c.delete("/api/reports/1", headers=h).status_code == 403
        assert c.delete("/api/reports/demo", headers=h).status_code == 403
        # citizen credentials must not pass the secret admin login
        ident = data["user"]["identifier"]
        r = c.post("/api/auth/admin-login", json={"identifier": ident, "password": "secret123"})
        assert r.status_code == 403


def test_admin_login_and_citizen_report_flow():
    with TestClient(app) as c:
        _ident, data = _citizen(c)
        h = {"Authorization": f"Bearer {data['token']}"}
        created = c.post("/api/reports", headers=h,
                         files={"file": ("s.png", make_image(), "image/png")},
                         data={"area": "Paldi"})
        assert created.status_code == 201, created.text
        report = created.json()
        assert report["reporter_name"] == "Test Citizen"
        mine = c.get("/api/my/reports", headers=h).json()
        assert any(r["id"] == report["id"] for r in mine)
        # support + comment as citizen
        s = c.post(f"/api/reports/{report['id']}/support",
                   json={"device_token": "device-token-1"}, headers=h)
        assert s.status_code == 200 and s.json()["support_count"] == 1
        cm = c.post(f"/api/reports/{report['id']}/comments",
                    json={"body": "Still there"}, headers=h)
        assert cm.status_code == 201 and cm.json()["author_name"] == "Test Citizen"
        # secret admin login + authority actions
        admin = c.post("/api/auth/admin-login",
                       json={"identifier": "admin", "password": "CivicLens@2026"})
        assert admin.status_code == 200 and admin.json()["user"]["role"] == "admin"
        ah = {"Authorization": f"Bearer {admin.json()['token']}"}
        patched = c.patch(f"/api/reports/{report['id']}",
                          json={"status": "in_progress"}, headers=ah)
        assert patched.status_code == 200 and patched.json()["status"] == "in_progress"
        assert c.get("/api/reports/export.csv", headers=ah).status_code == 200
        assert c.get("/api/priority-queue", headers=ah).status_code == 200
        wrong = c.post("/api/auth/admin-login",
                       json={"identifier": "admin", "password": "nope-nope"})
        assert wrong.status_code == 401


def test_tampered_token_rejected():
    with TestClient(app) as c:
        _ident, data = _citizen(c)
        token = data["token"][:-3] + "abc"
        r = c.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"})
        assert r.status_code == 401
