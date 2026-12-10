from __future__ import annotations

import math
import random
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parents[2]
OUT = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / 'public' / 'cards'
W, H, S = 330, 512, 3
CW, CH = W * S, H * S
COLORS = {'r': (255, 59, 48), 'y': (255, 204, 0), 'g': (52, 199, 89), 'b': (0, 122, 255)}
WILD = [(255, 59, 48), (255, 204, 0), (52, 199, 89), (0, 122, 255)]
INK = (28, 28, 30)
NUM_FONT = str(ROOT / 'public' / 'fonts' / 'NotoSansSC.subset.woff2')


def mix(a, b, t):
    return tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(3))


def ground(color, seed, wild=False):
    rng = random.Random(seed)
    top = mix(color, (255, 255, 255), .28) if not wild else (44, 44, 50)
    bottom = mix(color, (0, 0, 0), .32) if not wild else (14, 14, 18)
    y = np.linspace(0, 1, CH)[:, None, None]
    x = np.linspace(0, 1, CW)[None, :, None]
    t = np.clip(.65 * y + .35 * x, 0, 1)
    arr = np.array(top, float) * (1 - t) + np.array(bottom, float) * t
    img = Image.fromarray(arr.astype(np.uint8), 'RGB')
    blobs = Image.new('RGB', (CW, CH), (0, 0, 0))
    d = ImageDraw.Draw(blobs)
    hues = WILD if wild else [mix(color, (255, 255, 255), .55), mix(color, (255, 120, 200), .35),
                              mix(color, (120, 200, 255), .35), mix(color, (255, 255, 255), .2)]
    for i, h in enumerate(hues):
        r = rng.uniform(.22, .34) * CW
        cx, cy = rng.uniform(.1, .9) * CW, (.15 + .23 * i) * CH
        d.ellipse((cx - r, cy - r, cx + r, cy + r), fill=h)
    blobs = blobs.filter(ImageFilter.GaussianBlur(70 * S))
    return Image.blend(img, ImageChops.screen(img, blobs), .75 if wild else .55)


def rounded_mask(box, radius):
    m = Image.new('L', (CW, CH), 0)
    ImageDraw.Draw(m).rounded_rectangle(box, radius=radius, fill=255)
    return m


def refract(src, box, strength=.18):
    x0, y0, x1, y1 = [int(v) for v in box]
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
    rx, ry = (x1 - x0) / 2, (y1 - y0) / 2
    a = np.asarray(src).astype(np.float32)
    yy, xx = np.mgrid[y0:y1, x0:x1].astype(np.float32)
    nx, ny = (xx - cx) / rx, (yy - cy) / ry
    d = np.sqrt(nx * nx + ny * ny)
    band = .3
    k = np.clip((d - (1 - band)) / band, 0, 1) ** 2
    scale = 1 - strength * k
    sx = np.clip(cx + (xx - cx) * scale, 0, CW - 1).astype(np.int32)
    sy = np.clip(cy + (yy - cy) * scale, 0, CH - 1).astype(np.int32)
    out = a.copy()
    out[y0:y1, x0:x1] = a[sy, sx]
    return Image.fromarray(out.astype(np.uint8), 'RGB')


def rim(box, radius, width, alpha=1.0):
    layer = Image.new('RGBA', (CW, CH), (0, 0, 0, 0))
    ring = Image.new('L', (CW, CH), 0)
    d = ImageDraw.Draw(ring)
    d.rounded_rectangle(box, radius=radius, outline=255, width=width)
    x0, y0, x1, y1 = box
    gx = np.linspace(0, 1, CW)[None, :]
    gy = np.linspace(0, 1, CH)[:, None]
    u = np.clip(((gx - x0 / CW) / max(1e-3, (x1 - x0) / CW) + (gy - y0 / CH) / max(1e-3, (y1 - y0) / CH)) / 2, 0, 1)
    light = .95 - 1.6 * u + 1.9 * np.maximum(0, u - .62) ** 1.2
    light = np.clip(light, .12, 1)
    lum = (np.asarray(ring, np.float32) / 255 * light * 255 * alpha).astype(np.uint8)
    layer.putalpha(Image.fromarray(lum, 'L'))
    white = Image.new('RGBA', (CW, CH), (255, 255, 255, 255))
    white.putalpha(layer.getchannel('A'))
    return white


