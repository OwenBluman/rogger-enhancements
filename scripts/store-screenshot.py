"""Fit screenshots into the Chrome Web Store's 1280x800 size (scaled to fit, centered on
white, no cropping):  python3 scripts/store-screenshot.py shot1.png [shot2.png ...]
Writes docs/store/screenshot-1.png, -2.png, ... (24-bit PNG, as the store requires)."""

import sys
from pathlib import Path

from PIL import Image

W, H = 1280, 800


def fit(src: Path) -> Image.Image:
    img = Image.open(src).convert("RGB")
    scale = min(W / img.width, H / img.height)
    img = img.resize((max(1, round(img.width * scale)), max(1, round(img.height * scale))), Image.LANCZOS)
    canvas = Image.new("RGB", (W, H), "white")
    canvas.paste(img, ((W - img.width) // 2, (H - img.height) // 2))
    return canvas


def main(paths: list[str]) -> None:
    if not paths:
        sys.exit(__doc__)
    out = Path(__file__).resolve().parent.parent / "docs" / "store"
    out.mkdir(parents=True, exist_ok=True)
    for i, p in enumerate(paths, 1):
        dest = out / f"screenshot-{i}.png"
        fit(Path(p)).save(dest)
        print(dest)


if __name__ == "__main__":
    main(sys.argv[1:])
