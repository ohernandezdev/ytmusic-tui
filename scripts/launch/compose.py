"""The launch stills from the raw captures in ~/Videos/ytm-launch/masters/stills (stills.ts):

  python3 scripts/launch/compose.py           # all
  python3 scripts/launch/compose.py cover     # only some (cover, badge, images, terminals, readme)

01-cover.png (3000×1200), 04-account-badge.png, 08-real-images.png and 09-terminals.png (1600×900),
all on ytm's own background, nothing upscaled except where noted. Needs Pillow; the cover needs cover-terrain.ts first.
docs/media lives on the qa-assets branch (same path; the README links it there): commit them to it.
"""

import os
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

# YTM_LAUNCH_OUT: render into another directory (a refresh diffed against the delivered set).
OUT = Path(os.environ.get("YTM_LAUNCH_OUT") or Path.home() / "Videos" / "ytm-launch")
RAW = OUT / "masters" / "stills"
BG = (7, 11, 9)
AMBER = (255, 178, 61)
TEXT = (229, 244, 233)
MUTED = (150, 150, 140)
BOLD = "/usr/share/fonts/truetype/noto/NotoSansMono-Bold.ttf"
REGULAR = "/usr/share/fonts/truetype/noto/NotoSansMono-Regular.ttf"


def raw(name: str) -> Image.Image:
    return Image.open(RAW / f"{name}.png").convert("RGB")


def fit(im: Image.Image, w: int, h: int) -> Image.Image:
    """Scaled down (never up) to fit w×h, aspect kept."""
    k = min(w / im.width, h / im.height, 1.0)
    return im.resize((round(im.width * k), round(im.height * k)), Image.LANCZOS) if k < 1 else im


def cover() -> None:
    """3000×1200 (5:2), every layer at that size, nothing scaled: ytm's terrain rendered at the cover's
    size (cover-terrain.ts) as the backdrop, a large "ytm" set in the font at its size, the Now
    Playing card (MEUTE - Reset) from a 120×33 Ghostty capture at 1:1. The old 1500×600 cover was the
    terminal's ×5 upscale of a 377 px terrain image, scaled again: stair-stepped lines."""
    W, H = 3000, 1200
    terrain = raw("cover-terrain")
    assert terrain.size == (W, H), terrain.size
    canvas = Image.blend(Image.new("RGB", (W, H), BG), terrain, 0.55)
    # The Now Playing card: cover art, title, the mini visualizer and the transport, pixel for pixel.
    card = raw("cover-card").crop((200, 112, 1114, 1010))
    cx, cy = W - 300 - card.width, (H - card.height) // 2
    shadow = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    ImageDraw.Draw(shadow).rounded_rectangle((cx - 12, cy - 12, cx + card.width + 12, cy + card.height + 12), 24, fill=(0, 0, 0, 200))
    canvas = Image.alpha_composite(canvas.convert("RGBA"), shadow.filter(ImageFilter.GaussianBlur(28))).convert("RGB")
    canvas.paste(card, (cx, cy))
    # "ytm", large, amber with a soft glow, in the left half of the central 80 %.
    font = ImageFont.truetype(BOLD, 500)
    text = "ytm"
    box = ImageDraw.Draw(canvas).textbbox((0, 0), text, font=font)
    tw, th = box[2] - box[0], box[3] - box[1]
    tx = 300 + ((cx - 80 - 300) - tw) // 2 - box[0]
    ty = (H - th) // 2 - box[1] - 20
    glow = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    ImageDraw.Draw(glow).text((tx, ty), text, font=font, fill=AMBER + (200,))
    canvas = Image.alpha_composite(canvas.convert("RGBA"), glow.filter(ImageFilter.GaussianBlur(44))).convert("RGB")
    ImageDraw.Draw(canvas).text((tx, ty), text, font=font, fill=AMBER)
    # The lossless master, then the deliverable (the same pixels; quantized only if over 5 MB).
    (OUT / "masters").mkdir(parents=True, exist_ok=True)
    canvas.save(OUT / "masters" / "01-cover-3000.png", optimize=True)
    canvas.save(OUT / "01-cover.png", optimize=True)
    if (OUT / "01-cover.png").stat().st_size > 5e6:
        canvas.quantize(256, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE).save(OUT / "01-cover.png", optimize=True)


