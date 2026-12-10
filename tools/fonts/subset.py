import os
import re
import sys
from pathlib import Path

from fontTools import subset

ROOT = Path(__file__).resolve().parents[2]
SRC = Path(os.environ.get('FONT_SRC', ''))
OUT = ROOT / 'public' / 'fonts'
TEXT_GLOBS = ['src/**/*.ts', 'src/**/*.tsx', 'src/**/*.css', 'index.html', 'docs/rules/QUICKREF*.md',
              'docs/i18n/**/*.md', 'docs/tutorial/**/*.md', 'public/audio/manifest.json',
              'public/backgrounds/**/manifest.json']


def collect():
    chars = set()
    for g in TEXT_GLOBS:
        for p in ROOT.glob(g):
            chars |= set(p.read_text(encoding='utf-8', errors='ignore'))
    for hi in range(0xB0, 0xD8):
        for lo in range(0xA1, 0xFF):
            try:
                chars |= set(bytes([hi, lo]).decode('gb2312'))
            except UnicodeDecodeError:
                pass
    chars |= {chr(c) for c in range(0x20, 0x7F)}
    chars |= set('，。、；：？！“”‘’（）《》〈〉【】—…·～￥％＋－×÷＝①②③④⑤⑥⑦⑧⑨⑩→←↑↓↔⟲⇄✓✗★☆♠♥♦♣')
    return ''.join(sorted(c for c in chars if c.isprintable()))


def run(src, dst, text, flavor='woff2'):
    opts = subset.Options()
    opts.flavor = flavor
    opts.layout_features = ['*']
    opts.name_IDs = ['*']
    opts.notdef_outline = True
    opts.drop_tables += ['DSIG']
    font = subset.load_font(str(src), opts)
    s = subset.Subsetter(opts)
    s.populate(text=text)
    s.subset(font)
    subset.save_font(font, str(dst), opts)
    return dst.stat().st_size


if __name__ == '__main__':
    if not SRC.is_dir():
        sys.exit('Set FONT_SRC to the folder holding SmileySans-Oblique.ttf and NotoSansSC-wght.ttf')
    OUT.mkdir(parents=True, exist_ok=True)
    text = collect()
    han = len(re.findall(r'[一-鿿]', text))
    a = run(SRC / 'smiley' / 'SmileySans-Oblique.ttf', OUT / 'SmileySans-Oblique.subset.woff2', text)
    b = run(SRC / 'NotoSansSC-wght.ttf', OUT / 'NotoSansSC.subset.woff2', text)
    print(f'{len(text)} characters ({han} Hanzi): Smiley Sans {a/1e6:.2f} MB, Noto Sans SC {b/1e6:.2f} MB')
