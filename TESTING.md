# Testing — CivicLens Ahmedabad

Verified on 21 Dec 2026 in the build environment (Python 3.12.3, Node 24.22.1).

## 1. Backend test suite (pytest)

```bash
cd backend
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements-dev.txt
python -m pytest tests -q
```

**Result: 12 passed** (1 unrelated Starlette deprecation warning).

Coverage: health endpoint, predict on a valid image (probabilities sum to 1),
rejecting non-image uploads (415), rejecting corrupt images (422), report
create/fetch, invalid coordinates (422), status patch + invalid status (422),
list filters + search, stats shape/consistency, 404 handling, demo-data
clearing, severity-scoring logic.

## 2. Frontend production build

```bash
cd frontend
npm install
npm run build
```

**Result: build succeeded** — 34 modules transformed, `dist/index.html` +
CSS/JS bundles emitted with no errors.

## 3. ML pipeline smoke test (synthetic data — pipeline check only)

A synthetic colour dataset (14 train + 6 val images/class, generated in /tmp)
was used **only to verify the training/evaluation code runs correctly**:
`ml/train.py` saved `model.joblib`, and `ml/evaluate.py` produced a
classification report + confusion matrix. Synthetic accuracy is meaningless
and is **not** quoted as project accuracy anywhere. Real numbers must come
from labelled photos via `data/README.md`.

## 4. Live end-to-end check

Backend (`uvicorn`, port 8011) + frontend preview (port 5199), exercised with curl:

- `GET /api/health` → `{"status":"ok", ...}` with all 5 classes
- `GET /api/stats` → 8 seeded demo reports, consistent category/status/severity counts
- `POST /api/predict` (dark road image) → `pothole`, confidence 0.481,
  severity 4, `model_source: "heuristic-baseline"`, evidence strings returned
- `POST /api/reports` (image + area + GPS) → 201, report created with complaint
  draft and image URL
- `GET /api/reports?status=pending` → filtered list returned
- Frontend preview → HTTP 200

## Known limitations of this verification

- The trained-model paths (sklearn/torch) were smoke-tested for code
  correctness only; no real dataset was available in the build environment.
- Map tiles load from OpenStreetMap at runtime and need internet in the browser.


## 5. V2 practical scale-up verification (29 Dec 2026)

Backend suite extended with `backend/tests/test_v2_practical.py` (11 new
tests): image-quality warnings, empty/tiny/oversized image rejection,
duplicate detection (near/far/invalid category), possible-duplicate IDs +
priority/SLA fields on create, priority-queue ordering + resolved
exclusion, status history + `resolved_at` lifecycle, CSV export,
area/ward analytics + hotspots, sort/filter validation (422s),
long-input truncation, priority/distance unit checks.

**Result: 23 passed** (12 original + 11 new), 1 unrelated Starlette
deprecation warning.

**Frontend production build: succeeded** — 36 modules transformed
(adds `components/Effects.jsx`: error boundary, magnetic cursor,
morphing blobs, parallax hook; cinematic transitions in CSS).

**Live smoke test** (uvicorn on port 8017, fresh temp DB, seeded demo):
health 200; stats 8 demo reports; predict 200 `pothole` via
`sklearn-random-forest` with image-quality block; create 201 with
priority 62.0 and 1 nearby duplicate detected; list sort=priority 200;
duplicates endpoint count 2; priority queue 7 open reports; area
analytics returned Navrangpura/Maninagar/Paldi; history `['pending']`;
CSV export 200 containing the new report; corrupt image rejected 422.

Windows PowerShell equivalents:
`cd backend`, `.\.venv\Scripts\python.exe -m pytest tests -q`;
`cd ..\frontend`, `npm run build`.


## 6. Citizen side verification (29 Dec 2026)

Backend suite extended with `backend/tests/test_citizen.py` (4 new tests):
feed newest/most-supported ordering + pagination + support/comment counts,
support idempotency per device token (double-tap counts once) + toggle off
+ validation/404s, comments add/list order + empty/overlong rejection,
nearby feed radius + `distance_m`.

**Result: 27 passed** (23 previous + 4 new), 1 unrelated Starlette
deprecation warning.

**Frontend production build: succeeded** — 37 modules transformed
(adds `components/Citizen.jsx`: feed, map toggle, My Reports, Help).

**Live smoke test** (uvicorn, fresh temp DB, seeded demo): health 200;
feed sort=supported returned demo supports/comments; support 200 and a
repeat support stayed idempotent (count unchanged); comment POST 201 and
listed; nearby feed returned distances within radius; create report 201
with reporter name via `sklearn-random-forest`; newest feed put the new
report first; built frontend served HTTP 200 with the correct title.
Screenshot verification was not available in the build environment —
the local browser view is the real visual check.

## 7. Login, roles & mobile app verification (29 Dec 2026)

Backend suite extended with `backend/tests/test_auth.py` (5 new tests):
register/login/me + duplicate 409 + wrong password 401 + invalid
identifier 422; guest can browse feed but gets 401 on
report/predict/my-reports; citizen gets 403 on export, priority queue,
analytics, report list, status patch, delete, demo-clear and the secret
admin login; full flow — citizen registers, creates a report (reporter =
account name), sees it in My Reports, supports and comments, admin logs
in via `/api/auth/admin-login`, changes status and exports CSV;
tampered token rejected 401. Existing citizen tests updated for
account-based support idempotency and account-name comment authorship;
the shared test client now authenticates as the seeded admin.

**Result: 32 passed** (27 previous + 5 new), 1 unrelated Starlette
deprecation warning.

**Frontend production build: succeeded** — 37 modules transformed;
`dist/` contains `manifest.webmanifest`, `sw.js` and app icons.

**Live smoke test** (uvicorn, fresh temp DB): health 200; guest feed
200, guest My Reports 401; citizen register 201; citizen report 201 via
`sklearn-random-forest` with account reporter name; citizen export 403
and status patch 403; admin login 200 role=admin; admin status patch
200; admin CSV export 200; My Reports 200 with the citizen's report.
Built frontend served statically: `/`, manifest, service worker and
icon all HTTP 200 with correct title. Screenshot verification was not
available in the build environment — the local phone/browser view is
the real visual check.
