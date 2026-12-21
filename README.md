# 🔭 CivicLens Ahmedabad

**AI-based civic issue detection & complaint management** — MCA final-semester project.

A citizen uploads a street photo → CivicLens classifies the issue
(**pothole / garbage / waterlogging / broken streetlight / other**), estimates
**severity (1–5)**, pins it on an **Ahmedabad map**, drafts a formal **complaint
to the Ahmedabad Municipal Corporation**, and tracks it through
**pending → in progress → resolved** on a dashboard with charts, filters and search.

> **Honesty note:** a trained model now exists for 3 of 5 classes
> (`pothole`, `garbage`, `other`) — **91% accuracy on 300 held-out public
> images** (see [`docs/MODEL_RESULTS.md`](docs/MODEL_RESULTS.md) for the full
> report and important caveats: public non-Ahmedabad data, possible
> source-style leakage). No openly-licensed public dataset was found for
> `waterlogging` / `broken_streetlight`, so those classes await local photo
> collection; until a trained model file is present the app falls back to a
> clearly-labelled *heuristic baseline*. Every prediction reports its
> `model_source`. Seeded dashboard reports are marked **DEMO** and can be
> cleared in one click.

## Architecture

```mermaid
flowchart LR
    U[Citizen] -->|photo + location| FE[React + Vite frontend]
    FE -->|REST /api| BE[FastAPI backend]
    BE --> ML[ML inference<br/>trained model or heuristic baseline]
    BE --> DB[(SQLite)]
    BE --> UP[Local uploads/]
    FE --> MAP[Leaflet + OpenStreetMap]
    TRAIN[ml/train.py] -->|model.joblib / model.pt| ML
    DATA[data/train + data/val] --> TRAIN
```

## Tech stack

| Layer | Technology |
|---|---|
| Frontend | React 18, Vite, Leaflet/OpenStreetMap, custom design system (dark/light, responsive) |
| Backend | Python 3.12, FastAPI, SQLAlchemy, SQLite, Pillow |
| ML | scikit-learn RandomForest (lightweight) or PyTorch MobileNetV2 transfer learning |
| Quality | pytest API tests, Vite production build, evaluation script with confusion matrix |

## Quick start

### Backend (terminal 1)

**Windows (PowerShell)** — note: `python3` and `source` are Mac/Linux
commands and do not work in PowerShell; use `py` and the `.ps1` activator:

```powershell
cd backend
py -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```

If PowerShell blocks the activation script, run
`Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass` once, then
activate again. Activation can also be skipped entirely by calling
`.\.venv\Scripts\python.exe -m pip install -r requirements.txt` and
`.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --port 8000`.

**Mac / Linux:**

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```

API docs: http://localhost:8000/docs (the root path `/` intentionally
returns 404; use `/docs` or `/api/health`).

### Frontend (terminal 2, keep the backend terminal open)

```bash
cd frontend
npm install
npm run dev
```

On Windows, if `npm` is not recognised, install Node.js LTS from
nodejs.org, then close and reopen PowerShell before retrying.

Open http://localhost:5173 (Vite proxies `/api` and `/uploads` to the backend).

### Docker (optional)

```bash
docker compose up
```

## Train the real model

Bootstrap dataset (public, licensed — provenance in
[`data/SOURCES.md`](data/SOURCES.md)), then train + evaluate.
**Windows PowerShell** (project root):

```powershell
py -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r ml\requirements-ml.txt
py ml\download_dataset.py     # Kaggle (MIT) + Zenodo (CC BY 4.0), ~1 GB cached
py ml\train.py                # sklearn RandomForest -> ml/models/model.joblib
py ml\evaluate.py             # accuracy, confusion matrix, classification report
```

**Mac / Linux:** same with `python3` and `source .venv/bin/activate`, and
forward slashes in paths. Optional deep learning (needs torch + torchvision):
`python ml/train.py --torch --epochs 15`.

Current measured result: **91% accuracy** (macro F1 0.91) on 300 held-out
public images across pothole/garbage/other — read the caveats in
[`docs/MODEL_RESULTS.md`](docs/MODEL_RESULTS.md) before quoting it.
Adding your own Ahmedabad photos (especially waterlogging and
broken streetlights) into `data/train/<class>/` + `data/val/<class>/`
and re-running train/evaluate is the next improvement step
(guide: [`data/README.md`](data/README.md)).

The backend automatically uses the trained model when present and reports
`model_source` in every prediction, so baseline vs trained is never ambiguous.

## API

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/api/health` | Service status + class list |
| POST | `/api/predict` | Classify one image (multipart `file`) |
| POST | `/api/reports` | Create report (image + title/area/lat/lng/description) |
| GET | `/api/reports` | List; filters `category`, `status`, `search`, `min_severity` |
| GET | `/api/reports/{id}` | Report detail |
| PATCH | `/api/reports/{id}` | Update status/title/description/area |
| DELETE | `/api/reports/{id}` | Delete report + image |
| DELETE | `/api/reports/demo` | Clear seeded demo reports |
| GET | `/api/stats` | Totals by category/status/severity |

