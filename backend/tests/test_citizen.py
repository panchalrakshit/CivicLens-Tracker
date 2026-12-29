"""Citizen side: feed, support (idempotent per account), comments, nearby."""
import io
import uuid

from PIL import Image


def _img():
    buf = io.BytesIO()
    Image.new("RGB", (120, 120), (70, 70, 70)).save(buf, format="PNG")
    return buf.getvalue()


def _create(client, title="Citizen feed pothole", area="Navrangpura", lat=23.0339, lng=72.5624):
    r = client.post("/api/reports",
                    files={"file": ("s.png", _img(), "image/png")},
                    data={"title": title, "area": area, "latitude": lat, "longitude": lng,
                          "reporter_name": "Test Citizen"})
    assert r.status_code == 201, r.text
    return r.json()


def test_feed_newest_supported_pagination_and_counts(client):
    a = _create(client, title="Feed older issue")
    b = _create(client, title="Feed newer issue", area="Maninagar", lat=22.9965, lng=72.6024)
    assert a["reporter_name"] == "Test Citizen"
    assert a["support_count"] == 0 and a["comment_count"] == 0
    client.post(f"/api/reports/{a['id']}/support", json={"device_token": "device-token-1"})
    other = client.post("/api/auth/register", json={
        "name": "Second Citizen",
        "identifier": f"second-{uuid.uuid4().hex[:8]}@example.com",
        "password": "secret123"}).json()
    client.post(f"/api/reports/{a['id']}/support", json={"device_token": "device-token-2"},
                headers={"Authorization": f"Bearer {other['token']}"})

    feed = client.get("/api/feed", params={"sort": "supported", "limit": 5}).json()
    ids = [x["id"] for x in feed]
    assert a["id"] in ids
    top = next(x for x in feed if x["id"] == a["id"])
    assert top["support_count"] == 2

    page = client.get("/api/feed", params={"sort": "newest", "limit": 1, "offset": 0}).json()
    assert len(page) == 1
    assert client.get("/api/feed", params={"category": "bogus"}).status_code == 422
    assert client.get("/api/feed", params={"sort": "nearby"}).status_code == 422


def test_support_idempotent_toggle_and_validation(client):
    rep = _create(client, title="Support me")
    url = f"/api/reports/{rep['id']}/support"
    r1 = client.post(url, json={"device_token": "device-abc-123"})
    assert r1.status_code == 200 and r1.json()["support_count"] == 1
    assert r1.json()["supported_by_me"] is True
    r2 = client.post(url, json={"device_token": "device-abc-123"})
    assert r2.json()["support_count"] == 1  # idempotent, no double count
    got = client.get(f"/api/reports/{rep['id']}",
                     params={}).json()
    assert got["support_count"] == 1
    feed = client.get("/api/feed", params={"device_token": "device-abc-123"}).json()
    mine = next(x for x in feed if x["id"] == rep["id"])
    assert mine["supported_by_me"] is True

    r3 = client.delete(url, params={"device_token": "device-abc-123"})
    assert r3.json()["support_count"] == 0 and r3.json()["supported_by_me"] is False
    assert client.post(url, json={"device_token": "short"}).status_code == 422
    assert client.post("/api/reports/999999/support",
                       json={"device_token": "device-abc-123"}).status_code == 404


def test_comments_add_list_validation(client):
    rep = _create(client, title="Comment here")
    url = f"/api/reports/{rep['id']}/comments"
    assert client.get(url).json() == []
    r = client.post(url, json={"author_name": "Priya", "body": "Saw this today near the gate."})
    assert r.status_code == 201, r.text
    assert r.json()["author_name"] == "Authority Admin"  # account name wins
    client.post(url, json={"body": "Second comment"})
    rows = client.get(url).json()
    assert [c["body"] for c in rows] == ["Saw this today near the gate.", "Second comment"]
    assert rows[1]["author_name"] == "Authority Admin"
    assert client.post(url, json={"body": "   "}).status_code == 422
    assert client.post(url, json={"body": "x" * 501}).status_code == 422
    assert client.get("/api/reports/999999/comments").status_code == 404
    feed = client.get("/api/feed").json()
    mine = next(x for x in feed if x["id"] == rep["id"])
    assert mine["comment_count"] == 2


def test_feed_nearby_radius(client):
    near = _create(client, title="Nearby issue", lat=23.0340, lng=72.5625)
    _create(client, title="Far issue", area="Chandkheda", lat=23.1103, lng=72.5838)
    rows = client.get("/api/feed", params={
        "sort": "nearby", "latitude": 23.0339, "longitude": 72.5624, "radius_m": 1000}).json()
    ids = [x["id"] for x in rows]
    assert near["id"] in ids
    mine = next(x for x in rows if x["id"] == near["id"])
    assert mine["distance_m"] is not None and mine["distance_m"] < 100
    assert all((x["distance_m"] or 0) <= 1000 for x in rows)
