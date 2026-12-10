from __future__ import annotations

import numpy as np
from scipy import signal

SR = 44100
RNG = np.random.default_rng(20261209)


def mtof(m):
    return 440.0 * 2.0 ** ((np.asarray(m, dtype=float) - 69.0) / 12.0)


def secs(n):
    return np.arange(n) / SR


def ns(t):
    return max(1, int(round(t * SR)))


def adsr(n, a=0.01, d=0.1, s=0.7, r=0.2, hold=None):
    t = secs(n)
    hold = (n / SR - r) if hold is None else hold
    env = np.empty(n)
    a = max(a, 1e-4)
    env = np.where(t < a, t / a, s + (1 - s) * np.exp(-(t - a) / max(d, 1e-4) * 3))
    rel = t > hold
    if rel.any():
        level = np.interp(hold, t, env)
        env[rel] = level * np.exp(-(t[rel] - hold) / max(r, 1e-4) * 5)
    return env


def exp_decay(n, t60):
    return np.exp(-6.9 * secs(n) / max(t60, 1e-4))


def fade(sig, fin=0.005, fout=0.02):
    n = sig.shape[-1]
    a, b = min(n, ns(fin)), min(n, ns(fout))
    w = np.ones(n)
    w[:a] = np.linspace(0, 1, a)
    w[n - b:] *= np.linspace(1, 0, b)
    return sig * w


def phase_from_freq(freq, n, phase0=0.0):
    f = np.broadcast_to(np.asarray(freq, dtype=float), (n,))
    return (phase0 + np.cumsum(f) / SR) % 1.0


def _polyblep(t, dt):
    out = np.zeros_like(t)
    m1 = t < dt
    x = t[m1] / dt[m1]
    out[m1] = x + x - x * x - 1.0
    m2 = t > 1.0 - dt
    x = (t[m2] - 1.0) / dt[m2]
    out[m2] = x * x + x + x + 1.0
    return out


def saw(freq, n, phase0=None):
    phase0 = RNG.random() if phase0 is None else phase0
    f = np.broadcast_to(np.asarray(freq, dtype=float), (n,))
    ph = phase_from_freq(f, n, phase0)
    dt = np.clip(f / SR, 1e-6, 0.5)
    return 2.0 * ph - 1.0 - _polyblep(ph, dt)


def square(freq, n, pw=0.5, phase0=None):
    phase0 = RNG.random() if phase0 is None else phase0
    f = np.broadcast_to(np.asarray(freq, dtype=float), (n,))
    ph = phase_from_freq(f, n, phase0)
    dt = np.clip(f / SR, 1e-6, 0.5)
    pw = np.broadcast_to(np.asarray(pw, dtype=float), (n,))
    sq = np.where(ph < pw, 1.0, -1.0)
    sq += _polyblep(ph, dt)
    ph2 = (ph - pw) % 1.0
    sq -= _polyblep(ph2, dt)
    return sq


def sine(freq, n, phase0=0.0):
    return np.sin(2 * np.pi * phase_from_freq(freq, n, phase0))


def noise(n, color='white'):
    w = RNG.standard_normal(n)
    if color == 'pink':
        b, a = [0.049922035, -0.095993537, 0.050612699, -0.004408786], [1, -2.494956002, 2.017265875, -0.522189400]
        w = signal.lfilter(b, a, w) * 3
    elif color == 'brown':
        w = np.cumsum(w)
        w = signal.lfilter([1, -1], [1, -0.995], w) * 0.05
    return w


def vibrato(n, rate=5.2, depth_cents=12, delay=0.25):
    t = secs(n)
    ramp = np.clip((t - delay) / 0.4, 0, 1)
    return 2 ** (depth_cents * ramp * np.sin(2 * np.pi * rate * t + RNG.random() * 6) / 1200)


def _sos(kind, f, order=2, q=None):
    f = np.clip(np.asarray(f, dtype=float), 10, SR / 2 * 0.95)
    if kind in ('lp', 'hp'):
        return signal.butter(order, f, btype='low' if kind == 'lp' else 'high', fs=SR, output='sos')
    if kind == 'bp':
        lo, hi = f
        return signal.butter(order, [max(lo, 10), min(hi, SR / 2 * 0.95)], btype='band', fs=SR, output='sos')
    raise ValueError(kind)


def lp(x, f, order=2):
    return signal.sosfilt(_sos('lp', f, order), x, axis=-1)


def hp(x, f, order=2):
    return signal.sosfilt(_sos('hp', f, order), x, axis=-1)


def bp(x, lo, hi, order=2):
    return signal.sosfilt(_sos('bp', (lo, hi), order), x, axis=-1)


def peak(x, f, gain_db, q=1.0):
    A = 10 ** (gain_db / 40)
    w0 = 2 * np.pi * f / SR
    alpha = np.sin(w0) / (2 * q)
    b = [1 + alpha * A, -2 * np.cos(w0), 1 - alpha * A]
    a = [1 + alpha / A, -2 * np.cos(w0), 1 - alpha / A]
    return signal.lfilter(np.array(b) / a[0], np.array(a) / a[0], x, axis=-1)


