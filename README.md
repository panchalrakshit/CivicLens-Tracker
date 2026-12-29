# 🔭 CivicLens Ahmedabad

**AI-based civic issue detection & complaint management** — MCA final-semester project.

🌐 **Live demo:** https://civiclens-frontend-sz0u.onrender.com
(backend API: https://civiclens-backend-ueeo.onrender.com — free tier, so
the first load after a break can take ~1 minute to wake; data resets on
redeploy. See [`DEPLOY.md`](DEPLOY.md).)

A citizen uploads a street photo → CivicLens classifies the issue
(**pothole / garbage / waterlogging / broken streetlight / other**), estimates
**severity (1–5)**, pins it on an **Ahmedabad map**, drafts a formal **complaint
to the Ahmedabad Municipal Corporation**, and tracks it through
**Reported → In progress → Resolved**. The app has **two sides**: a
social-media-style **citizen side** (feed, map, easy reporting, support
and comments, no dashboard jargon) and an **authority side** (dashboard,
priority queue, analytics, triage and CSV export), separated by real
**login + role bifurcation**, presented as a **responsive web app
(installable PWA)** — full website layout on desktop/tablet, mobile-app
experience (bottom tab bar, splash/login screens) on phones.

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
| Frontend | React 18, Vite, Leaflet/OpenStreetMap, premium editorial design system (porcelain / ink / cobalt / lime, responsive) |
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
| POST | `/api/auth/register` | Citizen account (name + email/mobile + password) |
| POST | `/api/auth/login` | Citizen (or admin) login → signed token |
| POST | `/api/auth/admin-login` | Secret authority login (admin role only) |
| GET | `/api/auth/me` | Current user from token |
| GET | `/api/my/reports` | Logged-in citizen's own reports |
| POST | `/api/predict` | Classify one image (login required) |
| POST | `/api/reports` | Create report (image + title/area/lat/lng/description) |
| GET | `/api/reports` | Authority list (admin only); filters `category`, `status`, `search`, `min_severity` |
| GET | `/api/reports/{id}` | Report detail |
| PATCH | `/api/reports/{id}` | Update status/title/description/area (admin only) |
| DELETE | `/api/reports/{id}` | Delete report + image (admin only) |
| DELETE | `/api/reports/demo` | Clear seeded demo reports (admin only) |
| GET | `/api/stats` | Totals by category/status/severity + overdue count |
| GET | `/api/reports/duplicates` | Nearby same-category open reports (`category`, `latitude`, `longitude`, `radius_m`, `days`) |
| GET | `/api/reports/export.csv` | CSV export (admin only; optional `category`/`status` filters) |
| GET | `/api/priority-queue` | Open reports ranked by priority score (admin only) |
| GET | `/api/analytics/areas` | Area/ward analytics, hotspots, overdue, avg resolution time (admin only) |
| GET | `/api/reports/{id}/history` | Append-only status-change history |
| GET | `/api/feed` | Citizen feed; `sort=newest\|supported\|nearby\|priority`, category/status/search/area filters, `limit`/`offset`, nearby needs `latitude`/`longitude`/`radius_m` |
| POST / DELETE | `/api/reports/{id}/support` | “I see this too” corroboration (login required, idempotent per account) |
| GET / POST | `/api/reports/{id}/comments` | Comments (posting needs login; author = account name, max 500 chars) |

Image rules: JPEG/PNG/WebP only, max 8 MB (configurable), content verified with Pillow.

## Login, roles & the two sides (citizen + authority)

The app opens on a **login screen** (same screen for everyone):

- **Citizens** create an account with name + email or mobile number +
  password, then log in. Passwords are hashed (PBKDF2); sessions use
  HMAC-signed tokens verified server-side. Citizen login lands in the
  citizen app: feed, map, reporting, support, comments and **My Reports**
  tied to the account (older device-saved reports still show too).
- **Guests** can tap **"Continue as guest"** to browse the feed and map
  with no account. Reporting, supporting, commenting and My Reports ask
  for login — ease of access without anonymous spam.
- **Secret authority login:** on the same login screen, tap the discreet
  **"Authority access"** link at the bottom (or tap the CivicLens logo
  5 times) to reveal the authority form. Only the admin account passes
  (`POST /api/auth/admin-login`); citizen credentials get 403. Admin
  login lands on the authority dashboard, with one tap back to the
  citizen feed. Logout returns to the login screen; expired sessions
  are handled gracefully.

**Demo admin login (local testing only):** username `admin`, password
`CivicLens@2026`. The admin account is seeded/synced at startup from
`ADMIN_USERNAME` / `ADMIN_PASSWORD` environment variables (see
`.env.example`). ⚠️ **Change `ADMIN_PASSWORD` and `AUTH_SECRET` in the
environment before any real deployment** — never commit a real `.env`.

Role enforcement is server-side, not just hidden buttons: authority
endpoints (report list/triage, status change, delete, CSV export,
priority queue, area analytics, demo clearing) require an admin token
(citizens get 403, guests 401); reporting/predict/support/comments
require a logged-in user; feed/map/stats browsing stays public.

**Citizen side (no dashboard):** a social-media-style feed of civic
issues — photo-first cards with reporter, area, time ago,
category/status/severity chips, AI confidence and a
Reported → In progress → Resolved progress bar. A **Feed | Map** toggle
shows the same issues as map pins. Stories-style category chips, search,
status filter, newest/most-supported/near-me sorting (geolocation with a
graceful fallback), skeleton loading and big tap targets throughout.
Citizens can tap **"I see this too"** to support an issue (one per
account, raises priority), comment, share, copy/download the AMC
complaint draft, report a new issue in under a minute (photo + AI + map
pin, duplicate warning, image-quality warnings, offline draft), and
track their reports in **My Reports**. Bottom tab bar: Feed ·
My Reports · **＋ Report** · Help · Profile.

