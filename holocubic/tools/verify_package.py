#!/usr/bin/env python3
"""Verify a built HoloCubic Cyber Fish Tank package (Style 1 + Style 2)."""
from __future__ import annotations

import argparse
import base64
import struct
import sys
from pathlib import Path
from PIL import Image

from build_package import ESPRESSO_FISH, resolve_out_dir

REQUIRED_FILES = [
    "app.info",
    "main.lua",
    "aquarium.lua",
    "espresso.lua",
    "espresso-ui.js",
    "plants.lua",
    "fishing.lua",
    "fishing_input.lua",
    "microphone.lua",
    "web.lua",
    "control.html",
    "info.html",
    "main.png",
    "LICENSE",
    "CREDITS.txt",
    "aquarium-ascii.bin",
    "x-tail.bin",
    "plume-small.bin",
    "line/choices.png",
    *[f"line/j{i}.bmp" for i in range(16)],
    "espresso/LICENSE.txt",
    "espresso/scenes.png",
    "espresso/fish-picker.png",
    *[f"espresso/bg{i}.bmp" for i in range(2, 8)],
    *[f"espresso/f{idx}{side}{pose}.bmp" for idx in range(1, 14) for side in ("l", "r") for pose in range(10)],
]

REQUIRED_APP_INFO_KEYS = [
    "name", "name_zh", "name_zh_cn", "name_zh_tw", "name_en",
    "author", "kind", "category", "catalog_scope",
    "entry", "icon", "description", "version",
]


def check_lvgl_font(path: Path) -> None:
    data = path.read_bytes()
    assert len(data) > 64, f"{path.name}: file too small"
    pos = 0
    tags = []
    while pos + 8 <= len(data):
        size, tag = struct.unpack_from("<I4s", data, pos)
        assert size >= 8 and pos + size <= len(data), f"{path.name}: corrupt section {tag!r}"
        tags.append(tag)
        pos += size
    assert tags == [b"head", b"cmap", b"loca", b"glyf"], f"{path.name}: unexpected sections {tags}"


def check_bmp565(path: Path, expected_w: int, expected_h: int) -> None:
    data = path.read_bytes()
    assert len(data) >= 66, f"{path.name}: too short"
    magic, file_size, _, _, offset = struct.unpack_from("<2sIHHI", data, 0)
    assert magic == b"BM" and offset == 66 and file_size == len(data), f"{path.name}: bad BMP header"
    _, w, h, planes, bpp, comp, img_size, _, _, _, _, rmask, gmask, bmask = struct.unpack_from("<IiiHHIIiiIIIII", data, 14)
    assert (w, h, planes, bpp, comp) == (expected_w, expected_h, 1, 16, 3), f"{path.name}: unexpected DIB {(w, h, bpp, comp)}"
    assert (rmask, gmask, bmask) == (0xF800, 0x07E0, 0x001F), f"{path.name}: bad RGB565 masks"
    assert img_size == len(data) - 66, f"{path.name}: payload mismatch"


def verify(pkg_dir: Path) -> None:
    assert pkg_dir.is_dir(), f"Package directory not found: {pkg_dir}"

    missing = [rel for rel in REQUIRED_FILES if not (pkg_dir / rel).is_file()]
    assert not missing, f"Missing required files ({len(missing)}): {missing[:10]}"

    stray = [p.name for p in pkg_dir.rglob("settings.*.json")]
    assert not stray, f"Personal runtime settings leaked into package: {stray}"

    meta = {}
    for line in (pkg_dir / "app.info").read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        k, _, v = line.partition("=")
        meta[k.strip()] = v.strip()
    for key in REQUIRED_APP_INFO_KEYS:
        assert meta.get(key), f"app.info missing key: {key}"
    assert (pkg_dir / meta["entry"]).is_file(), f"app.info entry missing: {meta['entry']}"
    assert (pkg_dir / meta["icon"]).is_file(), f"app.info icon missing: {meta['icon']}"
    assert not meta["icon"].startswith("data:"), "app.info icon must be a relative filename, not data URI"

    with Image.open(pkg_dir / "main.png") as im:
        im.verify()
    with Image.open(pkg_dir / "line" / "choices.png") as im:
        assert im.size == (256, 48), f"choices.png expected 256x48, got {im.size}"
        im.verify()
    with Image.open(pkg_dir / "espresso" / "scenes.png") as im:
        assert im.size == (960, 120), f"scenes.png expected 960x120, got {im.size}"
        im.verify()
    with Image.open(pkg_dir / "espresso" / "fish-picker.png") as im:
        assert im.size == (64 * 13, 36), f"fish-picker.png expected 832x36, got {im.size}"
        im.verify()

    for i in range(16):
        check_bmp565(pkg_dir / "line" / f"j{i}.bmp", 36, 42)
    for i in range(2, 8):
        check_bmp565(pkg_dir / "espresso" / f"bg{i}.bmp", 320, 155)
    for idx, (_, w, h) in enumerate(ESPRESSO_FISH, start=1):
        for side in ("l", "r"):
            for pose in range(10):
                check_bmp565(pkg_dir / "espresso" / f"f{idx}{side}{pose}.bmp", w, h)

    for fn in ("aquarium-ascii.bin", "x-tail.bin", "plume-small.bin"):
        check_lvgl_font(pkg_dir / fn)

    info_html = (pkg_dir / "info.html").read_text(encoding="utf-8")
    assert "{{" not in info_html and "}}" not in info_html, "info.html contains unreplaced placeholders"
    expected_b64 = base64.b64encode((pkg_dir / "main.png").read_bytes()).decode("ascii")
    assert f"data:image/png;base64,{expected_b64}" in info_html, "info.html does not embed original main.png"
    assert meta["version"] in info_html, "info.html version does not match app.info"

    print(f"PASS package verified ({len(REQUIRED_FILES)} required files: Style 1 + Style 2, fonts, 282 RGB565 BMPs, PNGs, app.info, info.html)")


def main() -> None:
    parser = argparse.ArgumentParser(description="Verify built HoloCubic package.")
    parser.add_argument("--out-dir", help="Explicit built package directory")
    parser.add_argument("--data-dir", help="DATA_ROOT override")
    args = parser.parse_args()
    try:
        verify(resolve_out_dir(args.out_dir, args.data_dir))
    except AssertionError as exc:
        print(f"FAIL: {exc}", file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()
