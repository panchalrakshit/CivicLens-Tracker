import csv
import io
import uuid
from collections import Counter, defaultdict
from datetime import datetime, timedelta, timezone
from pathlib import Path

from fastapi import Depends, FastAPI, File, Form, HTTPException, Query, Request, UploadFile
from fastapi.responses import JSONResponse, StreamingResponse
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from PIL import Image, UnidentifiedImageError
from sqlalchemy import func, inspect, text
from sqlalchemy.orm import Session

from . import models
from .complaint import draft_complaint
from .config import CLASSES, CORS_ORIGINS, MAX_UPLOAD_MB, UPLOAD_DIR
from .db import Base, database_dialect, engine, get_db
from .inference import predict
from .priority import age_hours, haversine_m, is_overdue, priority_score, sla_hours
from .auth import (create_token, ensure_admin, hash_password, normalise_identifier,
                   optional_user, require_admin, require_user, valid_identifier,
                   verify_password)
from .schemas import (AuthOut, CommentIn, CommentOut, HistoryOut, LoginIn,
                      PredictionOut, RegisterIn, ReportOut, ReportPatch, SupportIn,
                      SupportOut, UserOut)
from .seed import seed_demo

ALLOWED_TYPES = {"image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp"}
STATUSES = ["pending", "in_progress", "resolved"]

from contextlib import asynccontextmanager


def _migrate():
    """Additive migration so an existing local DB never crashes the app."""
    Base.metadata.create_all(bind=engine)
    insp = inspect(engine)
    if "reports" in insp.get_table_names():
        cols = {c["name"] for c in insp.get_columns("reports")}
        # DATETIME is SQLite-only; Postgres needs TIMESTAMP.
        ts_type = "DATETIME" if engine.dialect.name == "sqlite" else "TIMESTAMP"
        adds = {"ward": "VARCHAR(80) DEFAULT ''", "resolved_at": ts_type,
                "reporter_name": "VARCHAR(80) DEFAULT ''", "user_id": "INTEGER"}
        with engine.begin() as conn:
            for name, ddl in adds.items():
                if name not in cols:
                    conn.execute(text(f"ALTER TABLE reports ADD COLUMN {name} {ddl}"))
    for table in ("supports", "comments"):
        if table in insp.get_table_names():
            cols = {c["name"] for c in insp.get_columns(table)}
            if "user_id" not in cols:
                with engine.begin() as conn:
                    conn.execute(text(f"ALTER TABLE {table} ADD COLUMN user_id INTEGER"))


@asynccontextmanager
async def lifespan(_app):
    _migrate()
    from .db import SessionLocal
    db = SessionLocal()
    try:
        ensure_admin(db)
        seed_demo(db)
    finally:
        db.close()
    yield


app = FastAPI(title="CivicLens Ahmedabad API", version="2.0.0", lifespan=lifespan)


@app.exception_handler(Exception)
async def unhandled(_request: Request, exc: Exception):
    # Never leak a stack trace / crash the client: clean JSON error.
    return JSONResponse(status_code=500, content={"detail": "Something went wrong on the server. Please retry."})
app.add_middleware(
    CORSMiddleware, allow_origins=CORS_ORIGINS,
    allow_methods=["*"], allow_headers=["*"],
)

UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
app.mount("/uploads", StaticFiles(directory=UPLOAD_DIR), name="uploads")


def find_duplicates(db, category, latitude, longitude, radius_m=300, days=14, exclude_id=None):
    if latitude is None or longitude is None or not category:
        return []
    since = datetime.now(timezone.utc) - timedelta(days=days)
    q = (db.query(models.Report)
         .filter(models.Report.category == category,
                 models.Report.status != "resolved",
                 models.Report.latitude.isnot(None),
                 models.Report.longitude.isnot(None)))
    out = []
    for r in q.all():
        if exclude_id and r.id == exclude_id:
            continue
        created = r.created_at if r.created_at.tzinfo else r.created_at.replace(tzinfo=timezone.utc)
        if created < since:
            continue
        dist = haversine_m(latitude, longitude, r.latitude, r.longitude)
        if dist <= radius_m:
            out.append((r, round(dist)))
    return sorted(out, key=lambda x: x[1])


def _counts(db, model, report_ids):
    if not report_ids:
        return {}
    return dict(db.query(model.report_id, func.count(model.id))
                .filter(model.report_id.in_(report_ids))
                .group_by(model.report_id).all())


