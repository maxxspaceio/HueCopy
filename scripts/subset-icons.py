#!/usr/bin/env python3
"""Regenerate the Material Symbols icon subset as a compact WOFF2.

Requires ``python -m pip install fonttools brotli``.

The icon font renders names as ligatures, so the subset cannot be built from
codepoints alone. We resolve each icon name used by the app through the font's
GSUB ligature table, then keep exactly those ligature glyphs plus the ASCII
glyphs needed to shape the names. ``layout_closure`` is disabled on purpose:
with it enabled, keeping the ASCII letters pulls every ligature target in the
font (thousands of glyphs) into the subset.
"""

import json
import re
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "src"
FONTS = SRC / "assets" / "fonts"
SOURCE = FONTS / "material-symbols-outlined.ttf"
OUTPUT = FONTS / "material-symbols-outlined.woff2"
MANIFEST = FONTS / "icon-subset.json"

if not SOURCE.exists():
    raise SystemExit(f"Source font missing: {SOURCE}")

# 1. Every snake_case string literal in the frontend. Non-icon words simply do
#    not resolve to a ligature and are ignored below.
paths = sorted(list(SRC.rglob("*.ts")) + list(SRC.rglob("*.tsx")))
candidates = set()
used_icons = set()
for path in paths:
    text = path.read_text(encoding="utf-8")
    for match in re.finditer(r"['\"]([a-z][a-z0-9_]{2,})['\"]", text):
        candidates.add(match.group(1))
    if path.suffix != ".tsx":
        continue
    # Names that are actually rendered as icons must resolve, otherwise the UI
    # silently falls back to showing the ligature text.
    for match in re.finditer(r"\bname\s*=\s*['\"]([a-z][a-z0-9_]*)['\"]", text):
        used_icons.add(match.group(1))
    for match in re.finditer(r"\bicon\s*[:=]\s*['\"]([a-z][a-z0-9_]*)['\"]", text):
        used_icons.add(match.group(1))
    for line in text.splitlines():
        if "MaterialIcon" in line:
            for match in re.finditer(r"['\"]([a-z_][a-z0-9_]*)['\"]", line):
                used_icons.add(match.group(1))

font = TTFont(SOURCE)
cmap = font.getBestCmap() or {}

# 2. Resolve name -> ligature target glyph. The ligature glyph is named after
#    the icon itself (e.g. `arrow_back`), so no cmap round-trip is needed.
#    Material Symbols hides these substitutions behind Extension (type 7)
#    wrappers, so unwrap them first.
mapping = {}
gsub = font["GSUB"].table
for lookup in gsub.LookupList.Lookup:
    subtables = []
    for subtable in lookup.SubTable:
        real = subtable.ExtSubTable if lookup.LookupType == 7 else subtable
        if getattr(real, "LookupType", lookup.LookupType) == 4:
            subtables.append(real)
    for subtable in subtables:
        for ligatures in getattr(subtable, "ligatures", {}).values():
            for ligature in ligatures:
                name = str(ligature.LigGlyph).lower()
                if name:
                    mapping[name] = ligature.LigGlyph

# Iterate deterministically: Python randomizes set/hash order between runs,
# which otherwise reshuffles the glyph order and produces a different WOFF2.
icons = {name: mapping[name] for name in sorted(candidates) if name in mapping}
if not icons:
    raise SystemExit("No icon ligatures resolved; check the source font.")

missing_icons = sorted(name for name in used_icons if name not in mapping)
if missing_icons:
    raise SystemExit(f"Unresolved icon names (would render as text): {missing_icons}")

# 3. Keep the icon glyphs plus the input glyphs their names are shaped from.
shaping_chars = set("".join(icons)) | set(" ")
keep = set(icons.values())
for char in sorted(shaping_chars):
    glyph = cmap.get(ord(char))
    if glyph:
        keep.add(glyph)
keep.update(glyph for glyph in (".notdef", "NULL", "space") if glyph in font.getGlyphOrder())

options = subset.Options()
options.layout_closure = False
options.hinting = False
options.recommended_glyphs = True
subsetter = subset.Subsetter(options=options)
subsetter.populate(glyphs=sorted(keep))
subsetter.subset(font)

font.flavor = "woff2"
# fontTools refreshes head.modified on save by default; Brotli then makes that
# single changed byte rewrite the entire file on every run.
font.recalcTimestamp = False
font.save(OUTPUT)

before = SOURCE.stat().st_size
after = OUTPUT.stat().st_size
# Always write LF so regenerating on Windows does not churn the line endings.
with MANIFEST.open("w", encoding="utf-8", newline="\n") as handle:
    handle.write(
        json.dumps(
            {
                "source": str(SOURCE.relative_to(ROOT)).replace("\\", "/"),
                "output": str(OUTPUT.relative_to(ROOT)).replace("\\", "/"),
                "icons": sorted(icons),
                "usedIcons": sorted(used_icons),
                "missingIcons": missing_icons,
                "iconGlyphs": len(set(icons.values())),
                "sourceBytes": before,
                "subsetBytes": after,
            },
            indent=2,
        )
        + "\n",
    )
print(
    f"Icon subset: {len(icons)} names / {len(set(icons.values()))} glyphs, "
    f"{before / 1024:.0f} KiB -> {after / 1024:.1f} KiB "
    f"({(1 - after / before) * 100:.1f}% smaller)"
)
