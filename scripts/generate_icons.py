#!/usr/bin/env python3
"""Generate Wren App & Chrome Extension icons from the official warm-apricot Wren artwork:
- Eliminates faint JPEG padding seam in the background -> pure silky #FCDCB9
- Saves 1024x1024 full-bleed App master (`assets/wren-master-1024.png`)
- Exports 4x-supersampled macOS/Chrome squircle icons (`extension/icons/icon-{128,48,32,16}.png`)
  with optical framing on 32px & 16px so the bird reads larger and sharper in Chrome's toolbar.
"""
from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
ASSETS_DIR = ROOT / "assets"
ICONS_DIR = ROOT / "extension" / "icons"
SOURCE_IMG = ASSETS_DIR / "wren-source-artwork.jpg"


def clean_background_seam(im: Image.Image) -> Image.Image:
    """Smooth out subtle 2-level JPEG/padding background seam around (251, 220, 184)
    without touching the bird (whose lightest cream chest is G<=206, B<=160).
    """
    rgb = im.convert("RGB")
    px = rgb.load()
    w, h = rgb.size
    target = (252, 220, 185)
    for y in range(h):
        for x in range(w):
            r, g, b = px[x, y]
            if abs(r - 251) <= 5 and abs(g - 220) <= 5 and abs(b - 184) <= 5:
                px[x, y] = target
            elif abs(r - 251) <= 8 and abs(g - 220) <= 7 and abs(b - 184) <= 7:
                # Feather transition pixel 50/50
                px[x, y] = ((r + target[0]) // 2, (g + target[1]) // 2, (b + target[2]) // 2)
    return rgb


def make_squircle_mask(size: int, radius_ratio: float = 0.275, inset_ratio: float = 0.03) -> Image.Image:
    ss = 4
    big = size * ss
    inset = int(round(big * inset_ratio))
    radius = int(round((big - 2 * inset) * radius_ratio))
    mask = Image.new("L", (big, big), 0)
    draw = ImageDraw.Draw(mask)
    draw.rounded_rectangle(
        [inset, inset, big - inset - 1, big - inset - 1],
        radius=radius,
        fill=255,
    )
    return mask.resize((size, size), Image.Resampling.LANCZOS)


def render_squircle_icon(
    master: Image.Image,
    size: int,
    crop_margin_ratio: float = 0.0,
    inset_ratio: float = 0.03,
    radius_ratio: float = 0.275,
) -> Image.Image:
    src = master
    if crop_margin_ratio > 0:
        w, h = master.size
        m = int(round(w * crop_margin_ratio))
        src = master.crop((m, m, w - m, h - m))

    resized = src.resize((size, size), Image.Resampling.LANCZOS).convert("RGBA")
    mask = make_squircle_mask(size, radius_ratio=radius_ratio, inset_ratio=inset_ratio)
    out = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    out.paste(resized, (0, 0), mask)

    # Crisp subtle border stroke so the warm apricot badge separates cleanly on white Chrome toolbars too
    ss = 4
    rim_img = Image.new("RGBA", (size * ss, size * ss), (0, 0, 0, 0))
    d = ImageDraw.Draw(rim_img)
    ins = int(round(size * ss * inset_ratio))
    rad = int(round((size * ss - 2 * ins) * radius_ratio))
    d.rounded_rectangle(
        [ins, ins, size * ss - ins - 1, size * ss - ins - 1],
        radius=rad,
        outline=(163, 78, 29, 46),
        width=max(3, size // 24),
    )
    rim = rim_img.resize((size, size), Image.Resampling.LANCZOS)
    return Image.alpha_composite(out, rim)


def main() -> None:
    ASSETS_DIR.mkdir(parents=True, exist_ok=True)
    ICONS_DIR.mkdir(parents=True, exist_ok=True)

    raw = Image.open(SOURCE_IMG)
    if raw.size != (1024, 1024):
        raw = raw.resize((1024, 1024), Image.Resampling.LANCZOS)

    master = clean_background_seam(raw)
    master_out = ASSETS_DIR / "wren-master-1024.png"
    master.save(master_out, format="PNG", optimize=True)

    # 128px & 48px: balanced full posture; 32px & 16px: slight optical zoom (+12%) for toolbar clarity
    specs = [
        (128, 0.02, 0.032),
        (48, 0.03, 0.03),
        (32, 0.055, 0.031),
        (16, 0.065, 0.02),
    ]
    for size, crop_ratio, inset_ratio in specs:
        icon = render_squircle_icon(master, size, crop_margin_ratio=crop_ratio, inset_ratio=inset_ratio)
        icon.save(ICONS_DIR / f"icon-{size}.png", format="PNG", optimize=True)

    print("Generated clean 1024px master and extension/icons/icon-{128,48,32,16}.png")


if __name__ == "__main__":
    main()
