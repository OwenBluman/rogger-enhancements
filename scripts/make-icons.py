"""Build the extension icons (icons/icon-{16,32,48,128}.png) from a square source image,
making the white area around the sign transparent:
    python3 scripts/make-icons.py [icons/goat-crossing-source.png]
(Needs Pillow. Convert other formats first, e.g. macOS: sips -s format png in.avif --out out.png)"""

import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
SIZES = (16, 32, 48, 128)


def transparent_background(img: Image.Image, tolerance: int = 40) -> Image.Image:
    """Flood-fill the near-white background from the four corners and make it transparent."""
    rgb = img.convert("RGB")
    w, h = rgb.size
    marker = (255, 0, 255)
    for corner in [(0, 0), (w - 1, 0), (0, h - 1), (w - 1, h - 1)]:
        if rgb.getpixel(corner) != marker:
            ImageDraw.floodfill(rgb, corner, marker, thresh=tolerance)
    px = rgb.load()
    mask = Image.new("L", (w, h), 255)
    mp = mask.load()
    for y in range(h):
        for x in range(w):
            if px[x, y] == marker:
                mp[x, y] = 0
    mask = mask.filter(ImageFilter.GaussianBlur(1.2))  # soften the cut edge
    out = img.convert("RGBA")
    out.putalpha(mask)
    return out


def main() -> None:
    src = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "icons" / "goat-crossing-source.png"
    img = Image.open(src)
    side = min(img.size)
    img = img.crop(((img.width - side) // 2, (img.height - side) // 2, (img.width + side) // 2, (img.height + side) // 2))
    big = transparent_background(img)
    for size in SIZES:
        big.resize((size, size), Image.LANCZOS).save(ROOT / "icons" / f"icon-{size}.png")
    big.resize((512, 512), Image.LANCZOS).save(ROOT / "icons" / "icon-512-preview.png")


if __name__ == "__main__":
    main()
