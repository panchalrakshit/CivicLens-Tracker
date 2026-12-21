# Dataset guide — CivicLens Ahmedabad

## Folder layout

```
data/
  train/<class>/*.jpg     # used to train
  val/<class>/*.jpg       # held out, only for honest evaluation
```
Classes: `pothole`, `garbage`, `waterlogging`, `broken_streetlight`, `other`
(`other` = normal street / no issue — important so the model can say "no problem").

## How to collect your own Ahmedabad photos (best for viva)

1. Photograph real issues around Ahmedabad (your area, college route, SG Highway,
   riverfront, old city). Daytime, issue clearly visible, fill most of the frame.
2. Aim for **150–300 images per class**; minimum viable is ~60 per class.
3. Keep classes balanced — a model trained on 300 potholes and 20 streetlights
   will just guess "pothole".
4. Split roughly 80% train / 20% val. Never put near-duplicate photos of the
   same spot in both — that inflates accuracy and examiners know it.
5. For `broken_streetlight`, include night photos of dark stretches and close-ups
   of damaged poles/lamps. For `other`, normal clean roads at similar locations.
6. Remove faces/number plates where practical; don't photograph inside private property.

## Public bootstrap dataset (already wired up)

Run the downloader — no Kaggle/Zenodo account needed. It fetches licensed
public data, deduplicates by hash, and writes the 80/20 split for you.
Provenance and licences: [`SOURCES.md`](SOURCES.md).

**Windows PowerShell** (project root):

```powershell
py ml\download_dataset.py     # cap 500/class, seed 42; ~1 GB cached in .dataset-cache\
```

**Mac / Linux:** `python3 ml/download_dataset.py`

What you get: `pothole` 400 train / 100 val and `garbage` 400/100
(Kaggle Road Issues Detection Dataset, MIT), `other` 400/100
(Zenodo Normal-Pothole-dataset, CC BY 4.0).

**`waterlogging` and `broken_streetlight` get 0 images** — no
openly-licensed public dataset was found for them (checked Kaggle and
Hugging Face, Dec 2026). Do not scrape unlicensed images; collect these
two classes yourself in Ahmedabad (monsoon waterlogging, night streetlight
failures) using the guide above. The trained model covers 3 classes until
then, and the app still lets citizens manually select all five categories.

Mixing public data with your own Ahmedabad photos is fine — say so honestly in
the report, with proportions.

## Labelling rules

- One dominant issue per photo. Mixed scenes (pothole + garbage) → label the
  more severe one, or skip the photo.
- If you can't tell what it is, the model won't either — skip blurry shots.
- Keep a simple CSV log (filename, class, area, date, source: own/public).

## Train and evaluate

**Windows PowerShell** (project root):

```powershell
py -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r ml\requirements-ml.txt
py ml\download_dataset.py
py ml\train.py                # sklearn RandomForest (lightweight)
py ml\evaluate.py             # accuracy, confusion matrix, per-class report
```

**Mac / Linux:**

```bash
pip install -r ml/requirements-ml.txt
python3 ml/download_dataset.py
python3 ml/train.py
python3 ml/evaluate.py
# or, with torch installed:
python3 ml/train.py --torch --epochs 15
```

Measured bootstrap result and caveats: `docs/MODEL_RESULTS.md`.

Only quote accuracy numbers that `ml/evaluate.py` actually measured on `data/val`.
