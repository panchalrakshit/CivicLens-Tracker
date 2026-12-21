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

## Public datasets to bootstrap (check each licence before use)

- **Potholes:** Kaggle "Pothole Detection" datasets; RDD2022 road-damage dataset.
- **Garbage/waste:** Kaggle waste-classification and litter datasets (e.g. TACO —
  Trash Annotations in Context).
- **Waterlogging/flooding:** Kaggle flood/waterlogging image sets; monsoon street photos.
- **Streetlights:** fewer public sets — plan to collect most of these yourself.
- General scene negatives (`other`): your own normal-street photos work best.

Mixing public data with your own Ahmedabad photos is fine — say so honestly in
the report, with proportions.

## Labelling rules

- One dominant issue per photo. Mixed scenes (pothole + garbage) → label the
  more severe one, or skip the photo.
- If you can't tell what it is, the model won't either — skip blurry shots.
- Keep a simple CSV log (filename, class, area, date, source: own/public).

## Train and evaluate

```bash
pip install -r ml/requirements-ml.txt
python ml/train.py            # sklearn RandomForest (lightweight)
python ml/evaluate.py         # accuracy, confusion matrix, per-class report
# or, with torch installed:
python ml/train.py --torch --epochs 15
```

Only quote accuracy numbers that `ml/evaluate.py` actually measured on `data/val`.
