"""Train the CivicLens classifier.

Two paths:
  python ml/train.py                 # scikit-learn RandomForest on colour/texture
                                     # features (lightweight, CPU-friendly)
  python ml/train.py --torch         # MobileNetV2 transfer learning (needs
                                     # torch + torchvision; see requirements-ml.txt)

Data layout: data/train/<class>/*.jpg and data/val/<class>/*.jpg
Classes: pothole, garbage, waterlogging, broken_streetlight, other
See data/README.md for how to collect and label photos.

The trained model is saved to ml/models/ and the backend picks it up
automatically (model.joblib for sklearn, model.pt for torch).
"""

import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import CLASSES, ROOT, count_images, load_split  # noqa: E402


def train_sklearn(epochs_unused=None):
    counts = count_images("train")
    print("Training images per class:", counts)
    if sum(counts.values()) < 10 or sum(1 for v in counts.values() if v > 0) < 2:
        sys.exit(
            "Not enough training data. Add labelled photos under data/train/<class>/ "
            "(see data/README.md). Aim for at least 100+ images per class."
        )
    import joblib
    from sklearn.ensemble import RandomForestClassifier

    X, y, _ = load_split("train")
    model = RandomForestClassifier(
        n_estimators=300, max_depth=None, class_weight="balanced",
        random_state=42, n_jobs=-1,
    )
    model.fit(X, y)
    out = ROOT / "ml" / "models" / "model.joblib"
    out.parent.mkdir(parents=True, exist_ok=True)
    joblib.dump({"model": model, "classes": list(model.classes_)}, out)
    meta = {"model": "sklearn-random-forest", "train_counts": counts,
            "classes": list(model.classes_)}
    (ROOT / "ml" / "models" / "model_metadata.json").write_text(json.dumps(meta, indent=2))
    print(f"Saved {out}")
    print("Now evaluate honestly on held-out data:  python ml/evaluate.py")


def train_torch(epochs=15):
    try:
        import torch
        from torch import nn, optim
        from torchvision import datasets, models, transforms
    except ImportError:
        sys.exit("PyTorch not installed. Install torch+torchvision, or run without --torch.")

    counts = count_images("train")
    print("Training images per class:", counts)
    if sum(counts.values()) < 25:
        sys.exit("Too few images for transfer learning. Collect more data first (data/README.md).")

    tf = transforms.Compose([
        transforms.Resize((224, 224)),
        transforms.RandomHorizontalFlip(),
        transforms.ColorJitter(brightness=0.2, contrast=0.2),
        transforms.ToTensor(),
        transforms.Normalize([0.485, 0.456, 0.406], [0.229, 0.224, 0.225]),
    ])
    dataset = datasets.ImageFolder(ROOT / "data" / "train", transform=tf)
    if dataset.classes != sorted(CLASSES):
        print(f"Warning: folder classes {dataset.classes} != expected {sorted(CLASSES)}")
    loader = torch.utils.data.DataLoader(dataset, batch_size=16, shuffle=True)

    model = models.mobilenet_v2(weights=models.MobileNet_V2_Weights.DEFAULT)
    for p in model.features.parameters():
        p.requires_grad = False
    model.classifier[1] = nn.Linear(model.last_channel, len(dataset.classes))
    criterion = nn.CrossEntropyLoss()
    optimizer = optim.Adam(model.classifier.parameters(), lr=1e-3)

    for epoch in range(epochs):
        model.train()
        total_loss, correct = 0.0, 0
        for images, labels in loader:
            optimizer.zero_grad()
            outputs = model(images)
            loss = criterion(outputs, labels)
            loss.backward()
            optimizer.step()
            total_loss += loss.item() * len(labels)
            correct += (outputs.argmax(1) == labels).sum().item()
        print(f"Epoch {epoch + 1}/{epochs} loss={total_loss / len(dataset):.4f} "
              f"train_acc={correct / len(dataset):.3f}")

    out = ROOT / "ml" / "models" / "model.pt"
    out.parent.mkdir(parents=True, exist_ok=True)
    torch.save(model.state_dict(), out)
    print(f"Saved {out}. Evaluate: python ml/evaluate.py --torch")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--torch", action="store_true", help="Use MobileNetV2 transfer learning")
    parser.add_argument("--epochs", type=int, default=15)
    args = parser.parse_args()
    if args.torch:
        train_torch(args.epochs)
    else:
        train_sklearn()
