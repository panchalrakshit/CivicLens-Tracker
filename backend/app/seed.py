"""Clearly-marked demo reports so the dashboard is not empty on first run.
Every row has is_demo=True and can be removed with DELETE /api/reports/demo
(or the "Clear demo data" button in the UI)."""

from .complaint import draft_complaint
from .models import Report

DEMO = [
    ("Large pothole near CG Road junction", "pothole", 0.91, 5, "pending",
     23.0339, 72.5624, "CG Road, Navrangpura"),
    ("Garbage pile behind Maninagar station", "garbage", 0.87, 3, "in_progress",
     22.9965, 72.6024, "Maninagar"),
    ("Waterlogging under Ellis Bridge approach", "waterlogging", 0.89, 5, "pending",
     23.0269, 72.5698, "Ellis Bridge, Paldi"),
    ("Streetlights off on SG Highway service road", "broken_streetlight", 0.84, 4,
     "in_progress", 23.0508, 72.5034, "SG Highway, Bodakdev"),
    ("Pothole cluster near Vastrapur Lake", "pothole", 0.88, 4, "resolved",
     23.0396, 72.5293, "Vastrapur"),
    ("Overflowing bin near Law Garden", "garbage", 0.82, 2, "resolved",
     23.0275, 72.5601, "Law Garden, Ellisbridge"),
    ("Waterlogging at Chandkheda underpass", "waterlogging", 0.9, 5, "pending",
     23.1103, 72.5838, "Chandkheda"),
    ("Broken streetlight, Satellite Road", "broken_streetlight", 0.8, 3, "pending",
     23.0306, 72.5186, "Satellite"),
]


def seed_demo(db) -> int:
    if db.query(Report).count() > 0:
        return 0
    for title, cat, conf, sev, status, lat, lng, area in DEMO:
        db.add(Report(
            title=title, description="Demo report seeded for presentation. Not a real complaint.",
            category=cat, confidence=conf, severity=sev, status=status,
            latitude=lat, longitude=lng, area=area, image_path="",
            complaint_text=draft_complaint(cat, sev, area, lat, lng),
            model_source="demo-seed", is_demo=True,
        ))
    db.commit()
    return len(DEMO)