def to_out(report: models.Report, db: Session | None = None, device_token: str = "", user_id: int | None = None,
           support_count: int | None = None, comment_count: int | None = None,
           distance_m: float | None = None) -> ReportOut:
    out = ReportOut.model_validate(report)
    out.image_url = f"/uploads/{Path(report.image_path).name}" if report.image_path else ""
    out.ward = report.ward or ""
    out.reporter_name = getattr(report, "reporter_name", "") or ""
    dups = find_duplicates(db, report.category, report.latitude, report.longitude,
                           exclude_id=report.id) if db is not None else []
    out.duplicate_count = len(dups)
    out.possible_duplicate_ids = [r.id for r, _ in dups[:10]]
    if db is not None and support_count is None:
        support_count = db.query(func.count(models.Support.id)).filter(
            models.Support.report_id == report.id).scalar() or 0
    if db is not None and comment_count is None:
        comment_count = db.query(func.count(models.Comment.id)).filter(
            models.Comment.report_id == report.id).scalar() or 0
    out.support_count = support_count or 0
    out.comment_count = comment_count or 0
    if db is not None and (device_token or user_id):
        q = db.query(models.Support.id).filter(models.Support.report_id == report.id)
        conds = []
        if device_token:
            conds.append(models.Support.device_token == device_token)
        if user_id:
            conds.append(models.Support.user_id == user_id)
        from sqlalchemy import or_ as _or
        out.supported_by_me = q.filter(_or(*conds)).first() is not None
    out.distance_m = round(distance_m) if distance_m is not None else None
    out.age_hours = round(age_hours(report.created_at), 1)
    out.sla_hours = sla_hours(report.severity)
    out.is_overdue = is_overdue(report)
    out.priority_score = priority_score(report, len(dups), out.support_count)
    return out


def to_outs(rows, db, device_token="", user_id=None):
    ids = [r.id for r in rows]
    supports = _counts(db, models.Support, ids)
    comments = _counts(db, models.Comment, ids)
    return [to_out(r, db, device_token=device_token, user_id=user_id,
                   support_count=supports.get(r.id, 0),
                   comment_count=comments.get(r.id, 0)) for r in rows]


async def read_validated_image(file: UploadFile) -> bytes:
    if file.content_type not in ALLOWED_TYPES:
        raise HTTPException(415, "Only JPEG, PNG or WebP images are accepted.")
    data = await file.read()
    if len(data) == 0:
        raise HTTPException(422, "Uploaded file is empty.")
    if len(data) > MAX_UPLOAD_MB * 1024 * 1024:
        raise HTTPException(413, f"Image exceeds {MAX_UPLOAD_MB:g} MB limit.")
    try:
        img = Image.open(io.BytesIO(data))
        img.verify()
        img = Image.open(io.BytesIO(data))
        if img.width * img.height > 40_000_000:
            raise HTTPException(413, "Image dimensions are too large (max 40 megapixels).")
        if img.width < 8 or img.height < 8:
            raise HTTPException(422, "Image is too small to analyse.")
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(422, "File is not a valid image.")
    return data


@app.get("/api/health")
def health():
    return {"status": "ok", "service": "civiclens-ahmedabad", "classes": CLASSES,
            "database": database_dialect()}


@app.post("/api/auth/register", response_model=AuthOut, status_code=201)
def register(payload: RegisterIn, db: Session = Depends(get_db)):
    identifier = normalise_identifier(payload.identifier)
    if not valid_identifier(identifier):
        raise HTTPException(422, "Enter a valid email address or mobile number.")
    if db.query(models.User).filter(models.User.identifier == identifier).first():
        raise HTTPException(409, "An account with this email/mobile already exists. Please log in.")
    user = models.User(name=payload.name.strip()[:80], identifier=identifier,
                       password_hash=hash_password(payload.password), role="citizen")
    db.add(user)
    db.commit()
    db.refresh(user)
    return AuthOut(token=create_token(user), user=UserOut.model_validate(user))


def _login(payload: LoginIn, db: Session, admin_only: bool = False):
    identifier = normalise_identifier(payload.identifier)
    user = db.query(models.User).filter(models.User.identifier == identifier).first()
    if user is None or not verify_password(payload.password, user.password_hash):
        raise HTTPException(401, "Wrong email/mobile or password.")
    if admin_only and user.role != "admin":
        raise HTTPException(403, "This login is for authority users only.")
    return AuthOut(token=create_token(user), user=UserOut.model_validate(user))