def glass_lens(img, box, radius, tint=(255, 255, 255), tint_a=.16, blur=14):
    base = refract(img, box)
    frosted = base.filter(ImageFilter.GaussianBlur(blur * S))
    frosted = Image.blend(frosted, Image.new('RGB', (CW, CH), tint), tint_a)
    hsv = np.asarray(frosted.convert('HSV')).astype(np.float32)
    hsv[..., 1] = np.clip(hsv[..., 1] * 1.25, 0, 255)
    frosted = Image.fromarray(hsv.astype(np.uint8), 'HSV').convert('RGB')
    shadow = Image.new('RGBA', (CW, CH), (0, 0, 0, 0))
    sb = (box[0] + 6 * S, box[1] + 14 * S, box[2] + 6 * S, box[3] + 18 * S)
    ImageDraw.Draw(shadow).rounded_rectangle(sb, radius=radius, fill=(0, 0, 0, 90))
    shadow = shadow.filter(ImageFilter.GaussianBlur(16 * S))
    out = img.convert('RGBA')
    out.alpha_composite(shadow)
    mask = rounded_mask(box, radius)
    out.paste(frosted, (0, 0), mask)
    hl = Image.new('RGBA', (CW, CH), (0, 0, 0, 0))
    x0, y0, x1, y1 = box
    ImageDraw.Draw(hl).rounded_rectangle((x0 + 8 * S, y0 + 6 * S, x1 - 8 * S, y0 + (y1 - y0) * .46), radius=radius, fill=(255, 255, 255, 46))
    hl = hl.filter(ImageFilter.GaussianBlur(10 * S))
    hl.putalpha(ImageChops.multiply(hl.getchannel('A'), mask))
    out.alpha_composite(hl)
    out.alpha_composite(rim(box, radius, 3 * S))
    inner = rim((x0 + 4 * S, y0 + 4 * S, x1 - 4 * S, y1 - 4 * S), max(1, radius - 4 * S), S, .35)
    out.alpha_composite(inner)
    return out


def emboss(out, mask, fill=(255, 255, 255), glow=None):
    m = mask
    if glow:
        g = Image.new('RGBA', (CW, CH), glow + (0,))
        g.putalpha(m.filter(ImageFilter.GaussianBlur(14 * S)).point(lambda v: int(v * .7)))
        out.alpha_composite(g)
    sh = Image.new('RGBA', (CW, CH), (0, 0, 0, 0))
    sh.putalpha(ImageChops.offset(m, 0, 5 * S).filter(ImageFilter.GaussianBlur(6 * S)).point(lambda v: int(v * .38)))
    out.alpha_composite(sh)
    gy = np.linspace(0, 1, CH)[:, None, None]
    top = np.array(fill, float)
    bot = np.array(mix(fill, (200, 210, 230), .35), float)
    grad = (top * (1 - gy) + bot * gy) * np.ones((1, CW, 1))
    body = Image.fromarray(grad.astype(np.uint8), 'RGB').convert('RGBA')
    body.putalpha(m.point(lambda v: int(v * .96)))
    out.alpha_composite(body)
    edge = ImageChops.subtract(m, ImageChops.offset(m, 0, 3 * S)).filter(ImageFilter.GaussianBlur(1.2 * S))
    e = Image.new('RGBA', (CW, CH), (255, 255, 255, 0))
    e.putalpha(edge)
    out.alpha_composite(e)


