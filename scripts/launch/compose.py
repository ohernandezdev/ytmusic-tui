"""The launch stills from the raw captures in ~/Videos/ytm-launch/masters/stills (stills.ts):

  python3 scripts/launch/compose.py           # all
  python3 scripts/launch/compose.py cover     # only some (cover, badge, images, terminals, readme)

01-cover.png (3000×1200), 04-account-badge.png (1600×600), 08-real-images.png and 09-terminals.png (1600×900),
all on ytm's own background, nothing upscaled except where noted. Needs Pillow; the cover needs cover-terrain.ts first.
docs/media lives on the qa-assets branch (same path; the README links it there): commit them to it.
"""

import os
from pathlib import Path

from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageFont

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
    """The sidebar's account footer (font 30, 160×48 Desktop) in its 3 states side by side, 1600×600
    (8:3): a clean region inside the panel (no border, no partial frame), from the "Ajustes" row to
    "YT Music · Conectado", scaled to fill the width with 40 px side margins and gaps, centered
    vertically. Signed out, the badge takes the mini waveform's rows (the real app, QA r3 M3)."""
    W, H, M = 1600, 600, 40
    canvas = Image.new("RGB", (W, H), BG)
    # Inside the sidebar's frame (x 60..636 at 3840×2400), a row above "Ajustes" to above its bottom edge.
    tiles = [raw(f"badge-{n}").crop((72, 1590, 626, 1970)) for n in ("premium", "free", "signedout")]
    k = (W - 2 * M - 2 * M) / sum(t.width for t in tiles)
    tiles = [t.resize((round(t.width * k), round(t.height * k)), Image.LANCZOS) for t in tiles]
    x = (W - sum(t.width for t in tiles) - 2 * M) // 2
    for t in tiles:
        canvas.paste(t, (x, (H - t.height) // 2))
        x += t.width + M
    canvas.save(OUT / "04-account-badge.png", optimize=True)


def images() -> None:
    """A close-up of Desktop (160×48, font 20): the cover, the queue's covers and icons, the terrain."""
    im = raw("images")
    crop = im.crop((440, 210, 440 + 2000, 210 + 1125))
    fit(crop, 1600, 900).save(OUT / "08-real-images.png", optimize=True)


def content(im: Image.Image, pad: int) -> Image.Image:
    """`im` cropped to what the app drew (its colored pixels: frames, text, art) plus `pad` px: no
    terminal padding, window border or extra row in another black is left (09-terminals)."""
    r, g, b = im.split()
    hi = ImageChops.lighter(ImageChops.lighter(r, g), b)
    lo = ImageChops.darker(ImageChops.darker(r, g), b)
    x0, y0, x1, y1 = ImageChops.subtract(hi, lo).point(lambda v: 255 if v > 20 else 0).getbbox()
    return im.crop((max(0, x0 - pad), max(0, y0 - pad), min(im.width, x1 + pad), min(im.height, y1 + pad)))


def ptyxis_body(im: Image.Image) -> Image.Image:
    """Ptyxis without its header bar, whose title is the command's full path (a home directory), and
    without the window's 6 px border (gray, then the accent's purple)."""
    x = im.width // 2
    y = next(y for y in range(8, im.height // 4) if im.getpixel((x, y)) == BG)
    return im.crop((6, y, im.width - 6, im.height - 6))


def terminals(scale: int = 1) -> None:
    """ytm (the demo account, Sky High, 120×33) in four terminals it was tested in, 2×2 on one grid:
    four equal tiles (a thin rounded outline), equal margins and gutters, each capture cropped to
    what ytm drew, fitted to its tile (aspect kept, centered), its caption (terminal · OS) at the
    same offset above. Ghostty and Ptyxis (VTE, Monospace 16) on Ubuntu 26.04; Windows Terminal 1.25
    and the Windows console (cmd, Consolas 18) on Windows 11 26H2, from the win11-lab VM's screen
    (1280×800, QMP screendump): term-wt125.png, term-conhost.png. scale 1: 09-terminals.png
    (1600×900); scale 2: masters/stills/09-terminals-3200.png (3200×1800)."""
    k = scale
    W, H = 1600 * k, 900 * k
    margin, gutter, cap, inset = 10 * k, 10 * k, 30 * k, 6 * k
    tw, th = (W - 2 * margin - gutter) // 2, (H - 2 * margin - gutter) // 2 - cap
    canvas = Image.new("RGB", (W, H), BG)
    draw = ImageDraw.Draw(canvas)
    label = ImageFont.truetype(BOLD, 20 * k)
    cells = [
        (content(raw("cover-np"), 4), "Ghostty · Ubuntu 26.04"),
        (content(ptyxis_body(raw("term-ptyxis")), 4), "Ptyxis (VTE) · Ubuntu 26.04"),
        (content(raw("term-wt125"), 2), "Windows Terminal 1.25 · Windows 11"),
        (content(raw("term-conhost"), 4), "Windows console (cmd) · Windows 11"),
    ]
    for i, (im, title) in enumerate(cells):
        x0 = margin + (i % 2) * (tw + gutter)
        y0 = margin + (i // 2) * (th + cap + gutter) + cap
        draw.rounded_rectangle((x0, y0, x0 + tw - 1, y0 + th - 1), 8 * k, outline=(44, 48, 40), width=k)
        fw, fh = tw - 2 * inset, th - 2 * inset
        f = min(fw / im.width, fh / im.height)
        shot = im.resize((round(im.width * f), round(im.height * f)), Image.LANCZOS)
        canvas.paste(shot, (x0 + inset + (fw - shot.width) // 2, y0 + inset + (fh - shot.height) // 2))
        draw.text((x0 + 2 * k, y0 - cap + 3 * k), title, font=label, fill=AMBER)
    if scale == 1:
        canvas.save(OUT / "09-terminals.png", optimize=True)
    else:
        (OUT / "masters" / "stills").mkdir(parents=True, exist_ok=True)
        canvas.save(OUT / "masters" / "stills" / f"09-terminals-{W}.png", optimize=True)


def terminals_both() -> None:
    terminals(1)
    terminals(2)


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
    steps = {"cover": cover, "badge": badge, "images": images, "terminals": terminals_both, "readme": readme}
    for name, step in steps.items():
        if len(sys.argv) < 2 or name in sys.argv[1:]:
            step()
    for f in ("01-cover.png", "04-account-badge.png", "08-real-images.png", "09-terminals.png"):
        im = Image.open(OUT / f)
        print(f, im.size, f"{(OUT / f).stat().st_size / 1e6:.2f} MB")
