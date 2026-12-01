#!/usr/bin/env python3
"""Build a ready-to-deploy HoloCubic SD-card package for Cyber Fish Tank (Style 1 + Style 2).

Follows AGENTS.md ("method in the repo, data at local"): all binary runtime assets
(.bin fonts, .bmp jellyfish/tropical fish/aquascape frames, .png previews/icon) are
generated locally into the output directory rather than committed to git.

Style 2 (Planted Aquarium Espresso) artwork source resolution:
  1. --espresso-src <dir> containing espresso-fish-atlas.png and espresso-scenes/bg2..7.png
  2. DATA_ROOT/art/espresso/ (resolved via --data-dir -> FISHTANK_DATA_DIR -> ~/.config/fish-tank/config.json)
  3. Built-in procedural planted aquascapes and 13 tropical fish sprites (works out of the box)

Usage:
  python3 holocubic/tools/build_package.py
  python3 holocubic/tools/build_package.py --espresso-src /path/to/espresso-art
  python3 holocubic/tools/build_package.py --out-dir /path/to/sd/apps/fish_tank
"""
from __future__ import annotations

import argparse
import base64
import hashlib
import json
import math
import os
import random
import re
import shutil
import struct
from pathlib import Path
from typing import Dict, List, Optional, Tuple

from PIL import Image, ImageDraw, ImageFont, ImageOps

REPO_ROOT = Path(__file__).resolve().parents[2]
SRC_PKG = REPO_ROOT / "holocubic" / "package"

SCALE = 6

# Jellyfish vertical color gradient: amber bell -> lavender -> ice-blue tentacles
JELLY_COLORS = [
    (0, (255, 160, 66)),
    (10, (255, 196, 101)),
    (16, (255, 216, 150)),
    (21, (201, 185, 224)),
    (28, (138, 188, 249)),
    (40, (221, 250, 255)),
]

# 5x7 pixel glyph masks for the compact X-tail fish (HoloCubic-S3 kFishStyles[1])
XTAIL_GLYPHS = {
    "X": [17, 17, 10, 4, 10, 17, 17],
    "x": [0, 0, 17, 10, 4, 10, 17],
    "<": [1, 2, 4, 8, 4, 2, 1],
    ">": [16, 8, 4, 2, 4, 8, 16],
    "(": [2, 4, 8, 8, 8, 4, 2],
    ")": [8, 4, 2, 2, 2, 4, 8],
    "/": [1, 1, 2, 4, 8, 16, 16],
    "\\": [16, 16, 8, 4, 2, 1, 1],
    "o": [0, 0, 14, 17, 17, 17, 14],
    "O": [14, 17, 17, 17, 17, 17, 14],
}

# Swim box dimensions matching espresso.lua (13 built-in tropical species)
ESPRESSO_FISH = [
    ("NEON", 28, 14),
    ("GUPPY1", 46, 28),
    ("BLACK", 38, 24),
    ("CORY", 40, 24),
    ("SHRIMP", 36, 16),
    ("HATCHET", 40, 22),
    ("TRANSLUCENT", 44, 20),
    ("MOLLY", 52, 32),
    ("PUFFER", 37, 19),
    ("PLATY", 38, 24),
    ("PANCHAX", 44, 19),
    ("LOACH", 48, 25),
    ("NOTHO", 36, 20),
]

MONO_FONT_CANDIDATES = [
    "/usr/share/fonts/truetype/dejavu/DejaVuSansMono-Bold.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf",
    "/usr/share/fonts/truetype/liberation/LiberationMono-Bold.ttf",
    "/usr/share/fonts/truetype/liberation/LiberationMono-Regular.ttf",
    "/usr/share/fonts/truetype/freefont/FreeMonoBold.ttf",
    "/usr/share/fonts/truetype/freefont/FreeMono.ttf",
    "/System/Library/Fonts/Menlo.ttc",
    "C:/Windows/Fonts/consola.ttf",
]


def resolve_data_root(cli_data_dir: Optional[str]) -> Optional[Path]:
    if cli_data_dir:
        return Path(cli_data_dir).expanduser().resolve()
    env_dir = os.environ.get("FISHTANK_DATA_DIR")
    if env_dir:
        return Path(env_dir).expanduser().resolve()
    cfg = Path.home() / ".config" / "fish-tank" / "config.json"
    if cfg.is_file():
        try:
            doc = json.loads(cfg.read_text(encoding="utf-8"))
            val = doc.get("dataDir") or doc.get("data_dir") or doc.get("DATA_ROOT")
            if val:
                return Path(val).expanduser().resolve()
        except (OSError, ValueError):
            pass
    return None


