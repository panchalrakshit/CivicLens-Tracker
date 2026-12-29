import io
import os
import sys
import tempfile
from pathlib import Path

# Isolated DB + uploads for tests, set before importing the app.
_tmp = tempfile.mkdtemp(prefix="civiclens-test-")
os.environ["DATABASE_URL"] = f"sqlite:///{_tmp}/test.db"
os.environ["UPLOAD_DIR"] = f"{_tmp}/uploads"
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from app.main import app


@pytest.fixture(scope="module")
def client():
    """Authenticated as the seeded authority admin by default, so the
    pre-auth API tests exercise the admin side. Auth-specific tests use
    fresh TestClients / explicit headers for citizen and guest cases."""
    with TestClient(app) as c:
        r = c.post("/api/auth/admin-login",
                   json={"identifier": "admin", "password": "CivicLens@2026"})
        assert r.status_code == 200, r.text
        c.headers["Authorization"] = f"Bearer {r.json()['token']}"
        yield c


def make_image(color=(90, 90, 90), size=(120, 120), fmt="PNG") -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", size, color).save(buf, format=fmt)
    return buf.getvalue()


@pytest.fixture()
def image_file():
    return {"file": ("street.png", make_image(), "image/png")}