class Pen:
    def __init__(self, cx, cy, size):
        self.m = Image.new('L', (CW, CH), 0)
        self.d = ImageDraw.Draw(self.m)
        self.cx, self.cy, self.u = cx, cy, size / 100

    def p(self, x, y):
        return self.cx + x * self.u, self.cy + y * self.u

    def circle(self, x, y, r, fill=255, width=0):
        a, b = self.p(x - r, y - r)
        c, d = self.p(x + r, y + r)
        if width:
            self.d.ellipse((a, b, c, d), outline=fill, width=int(width * self.u))
        else:
            self.d.ellipse((a, b, c, d), fill=fill)

    def poly(self, pts, fill=255):
        self.d.polygon([self.p(x, y) for x, y in pts], fill=fill)

    def rrect(self, x, y, w, h, r, angle=0, fill=255):
        layer = Image.new('L', (CW, CH), 0)
        a, b = self.p(x - w / 2, y - h / 2)
        c, d = self.p(x + w / 2, y + h / 2)
        ImageDraw.Draw(layer).rounded_rectangle((a, b, c, d), radius=r * self.u, fill=fill)
        if angle:
            px, py = self.p(x, y)
            layer = layer.rotate(-angle, resample=Image.BICUBIC, center=(px, py))
        self.m = ImageChops.lighter(self.m, layer) if fill else ImageChops.subtract(self.m, layer.point(lambda v: 255 if v else 0))
        self.d = ImageDraw.Draw(self.m)

    def stack(self, x, y, w, h, r, angle=0, gap=4):
        layer = Image.new('L', (CW, CH), 0)
        a, b = self.p(x - w / 2, y - h / 2)
        c, d = self.p(x + w / 2, y + h / 2)
        ImageDraw.Draw(layer).rounded_rectangle((a, b, c, d), radius=r * self.u, fill=255)
        if angle:
            px, py = self.p(x, y)
            layer = layer.rotate(-angle, resample=Image.BICUBIC, center=(px, py))
        size = int(gap * self.u) * 2 + 1
        self.m = ImageChops.subtract(self.m, layer.filter(ImageFilter.MaxFilter(size)))
        self.m = ImageChops.lighter(self.m, layer)
        self.d = ImageDraw.Draw(self.m)

    def text(self, label, height=78, width=86):
        size = int(height * self.u)
        while size > 8:
            fnt = ImageFont.truetype(NUM_FONT, size)
            fnt.set_variation_by_axes([820])
            box = self.d.textbbox((0, 0), label, font=fnt)
            if box[2] - box[0] <= width * self.u and box[3] - box[1] <= height * self.u:
                break
            size -= 4
        box = self.d.textbbox((0, 0), label, font=fnt)
        x = self.cx - (box[0] + box[2]) / 2
        y = self.cy - (box[1] + box[3]) / 2
        self.d.text((x, y), label, font=fnt, fill=255)
        if label in ('6', '9'):
            w = (box[2] - box[0]) * .82
            top = self.cy + (box[3] - box[1]) / 2 + 5 * self.u
            self.d.rounded_rectangle((self.cx - w / 2, top, self.cx + w / 2, top + 7 * self.u), radius=3 * self.u, fill=255)

    def arc(self, x, y, r, start, end, width):
        a, b = self.p(x - r, y - r)
        c, d = self.p(x + r, y + r)
        self.d.arc((a, b, c, d), start, end, fill=255, width=int(width * self.u))

    def arrowhead(self, x, y, angle, size):
        t = math.radians(angle)
        pts = [(x + math.cos(t) * size, y + math.sin(t) * size),
               (x + math.cos(t + 2.4) * size * .8, y + math.sin(t + 2.4) * size * .8),
               (x + math.cos(t - 2.4) * size * .8, y + math.sin(t - 2.4) * size * .8)]
        self.poly(pts)


PIPS = {
    1: [(0, 0)], 2: [(-1, -1), (1, 1)], 3: [(-1, -1), (0, 0), (1, 1)], 4: [(-1, -1), (1, -1), (-1, 1), (1, 1)],
    5: [(-1, -1), (1, -1), (0, 0), (-1, 1), (1, 1)], 6: [(-1, -1), (1, -1), (-1, 0), (1, 0), (-1, 1), (1, 1)],
    7: [(-1, -1), (1, -1), (-1, 0), (0, 0), (1, 0), (-1, 1), (1, 1)],
    8: [(-1, -1), (0, -1), (1, -1), (-1, 0), (1, 0), (-1, 1), (0, 1), (1, 1)],
    9: [(x, y) for y in (-1, 0, 1) for x in (-1, 0, 1)],
    10: [(x, y) for y in (-1.6, -.8, 0, .8, 1.6) for x in (-.62, .62)],
}


def sym_pips(pen, n):
    if n == 0:
        pen.circle(0, 0, 34, width=13)
        return
    gap = 30 if n <= 9 else 26
    r = 14 if n <= 4 else 12 if n <= 9 else 10.5
    for x, y in PIPS[n]:
        pen.circle(x * gap, y * gap, r)


def sym_reverse(pen):
    pen.arc(0, 0, 34, 200, 340, 13)
    pen.arrowhead(29, -16, 80, 17)
    pen.arc(0, 0, 34, 20, 160, 13)
    pen.arrowhead(-29, 16, 260, 17)


def sym_ban(pen):
    pen.circle(0, 0, 38, width=13)
    pen.rrect(0, 0, 80, 13, 6, angle=-45)


def sym_bolt(pen):
    pen.poly([(8, -46), (-26, 6), (-2, 6), (-12, 46), (26, -8), (2, -8)])


def sym_fan(pen, n, y=0, spread=15, w=26, h=38):
    k = min(n, 5)
    step = 13 if k > 3 else 16
    for i in range(k):
        o = i - (k - 1) / 2
        pen.stack(o * step, y + abs(o) * 4, w, h, 5, angle=o * spread, gap=3.2)


