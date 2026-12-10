import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image

def srgb_to_lab(rgb):
    c = rgb / 255.0
    c = np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
    M = np.array([[0.4124, 0.3576, 0.1805], [0.2126, 0.7152, 0.0722], [0.0193, 0.1192, 0.9505]])
    xyz = c @ M.T / np.array([0.95047, 1.0, 1.08883])
    f = np.where(xyz > 0.008856, np.cbrt(xyz), 7.787 * xyz + 16 / 116)
    return np.stack([116 * f[..., 1] - 16, 500 * (f[..., 0] - f[..., 1]), 200 * (f[..., 1] - f[..., 2])], -1)

def lab_to_srgb(lab):
    fy = (lab[..., 0] + 16) / 116; fx = fy + lab[..., 1] / 500; fz = fy - lab[..., 2] / 200
    f = np.stack([fx, fy, fz], -1)
    xyz = np.where(f ** 3 > 0.008856, f ** 3, (f - 16 / 116) / 7.787) * np.array([0.95047, 1.0, 1.08883])
    Mi = np.array([[3.2406, -1.5372, -0.4986], [-0.9689, 1.8758, 0.0415], [0.0557, -0.2040, 1.0570]])
    c = xyz @ Mi.T
    c = np.where(c <= 0.0031308, 12.92 * c, 1.055 * np.clip(c, 0, None) ** (1 / 2.4) - 0.055)
    return np.clip(c * 255, 0, 255)

def stats(lab):
    L, a, b = lab[..., 0], lab[..., 1], lab[..., 2]
    chroma = np.hypot(a, b)
    col = chroma > 25
    return {'black': float(np.percentile(L, 3)), 'white': float(np.percentile(L, 99.5)),
            'main': float(np.median(L[col])) if col.any() else float(np.median(L)),
            'a': float(np.median(a[col])) if col.any() else 0.0, 'b': float(np.median(b[col])) if col.any() else 0.0,
            'chroma': float(np.median(chroma[col])) if col.any() else 0.0, 'colored': float(col.mean())}

def align(lab, s, t, family_colored):
    L = lab[..., 0]
    if family_colored:
        xs = [0.0, s['black'], s['main'], s['white'], 100.0]
        ys = [0.0, t['black'], t['main'], t['white'], 100.0]
    else:
        xs = [0.0, s['black'], s['white'], 100.0]
        ys = [0.0, min(t['black'], s['black']), max(t['white'], s['white']), 100.0]
    order = np.argsort(xs); xs = np.array(xs)[order]; ys = np.array(ys)[order]
    xs = np.maximum.accumulate(xs + np.arange(len(xs)) * 1e-3)
    L2 = np.interp(L, xs, ys)
    a, b = lab[..., 1], lab[..., 2]
    out = np.stack([L2, a, b], -1)
    if family_colored and s['chroma'] > 5:
        chroma = np.hypot(a, b)
        w = np.clip((chroma - 10) / 25, 0, 1)
        hs, ht = np.arctan2(s['b'], s['a']), np.arctan2(t['b'], t['a'])
        rot = np.angle(np.exp(1j * (ht - hs)))
        k = t['chroma'] / max(s['chroma'], 1e-3)
        z = (a + 1j * b) * np.exp(1j * rot * w) * (1 + (k - 1) * w)
        out[..., 1], out[..., 2] = z.real, z.imag
    return out

if __name__ == '__main__':
    src, dst = Path(sys.argv[1]), Path(sys.argv[2]); dst.mkdir(parents=True, exist_ok=True)
    cards = sorted(p for p in src.glob('*.jpg'))
    labs = {p.stem: srgb_to_lab(np.asarray(Image.open(p).convert('RGB'), dtype=np.float64)) for p in cards}
    st = {k: stats(v) for k, v in labs.items()}
    fam = lambda k: k[0] if k[0] in 'rgby' and (k[1:2].isdigit() or k[1:2] == '-') else ('w' if k.startswith('w-') else None)
    targets = {}
    for f in 'rgbyw':
        members = [k for k in st if fam(k) == f]
        targets[f] = {m: float(np.median([st[k][m] for k in members])) for m in ('black', 'white', 'main', 'a', 'b', 'chroma')}
    report = {}
    for p in cards:
        k = p.stem; f = fam(k)
        if f is None:
            Image.open(p).save(dst / p.name, quality=92); continue
        out = align(labs[k], st[k], targets[f], f != 'w')
        Image.fromarray(lab_to_srgb(out).astype(np.uint8)).save(dst / p.name, quality=92, optimize=True)
        after = stats(out)
        dist = lambda s_: float(np.hypot(np.hypot(s_['main'] - targets[f]['main'], s_['a'] - targets[f]['a']), s_['b'] - targets[f]['b']))
        report[k] = {'before_dE': round(dist(st[k]), 1), 'after_dE': round(dist(after), 1),
                     'black_before': round(st[k]['black'], 1), 'black_after': round(after['black'], 1)}
    json.dump({'targets': targets, 'cards': report}, open(dst / 'align-report.json', 'w'), indent=1)
    worst = sorted(report.items(), key=lambda kv: -kv[1]['before_dE'])[:10]
    for k, v in worst: print(f"{k:12s} colour dE {v['before_dE']:5.1f} -> {v['after_dE']:4.1f}   black point L {v['black_before']:5.1f} -> {v['black_after']:4.1f}")
    print('mean dE before %.1f after %.1f' % (np.mean([v['before_dE'] for v in report.values()]), np.mean([v['after_dE'] for v in report.values()])))