def resolve_out_dir(cli_out_dir: Optional[str], cli_data_dir: Optional[str]) -> Path:
    if cli_out_dir:
        return Path(cli_out_dir).expanduser().resolve()
    data_root = resolve_data_root(cli_data_dir)
    if data_root is not None:
        return data_root / "output" / "holocubic" / "fish_tank"
    return REPO_ROOT / "output" / "holocubic" / "fish_tank"


def resolve_espresso_src(cli_src: Optional[str], cli_data_dir: Optional[str]) -> Optional[Path]:
    candidates = []
    if cli_src:
        candidates.append(Path(cli_src).expanduser().resolve())
    data_root = resolve_data_root(cli_data_dir)
    if data_root is not None:
        candidates.append(data_root / "art" / "espresso")
    for cand in candidates:
        if (cand / "espresso-fish-atlas.png").is_file() and (cand / "espresso-scenes").is_dir():
            return cand
    return None


# ------------------------------------------------------------------ LVGL v8 binary font writer
def lvgl_section(name: bytes, data: bytes) -> bytes:
    data += bytes(-len(data) % 4)
    return struct.pack("<I4s", len(data) + 8, name) + data


def lvgl_bitmap(mask: Optional[Image.Image]) -> bytes:
    if mask is None:
        return bytes(2)
    width, height = mask.size
    assert width <= 15 and height <= 15, f"LVGL glyph cell {width}x{height} exceeds 4-bit wh_bits"
    bits = f"00{width:04b}{height:04b}" + "".join(f"{round(p / 85):02b}" for p in mask.tobytes())
    bits += "0" * (-len(bits) % 8)
    return int(bits, 2).to_bytes(len(bits) // 8, "big")


def build_lvgl_font(masks: Dict[str, Optional[Image.Image]], advance: int, height: int) -> bytes:
    head = struct.pack(
        "<IHHHhHhHhhHH10BhH",
        1, 3, height, height, 0, height, 0, 0,
        0, height, advance, 16, 0, 0, 0, 2, 1, 4, 0, 0, 0, 0, 0, 0,
    )
    first, last = min(map(ord, masks)), max(map(ord, masks))
    count = last - first + 1
    cmap = struct.pack("<IIIHHHBB", 1, 28, first, count, 1, count, 2, 0)
    glyphs = bytearray()
    offsets = [8]
    for code in range(first, last + 1):
        offsets.append(8 + len(glyphs))
        glyphs.extend(lvgl_bitmap(masks.get(chr(code))))
    loca = struct.pack("<I", len(offsets)) + struct.pack(f"<{len(offsets)}H", *offsets)
    return (
        lvgl_section(b"head", head)
        + lvgl_section(b"cmap", cmap)
        + lvgl_section(b"loca", loca)
        + lvgl_section(b"glyf", bytes(glyphs))
    )


def find_mono_font(size: int) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    for candidate in MONO_FONT_CANDIDATES:
        if Path(candidate).is_file():
            try:
                return ImageFont.truetype(candidate, size=size)
            except OSError:
                continue
    return ImageFont.load_default()


def render_ascii_cells(cell_w: int, cell_h: int) -> Dict[str, Image.Image]:
    ss = 4
    font = find_mono_font(round(cell_h * 0.88 * ss))
    ascent, descent = font.getmetrics() if hasattr(font, "getmetrics") else (cell_h * ss, 0)
    baseline_y = round((cell_h * ss - (ascent + descent)) / 2)
    masks: Dict[str, Image.Image] = {}
    for code in range(32, 127):
        ch = chr(code)
        hi = Image.new("L", (cell_w * ss, cell_h * ss), 0)
        if ch != " ":
            draw = ImageDraw.Draw(hi)
            bbox = draw.textbbox((0, 0), ch, font=font)
            tw = bbox[2] - bbox[0]
            x = round((cell_w * ss - tw) / 2) - bbox[0]
            draw.text((x, baseline_y), ch, fill=255, font=font)
        masks[ch] = hi.resize((cell_w, cell_h), Image.Resampling.LANCZOS)
    return masks


def build_xtail_masks() -> Dict[str, Image.Image]:
    masks: Dict[str, Image.Image] = {}
    for ch, rows in XTAIL_GLYPHS.items():
        src = Image.new("L", (5, 7))
        src.putdata([255 if row & (16 >> x) else 0 for row in rows for x in range(5)])
        masks[ch] = src.resize((8, 11), Image.Resampling.NEAREST)
    return masks


# ------------------------------------------------------------------ RGB565 BMP writer
def write_bmp565(path: Path, image: Image.Image, *, backdrop: bool = False) -> None:
    im = image.convert("RGBA")
    w, h = im.size
    stride = (w * 2 + 3) & ~3
    pixels = bytearray(stride * h)
    for y in range(h):
        for x in range(w):
            r, g, b, a = im.getpixel((x, y))
            if not backdrop and a < 255:
                opacity = a / 255.0
                r, g, b = round(r * opacity), round(g * opacity), round(b * opacity)
            word = ((r >> 3) << 11) | ((g >> 2) << 5) | (b >> 3)
            val = word if backdrop else ((word or 0x0020) if a >= 50 else 0)
            struct.pack_into("<H", pixels, (h - 1 - y) * stride + 2 * x, val)
    if backdrop:
        h -= 85
        if h <= 0 or any(pixels[h * stride :]):
            raise ValueError(f"{path.name}: upper 85 rows must be entirely black")
        del pixels[h * stride :]
    header = struct.pack("<2sIHHI", b"BM", 66 + len(pixels), 0, 0, 66)
    dib = struct.pack("<IiiHHIIiiIIIII", 40, w, h, 1, 16, 3, len(pixels), 0, 0, 0, 0, 0xF800, 0x07E0, 0x001F)
    path.write_bytes(header + dib + pixels)


# ------------------------------------------------------------------ Style 1: Jellyfish + plants
def jelly_gradient(y: int) -> Tuple[int, int, int]:
    for (lo, a), (hi, b) in zip(JELLY_COLORS, JELLY_COLORS[1:]):
        if y <= hi:
            return tuple(round(x + (z - x) * (y - lo) / (hi - lo)) for x, z in zip(a, b))
    return JELLY_COLORS[-1][1]


def render_jellyfish(phase: float) -> Image.Image:
    w, h = 36, 42
    mask = Image.new("L", (w * SCALE, h * SCALE), 0)
    pen = ImageDraw.Draw(mask)

    def stroke(points: List[Tuple[float, float]], width: float = 1.0, opacity: int = 255) -> None:
        pen.line(
            [(round((18 + x) * SCALE), round(y * SCALE)) for x, y in points],
            fill=opacity,
            width=round(width * SCALE),
            joint="curve",
        )

    beat = (1.0 - math.cos(phase)) / 2.0
    radius = 15.0 - 3.0 * beat
    rim = 14.5 - 1.3 * beat
    crown = 2.5 + beat

    for origin, length, swing, offset in [
        (-0.82, 19.0, 3.4, 0.4),
        (0.82, 21.0, 3.2, 2.0),
        (-0.25, 23.0, 2.5, 1.4),
        (0.24, 25.0, 2.8, 3.8),
    ]:
        points, ribbon = [], []
        for j in range(37):
            t = j / 36.0
            x = (
                radius * origin * (1.0 - 0.18 * t)
                + swing * math.sin(math.pi * t / 2.0) * math.sin(8.0 * t - phase + offset)
                + 2.2 * t * math.sin(phase - t * 2.0)
            )
            y = rim + length * t + 1.2 * t * math.cos(phase + offset)
            points.append((x, y))
            ribbon.append((x + (1.0 - t) * 3.3 * math.sin(13.0 * t + offset), y))
        stroke(points, 1.0 if abs(origin) > 0.5 else 1.2)
        if abs(origin) < 0.5:
            stroke(ribbon, 0.8, 205)

    for offset in (-0.48, 0.48):
        points = []
        for i in range(19):
            t = i / 18.0
            points.append((offset * radius * math.sin(t * math.pi / 2.0), crown + 1.0 + (rim - crown - 2.0) * (t ** 1.45)))
        stroke(points, 0.75, 145)

    stroke(
        [(radius * math.cos(i * math.pi / 48.0), rim - (rim - crown) * (math.sin(i * math.pi / 48.0) ** 0.82)) for i in range(49)],
        1.23,
    )
    stroke(
        [(-radius + 2.0 * radius * i / 60.0, rim + 1.65 * abs(math.sin(i * math.pi / 15.0))) for i in range(61)],
        1.0,
    )
    stroke(
        [(-radius * 0.68 + i * radius * 0.03, rim - 2.1 - 0.7 * math.sin(i * math.pi / 26.0)) for i in range(27)],
        0.62,
        168,
    )

    alpha = mask.resize((w, h), Image.Resampling.LANCZOS)
    image = Image.new("RGBA", (w, h))
    for y in range(h):
        color = jelly_gradient(y)
        for x in range(w):
            image.putpixel((x, y), (*color, alpha.getpixel((x, y))))
    return image


def parse_plants_lua(path: Path) -> Dict[str, List[Tuple[int, List[Tuple[float, float]]]]]:
    src = path.read_text(encoding="utf-8")
    shapes: Dict[str, List[Tuple[int, List[Tuple[float, float]]]]] = {}
    for kind in ("kelp", "pennywort", "feather"):
        m = re.search(rf"{kind}\s*=\s*\{{(.*?)\n  \}}", src, re.S)
        assert m, f"Missing plant kind {kind} in {path}"
        entries = []
        for row_m in re.finditer(r"\{\s*(0x[0-9A-Fa-f]+)\s*,([^}]+)\}", m.group(1)):
            color = int(row_m.group(1), 16)
            nums = [float(tok.strip()) for tok in row_m.group(2).split(",") if tok.strip()]
            pts = [(nums[i], nums[i + 1]) for i in range(0, len(nums), 2)]
            entries.append((color, pts))
        shapes[kind] = entries
    return shapes


def render_plant_preview(
    shapes: Dict[str, List[Tuple[int, List[Tuple[float, float]]]]],
    kind: str,
) -> Image.Image:
    im = Image.new("RGBA", (64 * SCALE, 48 * SCALE), (0, 0, 0, 0))
    pen = ImageDraw.Draw(im)
    height = {"pennywort": 23.0, "kelp": 31.0, "feather": 42.0}[kind]
    lean = 1.5
    cx, base_y = 32.0, 45.0
    for color, pts in shapes[kind]:
        rgba = ((color >> 16) & 255, (color >> 8) & 255, color & 255, 255)
        poly = []
        for px, py in pts:
            t = py / 32.0
            poly.append(((cx + px + lean * t * t) * SCALE, (base_y - height * t) * SCALE))
        pen.line(poly, fill=rgba, width=SCALE, joint="curve")
    return im.resize((64, 48), Image.Resampling.LANCZOS)


# ------------------------------------------------------------------ Style 2: Espresso builder
def black_fraction(image: Image.Image) -> float:
    return (
        sum(r < 8 and g < 4 and b < 8 for r, g, b in struct.iter_unpack("BBB", image.tobytes()))
        / (image.width * image.height)
    )


def frame_backdrop(photo: Image.Image) -> Image.Image:
    for percent in range(100, 44, -2):
        w, h = round(320 * percent / 100), round(240 * percent / 100)
        fg = photo.resize((w, h), Image.Resampling.LANCZOS)
        scene = Image.new("RGB", (320, 240))
        x, y = (320 - w) // 2, 240 - h
        scene.paste(fg, (x, y))
        if x:
            scene.paste(ImageOps.mirror(fg.crop((0, 0, x, h))), (0, y))
        right = 320 - w - x
        if right:
            scene.paste(ImageOps.mirror(fg.crop((w - right, 0, w, h))), (x + w, y))
        if black_fraction(scene) >= 0.66:
            return scene
    raise ValueError("Edited backdrop needs more open water")


def procedural_backdrop(scene_id: int) -> Image.Image:
    """Synthesize a dark-water planted aquascape (320x240, upper 85+ rows pure black)."""
    rng = random.Random(1000 + scene_id * 37)
    im = Image.new("RGB", (320, 240), (0, 0, 0))
    draw = ImageDraw.Draw(im)

    sand_palettes = {
        2: ((146, 132, 98), (94, 86, 62)),
        3: ((162, 146, 108), (112, 98, 72)),
        4: ((178, 162, 128), (126, 114, 88)),
        5: ((156, 142, 108), (104, 92, 68)),
        6: ((196, 186, 160), (144, 134, 112)),
        7: ((58, 56, 52), (34, 34, 32)),
    }
    sand_hi, sand_lo = sand_palettes[scene_id]
    base_h = {2: 204, 3: 206, 4: 202, 5: 206, 6: 210, 7: 212}[scene_id]

    # Substrate bed
    for y in range(base_h, 240):
        t = (y - base_h) / max(1, 239 - base_h)
        for x in range(320):
            n = rng.randint(-12, 12)
            r = max(8, min(255, round(sand_hi[0] * (1 - t * 0.35) + sand_lo[0] * (t * 0.35)) + n))
            g = max(8, min(255, round(sand_hi[1] * (1 - t * 0.35) + sand_lo[1] * (t * 0.35)) + n))
            b = max(8, min(255, round(sand_hi[2] * (1 - t * 0.35) + sand_lo[2] * (t * 0.35)) + n))
            im.putpixel((x, y), (r, g, b))

    def draw_rock(cx: int, cy: int, rx: int, ry: int, moss: bool = True) -> None:
        pts = []
        for i in range(14):
            a = 2 * math.pi * i / 14
            rad = 0.85 + 0.25 * rng.random()
            pts.append((cx + math.cos(a) * rx * rad, cy + math.sin(a) * ry * rad))
        draw.polygon(pts, fill=(62, 66, 58), outline=(36, 40, 34))
        if moss:
            for _ in range(rx * 2):
                mx = cx + rng.randint(-rx, rx)
                my = cy - rng.randint(0, ry)
                draw.ellipse([mx - 3, my - 2, mx + 3, my + 2], fill=(rng.randint(44, 88), rng.randint(105, 152), rng.randint(28, 52)))

    def draw_stem(x: int, top_y: int, bottom_y: int) -> None:
        top_y = max(108, top_y)
        draw.line([(x, bottom_y), (x + rng.randint(-4, 4), top_y)], fill=(46, 118, 44), width=2)
        for y in range(bottom_y - 4, top_y, -5):
            for side in (-1, 1):
                lx = x + side * rng.randint(3, 7)
                draw.ellipse([min(x, lx), y - 2, max(x, lx), y + 2], fill=(rng.randint(52, 98), rng.randint(135, 178), rng.randint(36, 62)))

    if scene_id == 2:  # 苔石浅滩
        draw_rock(72, 186, 36, 28, True)
        draw_rock(32, 198, 22, 18, True)
        draw_rock(114, 206, 20, 14, True)
        for sx in (48, 62, 86):
            draw_stem(sx, 146 + rng.randint(0, 14), 196)
    elif scene_id == 3:  # 密植草坪
        for sx in range(24, 300, 16):
            draw_stem(sx, 164 + rng.randint(0, 22), 214)
        draw_rock(76, 204, 22, 16, True)
        draw_rock(242, 198, 28, 20, True)
    elif scene_id == 4:  # 岩石小径
        draw_rock(56, 196, 28, 20, True)
        draw_rock(148, 190, 32, 24, True)
        draw_rock(252, 202, 26, 16, True)
        for sx in (136, 148, 162):
            draw_stem(sx, 138 + rng.randint(0, 16), 192)
    elif scene_id == 5:  # 林间束光
        draw_rock(70, 204, 22, 14, False)
        draw_rock(226, 184, 32, 30, True)
        draw_rock(266, 202, 22, 18, True)
        for sx in (238, 250, 262):
            draw_stem(sx, 132 + rng.randint(0, 14), 196)
    elif scene_id == 6:  # 沉木草岛
        draw_rock(68, 184, 36, 32, True)
        draw.line([(295, 212), (242, 152), (186, 134)], fill=(96, 68, 38), width=8, joint="curve")
        draw.line([(256, 168), (222, 148)], fill=(78, 54, 30), width=5)
        for sx in (54, 72, 90, 246):
            draw_stem(sx, 150 + rng.randint(0, 18), 204)
    else:  # 7: 暗砾孤石
        draw_rock(214, 198, 26, 22, True)
        draw.line([(238, 204), (228, 156), (192, 126)], fill=(92, 126, 52), width=2)
        for lx, ly in [(216, 142), (204, 134), (192, 126)]:
            draw.ellipse([lx - 5, ly - 2, lx + 5, ly + 2], fill=(108, 152, 58))

    # Guarantee upper 85 rows are pure black
    draw.rectangle([0, 0, 319, 85], fill=(0, 0, 0))
    return im


PROCEDURAL_SPECIES_STYLES = [
    # (body, stripe, fin, accent, shape)
    ((180, 210, 226), (32, 186, 255), (236, 56, 56), (255, 255, 255), "slim"),       # 1 Neon
    ((136, 176, 196), (255, 118, 42), (255, 96, 46), (144, 74, 214), "guppy"),       # 2 Guppy
    ((148, 156, 162), (38, 42, 46), (52, 56, 62), (220, 224, 228), "deep"),          # 3 Black Skirt
    ((168, 146, 114), (102, 86, 64), (186, 166, 134), (72, 60, 44), "cory"),         # 4 Cory
    ((164, 154, 124), (130, 120, 92), (184, 176, 148), (48, 44, 34), "shrimp"),      # 5 Shrimp
    ((188, 196, 204), (124, 136, 148), (212, 220, 226), (68, 76, 84), "hatchet"),    # 6 Hatchet
    ((168, 188, 204), (214, 228, 240), (142, 164, 182), (44, 52, 62), "slim"),       # 7 Glass Cat
    ((178, 186, 192), (132, 142, 150), (156, 166, 174), (224, 232, 238), "molly"),   # 8 Sailfin Molly
    ((186, 174, 84), (72, 74, 34), (206, 198, 128), (232, 228, 196), "puffer"),      # 9 Puffer
    ((246, 124, 24), (255, 166, 42), (232, 92, 18), (34, 28, 24), "platy"),          # 10 Platy
    ((192, 110, 74), (228, 154, 92), (208, 134, 108), (78, 52, 38), "slim"),         # 11 Panchax
    ((246, 186, 26), (26, 24, 22), (242, 138, 24), (255, 214, 72), "loach"),         # 12 Clown Loach
    ((86, 162, 202), (226, 72, 46), (48, 154, 228), (244, 62, 42), "guppy"),         # 13 Killifish
]


def procedural_fish_sprite(index: int, w: int, h: int) -> Image.Image:
    """Synthesize a crisp right-facing tropical fish sprite at 3x oversample."""
    W, H = (w - 2) * 3, (h - 5) * 3
    im = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    draw = ImageDraw.Draw(im)
    body, stripe, fin, accent, shape = PROCEDURAL_SPECIES_STYLES[index]
    cy = H // 2

    if shape == "shrimp":
        draw.polygon([(W * 0.08, cy + H * 0.2), (W * 0.35, cy - H * 0.22), (W * 0.85, cy - H * 0.12), (W * 0.94, cy + H * 0.05), (W * 0.45, cy + H * 0.16)], fill=(*body, 235), outline=(*accent, 255))
        for lx in (0.45, 0.56, 0.67, 0.77):
            draw.line([(W * lx, cy + H * 0.1), (W * (lx + 0.05), H - 2)], fill=(*accent, 220), width=2)
    else:
        tail_x = W * (0.34 if shape == "guppy" else 0.26)
        tail_top = H * (0.04 if shape == "guppy" else 0.18)
        tail_bot = H * (0.96 if shape == "guppy" else 0.82)
        draw.polygon([(tail_x, cy), (W * 0.03, tail_top), (W * 0.11, cy), (W * 0.03, tail_bot)], fill=(*fin, 245), outline=(28, 30, 32, 255))

        # Dorsal fin
        dorsal_top = H * (0.03 if shape == "molly" else 0.08)
        draw.polygon([(W * 0.36, cy - H * 0.18), (W * 0.52, dorsal_top), (W * 0.70, cy - H * 0.18)], fill=(*fin, 235), outline=(28, 30, 32, 240))
        # Ventral fin
        draw.polygon([(W * 0.42, cy + H * 0.18), (W * 0.54, H * 0.92), (W * 0.64, cy + H * 0.18)], fill=(*fin, 225))

        # Main body ellipse
        bh = H * (0.34 if shape in ("deep", "hatchet", "platy") else 0.26)
        draw.ellipse([W * 0.22, cy - bh, W * 0.96, cy + bh], fill=(*body, 255), outline=(28, 32, 34, 255))

        # Markings
        if shape == "loach":
            for bx in (0.40, 0.62, 0.80):
                draw.rectangle([W * bx, cy - bh + 2, W * (bx + 0.10), cy + bh - 2], fill=(*stripe, 240))
        elif shape == "puffer":
            for sx in (0.36, 0.48, 0.60, 0.72):
                for sy in (-0.12, 0.04):
                    draw.ellipse([W * sx, cy + H * sy, W * sx + 4, cy + H * sy + 4], fill=(*stripe, 220))
        elif shape == "deep":
            for bx in (0.46, 0.64):
                draw.line([(W * bx, cy - bh + 3), (W * bx, cy + bh - 3)], fill=(*stripe, 220), width=4)
        else:
            draw.line([(W * 0.30, cy - 1), (W * 0.84, cy - 1)], fill=(*stripe, 235), width=max(2, round(H * 0.09)))
            if index == 0:  # Neon red lower half
                draw.line([(W * 0.30, cy + 3), (W * 0.68, cy + 3)], fill=(*fin, 240), width=max(2, round(H * 0.08)))

    # Eye
    ex, ey = round(W * 0.83), round(cy - H * 0.06)
    er = max(2, round(min(W, H) * 0.07))
    draw.ellipse([ex - er, ey - er, ex + er, ey + er], fill=(248, 248, 248, 255), outline=(20, 22, 24, 255))
    draw.ellipse([ex - max(1, er // 2), ey - max(1, er // 2), ex + max(1, er // 2), ey + max(1, er // 2)], fill=(14, 16, 18, 255))
    return im


def build_espresso_assets(dest: Path, espresso_src: Optional[Path]) -> str:
    dest.mkdir(parents=True, exist_ok=True)
    shutil.copy2(SRC_PKG / "espresso" / "LICENSE.txt", dest / "LICENSE.txt")

    previews = Image.new("RGB", (6 * 160, 120))
    for i in range(2, 8):
        if espresso_src is not None:
            with Image.open(espresso_src / "espresso-scenes" / f"bg{i}.png") as photo:
                scene = frame_backdrop(photo.convert("RGB"))
        else:
            scene = procedural_backdrop(i)
        write_bmp565(dest / f"bg{i}.bmp", scene, backdrop=True)
        previews.paste(scene.resize((160, 120), Image.Resampling.LANCZOS), ((i - 2) * 160, 0))
    previews.save(dest / "scenes.png", optimize=True)

    thumbs = Image.new("RGBA", (64 * len(ESPRESSO_FISH), 36), (0, 0, 0, 0))
    atlas = Image.open(espresso_src / "espresso-fish-atlas.png").convert("RGBA") if espresso_src is not None else None

    for index, (_, w, h) in enumerate(ESPRESSO_FISH):
        if atlas is not None:
            col, row = index % 4, index // 4
            cell = atlas.crop((
                round(col * atlas.width / 4),
                round(row * atlas.height / 4),
                round((col + 1) * atlas.width / 4),
                round((row + 1) * atlas.height / 4),
            ))
            box = cell.getchannel("A").point(lambda a: 255 if a >= 110 else 0).getbbox()
            if not box:
                raise ValueError(f"Empty atlas cell {index + 1}")
            sprite = ImageOps.contain(cell.crop(box), ((w - 2) * 3, (h - 5) * 3), Image.Resampling.LANCZOS)
        else:
            sprite = procedural_fish_sprite(index, w, h)

        for pose in range(10):
            phase = 2.0 * math.pi * pose / 8.0
            tile = Image.new("RGBA", (w * 3, h * 3), (0, 0, 0, 0))
            for x in range(sprite.width):
                u = x / max(1, sprite.width - 1)
                flex = (1.0 - u) ** 1.8
                dy = round(3.0 * min(3.6, h * 0.12) * flex * math.sin(phase - 1.25 * u)) if pose < 8 else 0
                tile.paste(
                    sprite.crop((x, 0, x + 1, sprite.height)),
                    ((tile.width - sprite.width) // 2 + x, (tile.height - sprite.height) // 2 + dy),
                )
            if pose >= 8:
                turn_w = max(1, round(tile.width * (0.62 if pose == 8 else 0.28)))
                front = Image.new("RGBA", tile.size, (0, 0, 0, 0))
                front.paste(tile.resize((turn_w, tile.height), Image.Resampling.LANCZOS), ((tile.width - turn_w) // 2, 0))
                tile = front
            tile = tile.resize((w, h), Image.Resampling.LANCZOS)
            for side, im in (("r", tile), ("l", ImageOps.mirror(tile))):
                write_bmp565(dest / f"f{index + 1}{side}{pose}.bmp", im)

        with Image.open(dest / f"f{index + 1}r0.bmp") as frame:
            thumb = frame.convert("RGBA")
            thumb.putdata([
                (r, g, b, 255 if (r or g or b) else 0)
                for r, g, b, _ in struct.iter_unpack("4B", thumb.tobytes())
            ])
            thumbs.paste(thumb, (index * 64 + (64 - w) // 2, (36 - h) // 2))
    thumbs.save(dest / "fish-picker.png", optimize=True)
    return f"local source ({espresso_src})" if espresso_src is not None else "procedural fallback"


def render_app_icon(shapes: Dict[str, List[Tuple[int, List[Tuple[float, float]]]]]) -> Image.Image:
    size = 144
    ss = 2
    W = size * ss
    im = Image.new("RGB", (W, W), (4, 10, 16))
    draw = ImageDraw.Draw(im)

    for y in range(W):
        t = y / (W - 1)
        draw.line([(0, y), (W, y)], fill=(round(3 + 6 * t), round(10 + 18 * t), round(18 + 26 * t)))

    wave_pts = [(x, 70 + 6 * math.sin(x * 0.055)) for x in range(18, W - 18, 4)]
    draw.line(wave_pts, fill=(42, 191, 222), width=4, joint="curve")

    for kind, px, ph, lean in [("kelp", 58, 72, -4), ("feather", 230, 86, 5), ("pennywort", 142, 54, 2)]:
        for color, pts in shapes[kind]:
            rgb = ((color >> 16) & 255, (color >> 8) & 255, color & 255)
            poly = [(px + x0 * 2.1 + lean * (y0 / 32.0) ** 2, W - 22 - ph * (y0 / 32.0)) for x0, y0 in pts]
            draw.line(poly, fill=rgb, width=3, joint="curve")

    for bx, by, br in [(136, 174, 6), (144, 148, 4), (174, 92, 5), (242, 138, 4)]:
        draw.ellipse([bx - br, by - br, bx + br, by + br], outline=(70, 156, 255), width=3)

    jelly = render_jellyfish(0.3).resize((36 * 3, 42 * 3), Image.Resampling.LANCZOS)
    im.paste(jelly, (28, 82), jelly)

    font = find_mono_font(26)
    draw.text((146, 108), "><((o)>", fill=(255, 176, 119), font=font)
    small_font = find_mono_font(20)
    draw.text((166, 152), ">)))'>", fill=(0, 150, 255), font=small_font)

    draw.rounded_rectangle([8, 8, W - 9, W - 9], radius=24, outline=(42, 191, 222), width=4)
    return im.resize((size, size), Image.Resampling.LANCZOS)


def format_size(total_bytes: int) -> str:
    if total_bytes >= 1024 * 1024:
        return f"约 {total_bytes / (1024 * 1024):.2f} MiB"
    return f"约 {total_bytes / 1024:.1f} KiB"


def build_package(out_dir: Path, espresso_src: Optional[Path] = None) -> None:
    if out_dir.exists():
        shutil.rmtree(out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    line_dir = out_dir / "line"
    line_dir.mkdir(parents=True, exist_ok=True)

    # 1. Copy method/source files from holocubic/package/
    for item in sorted(SRC_PKG.iterdir()):
        if item.name == "info.html" or item.is_dir():
            continue
        shutil.copy2(item, out_dir / item.name)

    # 2. Build LVGL v8 binary fonts
    ascii_masks = render_ascii_cells(8, 14)
    (out_dir / "aquarium-ascii.bin").write_bytes(build_lvgl_font(ascii_masks, advance=8, height=14))

    xtail_masks = build_xtail_masks()
    (out_dir / "x-tail.bin").write_bytes(build_lvgl_font(xtail_masks, advance=9, height=11))

    plume_masks = {ch: mask.resize((6, 12), Image.Resampling.LANCZOS) for ch, mask in ascii_masks.items()}
    (out_dir / "plume-small.bin").write_bytes(build_lvgl_font(plume_masks, advance=6, height=12))

    # 3. Build Style 1 line jellyfish frames + choices.png
    shapes = parse_plants_lua(SRC_PKG / "plants.lua")
    sheet = Image.new("RGBA", (64 * 4, 48), (0, 0, 0, 0))
    for frame in range(16):
        im = render_jellyfish(2.0 * math.pi * frame / 16.0)
        write_bmp565(line_dir / f"j{frame}.bmp", im)
        if frame == 0:
            sheet.paste(im, (14, 3), im)
    for idx, kind in enumerate(("kelp", "pennywort", "feather"), start=1):
        preview = render_plant_preview(shapes, kind)
        sheet.paste(preview, (64 * idx, 0), preview)
    sheet.save(line_dir / "choices.png", optimize=True)

    # 4. Build Style 2 Planted Aquarium Espresso assets
    espresso_mode = build_espresso_assets(out_dir / "espresso", espresso_src)

    # 5. Build app icon (main.png)
    icon_path = out_dir / "main.png"
    render_app_icon(shapes).save(icon_path, optimize=True)
    icon_b64 = base64.b64encode(icon_path.read_bytes()).decode("ascii")

    # 6. Render info.html with embedded main.png Base64 + accurate total package size
    info_tpl = (SRC_PKG / "info.html").read_text(encoding="utf-8")
    prelim = info_tpl.replace("{{ICON_BASE64}}", icon_b64).replace("{{PACKAGE_SIZE}}", "约 0.00 MiB")
    (out_dir / "info.html").write_text(prelim, encoding="utf-8")

    total_bytes = sum(p.stat().st_size for p in out_dir.rglob("*") if p.is_file())
    final_info = info_tpl.replace("{{ICON_BASE64}}", icon_b64).replace("{{PACKAGE_SIZE}}", format_size(total_bytes))
    (out_dir / "info.html").write_text(final_info, encoding="utf-8")

    # 7. Print summary + SHA256 digest
    files = sorted(p for p in out_dir.rglob("*") if p.is_file())
    total_bytes = sum(p.stat().st_size for p in files)
    h = hashlib.sha256()
    for f in files:
        rel = f.relative_to(out_dir).as_posix()
        h.update(rel.encode("utf-8"))
        h.update(b"\0")
        h.update(f.read_bytes())
    print(f"Built HoloCubic package -> {out_dir}")
    print(f"  Espresso: {espresso_mode}")
    print(f"  Files   : {len(files)}")
    print(f"  Size    : {total_bytes} bytes ({total_bytes / (1024 * 1024):.2f} MiB)")
    print(f"  SHA256  : {h.hexdigest()}")


def main() -> None:
    parser = argparse.ArgumentParser(description="Build HoloCubic SD-card package for Cyber Fish Tank.")
    parser.add_argument("--out-dir", help="Explicit output directory for the built package")
    parser.add_argument("--data-dir", help="DATA_ROOT override")
    parser.add_argument("--espresso-src", help="Directory with espresso-fish-atlas.png and espresso-scenes/bg2..7.png")
    args = parser.parse_args()
    out_dir = resolve_out_dir(args.out_dir, args.data_dir)
    espresso_src = resolve_espresso_src(args.espresso_src, args.data_dir)
    build_package(out_dir, espresso_src)


if __name__ == "__main__":
    main()