Image rules: JPEG/PNG/WebP only, max 8 MB (configurable), content verified with Pillow.

## Severity scoring

Explainable by design (`backend/app/severity.py`): base severity per class
(waterlogging 4, pothole/streetlight 3, garbage 2, other 1) **+1** if model
confidence ≥ 0.85 **+1** if the affected-area heuristic is large, clamped to 1–5.

## Tests

See [`TESTING.md`](TESTING.md) for exact commands and recorded results.

```bash
cd backend && pip install -r requirements-dev.txt && python -m pytest tests -q
cd frontend && npm run build
```

## Screenshots

_Add before final submission:_ dashboard, report-with-AI-result, map view,
report detail with complaint draft. (Run the app, screenshot each screen,
save under `docs/screenshots/` and link them here.)

## Comparison with existing systems

Civic issue reporting already exists in practice. The contribution of
CivicLens is not digitising complaint submission — it is adding AI-based
classification and prioritisation on top of it.

| Feature | AMC Seva (Ahmedabad 311) | Swachhata-MoHUA | SeeClickFix | **CivicLens Ahmedabad** |
|---|---|---|---|---|
| Operator | Ahmedabad Municipal Corporation | Govt. of India (MoHUA) | CivicPlus (used by cities abroad) | This project |
| Report with photo | Yes | Yes | Yes | Yes |
| Location capture | GPS | GPS + landmark | Map pin / address | Map click, pin drag, place search, GPS |
| Category selection | Manual (citizen picks) | Manual (fixed sanitation categories) | Manual (citizen picks) | **Automatic — AI classifies the photo** |
| AI confidence shown | No | No | No | **Yes, with per-class probabilities** |
| Severity / priority score | No | No | No | **Yes, explainable 1–5 score** |
| Formal complaint draft | No | No | No | **Auto-generated, copy/download** |
| Status tracking | Yes | Yes (push updates) | Yes | Yes (pending / in progress / resolved) |
| Analytics dashboard | Internal to AMC | Internal to authorities | Internal to city | **Built in: category, status, severity charts + map** |
| Direct routing to officials | Yes | Yes (ward inspector) | Yes | No — draft for citizen to submit via official channels |

**Research gap / justification:** Existing systems require the citizen to
correctly identify and categorise the problem, and treat every complaint as
equally urgent. Mis-categorisation causes wrong routing and delays, and
without prioritisation, minor issues can be handled before dangerous ones
(e.g. a deep pothole on a main road). CivicLens addresses this by
automatically classifying the issue from the photograph, estimating its
severity, and presenting authorities with a prioritised, map-based view.
AMC's own move towards an AI-powered, photo-based complaint system
(reported in 2026) validates that this direction is where civic grievance
handling is heading.

## Viva talking points

- **Why classification + severity?** Detection alone doesn't prioritise;
  severity turns a photo into a triage decision authorities can act on.
- **Why an "other/normal" class?** Without it, every clean street is forced
  into an issue category — false alarms destroy trust.
- **Baseline vs trained model:** the heuristic baseline keeps the system
  demoable before data collection; `model_source` makes the distinction
  transparent, and the training/evaluation pipeline is fully implemented.
- **Honest evaluation:** accuracy is only quoted from `ml/evaluate.py` on a
  held-out validation set, with a confusion matrix to discuss failure modes
  (e.g. dark pothole vs waterlogging at night).
- **Limitations:** single-label classification (one dominant issue per photo),
  severity is a rule-based estimate, no direct AMC system integration — the
  complaint is a draft for official channels, dataset size/quality bounds accuracy.

## Project structure

```
backend/    FastAPI app (app/), pytest suite (tests/)
frontend/   React + Vite UI (src/App.jsx, components/)
ml/         train.py, evaluate.py, models/
data/       train/ val/ image folders + dataset guide
docs/       SYNOPSIS.md
uploads/    user-uploaded report photos (git-ignored)
```

Synopsis: [`docs/SYNOPSIS.md`](docs/SYNOPSIS.md) · Dataset guide: [`data/README.md`](data/README.md)