@app.post("/api/auth/login", response_model=AuthOut)
def login(payload: LoginIn, db: Session = Depends(get_db)):
    return _login(payload, db)


@app.post("/api/auth/admin-login", response_model=AuthOut)
def admin_login(payload: LoginIn, db: Session = Depends(get_db)):
    """Secret authority login (revealed discreetly on the same login screen)."""
    return _login(payload, db, admin_only=True)


@app.get("/api/auth/me", response_model=UserOut)
def me(user=Depends(require_user)):
    return UserOut.model_validate(user)


@app.get("/api/my/reports", response_model=list[ReportOut])
def my_reports(user=Depends(require_user), db: Session = Depends(get_db)):
    rows = (db.query(models.Report).filter(models.Report.user_id == user.id)
            .order_by(models.Report.created_at.desc()).all())
    return to_outs(rows, db, user_id=user.id)


@app.post("/api/predict", response_model=PredictionOut)
async def predict_image(file: UploadFile = File(...), user=Depends(require_user)):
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
    ward: str = Form(""),
    reporter_name: str = Form(""),
    user=Depends(require_user),
    db: Session = Depends(get_db),
):
    title, description, area, ward = title.strip()[:160], description.strip()[:2000], area.strip()[:120], ward.strip()[:80]
    reporter_name = reporter_name.strip()[:80]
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
        title=title or f"{category.replace('_', ' ').title()} reported in {area or 'Ahmedabad'}",
        description=description,
        category=category,
        confidence=result["confidence"],
        severity=result["severity"],
        status="pending",
        latitude=latitude, longitude=longitude, area=area, ward=ward,
        reporter_name=reporter_name or user.name,
        user_id=user.id,
        image_path=filename,
        complaint_text=draft_complaint(category, result["severity"], area, latitude, longitude, description),
        model_source=result["model_source"] + ("+manual-override" if category_override else ""),
        is_demo=False,
    )
    db.add(report)
    db.flush()
    db.add(models.StatusHistory(report_id=report.id, from_status="", to_status="pending",
                                note="Report created"))
    db.commit()
    db.refresh(report)
    return to_out(report, db)


@app.get("/api/reports", response_model=list[ReportOut])
def list_reports(
    category: str | None = None,
    status: str | None = None,
    search: str | None = Query(None, max_length=120),
    area: str | None = Query(None, max_length=120),
    min_severity: int | None = Query(None, ge=1, le=5),
    overdue_only: bool = False,
    sort: str = Query("priority", pattern="^(priority|newest|oldest|severity|supported)$"),
    limit: int = Query(100, ge=1, le=500),
    device_token: str = Query("", max_length=80),
    admin=Depends(require_admin),
    db: Session = Depends(get_db),
):
    if category and category not in CLASSES:
        raise HTTPException(422, f"category must be one of {CLASSES}.")
    if status and status not in STATUSES:
        raise HTTPException(422, f"status must be one of {STATUSES}.")
    q = db.query(models.Report)
    if category:
        q = q.filter(models.Report.category == category)
    if status:
        q = q.filter(models.Report.status == status)
    if min_severity:
        q = q.filter(models.Report.severity >= min_severity)
    if area:
        q = q.filter(models.Report.area.ilike(f"%{area}%") | models.Report.ward.ilike(f"%{area}%"))
    if search:
        like = f"%{search}%"
        q = q.filter(
            models.Report.title.ilike(like)
            | models.Report.area.ilike(like)
            | models.Report.description.ilike(like)
        )
    rows = q.all()
    outs = to_outs(rows, db, device_token=device_token)
    if overdue_only:
        outs = [o for o in outs if o.is_overdue]
    if sort == "priority":
        outs.sort(key=lambda o: (-o.priority_score, -o.severity))
    elif sort == "supported":
        outs.sort(key=lambda o: (-o.support_count, -o.priority_score))
    elif sort == "severity":
        outs.sort(key=lambda o: (-o.severity, -o.priority_score))
    elif sort == "oldest":
        outs.sort(key=lambda o: o.created_at)
    else:
        outs.sort(key=lambda o: o.created_at, reverse=True)
    return outs[:limit]