def sym_draw(pen, n):
    if n >= 10:
        sym_fan(pen, 5, y=-22, w=22, h=32)
        sym_fan(pen, 5, y=24, w=22, h=32)
    else:
        sym_fan(pen, n, y=6)
    pen.rrect(30, -34, 26, 8, 4)
    pen.rrect(30, -34, 8, 26, 4)


def sym_discard(pen):
    sym_fan(pen, 3, y=-10)
    pen.rrect(0, 26, 9, 22, 4)
    pen.arrowhead(0, 44, 90, 15)


def sym_parry(pen, n):
    sym_fan(pen, 4 if n == 4 else 5, y=0, w=20, h=30, spread=10)
    if n == 8:
        pen.circle(0, 0, 9)
    pen.arc(0, 0, 44, 210, 330, 8)
    pen.arrowhead(38, -22, 80, 12)
    pen.arc(0, 0, 44, 30, 150, 8)
    pen.arrowhead(-38, 22, 260, 12)


def sym_wheel(pen):
    pen.circle(0, 4, 36, width=12)
    for i in range(4):
        a = math.radians(i * 90 + 45)
        pen.rrect(math.cos(a) * 17, 4 + math.sin(a) * 17, 10, 10, 5)
    pen.poly([(0, -46), (-10, -60), (10, -60)])


def sym_eye(pen):
    pts = [(math.cos(t) * 46, math.sin(t) * 26 * (1 if math.sin(t) >= 0 else 1)) for t in np.linspace(0, 2 * math.pi, 60)]
    pen.poly(pts)
    pen.circle(0, 0, 17, fill=0)
    pen.circle(0, 0, 9)
    pen.circle(-6, -6, 4, fill=0)


def flame_pts(scale, dy=0):
    pts = []
    for t in np.linspace(0, 2 * math.pi, 90):
        x = math.sin(t) * 30
        y = -math.cos(t) * 30
        if y < 0:
            k = -y / 30
            x *= (1 - k) ** 1.6
            y = -30 - k * 52
        y += 12 + dy
        pts.append((x * scale, y * scale + (1 - scale) * 20))
    return pts


def sym_flame(pen):
    pen.poly(flame_pts(1))
    pen.poly(flame_pts(.5, 14), fill=0)


def sym_heart(pen):
    pen.circle(-16, -8, 20)
    pen.circle(16, -8, 20)
    pen.poly([(-34, 0), (34, 0), (0, 40)])


def sym_spike(pen):
    pts = []
    for i in range(16):
        r = 44 if i % 2 == 0 else 22
        a = i * math.pi / 8
        pts.append((math.cos(a) * r, math.sin(a) * r))
    pen.poly(pts)
    pen.circle(0, 0, 10, fill=0)


def symbol_for(kind, n=None):
    table = {'counter': sym_reverse, 'ban': sym_ban, 'dodge': sym_bolt, 'discard': sym_discard,
             'verdict': sym_wheel, 'deatheye': sym_eye, 'laststand': sym_flame}
    if kind == 'num':
        return lambda p: sym_pips(p, n)
    if kind in ('d2', 'd4', 'd6', 'd10'):
        return lambda p: sym_draw(p, int(kind[1:]))
    if kind in ('parry4', 'parry8'):
        return lambda p: sym_parry(p, int(kind[5:]))
    return table[kind]


def label_for(kind, n):
    if kind == 'num':
        return str(n)
    if kind in ('d2', 'd4', 'd6', 'd10'):
        return '+' + kind[1:]
    if kind in ('parry4', 'parry8'):
        return '+' + kind[5:]
    return None


def index_box(i):
    return (CW * .05, CH * .035, CW * .47, CH * .305) if i == 0 else (CW * .53, CH * .695, CW * .95, CH * .965)


