"""Priority, SLA ageing and duplicate detection — explainable rules.

Priority score (0-100) for unresolved reports:
  severity contributes up to 60 points (severity/5*60),
  age relative to the severity SLA contributes up to 30 points,
  duplicate/nearby corroboration contributes up to 10 points.
Resolved reports score 0. SLA hours by severity reflect a realistic
municipal triage target, not a guarantee.
"""
from __future__ import annotations

import math
from datetime import datetime, timezone

SLA_HOURS = {5: 24, 4: 48, 3: 72, 2: 120, 1: 168}


def _aware(dt: datetime | None) -> datetime | None:
    if dt is None:
        return None
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def age_hours(created_at, now=None) -> float:
    created = _aware(created_at)
    if created is None:
        return 0.0
    now = _aware(now) or datetime.now(timezone.utc)
    return max(0.0, (now - created).total_seconds() / 3600)


def sla_hours(severity: int) -> int:
    return SLA_HOURS.get(int(severity or 1), 168)


def is_overdue(report, now=None) -> bool:
    if getattr(report, "status", "") == "resolved":
        return False
    return age_hours(report.created_at, now) > sla_hours(report.severity)


def priority_score(report, duplicate_count: int = 0, support_count: int = 0, now=None) -> float:
    if getattr(report, "status", "") == "resolved":
        return 0.0
    severity = min(5, max(1, int(report.severity or 1)))
    sev_points = severity / 5 * 60
    age_ratio = age_hours(report.created_at, now) / sla_hours(severity)
    age_points = min(age_ratio, 1.5) / 1.5 * 30
    # Corroboration (nearby duplicates + citizen supports) caps at 10 points.
    corroboration = max(duplicate_count, 0) + max(support_count, 0)
    dup_points = min(corroboration, 10) / 10 * 10
    return round(min(100.0, sev_points + age_points + dup_points), 1)


def haversine_m(lat1, lon1, lat2, lon2) -> float:
    if None in (lat1, lon1, lat2, lon2):
        return float("inf")
    r = 6371000.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(min(1.0, math.sqrt(a)))
