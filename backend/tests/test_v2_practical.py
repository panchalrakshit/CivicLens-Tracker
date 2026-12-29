"""V2 practical-scaling + rigidity edge cases."""
from conftest import make_image

from app.priority import haversine_m, priority_score, sla_hours


def _img(color=(40, 40, 40), size=(300, 300)):
    return {"file": ("street.png", make_image(color, size), "image/png")}


def _create(client, **data):
    base = {"area": "Navrangpura", "latitude": 23.0339, "longitude": 72.5624,
            "category_override": "pothole"}
    base.update(data)
    r = client.post("/api/reports", files=_img(), data=base)
    assert r.status_code == 201, r.text
    return r.json()


def test_predict_returns_image_quality_warnings(client):
    dark = {"file": ("dark.png", make_image((2, 2, 2), (100, 100)), "image/png")}
    r = client.post("/api/predict", files=dark)
    assert r.status_code == 200
    q = r.json()["quality"]
    assert q["width"] == 100 and q["warnings"]  # small + dark warnings


def test_empty_and_oversized_and_tiny_images_rejected(client):
    assert client.post("/api/predict", files={"file": ("x.png", b"", "image/png")}).status_code == 422
    tiny = {"file": ("x.png", make_image((9, 9, 9), (4, 4)), "image/png")}
    assert client.post("/api/predict", files=tiny).status_code == 422
    big = {"file": ("x.png", b"\x89PNG" + b"0" * (9 * 1024 * 1024), "image/png")}
    assert client.post("/api/predict", files=big).status_code == 413


def test_duplicate_detection_nearby_same_category(client):
    first = _create(client, title="Dup A")
    r = client.get("/api/reports/duplicates", params={
        "category": "pothole", "latitude": 23.0340, "longitude": 72.5625})
    assert r.status_code == 200
    assert any(d["id"] == first["id"] and d["distance_m"] < 300 for d in r.json()["duplicates"])
    far = client.get("/api/reports/duplicates", params={
        "category": "pothole", "latitude": 23.20, "longitude": 72.80})
    assert all(d["id"] != first["id"] for d in far.json()["duplicates"])
    assert client.get("/api/reports/duplicates", params={
        "category": "banana", "latitude": 23.0, "longitude": 72.5}).status_code == 422


def test_create_reports_possible_duplicates_and_priority(client):
    a = _create(client, title="Dup B1")
    b = _create(client, title="Dup B2")
    assert a["id"] in b["possible_duplicate_ids"]
    assert b["duplicate_count"] >= 1
    assert 0 < b["priority_score"] <= 100
    assert b["sla_hours"] == sla_hours(b["severity"])
    assert b["is_overdue"] is False


def test_priority_queue_sorted_and_excludes_resolved(client):
    r = client.get("/api/priority-queue")
    assert r.status_code == 200
    rows = r.json()
    assert all(x["status"] != "resolved" for x in rows)
    scores = [x["priority_score"] for x in rows]
    assert scores == sorted(scores, reverse=True)


def test_status_history_and_resolved_at_lifecycle(client):
    rep = _create(client, title="Lifecycle")
    hist = client.get(f"/api/reports/{rep['id']}/history").json()
    assert hist and hist[0]["to_status"] == "pending"
    r = client.patch(f"/api/reports/{rep['id']}",
                     json={"status": "in_progress", "note": "Crew assigned"})
    assert r.status_code == 200 and r.json()["resolved_at"] is None
    r = client.patch(f"/api/reports/{rep['id']}", json={"status": "resolved"})
    assert r.json()["resolved_at"] is not None
    assert r.json()["priority_score"] == 0
    hist = client.get(f"/api/reports/{rep['id']}/history").json()
    assert [h["to_status"] for h in hist] == ["pending", "in_progress", "resolved"]
    assert hist[1]["note"] == "Crew assigned"
    assert client.get("/api/reports/999999/history").status_code == 404


def test_csv_export(client):
    _create(client, title="Export me")
    r = client.get("/api/reports/export.csv")
    assert r.status_code == 200
    assert "text/csv" in r.headers["content-type"]
    assert "Export me" in r.text and "priority_score" in r.text.splitlines()[0]
    assert client.get("/api/reports/export.csv", params={"status": "banana"}).status_code == 422


def test_area_analytics_and_hotspots(client):
    _create(client, title="Hotspot 1", area="CG Road, Navrangpura", ward="Ward 12")
    _create(client, title="Hotspot 2", area="CG Road, Navrangpura", ward="Ward 12")
    r = client.get("/api/analytics/areas")
    assert r.status_code == 200
    body = r.json()
    assert body["by_area"] and "overdue_reports" in body
    assert body["by_ward"].get("Ward 12", 0) >= 2
    assert isinstance(body["hotspots"], list)


def test_list_sort_filters_and_validation(client):
    assert client.get("/api/reports", params={"sort": "banana"}).status_code == 422
    assert client.get("/api/reports", params={"category": "banana"}).status_code == 422
    assert client.get("/api/reports", params={"status": "banana"}).status_code == 422
    r = client.get("/api/reports", params={"sort": "priority", "area": "Navrangpura"})
    assert r.status_code == 200 and r.json()
    r = client.get("/api/reports", params={"overdue_only": True})
    assert all(x["is_overdue"] for x in r.json())


def test_long_inputs_truncated_not_crash(client):
    rep = _create(client, title="x" * 500, description="y" * 5000, area="z" * 300)
    assert len(rep["title"]) <= 160 and len(rep["description"]) <= 2000


def test_priority_and_distance_units():
    assert haversine_m(23.0339, 72.5624, 23.0339, 72.5624) == 0
    assert 100 < haversine_m(23.0339, 72.5624, 23.0350, 72.5624) < 160
    assert sla_hours(5) == 24 and sla_hours(1) == 168

    class R:
        severity, status = 5, "pending"
        from datetime import datetime, timedelta, timezone
        created_at = datetime.now(timezone.utc) - timedelta(hours=30)
    assert priority_score(R(), duplicate_count=3) > 80