@app.get("/api/feed", response_model=list[ReportOut])
def citizen_feed(
    category: str | None = None,
    status: str | None = None,
    search: str | None = Query(None, max_length=120),
    area: str | None = Query(None, max_length=120),
    sort: str = Query("newest", pattern="^(newest|supported|nearby|priority)$"),
    latitude: float | None = Query(None, ge=-90, le=90),
    longitude: float | None = Query(None, ge=-180, le=180),
    radius_m: int = Query(5000, ge=100, le=50000),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0, le=10000),
    device_token: str = Query("", max_length=80),
    viewer=Depends(optional_user),
    db: Session = Depends(get_db),
):
    """Citizen social feed: newest / most supported / nearby, paginated."""
    if category and category not in CLASSES:
        raise HTTPException(422, f"category must be one of {CLASSES}.")
    if status and status not in STATUSES:
        raise HTTPException(422, f"status must be one of {STATUSES}.")
    q = db.query(models.Report)
    if category:
        q = q.filter(models.Report.category == category)
    if status:
        q = q.filter(models.Report.status == status)
    if area:
        q = q.filter(models.Report.area.ilike(f"%{area}%") | models.Report.ward.ilike(f"%{area}%"))
    if search:
        like = f"%{search}%"
        q = q.filter(models.Report.title.ilike(like) | models.Report.area.ilike(like)
                     | models.Report.description.ilike(like))
    rows = q.all()
    distances = {}
    if sort == "nearby":
        if latitude is None or longitude is None:
            raise HTTPException(422, "Nearby sorting needs latitude and longitude.")
        kept = []
        for r in rows:
            if r.latitude is None or r.longitude is None:
                continue
            d = haversine_m(latitude, longitude, r.latitude, r.longitude)
            if d <= radius_m:
                distances[r.id] = d
                kept.append(r)
        rows = kept
    outs = to_outs(rows, db, device_token=device_token, user_id=viewer.id if viewer else None)
    for o in outs:
        if o.id in distances:
            o.distance_m = round(distances[o.id])
    if sort == "supported":
        outs.sort(key=lambda o: o.created_at, reverse=True)
        outs.sort(key=lambda o: -o.support_count)
    elif sort == "nearby":
        outs.sort(key=lambda o: o.distance_m if o.distance_m is not None else 1e12)
    elif sort == "priority":
        outs.sort(key=lambda o: (-o.priority_score, -o.severity))
    else:
        outs.sort(key=lambda o: o.created_at, reverse=True)
    return outs[offset:offset + limit]


@app.post("/api/reports/{report_id}/support", response_model=SupportOut)
def support_report(report_id: int, payload: SupportIn, user=Depends(require_user),
                   db: Session = Depends(get_db)):
    """'I see this too' — idempotent per citizen account."""
    if not db.get(models.Report, report_id):
        raise HTTPException(404, "Report not found.")
    token = f"user:{user.id}"
    existing = db.query(models.Support).filter(
        models.Support.report_id == report_id,
        models.Support.user_id == user.id).first()
    if not existing:
        db.add(models.Support(report_id=report_id, device_token=token, user_id=user.id))
        db.commit()
    count = db.query(func.count(models.Support.id)).filter(
        models.Support.report_id == report_id).scalar() or 0
    return SupportOut(report_id=report_id, support_count=count, supported_by_me=True)


@app.delete("/api/reports/{report_id}/support", response_model=SupportOut)
def unsupport_report(report_id: int, device_token: str = Query("", max_length=80),
                     user=Depends(require_user), db: Session = Depends(get_db)):
    if not db.get(models.Report, report_id):
        raise HTTPException(404, "Report not found.")
    db.query(models.Support).filter(
        models.Support.report_id == report_id,
        models.Support.user_id == user.id).delete()
    db.commit()
    count = db.query(func.count(models.Support.id)).filter(
        models.Support.report_id == report_id).scalar() or 0
    return SupportOut(report_id=report_id, support_count=count, supported_by_me=False)


@app.get("/api/reports/{report_id}/comments", response_model=list[CommentOut])
def list_comments(report_id: int, limit: int = Query(100, ge=1, le=500),
                  db: Session = Depends(get_db)):
    if not db.get(models.Report, report_id):
        raise HTTPException(404, "Report not found.")
    return (db.query(models.Comment)
            .filter(models.Comment.report_id == report_id)
            .order_by(models.Comment.created_at.asc(), models.Comment.id.asc())
            .limit(limit).all())