def shelf(x, f, gain_db, high=True):
    A = 10 ** (gain_db / 40)
    w0 = 2 * np.pi * f / SR
    alpha = np.sin(w0) / 2 * np.sqrt(2)
    c = np.cos(w0)
    if high:
        b = [A * ((A + 1) + (A - 1) * c + 2 * np.sqrt(A) * alpha), -2 * A * ((A - 1) + (A + 1) * c), A * ((A + 1) + (A - 1) * c - 2 * np.sqrt(A) * alpha)]
        a = [(A + 1) - (A - 1) * c + 2 * np.sqrt(A) * alpha, 2 * ((A - 1) - (A + 1) * c), (A + 1) - (A - 1) * c - 2 * np.sqrt(A) * alpha]
    else:
        b = [A * ((A + 1) - (A - 1) * c + 2 * np.sqrt(A) * alpha), 2 * A * ((A - 1) - (A + 1) * c), A * ((A + 1) - (A - 1) * c - 2 * np.sqrt(A) * alpha)]
        a = [(A + 1) + (A - 1) * c + 2 * np.sqrt(A) * alpha, -2 * ((A - 1) + (A + 1) * c), (A + 1) + (A - 1) * c - 2 * np.sqrt(A) * alpha]
    return signal.lfilter(np.array(b) / a[0], np.array(a) / a[0], x, axis=-1)


def sweep_lp(x, f_start, f_end, steps=48, order=2):
    n = x.shape[-1]
    fs = np.geomspace(max(f_start, 20), max(f_end, 20), steps)
    pos = np.linspace(0, steps - 1, n)
    out = np.zeros_like(x, dtype=float)
    for i, f in enumerate(fs):
        w = np.clip(1 - np.abs(pos - i), 0, 1)
        if w.max() == 0:
            continue
        out += lp(x, f, order) * w
    return out


def formant(x, vowel='a'):
    table = {
        'a': [(800, 1.0, 80), (1150, 0.5, 90), (2900, 0.18, 120)],
        'o': [(450, 1.0, 70), (800, 0.4, 80), (2830, 0.1, 100)],
        'u': [(325, 1.0, 50), (700, 0.2, 60), (2530, 0.05, 170)],
        'e': [(400, 1.0, 60), (1700, 0.3, 80), (2600, 0.2, 120)],
    }
    out = np.zeros_like(x, dtype=float)
    for f, g, bw in table[vowel]:
        out += g * bp(x, f - bw, f + bw, order=2)
    return out


def pan(mono, p=0.0, width=0.0):
    th = (p + 1) * np.pi / 4
    return np.vstack([mono * np.cos(th), mono * np.sin(th)])


def widen(st, amount=0.3):
    m = (st[0] + st[1]) / 2
    s = (st[0] - st[1]) / 2 * (1 + amount)
    return np.vstack([m + s, m - s])


def haas(mono, ms=12, p=0.0):
    d = ns(ms / 1000)
    l = np.concatenate([mono, np.zeros(d)])
    r = np.concatenate([np.zeros(d), mono])
    return pan(np.zeros(1), 0)[:, :0] if False else np.vstack([l, r]) * 0.75


def reverb_ir(seconds=2.4, predelay=0.02, damp=0.55, size=1.0, seed=7, early=True):
    rng = np.random.default_rng(seed)
    n = ns(seconds)
    t = secs(n)
    out = []
    for ch in range(2):
        w = rng.standard_normal(n)
        env = np.exp(-6.9 * t / seconds)
        dark = lp(w, 2200 * size)
        bright = lp(w, 9000)
        mixw = np.clip(t / (seconds * damp), 0, 1)
        ir = (bright * (1 - mixw) + dark * mixw) * env
        if early:
            for k in range(10):
                pos = ns(predelay + rng.uniform(0.003, 0.06) * size)
                if pos < n:
                    ir[pos] += rng.uniform(-0.6, 0.6)
        ir = np.concatenate([np.zeros(ns(predelay)), ir])
        out.append(ir / np.sqrt(np.sum(ir ** 2)))
    return np.vstack(out)


def convolve(st, ir):
    n = st.shape[1]
    return np.vstack([signal.fftconvolve(st[c], ir[c])[:n] for c in range(2)])


def chorus(st, depth_ms=6.0, rate=0.8, mix=0.5):
    n = st.shape[1]
    t = secs(n)
    out = np.empty_like(st)
    base = ns(0.012)
    idx = np.arange(n)
    for c in range(2):
        mod = base + ns(depth_ms / 1000) * (0.5 + 0.5 * np.sin(2 * np.pi * rate * t + c * np.pi / 2))
        pos = np.clip(idx - mod, 0, n - 1)
        i0 = np.floor(pos).astype(int)
        frac = pos - i0
        i1 = np.minimum(i0 + 1, n - 1)
        out[c] = st[c] * (1 - mix) + (st[c][i0] * (1 - frac) + st[c][i1] * frac) * mix
    return out


