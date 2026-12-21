import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))

from app.config import CLASSES  # noqa: E402
from app.features import extract_features  # noqa: E402

IMAGE_EXTS = {".jpg", ".jpeg", ".png", ".webp"}


def load_split(split: str):
    """Return (feature_rows, labels, paths) for data/<split>/<class>/*.jpg"""
    from PIL import Image

    X, y, paths = [], [], []
    base = ROOT / "data" / split
    for cls in CLASSES:
        folder = base / cls
        if not folder.exists():
            continue
        for path in sorted(folder.iterdir()):
            if path.suffix.lower() in IMAGE_EXTS:
                with Image.open(path) as img:
                    X.append(extract_features(img))
                y.append(cls)
                paths.append(str(path))
    return X, y, paths


def count_images(split: str) -> dict:
    base = ROOT / "data" / split
    return {
        cls: sum(1 for p in (base / cls).iterdir() if p.suffix.lower() in IMAGE_EXTS)
        if (base / cls).exists() else 0
        for cls in CLASSES
    }
