"""Draw the extension icons (icons/icon-{16,32,48,128}.png): a black circle with
"Go / Goats" in white, on a transparent background.
    python3 scripts/make-icons.py      (needs Pillow; uses macOS's Arial Bold)"""

from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
FONT = "/System/Library/Fonts/Supplemental/Arial Bold.ttf"
S = 1024  # draw large, then downsample for smooth edges
SIZES = (16, 32, 48, 128)


def draw() -> Image.Image:
    img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    pad = 24
    d.ellipse([pad, pad, S - pad, S - pad], fill=(0, 0, 0, 255))
    lines = ["Go", "Goats"]
    # Largest size at which the widest line fits comfortably inside the circle.
    size = 400
    while True:
        font = ImageFont.truetype(FONT, size)
        widths = [d.textlength(t, font=font) for t in lines]
        if max(widths) <= S * 0.70:
            break
        size -= 8
    ascent, descent = font.getmetrics()
    line_h = ascent * 0.98
    top = (S - line_h * len(lines)) / 2 - descent * 0.15
    for i, (text, w) in enumerate(zip(lines, widths)):
        d.text(((S - w) / 2, top + i * line_h), text, font=font, fill=(255, 255, 255, 255))
    return img


def main() -> None:
    out = ROOT / "icons"
    out.mkdir(exist_ok=True)
    big = draw()
    for size in SIZES:
        big.resize((size, size), Image.LANCZOS).save(out / f"icon-{size}.png")
    big.resize((512, 512), Image.LANCZOS).save(out / "icon-512-preview.png")


if __name__ == "__main__":
    main()
