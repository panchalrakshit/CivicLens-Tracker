"""Image inference for CivicLens.

Priority order:
1. Trained PyTorch model  (ml/models/model.pt)   — if torch is installed.
2. Trained scikit-learn model (ml/models/model.joblib) — if sklearn/joblib installed.
3. Heuristic baseline — deterministic colour/texture rules, clearly labelled
   as "heuristic-baseline" in every response. It exists so the full app runs
   end-to-end before a dataset is collected; it is NOT a trained model and
   no accuracy is claimed for it. Train a real model with ml/train.py.
"""

from __future__ import annotations

import io
import math
from pathlib import Path

from PIL import Image

from .config import CLASSES, MODEL_DIR
from .severity import compute_severity


def _features(img: Image.Image) -> dict:
    small = img.convert("RGB").resize((96, 96))
    px = list(small.getdata())
    n = len(px)
    brightness = [sum(p) / 3 for p in px]
    dark = sum(1 for b in brightness if b < 55) / n
    bright = sum(1 for b in brightness if b > 200) / n
    mean_b = sum(brightness) / n
    # Blue-dominant pixels (sky/water reflection) and saturation (clutter).
    blue = sum(1 for r, g, b in px if b > r + 18 and b > g + 8) / n
    saturated = 0
    for r, g, b in px:
        mx, mn = max(r, g, b), min(r, g, b)
        if mx > 0 and (mx - mn) / mx > 0.45:
            saturated += 1
    saturated /= n
    # Texture: mean absolute difference between neighbouring pixels.
    w = 96
    diffs = []
    for y in range(0, 96, 4):
        for x in range(0, 95, 4):
            a = brightness[y * w + x]
            diffs.append(abs(a - brightness[y * w + x + 1]))
    texture = (sum(diffs) / len(diffs)) / 255 if diffs else 0.0
    # Lower-half darkness (road surface region where potholes/water sit).
    lower = brightness[48 * w:]
    lower_dark = sum(1 for b in lower if b < 55) / len(lower)
    return {
        "dark": dark, "bright": bright, "mean_brightness": mean_b / 255,
        "blue": blue, "saturated": saturated, "texture": texture,
        "lower_dark": lower_dark,
    }


def _heuristic(img: Image.Image) -> tuple[dict[str, float], list[str], float]:
    f = _features(img)
    scores = {c: 0.05 for c in CLASSES}
    evidence: list[str] = []

    # Waterlogging: reflective blue-grey surface, smooth (low texture) lower half.
    scores["waterlogging"] += 2.2 * f["blue"] + (0.5 if f["texture"] < 0.05 else 0)
    if f["blue"] > 0.12:
        evidence.append("Large blue/reflective surface area, consistent with standing water")
    # Pothole: concentrated dark patch on the road (lower half), rough texture.
    scores["pothole"] += 1.8 * f["lower_dark"] + 1.2 * f["texture"]
    if f["lower_dark"] > 0.25:
        evidence.append("Concentrated dark patch on the road surface")
    # Garbage: high colour saturation + high texture (cluttered mixed waste).
    scores["garbage"] += 1.6 * f["saturated"] + 1.4 * f["texture"]
    if f["saturated"] > 0.18:
        evidence.append("High colour variety and clutter, consistent with mixed waste")
    # Broken streetlight: overall dark scene with small bright spots (night shot).
    if f["mean_brightness"] < 0.28:
        scores["broken_streetlight"] += 0.9 + 1.5 * f["bright"]
        evidence.append("Very dark scene, consistent with a night-time lighting failure")
    # Other/normal: balanced brightness, low clutter.
    scores["other"] += 0.35 + (0.4 if 0.3 < f["mean_brightness"] < 0.75 and f["texture"] < 0.06 else 0)

    total = sum(math.exp(s) for s in scores.values())
    probs = {c: math.exp(s) / total for c, s in scores.items()}
    # Cap baseline confidence: rules should never sound like a trained model.
    top = max(probs, key=probs.get)
    if probs[top] > 0.72:
        excess = probs[top] - 0.72
        probs[top] = 0.72
        others = [c for c in CLASSES if c != top]
        for c in others:
            probs[c] += excess / len(others)
    if not evidence:
        evidence.append("No strong visual signature; classified by overall scene balance")
    area_fraction = max(f["dark"], f["saturated"], f["blue"])
    return probs, evidence, area_fraction


