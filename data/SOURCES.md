# Dataset sources and licences — CivicLens Ahmedabad

Bootstrap dataset downloaded 21 December 2026 with
`ml/download_dataset.py` (seed 42, cap 500 images/class, 80/20 stratified
split, deduplicated by SHA-256 content hash). Images are **not** committed
to git (see `.gitignore`); anyone can reproduce the exact split with the
download script. Counts are recorded in `data/dataset_summary.json`.

| CivicLens class | Source dataset | Licence | Available | Used (train/val) |
|---|---|---|---|---|
| `pothole` | Kaggle "Road Issues Detection Dataset" by programmerrdai, category "Pothole Issues" — https://www.kaggle.com/datasets/programmerrdai/road-issues-detection-dataset | MIT (as stated on Kaggle) | 3,348 | 500 (400/100) |
| `garbage` | Same Kaggle dataset, category "Littering Garbage on Public Places Issues" | MIT (as stated on Kaggle) | 1,419 | 500 (400/100) |
| `other` (normal road) | Zenodo "Normal-Pothole-dataset", DOI 10.5281/zenodo.13334878, folder "Normal" — https://zenodo.org/records/13334878 | CC BY 4.0 | 2,500 | 500 (400/100) |
| `waterlogging` | — none found with a clear open licence — | — | 0 | 0 |
| `broken_streetlight` | — none found with a clear open licence — | — | 0 | 0 |

## Attribution

- Road Issues Detection Dataset © its Kaggle author (programmerrdai),
  used under the MIT licence stated on the dataset page.
- Normal-Pothole-dataset via Zenodo (DOI 10.5281/zenodo.13334878),
  used under CC BY 4.0.

## Classes with no public source (honest gap)

Searches of Kaggle and Hugging Face (December 2026) found no
waterlogging/flooded-street or broken-streetlight image dataset with a
clear open licence suitable for this project (candidates were
unknown-licence, non-commercial, satellite imagery, or tabular data).
Rather than scrape unlicensed images or fabricate data:

- The **trained model covers 3 classes**: `pothole`, `garbage`, `other`.
- `waterlogging` and `broken_streetlight` remain in the app's category
  list for manual correction by the citizen, and the heuristic baseline
  can still suggest them when no trained model is present.
- Collecting Ahmedabad photos for these two classes (monsoon waterlogging,
  night-time streetlight failures) is the top dataset priority; once
  ~150+ labelled images per class exist under `data/train/<class>/` and
  `data/val/<class>/`, re-running `ml/train.py` + `ml/evaluate.py`
  extends the model to all five classes with no code change.

## Known limitations of this bootstrap data

- **Not Ahmedabad-specific.** Public photos come from other places/cameras;
  expect domain shift on real Ahmedabad streets. Local photo collection is
  still required for a defensible final model.
- **Source-style leakage risk.** Each class comes from a different source
  dataset with different image sizes/styles (e.g. pothole images are
  640×640, garbage 320×320), so the classifier may partly learn
  source-specific cues instead of the issue itself. Validation accuracy
  (see `docs/MODEL_RESULTS.md`) is therefore an upper bound, not a
  real-world guarantee.
- Labels are taken as-is from the source datasets; they were not manually
  re-verified image by image.
