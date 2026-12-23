# python3 scripts/font-advances.py > src/fonts/advances.measured.json
# Measures the bundled fonts (public/fonts) for the text-width estimate (fonts/registry.ts ADVANCES): per family, the
# mean advance in em of each character class, the widest of its faces; and, per face, the advance sum of sample strings
# that registry.test.ts checks the estimate against; and, for the faces in ASCII, each printable ASCII character's own
# advance (0x20–0x7E, registry.ts `ascii`). Needs fontTools (and, for MaruBuri's woff2, the brotli CLI).
import glob, json, os, subprocess, sys, types
import fontTools.ttLib.sfnt as sfnt, fontTools.ttLib.woff2 as woff2
from fontTools.ttLib import TTFont

shim = types.SimpleNamespace(decompress=lambda b: subprocess.run(["brotli", "-d", "-c"], input=b, capture_output=True, check=True).stdout)
woff2.brotli = sfnt.brotli = shim
woff2.haveBrotli = True

ROOT = os.path.join(os.path.dirname(__file__), "..", "public", "fonts")
# The classes registry.ts `advance` sorts characters into (keep in step).
CLASSES = {
    "hangul": "가나다라마바사아자차카타파하는의를에서한국어문장보고서시장성장매출이익",
    "upper": "ABCDEFGHIJKLMNOPQRSTUVWXYZ",
    "digit": "02345689",  # 1 and 7 are narrower in proportional faces; the others set the pace
    "space": " ",
    "narrow": ".,:;'’!|ijlft()·-",
    "lower": "abcdeghkmnopqrsuvwxyz",
    "pct": "%",
    "other": "+×=/&#$@?~*<>₩",
}
SAMPLES = ["Revenue grew in the third quarter", "Define the problem", "MARKET SHARE", "1,284", "2026", "+2.3%p", "38%", "4.6×",
           "Total 2,481", "매출 1,284억 원", "공간 운영 도구 판매", "2026년 1분기", "월 예약 시간 4,150"]
# The faces the plain theme sets (Regular text, SemiBold headings), whose ASCII is counted exactly.
ASCII = {"pretendard/Pretendard-Regular.otf", "pretendard/Pretendard-SemiBold.otf"}
DIRS = ["pretendard", "inter", "geist", "jetbrains-mono", "paperlogy", "maruburi", "instrument-serif", "black-han-sans"]


def faces(d):
    for p in sorted(glob.glob(os.path.join(ROOT, d, "*"))):
        if p.endswith((".ttf", ".otf", ".woff2")):
            f = TTFont(p)
            yield os.path.basename(p), f.getBestCmap(), f["hmtx"].metrics, f["head"].unitsPerEm


out = {"families": {}, "samples": {}, "ascii": {}}
for d in DIRS:
    fam = {}
    for name, cmap, hmtx, upm in faces(d):
        adv = lambda c: hmtx[cmap[ord(c)]][0] / upm if ord(c) in cmap else None
        for k, chars in CLASSES.items():
            ws = [w for w in map(adv, chars) if w is not None]
            if ws and (k != "hangul" or len(ws) == len(chars)):
                fam[k] = max(fam.get(k, 0), round(sum(ws) / len(ws), 3))
        # A string's advance sum; characters the face lacks (Hangul in a Latin-only face) are left to the test.
        out["samples"][f"{d}/{name}"] = {s: round(sum(w for w in map(adv, s) if w is not None), 3) for s in SAMPLES}
        out["samples"][f"{d}/{name}"]["missing"] = sorted({c for s in SAMPLES for c in s if adv(c) is None})
        if f"{d}/{name}" in ASCII:
            out["ascii"][f"{d}/{name}"] = [round(adv(chr(c)), 4) for c in range(0x20, 0x7F)]
    out["families"][d] = fam
json.dump(out, sys.stdout, ensure_ascii=False, indent=1)
print()