def delay(st, time, feedback=0.35, mix=0.25, lp_f=4000, pingpong=True):
    n = st.shape[1]
    d = ns(time)
    out = np.zeros_like(st)
    tap = st.copy()
    gain = 1.0
    for k in range(1, 8):
        gain *= feedback
        if gain < 0.02:
            break
        tap = lp(tap, lp_f)
        sh = np.zeros_like(st)
        if k * d < n:
            sh[:, k * d:] = tap[:, :n - k * d]
        if pingpong and k % 2 == 1:
            sh = sh[::-1]
        out += sh * gain
    return st + out * mix


def saturate(x, drive=1.5):
    return np.tanh(x * drive) / np.tanh(drive)


def bitcrush(x, bits=8, down=4):
    q = 2 ** (bits - 1)
    y = np.round(x * q) / q
    if down > 1:
        y = np.repeat(y[..., ::down], down, axis=-1)[..., :x.shape[-1]]
    return y


def envelope_follower(x, attack=0.005, release=0.12):
    mono = np.abs(x).max(axis=0) if x.ndim == 2 else np.abs(x)
    a = np.exp(-1 / (SR * attack))
    r = np.exp(-1 / (SR * release))
    rel = signal.lfilter([1 - r], [1, -r], mono)
    att = signal.lfilter([1 - a], [1, -a], mono)
    return np.maximum(rel, att)


def compress(st, threshold_db=-18, ratio=3.0, attack=0.01, release=0.15, makeup_db=0.0):
    env = envelope_follower(st, attack, release)
    lvl = 20 * np.log10(env + 1e-9)
    over = np.maximum(0, lvl - threshold_db)
    gain_db = -over * (1 - 1 / ratio) + makeup_db
    return st * 10 ** (gain_db / 20)


def sidechain(st, trigger_times, depth=0.6, release=0.22, length_s=None):
    n = st.shape[1]
    g = np.ones(n)
    rel = ns(release)
    curve = 1 - depth * np.exp(-np.arange(rel) / (rel / 4))
    for t in trigger_times:
        i = ns(t)
        if i >= n:
            continue
        j = min(n, i + rel)
        g[i:j] = np.minimum(g[i:j], curve[:j - i])
    return st * g


def limiter(st, ceiling_db=-1.0, lookahead=0.004, release=0.08):
    ceil = 10 ** (ceiling_db / 20)
    peak_env = np.abs(st).max(axis=0)
    la = ns(lookahead)
    from scipy.ndimage import maximum_filter1d
    pk = maximum_filter1d(peak_env, size=2 * la + 1)
    need = np.minimum(1.0, ceil / np.maximum(pk, 1e-9))
    r = np.exp(-1 / (SR * release))
    smooth = signal.lfilter([1 - r], [1, -r], need - 1) + 1
    gain = np.minimum(need, smooth)
    return st * gain


def k_weight(x):
    b1, a1 = [1.53090959, -2.65116903, 1.16916686], [1.0, -1.66375011, 0.71265753]
    b2, a2 = [1.0, -2.0, 1.0], [1.0, -1.98998385, 0.99000338]
    return signal.lfilter(b2, a2, signal.lfilter(b1, a1, x))


def loudness_lufs(st):
    blk = ns(0.4)
    hop = ns(0.1)
    kw = np.vstack([k_weight(st[0]), k_weight(st[1])])
    pw = (kw ** 2).sum(axis=0)
    if len(pw) < blk:
        return -70.0
    cs = np.concatenate([[0], np.cumsum(pw)])
    starts = np.arange(0, len(pw) - blk, hop)
    z = (cs[starts + blk] - cs[starts]) / blk
    l = -0.691 + 10 * np.log10(z + 1e-12)
    z = z[l > -70]
    if not len(z):
        return -70.0
    rel = -0.691 + 10 * np.log10(z.mean()) - 10
    z2 = z[(-0.691 + 10 * np.log10(z)) > rel]
    return float(-0.691 + 10 * np.log10(z2.mean()))


def master(st, target_lufs=-16.0, ceiling_db=-1.0, glue=True):
    st = hp(st, 28)
    if glue:
        st = compress(st, threshold_db=-20, ratio=2.0, attack=0.02, release=0.25)
    cur = loudness_lufs(st)
    st = st * 10 ** ((target_lufs - cur) / 20)
    st = limiter(st, ceiling_db)
    return st


class Bus:

    def __init__(self, seconds, dtype=np.float64):
        self.buf = np.zeros((2, ns(seconds) + SR * 4), dtype=dtype)

    def add(self, st, t, gain=1.0):
        i = ns(t)
        if st.ndim == 1:
            st = pan(st, 0)
        j = min(self.buf.shape[1], i + st.shape[1])
        if j > i:
            self.buf[:, i:j] += st[:, :j - i] * gain

    def out(self, seconds):
        return self.buf[:, :ns(seconds)]
