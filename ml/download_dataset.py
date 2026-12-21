"""Download the public bootstrap dataset for CivicLens (no account needed).

Sources (see data/SOURCES.md for licences and provenance):
  1. Kaggle "Road Issues Detection Dataset" by programmerrdai (MIT)
     -> pothole (3,348 images) and garbage (1,419 images)
  2. Zenodo "Normal-Pothole-dataset" (CC BY 4.0, DOI 10.5281/zenodo.13334878)
     -> other / normal road (2,500 images; only the needed subset is
        extracted from the cached 494 MB zip)

No good openly-licensed public source was found for `waterlogging` or
`broken_streetlight`, so those classes are NOT populated here. They remain
in the app for manual category correction and must be collected locally
(see data/README.md). The trained model therefore covers 3 classes:
pothole, garbage, other.

Usage (Windows PowerShell, from the project root):
    py ml\\download_dataset.py
    py ml\\download_dataset.py --cap 500 --seed 42

Images land in data/train/<class>/ and data/val/<class>/ (80/20 stratified
split, deduplicated by content hash). Dataset images are gitignored.
Downloads are cached in .dataset-cache/ (also gitignored).
"""

from __future__ import annotations

import argparse
import hashlib
import json
import random
import shutil
import sys
import urllib.request
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / ".dataset-cache"
DATA = ROOT / "data"

KAGGLE_URL = (
    "https://www.kaggle.com/api/v1/datasets/download/"
    "programmerrdai/road-issues-detection-dataset"
)
KAGGLE_MAP = {
    "pothole": "data/Road Issues/Pothole Issues/",
    "garbage": "data/Public Cleanliness + Environmental Issues/"
               "Littering Garbage on Public Places Issues/",
}
ZENODO_URL = (
    "https://zenodo.org/api/records/13334878/files/"
    "Normal%20pothole%20dataset.zip/content"
)
ZENODO_NORMAL_PREFIX = "Neha Pothole and normal dataset/Normal/"
IMAGE_EXTS = {".jpg", ".jpeg", ".png", ".webp"}


def log(msg: str) -> None:
    print(msg, flush=True)


def download(url: str, dest: Path) -> Path:
    if dest.exists() and dest.stat().st_size > 0:
        log(f"Using cached {dest.name} ({dest.stat().st_size / 1e6:.0f} MB)")
        return dest
    CACHE.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_suffix(dest.suffix + ".part")
    log(f"Downloading {url} ...")
    req = urllib.request.Request(url, headers={"User-Agent": "CivicLens-dataset/1.0"})
    with urllib.request.urlopen(req, timeout=300) as resp, open(tmp, "wb") as fh:
        shutil.copyfileobj(resp, fh, length=1024 * 1024)
    tmp.replace(dest)
    log(f"Saved {dest} ({dest.stat().st_size / 1e6:.0f} MB)")
    return dest


def kaggle_images(cap: int, rng: random.Random) -> dict[str, list[tuple[str, bytes]]]:
    """Return {class: [(filename, bytes)]} sampled from the Kaggle zip."""
    zip_path = download(KAGGLE_URL, CACHE / "road-issues.zip")
    out: dict[str, list[tuple[str, bytes]]] = {}
    with zipfile.ZipFile(zip_path) as zf:
        names = zf.namelist()
        for cls, prefix in KAGGLE_MAP.items():
            members = [n for n in names
                       if n.startswith(prefix)
                       and Path(n).suffix.lower() in IMAGE_EXTS]
            rng.shuffle(members)
            picked = []
            for name in members[: cap * 2]:  # headroom for dedupe losses
                picked.append((Path(name).name, zf.read(name)))
                if len(picked) >= cap:
                    break
            out[cls] = picked
            log(f"Kaggle {cls}: {len(picked)} images (of {len(members)} available)")
    return out


def zenodo_normal_images(cap: int, rng: random.Random) -> list[tuple[str, bytes]]:
    """Normal-road images from the Zenodo zip (downloaded once, then cached).

    Note: the zip is 494 MB because it also contains 2,500 pothole images;
    we extract only the normal-road subset we need.
    """
    zip_path = download(ZENODO_URL, CACHE / "zenodo-normal-pothole.zip")
    with zipfile.ZipFile(zip_path) as zf:
        members = [n for n in zf.namelist()
                   if n.startswith(ZENODO_NORMAL_PREFIX)
                   and Path(n).suffix.lower() in IMAGE_EXTS]
        rng.shuffle(members)
        picked = [(Path(n).name, zf.read(n)) for n in members[:cap]]
    log(f"Zenodo other (normal road): {len(picked)} images "
        f"(of {len(members)} available)")
    return picked


def write_split(cls: str, images: list[tuple[str, bytes]],
                rng: random.Random) -> tuple[int, int]:
    """Dedupe by hash, stratified 80/20 split, write to data/{train,val}."""
    seen: set[str] = set()
    unique: list[tuple[str, bytes]] = []
    for name, raw in images:
        digest = hashlib.sha256(raw).hexdigest()
        if digest in seen or len(raw) < 1024:
            continue
        seen.add(digest)
        unique.append((name, raw))
    rng.shuffle(unique)
    n_val = max(1, round(len(unique) * 0.2))
    splits = {"val": unique[:n_val], "train": unique[n_val:]}
    counts = {}
    for split, items in splits.items():
        folder = DATA / split / cls
        folder.mkdir(parents=True, exist_ok=True)
        for old in folder.iterdir():  # clear previous download of this class
            if old.suffix.lower() in IMAGE_EXTS:
                old.unlink()
        for i, (name, raw) in enumerate(items):
            ext = Path(name).suffix.lower() or ".jpg"
            (folder / f"{cls}_{i:04d}{ext}").write_bytes(raw)
        counts[split] = len(items)
    return counts["train"], counts["val"]


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cap", type=int, default=500,
                        help="Max images per class (default 500)")
    parser.add_argument("--seed", type=int, default=42)
    args = parser.parse_args()
    rng = random.Random(args.seed)

    by_class = kaggle_images(args.cap, rng)
    by_class["other"] = zenodo_normal_images(args.cap, rng)

    summary = {}
    for cls in ("pothole", "garbage", "other"):
        train_n, val_n = write_split(cls, by_class[cls], rng)
        summary[cls] = {"train": train_n, "val": val_n}
        log(f"{cls}: train={train_n} val={val_n}")

    for cls in ("waterlogging", "broken_streetlight"):
        log(f"{cls}: 0 images - no openly-licensed public source found; "
            "collect locally (see data/README.md)")

    (DATA / "dataset_summary.json").write_text(json.dumps(
        {"seed": args.seed, "cap_per_class": args.cap, "classes": summary},
        indent=2))
    log("Wrote data/dataset_summary.json")
    log("Next:  py ml\\train.py   then   py ml\\evaluate.py")


if __name__ == "__main__":
    sys.exit(main())
