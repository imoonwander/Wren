#!/usr/bin/env python3
"""Validate and package Wren MV3 browser extension into dist/wren-ext-<version>.zip."""
from pathlib import Path
import json
import re
import shutil
import zipfile

ROOT = Path(__file__).resolve().parent.parent
EXT_DIR = ROOT / "extension"
DIST_DIR = ROOT / "dist"


def main() -> None:
    manifest = json.loads((EXT_DIR / "manifest.json").read_text(encoding="utf-8"))
    pkg = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))

    ver = manifest["version"]
    assert ver == pkg["version"], f"Version mismatch: manifest={ver} vs package={pkg['version']}"
    assert manifest["manifest_version"] == 3, "Expected Manifest V3"

    required_files = [
        "manifest.json",
        "background.js",
        "content.js",
        "popup.html",
        "popup.js",
        "options.html",
        "options.js",
        "shared/defaults.js",
        "shared/fast_dict.js",
        "shared/shortcuts.js",
        "shared/text.js",
        "shared/llm.js",
        "shared/storage.js",
        "icons/icon-16.png",
        "icons/icon-32.png",
        "icons/icon-48.png",
        "icons/icon-128.png",
    ]
    for rel in required_files:
        p = EXT_DIR / rel
        assert p.is_file() and p.stat().st_size > 0, f"Missing or empty required file: {rel}"

    # Ensure zero leaked secrets or hardcoded user paths
    secret_re = re.compile(r"sk-[A-Za-z0-9]{20,}")
    path_re = re.compile(r"/Users/[A-Za-z0-9_-]+/")
    for p in EXT_DIR.rglob("*"):
        if p.is_file() and p.suffix in {".js", ".html", ".json", ".css"}:
            txt = p.read_text(encoding="utf-8")
            assert not secret_re.search(txt), f"Potential secret found in {p}"
            assert not path_re.search(txt), f"Hardcoded user path found in {p}"

    DIST_DIR.mkdir(parents=True, exist_ok=True)
    unpacked_dir = DIST_DIR / f"wren-unpacked-{ver}"
    if unpacked_dir.exists():
        shutil.rmtree(unpacked_dir)
    shutil.copytree(
        EXT_DIR,
        unpacked_dir,
        ignore=shutil.ignore_patterns(".DS_Store", "__pycache__", "*.pyc"),
    )

    shutil.copyfile(EXT_DIR.parent / "LICENSE", unpacked_dir / "LICENSE")
    zip_path = DIST_DIR / f"wren-ext-{ver}.zip"
    if zip_path.exists():
        zip_path.unlink()

    files = sorted(p for p in unpacked_dir.rglob("*") if p.is_file())
    with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for file_path in files:
            rel_name = file_path.relative_to(unpacked_dir).as_posix()
            info = zipfile.ZipInfo(rel_name, date_time=(2026, 12, 8, 0, 0, 0))
            info.compress_type = zipfile.ZIP_DEFLATED
            info.external_attr = 0o644 << 16
            zf.writestr(info, file_path.read_bytes())

    print(f"Built {unpacked_dir} and {zip_path} ({zip_path.stat().st_size} bytes, {len(files)} files)")


if __name__ == "__main__":
    main()
