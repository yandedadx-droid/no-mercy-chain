from __future__ import annotations

import math
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[2]
OUT = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / 'public' / 'cards'
TITLE = str(ROOT / 'public' / 'fonts' / 'SmileySans-Oblique.subset.woff2')
BODY = str(ROOT / 'public' / 'fonts' / 'NotoSansSC.subset.woff2')
W, H, S = 330, 512, 3
INK = (33, 25, 54)
PAPER = (255, 252, 244)
GOLD = (246, 200, 76)
COLORS = {'r': (232, 49, 63), 'y': (246, 194, 27), 'g': (31, 174, 91), 'b': (42, 111, 224)}
WILD = [(232, 49, 63), (246, 194, 27), (31, 174, 91), (42, 111, 224)]
COLORED = {'counter': '反', 'ban': '禁', 'dodge': '闪', 'd2': '+2', 'd4': '+4', 'discard': '弃'}
WILDS = {'d6': '+6', 'd10': '+10', 'parry4': '反+4', 'parry8': '反+8', 'verdict': '猜',
         'discard': '弃', 'laststand': '背水', 'deatheye': '眼'}


def font(path, size):
    return ImageFont.truetype(path, size * S)


def text_center(draw, xy, text, fnt, fill, stroke=0, stroke_fill=INK):
    box = draw.textbbox((0, 0), text, font=fnt, stroke_width=stroke)
    x = xy[0] - (box[0] + box[2]) / 2
    y = xy[1] - (box[1] + box[3]) / 2
    draw.text((x, y), text, font=fnt, fill=fill, stroke_width=stroke, stroke_fill=stroke_fill)


def fit(text, path, max_w, max_h, start):
    size = start
    while size > 20:
        fnt = font(path, size)
        box = fnt.getbbox(text, stroke_width=4 * S)
        if box[2] - box[0] <= max_w * S and box[3] - box[1] <= max_h * S:
            return fnt
        size -= 4
    return font(path, size)


