"""Colour-histogram + texture features shared by the sklearn training
pipeline (ml/train.py) and inference, so train/serve features always match."""

from PIL import Image


def extract_features(img: Image.Image) -> list[float]:
    small = img.convert("RGB").resize((64, 64))
    px = list(small.getdata())
    n = len(px)
    feats: list[float] = []
    # 4-bin histogram per channel (12 features).
    for ch in range(3):
        bins = [0, 0, 0, 0]
        for p in px:
            bins[min(3, p[ch] // 64)] += 1
        feats.extend(b / n for b in bins)
    brightness = [sum(p) / 3 for p in px]
    feats.append(sum(brightness) / n / 255)
    feats.append(sum(1 for b in brightness if b < 55) / n)
    feats.append(sum(1 for b in brightness if b > 200) / n)
    feats.append(sum(1 for r, g, b in px if b > r + 18 and b > g + 8) / n)
    sat = sum(1 for r, g, b in px if max(r, g, b) > 0 and (max(r, g, b) - min(r, g, b)) / max(r, g, b) > 0.45)
    feats.append(sat / n)
    w = 64
    diffs = [abs(brightness[y * w + x] - brightness[y * w + x + 1])
             for y in range(0, 64, 2) for x in range(0, 63, 2)]
    feats.append((sum(diffs) / len(diffs)) / 255 if diffs else 0.0)
    return feats
