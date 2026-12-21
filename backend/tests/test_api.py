from conftest import make_image

from app.severity import compute_severity


def test_health(client):
    r = client.get("/api/health")
    assert r.status_code == 200
    assert r.json()["status"] == "ok"
    assert "pothole" in r.json()["classes"]


def test_predict_valid_image(client, image_file):
    r = client.post("/api/predict", files=image_file)
    assert r.status_code == 200
    body = r.json()
    assert body["category"] in ["pothole", "garbage", "waterlogging", "broken_streetlight", "other"]
    assert 0 <= body["confidence"] <= 1
    assert 1 <= body["severity"] <= 5
    assert abs(sum(body["probabilities"].values()) - 1.0) < 0.01


def test_predict_rejects_non_image(client):
    r = client.post("/api/predict", files={"file": ("x.txt", b"hello", "text/plain")})
    assert r.status_code == 415


def test_predict_rejects_corrupt_image(client):
    r = client.post("/api/predict", files={"file": ("x.png", b"not-an-image", "image/png")})
    assert r.status_code == 422


def test_create_and_fetch_report(client, image_file):
    r = client.post(
        "/api/reports",
        files=image_file,
        data={"title": "Test pothole", "area": "Navrangpura",
              "latitude": 23.0339, "longitude": 72.5624},
    )
    assert r.status_code == 201, r.text
    report = r.json()
    assert report["status"] == "pending"
    assert "Ahmedabad Municipal Corporation" in report["complaint_text"]
    assert report["image_url"].startswith("/uploads/")

    fetched = client.get(f"/api/reports/{report['id']}")
    assert fetched.status_code == 200
    assert fetched.json()["title"] == "Test pothole"


def test_create_report_bad_coordinates(client, image_file):
    r = client.post("/api/reports", files=image_file, data={"latitude": 999})
    assert r.status_code == 422


def test_patch_status_and_invalid_status(client, image_file):
    created = client.post("/api/reports", files=image_file, data={"area": "Paldi"}).json()
    r = client.patch(f"/api/reports/{created['id']}", json={"status": "in_progress"})
    assert r.status_code == 200
    assert r.json()["status"] == "in_progress"
    bad = client.patch(f"/api/reports/{created['id']}", json={"status": "banana"})
    assert bad.status_code == 422


def test_list_filters_and_search(client):
    r = client.get("/api/reports", params={"status": "pending"})
    assert r.status_code == 200
    assert all(x["status"] == "pending" for x in r.json())
    r = client.get("/api/reports", params={"search": "Navrangpura"})
    assert any("Navrangpura" in x["area"] for x in r.json())


def test_stats_shape(client):
    r = client.get("/api/stats")
    assert r.status_code == 200
    body = r.json()
    assert body["total_reports"] >= 1
    assert set(body["by_status"]) == {"pending", "in_progress", "resolved"}
    assert sum(body["by_category"].values()) == body["total_reports"]


def test_missing_report_404(client):
    assert client.get("/api/reports/999999").status_code == 404


def test_clear_demo(client):
    r = client.delete("/api/reports/demo")
    assert r.status_code == 200
    assert r.json()["deleted_demo_reports"] >= 0
    stats = client.get("/api/stats").json()
    assert stats["demo_reports"] == 0


def test_severity_logic():
    assert compute_severity("other", 0.99, 0.9) == 1
    assert compute_severity("waterlogging", 0.9, 0.5) == 5
    assert compute_severity("garbage", 0.5, 0.0) == 2
    assert 1 <= compute_severity("pothole", 0.0, 0.0) <= 5
