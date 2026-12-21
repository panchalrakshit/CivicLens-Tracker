LABELS = {
    "pothole": "a pothole / damaged road surface",
    "garbage": "garbage accumulation",
    "waterlogging": "waterlogging on the road",
    "broken_streetlight": "a broken / non-functional streetlight",
    "other": "a civic issue",
}


def draft_complaint(category, severity, area="", latitude=None, longitude=None, description=""):
    where = area.strip() or "Ahmedabad"
    coords = ""
    if latitude is not None and longitude is not None:
        coords = f" (GPS: {latitude:.6f}, {longitude:.6f})"
    extra = f"\nAdditional details: {description.strip()}" if description.strip() else ""
    return (
        "To,\nThe Municipal Commissioner,\nAhmedabad Municipal Corporation\n\n"
        f"Subject: Request for urgent attention — {LABELS.get(category, 'civic issue')} at {where}\n\n"
        "Respected Sir/Madam,\n\n"
        f"I wish to report {LABELS.get(category, 'a civic issue')} at {where}{coords}. "
        f"CivicLens Ahmedabad has assessed this issue at severity {severity}/5 based on the "
        "attached photograph. It is causing inconvenience and a potential safety risk to "
        "residents and commuters in the area.\n"
        f"{extra}\n"
        "I request the concerned department to inspect the location and take corrective "
        "action at the earliest. A photograph of the issue is attached with this complaint.\n\n"
        "Thank you.\n\nYours faithfully,\nA concerned citizen of Ahmedabad"
    )