def halftone(img, color, step=14):
    dots = Image.new('RGBA', img.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(dots)
    shade = tuple(max(0, c - 34) for c in color) + (110,)
    for yy in range(0, H * S, step * S):
        for xx in range(0, W * S, step * S):
            off = (step * S // 2) if (yy // (step * S)) % 2 else 0
            r = 2.2 * S * (0.4 + 0.6 * yy / (H * S))
            cx, cy = xx + off, yy
            d.ellipse((cx - r, cy - r, cx + r, cy + r), fill=shade)
    img.alpha_composite(dots)


def ellipse_layer(fill_quads=None, fill=PAPER):
    layer = Image.new('RGBA', (W * S, H * S), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    box = (W * S * 0.12, H * S * 0.2, W * S * 0.88, H * S * 0.8)
    if fill_quads:
        for i, c in enumerate(fill_quads):
            d.pieslice(box, -90 + i * 90, i * 90, fill=c + (255,))
        d.ellipse(box, outline=PAPER + (255,), width=7 * S)
    else:
        d.ellipse(box, fill=fill + (255,), outline=INK + (255,), width=3 * S)
    return layer.rotate(-28, resample=Image.BICUBIC, center=(W * S / 2, H * S / 2))


def base(color, border=PAPER):
    img = Image.new('RGBA', (W * S, H * S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.rounded_rectangle((0, 0, W * S - 1, H * S - 1), radius=26 * S, fill=border + (255,))
    inner = Image.new('RGBA', (W * S, H * S), (0, 0, 0, 0))
    ImageDraw.Draw(inner).rounded_rectangle((14 * S, 14 * S, (W - 14) * S, (H - 14) * S), radius=18 * S, fill=color + (255,))
    halftone(inner, color)
    mask = Image.new('L', (W * S, H * S), 0)
    ImageDraw.Draw(mask).rounded_rectangle((14 * S, 14 * S, (W - 14) * S, (H - 14) * S), radius=18 * S, fill=255)
    img.paste(inner, (0, 0), mask)
    d.rounded_rectangle((0, 0, W * S - 1, H * S - 1), radius=26 * S, outline=INK + (255,), width=3 * S)
    return img


def corners(img, label, color):
    d = ImageDraw.Draw(img)
    fnt = fit(label, TITLE, 74, 60, 56)
    d.text((34 * S, 26 * S), label, font=fnt, fill=PAPER, stroke_width=3 * S, stroke_fill=INK)
    flipped = Image.new('RGBA', img.size, (0, 0, 0, 0))
    ImageDraw.Draw(flipped).text((34 * S, 26 * S), label, font=fnt, fill=PAPER, stroke_width=3 * S, stroke_fill=INK)
    img.alpha_composite(flipped.rotate(180))


def save(img, name):
    rgb = Image.new('RGB', img.size, PAPER)
    rgb.paste(img, (0, 0), img)
    rgb.resize((W, H), Image.LANCZOS).save(OUT / f'{name}.jpg', quality=90)


def colored_card(c, key, label):
    color = COLORS[c]
    img = base(color)
    img.alpha_composite(ellipse_layer())
    d = ImageDraw.Draw(img)
    fnt = fit(label, TITLE, 200, 190, 190)
    text_center(d, (W * S / 2, H * S / 2), label, fnt, color, stroke=6 * S)
    corners(img, label, color)
    save(img, f'{c}{key}' if key.isdigit() else f'{c}-{key}')


def wild_card(key, label):
    legend = key in ('laststand', 'deatheye')
    img = base(INK, GOLD if legend else PAPER)
    img.alpha_composite(ellipse_layer(WILD))
    d = ImageDraw.Draw(img)
    if key == 'deatheye':
        cx, cy = W * S / 2, H * S / 2
        d.ellipse((cx - 110 * S, cy - 62 * S, cx + 110 * S, cy + 62 * S), fill=PAPER, outline=INK, width=6 * S)
        d.ellipse((cx - 46 * S, cy - 46 * S, cx + 46 * S, cy + 46 * S), fill=INK)
        d.ellipse((cx - 16 * S, cy - 30 * S, cx + 4 * S, cy - 10 * S), fill=PAPER)
    else:
        fnt = fit(label, TITLE, 220, 170, 170)
        text_center(d, (W * S / 2, H * S / 2), label, fnt, PAPER, stroke=7 * S)
    if legend:
        for i in range(12):
            a = i * math.pi / 6
            x, y = W * S / 2 + math.cos(a) * 150 * S, H * S / 2 + math.sin(a) * 210 * S
            d.regular_polygon((x, y, 9 * S), 4, rotation=45, fill=GOLD)
    corners(img, label if key != 'deatheye' else '眼', PAPER)
    save(img, f'w-{key}')


def back():
    img = base((52, 32, 92))
    d = ImageDraw.Draw(img)
    for i, c in enumerate(WILD):
        r = (150 - i * 30) * S
        cx, cy = W * S / 2, H * S / 2
        d.regular_polygon((cx, cy, r), 6, rotation=0, outline=c, width=8 * S)
    layer = Image.new('RGBA', img.size, (0, 0, 0, 0))
    ImageDraw.Draw(layer).ellipse((W * S * 0.08, H * S * 0.36, W * S * 0.92, H * S * 0.64), fill=(232, 49, 63, 255), outline=PAPER + (255,), width=6 * S)
    img.alpha_composite(layer.rotate(-18, resample=Image.BICUBIC, center=(W * S / 2, H * S / 2)))
    text_center(d, (W * S / 2, H * S * 0.47), 'NO MERCY', fit('NO MERCY', TITLE, 250, 80, 70), (255, 229, 112), stroke=5 * S)
    text_center(d, (W * S / 2, H * S * 0.56), '连锁版', font(TITLE, 40), PAPER, stroke=4 * S)
    save(img, 'back')


def coin(name, label, rim, face):
    size = (459 * 2, 450 * 2)
    img = Image.new('RGB', size, PAPER)
    d = ImageDraw.Draw(img)
    cx, cy, r = size[0] / 2, size[1] / 2, 410
    d.ellipse((cx - r, cy - r, cx + r, cy + r), fill=rim, outline=INK, width=10)
    d.ellipse((cx - r * .82, cy - r * .82, cx + r * .82, cy + r * .82), fill=face, outline=INK, width=6)
    fnt = ImageFont.truetype(TITLE, 230)
    box = d.textbbox((0, 0), label, font=fnt, stroke_width=10)
    d.text((cx - (box[0] + box[2]) / 2, cy - (box[1] + box[3]) / 2), label, font=fnt, fill=PAPER, stroke_width=10, stroke_fill=INK)
    img.resize((459, 450), Image.LANCZOS).save(OUT / f'{name}.jpg', quality=90)


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    for c in COLORS:
        for n in range(11):
            colored_card(c, str(n), str(n))
        for key, label in COLORED.items():
            colored_card(c, key, label)
    for key, label in WILDS.items():
        wild_card(key, label)
    back()
    coin('coin-mercy', '仁慈', GOLD, (232, 160, 40))
    coin('coin-malice', '邪恶', (120, 90, 200), (60, 36, 110))
    print('wrote', len(list(OUT.glob('*.jpg'))), 'images to', OUT)


if __name__ == '__main__':
    main()
