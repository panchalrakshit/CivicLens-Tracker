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
