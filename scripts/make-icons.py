"""Draw the extension icon (icons/icon-{16,32,48,128}.png): a rogger gray-purple
rounded square with an orange running route and start/finish dots.
Run with any Python that has Pillow:  python3 scripts/make-icons.py"""

from pathlib import Path

from PIL import Image, ImageDraw

S = 1024  # draw large, then downsample for smooth edges
BG = (85, 83, 106, 255)       # rogger's #55536a
ROUTE = (252, 76, 2, 255)     # orange #fc4c02
WHITE = (255, 255, 255, 255)
START = (46, 158, 68, 255)    # same start/end colors as the map markers
END = (180, 35, 24, 255)


def draw() -> Image.Image:
    img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.rounded_rectangle([40, 40, S - 40, S - 40], radius=220, fill=BG)
    # A looping route, as a smooth polyline through hand-placed points.
    pts = [(250, 760), (330, 600), (300, 450), (420, 320), (560, 380), (640, 270), (780, 300), (760, 470), (620, 560), (700, 700), (590, 790)]
    smooth = []
    for i in range(len(pts) - 1):  # Catmull-Rom through the points
        p0, p1, p2, p3 = pts[max(i - 1, 0)], pts[i], pts[i + 1], pts[min(i + 2, len(pts) - 1)]
        for t in [k / 24 for k in range(24)]:
            t2, t3 = t * t, t * t * t
            smooth.append(tuple(0.5 * ((2 * p1[j]) + (-p0[j] + p2[j]) * t + (2 * p0[j] - 5 * p1[j] + 4 * p2[j] - p3[j]) * t2 + (-p0[j] + 3 * p1[j] - 3 * p2[j] + p3[j]) * t3) for j in (0, 1)))
    smooth.append(pts[-1])
    # Stamp overlapping discs along the curve (PIL's wide polylines have ragged joints).
    r = 39
    for (x0, y0), (x1, y1) in zip(smooth, smooth[1:]):
        steps = max(1, int(((x1 - x0) ** 2 + (y1 - y0) ** 2) ** 0.5 / 4))
        for k in range(steps + 1):
            x, y = x0 + (x1 - x0) * k / steps, y0 + (y1 - y0) * k / steps
            d.ellipse([x - r, y - r, x + r, y + r], fill=ROUTE)
    for (x, y), color in [(pts[0], START), (pts[-1], END)]:
        d.ellipse([x - 62, y - 62, x + 62, y + 62], fill=WHITE)
        d.ellipse([x - 40, y - 40, x + 40, y + 40], fill=color)
    return img


def main() -> None:
    out = Path(__file__).resolve().parent.parent / "icons"
    out.mkdir(exist_ok=True)
    big = draw()
    for size in (16, 32, 48, 128):
        big.resize((size, size), Image.LANCZOS).save(out / f"icon-{size}.png")
    big.resize((512, 512), Image.LANCZOS).save(out / "icon-512-preview.png")


if __name__ == "__main__":
    main()
