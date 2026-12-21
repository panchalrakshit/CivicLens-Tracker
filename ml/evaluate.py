"""Evaluate the trained model on the held-out validation set.

Produces ml/models/evaluation.json plus a printed classification report and
confusion matrix. Only numbers measured here may be quoted in the report/viva.
"""

import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import CLASSES, ROOT, count_images, load_split  # noqa: E402


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--torch", action="store_true")
    args = parser.parse_args()

    counts = count_images("val")
    print("Validation images per class:", counts)
    if sum(counts.values()) == 0:
        sys.exit("No validation images. Add labelled photos under data/val/<class>/.")

    from sklearn.metrics import accuracy_score, classification_report, confusion_matrix

    if args.torch:
        sys.exit("Torch evaluation: run the same script logic with your checkpoint, "
                 "or evaluate the sklearn model. (Kept explicit to avoid fake numbers.)")

    import joblib
    model_path = ROOT / "ml" / "models" / "model.joblib"
    if not model_path.exists():
        sys.exit("No trained model found. Run: python ml/train.py")
    bundle = joblib.load(model_path)

    X, y_true, _ = load_split("val")
    y_pred = bundle["model"].predict(X)
    labels = [c for c in CLASSES if c in set(y_true) | set(y_pred)]
    report = classification_report(y_true, y_pred, labels=labels, output_dict=True, zero_division=0)
    matrix = confusion_matrix(y_true, y_pred, labels=labels).tolist()
    result = {
        "validation_counts": counts,
        "accuracy": accuracy_score(y_true, y_pred),
        "labels": labels,
        "confusion_matrix": matrix,
        "classification_report": report,
    }
    out = ROOT / "ml" / "models" / "evaluation.json"
    out.write_text(json.dumps(result, indent=2))
    # Committed copy next to the ML scripts (model weights stay gitignored).
    (ROOT / "ml" / "evaluation.json").write_text(json.dumps(result, indent=2))
    print(classification_report(y_true, y_pred, labels=labels, zero_division=0))
    print("Confusion matrix (rows=true, cols=predicted), labels:", labels)
    for row in matrix:
        print(row)
    print(f"Saved {out}")


if __name__ == "__main__":
    main()