**Authority side (admin login only):** dashboard charts, priority/SLA
queue, area/ward analytics and hotspots, triage sorting/filters, status
management with history, CSV export and demo-data clearing. Citizens
never see this jargon.

## Responsive layout + PWA

One codebase, three layouts — exact same functionality at every size:

- **Desktop (≥1024 px):** normal full website — wide container
  (~1400 px, 4 vw margins), top navigation bar (citizen: Feed & Map ·
  My Reports · Help · Report; authority: Dashboard · Triage · Citizen
  Feed · Report), 3-column citizen feed and report grids, full-width
  hero stage, dashboard charts/analytics in grids, wide priority queue,
  two-column report form (photo/details left, sticky AI panel right),
  split hero + login card, wide footer. No phone frame.
- **Tablet (768–1023 px):** 2-column feed/report/chart grids, adapted
  top navigation, centred login card.
- **Mobile (<768 px):** mobile-app experience — single-column feed,
  bottom tab bar with centre **＋ Report**, app-style stacked login,
  splash loader, safe-area padding and ≥44 px touch targets, no
  horizontal overflow at 360–430 px widths.

The secret authority access ("Authority access" link, or tap the logo
5 times on the login screen) works at every size.

It remains an **installable PWA** (installed on a phone it uses the mobile layout naturally) (`frontend/public/manifest.webmanifest`,
app icons, theme colour, service-worker offline shell that never caches
API data): open it in Chrome/Safari → browser menu → **"Add to Home
Screen"** to install it like an app. Honest label: this is a mobile
web app/PWA built from the React project, **not** a Play Store native
build. Future scope: wrap the same UI/backend in Flutter or React
Native for store distribution, reusing the same REST API and auth.

## Practical triage features (v2, final-semester scale-up)

- **Duplicate detection:** before submitting, the form warns if a similar
  open report exists within 300 m in the last 14 days (submission still
  allowed — corroboration raises priority).
- **Priority queue + SLA ageing:** priority 0–100 = severity (60) + age
  vs severity SLA (30; sev 5 → 24 h … sev 1 → 168 h) + corroboration
  (nearby duplicates + citizen supports, capped at 10). Overdue reports are flagged ⏰ everywhere; dashboard shows the
  "handle these first" queue.
- **Area/ward analytics + hotspots:** open reports by area/ward, ~500 m
  grid hotspots with 2+ open reports, average resolution time.
- **Status lifecycle:** every status change is logged with timestamp and
  optional note (`status_history` table); `resolved_at` is recorded.
- **CSV export** of reports for authorities/records.
- **Image-quality checks:** small/dark/overexposed/blurry photo warnings
  before submit (never blocking).
- **Offline draft:** typed form fields auto-save in the browser and are
  restored after a crash/refresh; failed submissions keep the draft with
  a Retry button. (The photo itself cannot be stored — re-attach it.)
- **Admin triage:** sort by priority/severity/newest/oldest, overdue-only
  filter, search, category/status/severity filters.
- **Rigidity:** React error boundary with recovery, 20 s request timeouts,
  backend-down retry states, double-submit guard, corrupt/oversized/
  wrong-type/tiny image rejection, input length/coordinate validation,
  clean JSON 500s, and an additive DB migration so an old local database
  upgrades in place instead of crashing.

## UI design & motion (v2, Lusion-inspired)

Restrained premium editorial style: porcelain `#F3F4F0` background, near-black
ink `#07090D`, electric cobalt `#245BFF` primary, signal lime `#B8F135` used
only as a live/AI accent, with vermilion/amber/teal reserved for status.
Enormous neo-grotesque typography (Inter Tight), uppercase micro-labels, and
colour treated as an event rather than decoration — no pastel fills.

Signature elements: a fast loader counter, fixed wordmark with a live-status
button, dark "Report an issue" pill and a white "Menu" pill opening stacked
rounded menu cards plus a black live-feed card; a huge rounded hero stage
with a stylised SVG Ahmedabad map (animated route lines, pulsing report pins,
lime AI scan brackets) and the headline "See the city. Fix it faster.";
white stat cards with huge numerals; chapters that alternate porcelain →
white → dark priority queue (huge outlined rank numerals, thin dividers) →
cobalt area analytics → white footer with a black "Explore the live map"
continuation panel. Citizen feed cards are photo-first social posts;
authority report cards are image-first with outline category chips
(saturated dot, no pastel fill) and a cobalt→lime AI confidence line. The
upload panel has a dashed ink border that turns cobalt on drag, with lime
scan brackets and a scanning line while the AI analyses the photo.

Motion: rolling-text button hovers, scroll reveals, parallax hero, magnetic
cursor ring (desktop fine-pointer only), cinematic view transitions,
staggered entrances and animated counters. Canvas/SVG only — no heavy WebGL.
All effects respect `prefers-reduced-motion`; heavy effects are off on
touch/mobile, forms/map are never scroll-hijacked, and animations use
transform/opacity only.

## Severity scoring

Explainable by design (`backend/app/severity.py`): base severity per class
(waterlogging 4, pothole/streetlight 3, garbage 2, other 1) **+1** if model
confidence ≥ 0.85 **+1** if the affected-area heuristic is large, clamped to 1–5.

## Tests

See [`TESTING.md`](TESTING.md) for exact commands and recorded results.
Windows PowerShell: `cd backend`, `.\.venv\Scripts\python.exe -m pytest tests -q`,
then `cd ..\frontend`, `npm run build`.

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
