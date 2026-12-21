"""Severity scoring (1 = minor, 5 = urgent).

Logic, kept deliberately explainable for viva:
1. Each class has a base severity reflecting typical public risk
   (waterlogging/pothole affect traffic safety most; a normal street = 1).
2. Higher model confidence adds up to +1 (we trust the issue is real).
3. A large affected-area heuristic (fraction of dark/cluttered pixels,
   0..1 from the inference features) adds up to +1 for widespread issues.
The result is clamped to 1..5.
"""

BASE_SEVERITY = {
    "pothole": 3,
    "garbage": 2,
    "waterlogging": 4,
    "broken_streetlight": 3,
    "other": 1,
}


def compute_severity(category: str, confidence: float, area_fraction: float = 0.0) -> int:
    score = BASE_SEVERITY.get(category, 1)
    if category != "other":
        if confidence >= 0.85:
            score += 1
        if area_fraction >= 0.35:
            score += 1
    return max(1, min(5, score))
