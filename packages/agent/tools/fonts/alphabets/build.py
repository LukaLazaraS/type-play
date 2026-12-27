"""Makes the fonts in this folder from Google Fonts' Noto Sans (SIL OFL 1.1, OFL.txt). Run once by the Builder, never on the server:
   python build.py <folder with georgian.ttf arabic.ttf devanagari.ttf thai.ttf jp.ttf kr.ttf sc.ttf> [only these names…]   (needs fonttools and brotli)
The sources: github.com/google/fonts, ofl/notosans{georgian,arabic,devanagari,thai,jp,kr,sc}/NotoSans*[...wght].ttf, renamed.
Each is pinned to weight 600 (Godot's built-in font is Open Sans SemiBold) and cut to its own letters. Chinese, Japanese and
Korean are stored as .ttf.br: tools/alphabets.mjs cuts them again to the characters one game uses."""
import os
import sys

import brotli
from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

HERE = os.path.dirname(os.path.abspath(__file__))


def r(*pairs):
    return {c for a, b in pairs for c in range(a, b + 1)}


WIDE = r((0x3000, 0x303F), (0xFF00, 0xFFEF))  # full-width punctuation, letters and digits
HAN = r((0x2E80, 0x2FDF), (0x3400, 0x9FFF), (0xF900, 0xFAFF), (0x20000, 0x3FFFF))
KANA = r((0x3040, 0x30FF), (0x31F0, 0x31FF))
JOIN = r((0x20, 0x20), (0x200C, 0x200F), (0x25CC, 0x25CC))
LETTERS = {
    "georgian": r((0x10A0, 0x10FF), (0x1C90, 0x1CBF), (0x2D00, 0x2D2F)),
    "arabic": JOIN | r((0x0600, 0x06FF), (0x0750, 0x077F), (0x0870, 0x08FF), (0xFB50, 0xFDFF), (0xFE70, 0xFEFF)),
    "devanagari": JOIN | r((0x0900, 0x097F), (0x1CD0, 0x1CFF), (0xA8E0, 0xA8FF)),
    "thai": JOIN | r((0x0E00, 0x0E7F)),
    "sc": WIDE | HAN | r((0x3100, 0x312F), (0x31A0, 0x31BF), (0x3200, 0x33FF)),
    "jp": WIDE | HAN | KANA | r((0x3200, 0x33FF)),
    "kr": r((0x1100, 0x11FF), (0x3130, 0x318F), (0xA960, 0xA97F), (0xAC00, 0xD7FF)),
}
CJK = {"sc", "jp", "kr"}
# Line height, up and down: the built-in font's (1.069, 0.293), where these letters fit; Arabic's reach down to 0.447.
LINE = {"sc": (1.069, 0.293), "jp": (1.069, 0.293), "kr": (1.069, 0.293), "arabic": (1.069, 0.45)}

for name in sys.argv[2:] or LETTERS:
    letters = LETTERS[name]
    font = TTFont(os.path.join(sys.argv[1], f"{name}.ttf"))
    axes = {a.axisTag for a in font["fvar"].axes}
    font = instancer.instantiateVariableFont(font, {"wght": 600, **({"wdth": 100} if "wdth" in axes else {})})
    o = subset.Options()
    o.hinting = False
    o.notdef_outline = True
    o.name_IDs = [0, 1, 2, 3, 4, 5, 6, 13, 14]  # 0, 13 and 14: the copyright and the licence travel inside every copy
    o.layout_features = ["ccmp", "ljmo", "vjmo", "tjmo"] if name in CJK else ["*"]
    o.drop_tables += ["STAT", "DSIG", "vhea", "vmtx", "VORG", "BASE", "meta"]
    s = subset.Subsetter(o)
    s.populate(unicodes=letters & set(font.getBestCmap()))
    s.subset(font)
    if name in LINE:
        # Godot makes every line as high as the tallest font in the list, and a game's layout must not move because its text
        # got a font. The source fonts leave far more room (Arabic lines were 55% higher: buttons grew, a text box scrolled).
        up, down = (round(font["head"].unitsPerEm * x) for x in LINE[name])
        font["hhea"].ascent, font["hhea"].descent, font["hhea"].lineGap = up, -down, 0
        os2 = font["OS/2"]
        os2.sTypoAscender, os2.sTypoDescender, os2.sTypoLineGap = up, -down, 0
        os2.usWinAscent, os2.usWinDescent = up, down
    out = os.path.join(HERE, f"{name}.ttf")
    font.save(out)
    size = os.path.getsize(out)
    if name in CJK:
        with open(out, "rb") as f:
            packed = brotli.compress(f.read(), quality=9, lgwin=24)
        with open(out + ".br", "wb") as f:
            f.write(packed)
        os.remove(out)
        size = f"{size} -> {len(packed)}"
    print(name, len(font.getBestCmap()), "characters,", size, "bytes", flush=True)
