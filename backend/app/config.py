import os
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parents[2]


def normalise_database_url(raw: str | None) -> str:
    """Return a SQLAlchemy URL.

    Render/Neon/Supabase hand out ``postgres://`` or ``postgresql://``
    URLs; SQLAlchemy needs an explicit driver, so rewrite those to the
    psycopg (v3) dialect. SQLite URLs (local dev/tests) pass through.
    Empty/unset falls back to a local SQLite file.
    """
    url = (raw or "").strip()
    if not url:
        return f"sqlite:///{BASE_DIR / 'civiclens.db'}"
    if url.startswith("postgres://"):
        return "postgresql+psycopg://" + url[len("postgres://"):]
    if url.startswith("postgresql://"):
        return "postgresql+psycopg://" + url[len("postgresql://"):]
    return url


DATABASE_URL = normalise_database_url(os.getenv("DATABASE_URL"))
UPLOAD_DIR = Path(os.getenv("UPLOAD_DIR", BASE_DIR / "uploads"))
MODEL_DIR = Path(os.getenv("MODEL_DIR", BASE_DIR / "ml" / "models"))
MAX_UPLOAD_MB = float(os.getenv("MAX_UPLOAD_MB", "8"))
# Always allow the real deployed frontend + local dev, unioned with any
# CORS_ORIGINS env value (Render blueprint env sync can lag a deploy).
CORS_ORIGINS = sorted(
    {
        origin.strip()
        for origin in os.getenv("CORS_ORIGINS", "").split(",")
        if origin.strip()
    }
    | {
        "https://civiclens-frontend-sz0u.onrender.com",
        "http://localhost:5173",
        "http://127.0.0.1:5173",
    }
)
CLASSES = ["pothole", "garbage", "waterlogging", "broken_streetlight", "other"]

# --- Auth (see .env.example) ---
# Demo defaults exist ONLY for local testing. Change ADMIN_PASSWORD and
# AUTH_SECRET in the environment before any real deployment.
ADMIN_USERNAME = os.getenv("ADMIN_USERNAME", "admin")
ADMIN_PASSWORD = os.getenv("ADMIN_PASSWORD", "CivicLens@2026")
AUTH_SECRET = os.getenv("AUTH_SECRET", "civiclens-dev-secret-change-me")
TOKEN_TTL_HOURS = int(os.getenv("TOKEN_TTL_HOURS", "168"))