def badge() -> None:
    """The sidebar footer (font 30, 160×48 Desktop) in its 3 states, side by side, 1:1 px scale 0.85."""
    W, H = 1600, 900
    canvas = Image.new("RGB", (W, H), BG)
    tiles = [raw(f"badge-{n}").crop((40, 1580, 660, 2010)) for n in ("premium", "free", "signedout")]
    gap = 40
    k = (W - 2 * 50 - 2 * gap) / sum(t.width for t in tiles)
    tiles = [t.resize((round(t.width * k), round(t.height * k)), Image.LANCZOS) for t in tiles]
    x = (W - sum(t.width for t in tiles) - 2 * gap) // 2
    for t in tiles:
        canvas.paste(t, (x, (H - t.height) // 2))
        x += t.width + gap
    canvas.save(OUT / "04-account-badge.png", optimize=True)


def images() -> None:
    """A close-up of Desktop (160×48, font 20): the cover, the queue's covers and icons, the terrain."""
    im = raw("images")
    crop = im.crop((440, 210, 440 + 2000, 210 + 1125))
    fit(crop, 1600, 900).save(OUT / "08-real-images.png", optimize=True)


# Ptyxis' header bar at its default size (measured on term-ptyxis.png).
HEADER = 52


def terminals() -> None:
    """ytm (the demo account, Sky High) in four terminals it was tested in, 2×2, each labeled with the
    terminal and the OS: Ghostty and Ptyxis (VTE) on Ubuntu 26.04, Windows Terminal 1.25 and the
    Windows console (cmd, Consolas 18) on Windows 11 26H2. The Windows tiles are the win11-lab VM's
    screen (1280×800, QMP screendump) cropped to the terminal's client area: term-wt125.png,
    term-conhost.png in masters/stills (scripts/launch/README.md)."""
    W, H = 1600, 900
    canvas = Image.new("RGB", (W, H), BG)
    draw = ImageDraw.Draw(canvas)
    label = ImageFont.truetype(BOLD, 24)
    # Ghostty: the full-screen 120×33 capture (cover-np). Ptyxis: without its header bar, whose title
    # is the command's full path (a home directory).
    cells = [
        ("cover-np", "Ghostty · Ubuntu 26.04"),
        ("term-ptyxis", "Ptyxis (VTE) · Ubuntu 26.04"),
        ("term-wt125", "Windows Terminal 1.25 · Windows 11"),
        ("term-conhost", "Windows console (cmd) · Windows 11"),
    ]
    cw, ch, pad, lab = W // 2, H // 2, 14, 36
    for i, (name, title) in enumerate(cells):
        x0, y0 = (i % 2) * cw, (i // 2) * ch
        im = raw(name)
        if name == "term-ptyxis":
            im = im.crop((4, HEADER, im.width - 4, im.height - 4))
        shot = fit(im, cw - 2 * pad, ch - 2 * pad - lab)
        sx = x0 + (cw - shot.width) // 2
        sy = y0 + pad + lab + (ch - 2 * pad - lab - shot.height) // 2
        canvas.paste(shot, (sx, sy))
        draw.text((sx, y0 + pad - 2), title, font=label, fill=AMBER)
    canvas.save(OUT / "09-terminals.png", optimize=True)


MEDIA = OUT / "media" if os.environ.get("YTM_LAUNCH_OUT") else Path(__file__).resolve().parents[2] / "docs" / "media"


def readme() -> None:
    """The README's screenshots in docs/media: Desktop, Mobile, two themes; and the article's PNGs."""
    MEDIA.mkdir(parents=True, exist_ok=True)
    raw("images").crop((0, 0, 2560, 1536)).resize((1600, 960), Image.LANCZOS).save(MEDIA / "desktop.png", optimize=True)
    raw("readme-mobile").crop((0, 0, 896, 896)).save(MEDIA / "mobile.png", optimize=True)
    for theme in ("neon", "magenta"):
        raw(f"readme-{theme}").resize((1280, 720), Image.LANCZOS).save(MEDIA / f"theme-{theme}.png", optimize=True)
    for f in ("01-cover.png", "04-account-badge.png", "08-real-images.png", "09-terminals.png"):
        Image.open(OUT / f).save(MEDIA / f[3:], optimize=True)


if __name__ == "__main__":
    import sys

    OUT.mkdir(parents=True, exist_ok=True)
    steps = {"cover": cover, "badge": badge, "images": images, "terminals": terminals, "readme": readme}
    for name, step in steps.items():
        if len(sys.argv) < 2 or name in sys.argv[1:]:
            step()
    for f in ("01-cover.png", "04-account-badge.png", "08-real-images.png", "09-terminals.png"):
        im = Image.open(OUT / f)
        print(f, im.size, f"{(OUT / f).stat().st_size / 1e6:.2f} MB")
