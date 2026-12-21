import uuid
from pathlib import Path

from fastapi import Depends, FastAPI, File, Form, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from PIL import Image, UnidentifiedImageError
from sqlalchemy import func
from sqlalchemy.orm import Session

from . import models
from .complaint import draft_complaint
from .config import CLASSES, CORS_ORIGINS, MAX_UPLOAD_MB, UPLOAD_DIR
from .db import Base, engine, get_db
from .inference import predict
from .schemas import PredictionOut, ReportOut, ReportPatch
from .seed import seed_demo

ALLOWED_TYPES = {"image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp"}
STATUSES = ["pending", "in_progress", "resolved"]

from contextlib import asynccontextmanager


@asynccontextmanager
async def lifespan(_app):
    Base.metadata.create_all(bind=engine)
    from .db import SessionLocal
    db = SessionLocal()
    try:
        seed_demo(db)
    finally:
        db.close()
    yield


app = FastAPI(title="CivicLens Ahmedabad API", version="1.0.0", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware, allow_origins=CORS_ORIGINS,
    allow_methods=["*"], allow_headers=["*"],
)

UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
app.mount("/uploads", StaticFiles(directory=UPLOAD_DIR), name="uploads")


def to_out(report: models.Report) -> ReportOut:
    out = ReportOut.model_validate(report)
    out.image_url = f"/uploads/{Path(report.image_path).name}" if report.image_path else ""
    return out


async def read_validated_image(file: UploadFile) -> bytes:
    if file.content_type not in ALLOWED_TYPES:
        raise HTTPException(415, "Only JPEG, PNG or WebP images are accepted.")
    data = await file.read()
    if len(data) == 0:
        raise HTTPException(422, "Uploaded file is empty.")
    if len(data) > MAX_UPLOAD_MB * 1024 * 1024:
        raise HTTPException(413, f"Image exceeds {MAX_UPLOAD_MB:g} MB limit.")
    try:
        img = Image.open(__import__("io").BytesIO(data))
        img.verify()
    except (UnidentifiedImageError, Exception):
        raise HTTPException(422, "File is not a valid image.")
    return data


@app.get("/api/health")
def health():
    return {"status": "ok", "service": "civiclens-ahmedabad", "classes": CLASSES}


@app.post("/api/predict", response_model=PredictionOut)
async def predict_image(file: UploadFile = File(...)):
    data = await read_validated_image(file)
    return predict(data)


@app.post("/api/reports", response_model=ReportOut, status_code=201)
async def create_report(
    file: UploadFile = File(...),
    title: str = Form(""),
    description: str = Form(""),
    area: str = Form(""),
    latitude: float | None = Form(None),
    longitude: float | None = Form(None),
    category_override: str | None = Form(None),
    db: Session = Depends(get_db),
):
    if latitude is not None and not (-90 <= latitude <= 90):
        raise HTTPException(422, "Latitude must be between -90 and 90.")
    if longitude is not None and not (-180 <= longitude <= 180):
        raise HTTPException(422, "Longitude must be between -180 and 180.")
    if category_override and category_override not in CLASSES:
        raise HTTPException(422, f"category_override must be one of {CLASSES}.")
    data = await read_validated_image(file)
    result = predict(data)
    category = category_override or result["category"]

    filename = f"{uuid.uuid4().hex}{ALLOWED_TYPES[file.content_type]}"
    (UPLOAD_DIR / filename).write_bytes(data)

    report = models.Report(
        title=title.strip() or f"{category.replace('_', ' ').title()} reported in {area or 'Ahmedabad'}",
        description=description.strip(),
        category=category,
        confidence=result["confidence"],
        severity=result["severity"],
        status="pending",
        latitude=latitude, longitude=longitude, area=area.strip(),
        image_path=filename,
        complaint_text=draft_complaint(category, result["severity"], area, latitude, longitude, description),
        model_source=result["model_source"] + ("+manual-override" if category_override else ""),
        is_demo=False,
    )
    db.add(report)
    db.commit()
    db.refresh(report)
    return to_out(report)


@app.get("/api/reports", response_model=list[ReportOut])
def list_reports(
    category: str | None = None,
    status: str | None = None,
    search: str | None = None,
    min_severity: int | None = Query(None, ge=1, le=5),
    limit: int = Query(100, ge=1, le=500),
    db: Session = Depends(get_db),
):
    q = db.query(models.Report)
    if category:
        q = q.filter(models.Report.category == category)
    if status:
        q = q.filter(models.Report.status == status)
    if min_severity:
        q = q.filter(models.Report.severity >= min_severity)
    if search:
        like = f"%{search}%"
        q = q.filter(
            models.Report.title.ilike(like)
            | models.Report.area.ilike(like)
            | models.Report.description.ilike(like)
        )
    return [to_out(r) for r in q.order_by(models.Report.created_at.desc()).limit(limit).all()]


@app.get("/api/reports/{report_id}", response_model=ReportOut)
def get_report(report_id: int, db: Session = Depends(get_db)):
    report = db.get(models.Report, report_id)
    if not report:
        raise HTTPException(404, "Report not found.")
    return to_out(report)


@app.patch("/api/reports/{report_id}", response_model=ReportOut)
def patch_report(report_id: int, patch: ReportPatch, db: Session = Depends(get_db)):
    report = db.get(models.Report, report_id)
    if not report:
        raise HTTPException(404, "Report not found.")
    for field, value in patch.model_dump(exclude_unset=True).items():
        setattr(report, field, value)
    db.commit()
    db.refresh(report)
    return to_out(report)


@app.delete("/api/reports/demo")
def clear_demo(db: Session = Depends(get_db)):
    deleted = db.query(models.Report).filter(models.Report.is_demo.is_(True)).delete()
    db.commit()
    return {"deleted_demo_reports": deleted}


@app.delete("/api/reports/{report_id}", status_code=204)
def delete_report(report_id: int, db: Session = Depends(get_db)):
    report = db.get(models.Report, report_id)
    if not report:
        raise HTTPException(404, "Report not found.")
    if report.image_path:
        path = UPLOAD_DIR / Path(report.image_path).name
        if path.exists():
            path.unlink()
    db.delete(report)
    db.commit()


@app.get("/api/stats")
def stats(db: Session = Depends(get_db)):
    total = db.query(func.count(models.Report.id)).scalar() or 0
    by_category = dict(
        db.query(models.Report.category, func.count(models.Report.id))
        .group_by(models.Report.category).all()
    )
    by_status = dict(
        db.query(models.Report.status, func.count(models.Report.id))
        .group_by(models.Report.status).all()
    )
    by_severity = {
        str(k): v for k, v in db.query(models.Report.severity, func.count(models.Report.id))
        .group_by(models.Report.severity).all()
    }
    avg_severity = db.query(func.avg(models.Report.severity)).scalar()
    return {
        "total_reports": total,
        "by_category": {c: by_category.get(c, 0) for c in CLASSES},
        "by_status": {s: by_status.get(s, 0) for s in STATUSES},
        "by_severity": {str(i): by_severity.get(str(i), 0) for i in range(1, 6)},
        "average_severity": round(float(avg_severity), 2) if avg_severity else 0,
        "demo_reports": db.query(func.count(models.Report.id))
        .filter(models.Report.is_demo.is_(True)).scalar() or 0,
    }
