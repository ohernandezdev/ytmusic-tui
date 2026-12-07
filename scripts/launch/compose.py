"""The launch stills from the raw captures in ~/Videos/ytm-launch/masters/stills (stills.ts):

  python3 scripts/launch/compose.py

01-cover.png (1500×600), 04-account-badge.png, 08-real-images.png and 09-terminals.png (1600×900),
all on ytm's own background, nothing upscaled except where noted. Needs Pillow.
"""

from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

OUT = Path.home() / "Videos" / "ytm-launch"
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
    """5:2: the terrain visualizer full screen as the backdrop, a large "ytm", the Now Playing card."""
    W, H = 1500, 600
    terrain = raw("hero-terrain")  # 1920×1080, the hero's full-screen terrain frame
    # Inside the full-screen frame's border.
    band = terrain.crop((20, 200, 1900, 952)).resize((W, H), Image.LANCZOS)
    canvas = Image.blend(Image.new("RGB", (W, H), BG), band, 0.55)
    # The Now Playing card: cover art, title, the mini visualizer and the transport (cover-np, 120×33).
    np = raw("cover-np").crop((200, 112, 1114, 1010))
    card = fit(np, 470, 462)
    cx, cy = W - 150 - card.width, (H - card.height) // 2
    shadow = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    ImageDraw.Draw(shadow).rounded_rectangle((cx - 6, cy - 6, cx + card.width + 6, cy + card.height + 6), 12, fill=(0, 0, 0, 200))
    canvas = Image.alpha_composite(canvas.convert("RGBA"), shadow.filter(ImageFilter.GaussianBlur(14))).convert("RGB")
    canvas.paste(card, (cx, cy))
    # "ytm", large, amber with a soft glow, in the left half of the central 80 %.
    font = ImageFont.truetype(BOLD, 250)
    text = "ytm"
    box = ImageDraw.Draw(canvas).textbbox((0, 0), text, font=font)
    tw, th = box[2] - box[0], box[3] - box[1]
    tx = 150 + ((cx - 40 - 150) - tw) // 2 - box[0]
    ty = (H - th) // 2 - box[1] - 10
    glow = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    ImageDraw.Draw(glow).text((tx, ty), text, font=font, fill=AMBER + (200,))
    canvas = Image.alpha_composite(canvas.convert("RGBA"), glow.filter(ImageFilter.GaussianBlur(22))).convert("RGB")
    ImageDraw.Draw(canvas).text((tx, ty), text, font=font, fill=AMBER)
    canvas.save(OUT / "01-cover.png", optimize=True)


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
    """ytm (the demo account, 120×36) in Ghostty, Ptyxis (VTE), xterm and xterm.js, 2×2."""
    W, H = 1600, 900
    canvas = Image.new("RGB", (W, H), BG)
    draw = ImageDraw.Draw(canvas)
    label = ImageFont.truetype(BOLD, 26)
    # Ghostty: the full-screen 120×33 capture (cover-np). Ptyxis: without its header bar, whose title
    # is the command's full path (a home directory).
    cells = [("cover-np", "Ghostty"), ("term-ptyxis", "Ptyxis (VTE)"), ("term-xterm", "xterm"), ("term-xtermjs", "xterm.js")]
    cw, ch, pad, lab = W // 2, H // 2, 14, 38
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


MEDIA = Path(__file__).resolve().parents[2] / "docs" / "media"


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
    OUT.mkdir(parents=True, exist_ok=True)
    cover()
    badge()
    images()
    terminals()
    readme()
    for f in ("01-cover.png", "04-account-badge.png", "08-real-images.png", "09-terminals.png"):
        im = Image.open(OUT / f)
        print(f, im.size, f"{(OUT / f).stat().st_size / 1e6:.2f} MB")