def _try_torch(image_bytes: bytes):
    model_path = MODEL_DIR / "model.pt"
    if not model_path.exists():
        return None
    try:
        import torch
        from torchvision import models, transforms
    except ImportError:
        return None
    model = models.mobilenet_v2(weights=None)
    model.classifier[1] = torch.nn.Linear(model.last_channel, len(CLASSES))
    model.load_state_dict(torch.load(model_path, map_location="cpu"))
    model.eval()
    tf = transforms.Compose([
        transforms.Resize((224, 224)), transforms.ToTensor(),
        transforms.Normalize([0.485, 0.456, 0.406], [0.229, 0.224, 0.225]),
    ])
    img = Image.open(io.BytesIO(image_bytes)).convert("RGB")
    with torch.no_grad():
        probs = torch.softmax(model(tf(img).unsqueeze(0)), dim=1)[0].tolist()
    return {c: float(p) for c, p in zip(CLASSES, probs)}, "pytorch-mobilenetv2"


def _try_sklearn(image_bytes: bytes):
    model_path = MODEL_DIR / "model.joblib"
    if not model_path.exists():
        return None
    try:
        import joblib
    except ImportError:
        return None
    bundle = joblib.load(model_path)
    from .features import extract_features
    img = Image.open(io.BytesIO(image_bytes)).convert("RGB")
    probs = bundle["model"].predict_proba([extract_features(img)])[0]
    return {c: float(p) for c, p in zip(bundle["classes"], probs)}, "sklearn-random-forest"


def image_quality(img: Image.Image) -> dict:
    """Cheap, explainable photo checks shown before submit (never blocking)."""
    w, h = img.size
    small = img.convert("L").resize((96, 96))
    px = list(small.getdata())
    brightness = sum(px) / len(px) / 255 if px else 0.0
    diffs = [abs(px[y * 96 + x] - px[y * 96 + x + 1]) for y in range(96) for x in range(95)]
    blur = round((sum(diffs) / len(diffs)) / 255, 4) if diffs else 0.0
    warnings = []
    if min(w, h) < 240:
        warnings.append("Photo is small/low-resolution — move closer for a clearer result.")
    if brightness < 0.12:
        warnings.append("Photo is very dark — use flash or better light if safe.")
    elif brightness > 0.93:
        warnings.append("Photo looks overexposed — avoid direct glare.")
    if blur < 0.012:
        warnings.append("Photo may be blurry or featureless — hold steady and refocus.")
    return {"width": w, "height": h, "brightness": round(brightness, 3),
            "blur_score": blur, "warnings": warnings}


def predict(image_bytes: bytes) -> dict:
    img = Image.open(io.BytesIO(image_bytes))
    img.verify()
    img = Image.open(io.BytesIO(image_bytes)).convert("RGB")

    result = None
    for loader in (_try_torch, _try_sklearn):
        try:
            result = loader(image_bytes)
        except Exception:
            result = None
        if result:
            break

    if result:
        probs, source = result
        evidence = [f"Prediction from trained model ({source})"]
        area_fraction = _features(img)["dark"]
    else:
        probs, evidence, area_fraction = _heuristic(img)
        source = "heuristic-baseline"

    probs = {c: max(0.0, float(probs.get(c, 0.0))) for c in CLASSES}
    total = sum(probs.values()) or 1.0
    probs = {c: v / total for c, v in probs.items()}
    category = max(probs, key=probs.get)
    confidence = round(float(probs[category]), 4)
    return {
        "category": category,
        "confidence": confidence,
        "severity": compute_severity(category, confidence, area_fraction),
        "model_source": source,
        "probabilities": {c: round(float(probs.get(c, 0.0)), 4) for c in CLASSES},
        "evidence": evidence,
        "quality": image_quality(img),
    }