@app.post("/api/reports/{report_id}/comments", response_model=CommentOut, status_code=201)
def add_comment(report_id: int, payload: CommentIn, user=Depends(require_user),
                db: Session = Depends(get_db)):
    if not db.get(models.Report, report_id):
        raise HTTPException(404, "Report not found.")
    body = payload.body.strip()
    if not body:
        raise HTTPException(422, "Comment cannot be empty.")
    comment = models.Comment(report_id=report_id, user_id=user.id,
                             author_name=user.name or "Citizen",
                             body=body[:500])
    db.add(comment)
    db.commit()
    db.refresh(comment)
    return comment


@app.get("/api/reports/duplicates")
def duplicates(category: str, latitude: float, longitude: float,
               radius_m: int = Query(300, ge=10, le=5000),
               days: int = Query(14, ge=1, le=365),
               db: Session = Depends(get_db)):
    if category not in CLASSES:
        raise HTTPException(422, f"category must be one of {CLASSES}.")
    if not (-90 <= latitude <= 90 and -180 <= longitude <= 180):
        raise HTTPException(422, "Invalid coordinates.")
    found = find_duplicates(db, category, latitude, longitude, radius_m, days)
    return {"count": len(found), "radius_m": radius_m, "days": days,
            "duplicates": [{"id": r.id, "title": r.title, "area": r.area,
                            "severity": r.severity, "status": r.status,
                            "distance_m": d,
                            "created_at": r.created_at.isoformat()} for r, d in found]}


@app.get("/api/reports/export.csv")
def export_csv(category: str | None = None, status: str | None = None,
               admin=Depends(require_admin), db: Session = Depends(get_db)):
    if category and category not in CLASSES:
        raise HTTPException(422, f"category must be one of {CLASSES}.")
    if status and status not in STATUSES:
        raise HTTPException(422, f"status must be one of {STATUSES}.")
    q = db.query(models.Report)
    if category:
        q = q.filter(models.Report.category == category)
    if status:
        q = q.filter(models.Report.status == status)
    rows = q.order_by(models.Report.created_at.desc()).all()
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(["id", "title", "category", "severity", "priority_score", "status",
                "area", "ward", "latitude", "longitude", "confidence", "model_source",
                "support_count", "comment_count", "reporter_name",
                "is_demo", "is_overdue", "created_at", "resolved_at", "description"])
    for r in rows:
        o = to_out(r, db)
        w.writerow([r.id, r.title, r.category, r.severity, o.priority_score, r.status,
                    r.area, r.ward or "", r.latitude, r.longitude, r.confidence,
                    r.model_source, o.support_count, o.comment_count, o.reporter_name,
                    r.is_demo, o.is_overdue,
                    r.created_at.isoformat() if r.created_at else "",
                    r.resolved_at.isoformat() if r.resolved_at else "", r.description])
    buf.seek(0)
    return StreamingResponse(iter([buf.getvalue()]), media_type="text/csv",
        headers={"Content-Disposition": "attachment; filename=civiclens-reports.csv"})


@app.get("/api/priority-queue", response_model=list[ReportOut])
def priority_queue(limit: int = Query(20, ge=1, le=200), admin=Depends(require_admin),
                   db: Session = Depends(get_db)):
    rows = db.query(models.Report).filter(models.Report.status != "resolved").all()
    outs = sorted((to_out(r, db) for r in rows),
                  key=lambda o: (-o.priority_score, -o.severity))
    return outs[:limit]