def card(color, kind, n=None, wild=False, legend=False, seed=0):
    img = ground(color, seed, wild)
    draw = symbol_for(kind, n)
    lens = (CW * .2, CH * .35, CW * .8, CH * .65)
    out = glass_lens(img, lens, 54 * S, tint=(255, 255, 255) if not wild else (90, 90, 110), tint_a=.18 if not wild else .22)
    label = label_for(kind, n)
    pen = Pen(CW / 2, CH / 2, CW * .44)
    if kind == 'num':
        pen.text(label, height=80, width=92)
    else:
        draw(pen)
    emboss(out, pen.m, glow=color if not wild else (255, 255, 255))
    for i in (0, 1):
        box = index_box(i)
        out = glass_lens(out.convert('RGB'), box, 26 * S, tint_a=.24, blur=10)
        cx, cy = (box[0] + box[2]) / 2, (box[1] + box[3]) / 2
        mark = Pen(cx, cy, (box[2] - box[0]) * .92)
        if label:
            mark.text(label, height=76, width=88)
        else:
            draw(mark)
        m = mark.m.rotate(180, center=(cx, cy)) if i else mark.m
        emboss(out, m, glow=color if not wild else (255, 255, 255))
    if legend:
        gold = Image.new('RGBA', (CW, CH), (255, 214, 102, 0))
        ring = Image.new('L', (CW, CH), 0)
        ImageDraw.Draw(ring).rounded_rectangle((7 * S, 7 * S, CW - 7 * S, CH - 7 * S), radius=20 * S, outline=255, width=6 * S)
        gold.putalpha(ring.filter(ImageFilter.GaussianBlur(2 * S)))
        out.alpha_composite(gold)
    out.alpha_composite(rim((3 * S, 3 * S, CW - 3 * S, CH - 3 * S), 21 * S, 3 * S, .8))
    return out.convert('RGB').resize((W, H), Image.LANCZOS)


def back():
    img = ground((88, 86, 214), 99, wild=True)
    out = img.convert('RGBA')
    for i, c in enumerate(WILD):
        r = (150 - i * 32) * S
        layer = Image.new('RGBA', (CW, CH), (0, 0, 0, 0))
        pts = [(CW / 2 + math.cos(math.radians(60 * k + 30)) * r, CH / 2 + math.sin(math.radians(60 * k + 30)) * r) for k in range(6)]
        ImageDraw.Draw(layer).polygon(pts, outline=c + (255,), width=7 * S)
        out.alpha_composite(layer.filter(ImageFilter.GaussianBlur(3 * S)))
        out.alpha_composite(layer)
    lens = (CW / 2 - 70 * S, CH / 2 - 70 * S, CW / 2 + 70 * S, CH / 2 + 70 * S)
    out = glass_lens(out.convert('RGB'), lens, 70 * S, tint_a=.12)
    pen = Pen(CW / 2, CH / 2, 140 * S)
    for i in range(4):
        a = math.radians(i * 90 + 45)
        pen.circle(math.cos(a) * 18, math.sin(a) * 18, 12)
    emboss(out, pen.m, glow=(255, 255, 255))
    out.alpha_composite(rim((3 * S, 3 * S, CW - 3 * S, CH - 3 * S), 21 * S, 3 * S, .8))
    return out.convert('RGB').resize((W, H), Image.LANCZOS)


def coin(name, color, symbol):
    global CW, CH
    saved = CW, CH
    CW = CH = 900
    img = ground(color, 7)
    out = glass_lens(img, (60, 60, 840, 840), 390, tint_a=.14)
    pen = Pen(450, 450, 560)
    symbol(pen)
    emboss(out, pen.m, glow=(255, 255, 255))
    mask = Image.new('L', (900, 900), 0)
    ImageDraw.Draw(mask).ellipse((40, 40, 860, 860), fill=255)
    final = Image.new('RGB', (900, 900), (242, 242, 247))
    final.paste(out.convert('RGB'), (0, 0), mask)
    final.resize((459, 450), Image.LANCZOS).save(OUT / f'{name}.jpg', quality=90)
    CW, CH = saved


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    seed = 0
    for c, rgb in COLORS.items():
        for n in range(11):
            seed += 1
            card(rgb, 'num', n, seed=seed).save(OUT / f'{c}{n}.jpg', quality=90)
        for kind in ('counter', 'ban', 'dodge', 'd2', 'd4', 'discard'):
            seed += 1
            card(rgb, kind, seed=seed).save(OUT / f'{c}-{kind}.jpg', quality=90)
    for kind in ('d6', 'd10', 'parry4', 'parry8', 'verdict', 'discard', 'laststand', 'deatheye'):
        seed += 1
        card((88, 86, 214), kind, wild=True, legend=kind in ('laststand', 'deatheye'), seed=seed).save(OUT / f'w-{kind}.jpg', quality=90)
    back().save(OUT / 'back.jpg', quality=90)
    coin('coin-mercy', (255, 159, 10), sym_heart)
    coin('coin-malice', (175, 82, 222), sym_spike)
    print('wrote', len(list(OUT.glob('*.jpg'))), 'images to', OUT)


if __name__ == '__main__':
    main()
