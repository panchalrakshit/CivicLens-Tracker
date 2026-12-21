# Model results — CivicLens Ahmedabad

Measured 21 December 2026 with `ml/train.py` + `ml/evaluate.py`.
Raw output: `ml/models/evaluation.json` (copied to `ml/evaluation.json`).
Dataset provenance and licences: `data/SOURCES.md`.

## Setup

- **Model:** scikit-learn RandomForest (300 trees, class_weight=balanced,
  random_state=42) on colour-histogram + texture features
  (`backend/app/features.py`, shared between training and inference).
- **Classes trained (3 of 5):** `pothole`, `garbage`, `other`.
  `waterlogging` and `broken_streetlight` have no openly-licensed public
  dataset (see `data/SOURCES.md`) and are **not** predicted by the trained
  model yet; they remain available for manual category correction.
- **Data:** 1,500 public images, 500/class, stratified 80/20 split
  (seed 42), deduplicated by content hash, all images verified readable.
  Train: 400/class (1,200). Held-out validation: 100/class (300).

## Results on held-out validation (300 images)

**Accuracy: 0.91** (macro F1 0.91)

| Class | Precision | Recall | F1 | Support |
|---|---|---|---|---|
| pothole | 1.00 | 1.00 | 1.00 | 100 |
| garbage | 0.86 | 0.87 | 0.87 | 100 |
| other | 0.87 | 0.86 | 0.86 | 100 |

Confusion matrix (rows = true, columns = predicted):

|  | pothole | garbage | other |
|---|---|---|---|
| **pothole** | 100 | 0 | 0 |
| **garbage** | 0 | 87 | 13 |
| **other** | 0 | 14 | 86 |

Main confusion: `garbage` ↔ `other` (27 of 300 images) — cluttered normal
streets look like garbage scenes to colour/texture features, and vice versa.

## Honest caveats (read before quoting the 91%)

1. **Public data, not Ahmedabad data.** Photos come from Kaggle/Zenodo
   datasets shot elsewhere. Real Ahmedabad performance will differ
   (domain shift) and must be re-measured on locally collected photos.
2. **Source-style leakage.** Each class comes from a different source with
   distinct image sizes/styles, so part of the score — especially the
   perfect pothole result — may reflect learning dataset style rather
   than the civic issue itself. Treat 91% as an upper bound on this
   bootstrap setup, not a field accuracy claim.
3. **Lightweight features.** Colour histograms + texture are a CPU-friendly
   baseline, not deep learning. The MobileNetV2 transfer-learning path
   (`ml/train.py --torch`) is implemented for when a larger local dataset
   justifies it.
4. **Two classes missing.** No waterlogging/broken-streetlight predictions
   from the trained model until local data is collected.

## Reproduce (Windows PowerShell, project root)

```powershell
py -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r ml\requirements-ml.txt
py ml\download_dataset.py     # ~1 GB of public zips, cached in .dataset-cache\
py ml\train.py
py ml\evaluate.py
```

Then start the backend as usual; predictions will report
`model_source: "sklearn-random-forest"` instead of `"heuristic-baseline"`.
