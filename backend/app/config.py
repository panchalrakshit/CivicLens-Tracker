import os
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parents[2]
DATABASE_URL = os.getenv("DATABASE_URL", f"sqlite:///{BASE_DIR / 'civiclens.db'}")
UPLOAD_DIR = Path(os.getenv("UPLOAD_DIR", BASE_DIR / "uploads"))
MODEL_DIR = Path(os.getenv("MODEL_DIR", BASE_DIR / "ml" / "models"))
MAX_UPLOAD_MB = float(os.getenv("MAX_UPLOAD_MB", "8"))
CORS_ORIGINS = os.getenv(
    "CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173"
).split(",")
CLASSES = ["pothole", "garbage", "waterlogging", "broken_streetlight", "other"]