@app.get("/api/analytics/areas")
def area_analytics(admin=Depends(require_admin), db: Session = Depends(get_db)):
    rows = db.query(models.Report).all()
    by_area = Counter((r.area or "Ahmedabad").split(",")[-1].strip() or "Ahmedabad" for r in rows)
    by_ward = Counter(r.ward for r in rows if r.ward)
    open_by_area = Counter((r.area or "Ahmedabad").split(",")[-1].strip()
                           for r in rows if r.status != "resolved")
    overdue = sum(1 for r in rows if is_overdue(r))
    # Hotspots: ~500 m grid cells with 2+ open reports.
    cells = defaultdict(list)
    for r in rows:
        if r.status != "resolved" and r.latitude is not None and r.longitude is not None:
            cells[(round(r.latitude, 3), round(r.longitude, 3))].append(r)
    hotspots = [{"latitude": k[0], "longitude": k[1], "open_reports": len(v),
                 "max_severity": max(x.severity for x in v),
                 "areas": sorted({x.area for x in v if x.area})[:3],
                 "categories": dict(Counter(x.category for x in v))}
                for k, v in cells.items() if len(v) >= 2]
    hotspots.sort(key=lambda h: -h["open_reports"])
    resolved = [r for r in rows if r.status == "resolved" and r.resolved_at and r.created_at]
    avg_resolution_h = None
    if resolved:
        vals = []
        for r in resolved:
            a = r.created_at if r.created_at.tzinfo else r.created_at.replace(tzinfo=timezone.utc)
            b = r.resolved_at if r.resolved_at.tzinfo else r.resolved_at.replace(tzinfo=timezone.utc)
            vals.append(max(0.0, (b - a).total_seconds() / 3600))
        avg_resolution_h = round(sum(vals) / len(vals), 1)
    return {"by_area": dict(by_area.most_common(15)),
            "open_by_area": dict(open_by_area.most_common(15)),
            "by_ward": dict(by_ward.most_common(15)),
            "overdue_reports": overdue,
            "hotspots": hotspots[:10],
            "average_resolution_hours": avg_resolution_h}


@app.get("/api/reports/{report_id}/history", response_model=list[HistoryOut])
def report_history(report_id: int, db: Session = Depends(get_db)):
    if not db.get(models.Report, report_id):
        raise HTTPException(404, "Report not found.")
    return (db.query(models.StatusHistory)
            .filter(models.StatusHistory.report_id == report_id)
            .order_by(models.StatusHistory.id).all())


@app.get("/api/reports/{report_id}", response_model=ReportOut)
def get_report(report_id: int, device_token: str = Query("", max_length=80),
               viewer=Depends(optional_user), db: Session = Depends(get_db)):
    report = db.get(models.Report, report_id)
    if not report:
        raise HTTPException(404, "Report not found.")
    return to_out(report, db, device_token=device_token,
                  user_id=viewer.id if viewer else None)


@app.patch("/api/reports/{report_id}", response_model=ReportOut)
def patch_report(report_id: int, patch: ReportPatch, admin=Depends(require_admin),
                 db: Session = Depends(get_db)):
    report = db.get(models.Report, report_id)
    if not report:
        raise HTTPException(404, "Report not found.")
    data = patch.model_dump(exclude_unset=True)
    note = data.pop("note", None) or ""
    old_status = report.status
    for field, value in data.items():
        if value is not None:
            setattr(report, field, value.strip() if isinstance(value, str) else value)
    if data.get("status") and data["status"] != old_status:
        db.add(models.StatusHistory(report_id=report.id, from_status=old_status,
                                    to_status=data["status"], note=note[:300]))
        report.resolved_at = datetime.now(timezone.utc) if data["status"] == "resolved" else None
    db.commit()
    db.refresh(report)
    return to_out(report, db)


@app.delete("/api/reports/demo")
def clear_demo(admin=Depends(require_admin), db: Session = Depends(get_db)):
    demo_ids = [r.id for r in db.query(models.Report.id)
                .filter(models.Report.is_demo.is_(True)).all()]
    if demo_ids:
        db.query(models.Support).filter(models.Support.report_id.in_(demo_ids)).delete(synchronize_session=False)
        db.query(models.Comment).filter(models.Comment.report_id.in_(demo_ids)).delete(synchronize_session=False)
        db.query(models.StatusHistory).filter(models.StatusHistory.report_id.in_(demo_ids)).delete(synchronize_session=False)
    deleted = db.query(models.Report).filter(models.Report.is_demo.is_(True)).delete()
    db.commit()
    return {"deleted_demo_reports": deleted}


@app.delete("/api/reports/{report_id}", status_code=204)
def delete_report(report_id: int, admin=Depends(require_admin),
                  db: Session = Depends(get_db)):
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
        "overdue_reports": sum(1 for r in db.query(models.Report).all() if is_overdue(r)),
        "demo_reports": db.query(func.count(models.Report.id))
        .filter(models.Report.is_demo.is_(True)).scalar() or 0,
    }
