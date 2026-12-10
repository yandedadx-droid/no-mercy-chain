from __future__ import annotations

import numpy as np

from synth import (RNG, SR, adsr, bp, exp_decay, fade, formant, hp, lp, mtof, noise, ns, pan,
                   peak, saturate, saw, secs, sine, square, sweep_lp, vibrato)


def _env_len(dur, release):
    return ns(dur + release)


def piano(m, dur, vel=0.7, release=0.35, bright=1.0):
    f0 = float(mtof(m))
    n = _env_len(dur, release + 1.2)
    t = secs(n)
    B = 0.0004 * (1 + (m - 60) / 40)
    out = np.zeros(n)
    kmax = int(min(28, (SR / 2.2) / f0))
    base_decay = 4.5 * (2 ** (-(m - 48) / 24))
    for k in range(1, kmax + 1):
        fk = k * f0 * np.sqrt(1 + B * k * k)
        amp = (1 / k ** (1.15 - 0.45 * vel * bright)) * (0.6 + 0.4 * vel)
        if k > 8:
            amp *= np.exp(-(k - 8) * (0.35 - 0.2 * vel))
        decay = base_decay / (1 + 0.18 * (k - 1))
        for det in (-0.7, 0.0, 0.8) if m > 40 else (0.0,):
            ph = RNG.random() * 6.28
            out += amp * np.sin(2 * np.pi * fk * (1 + det / 1200 * 1.5) * t + ph) * np.exp(-t / decay) / 3
    hammer = lp(noise(ns(0.03)), 2500 + 3000 * vel) * np.linspace(1, 0, ns(0.03)) * 0.25 * vel
    out[:len(hammer)] += hammer
    damp = np.ones(n)
    off = ns(dur)
    if off < n:
        damp[off:] = np.exp(-(t[off:] - t[off]) / (release * 0.35))
    out *= damp
    out = fade(out, 0.002, 0.05)
    p = np.clip((m - 64) / 40, -0.7, 0.7)
    return pan(out * 0.35 * vel, p)


def rhodes(m, dur, vel=0.7, release=0.4):
    f = float(mtof(m))
    n = _env_len(dur, release)
    t = secs(n)
    idx = (1.8 * vel + 0.4) * np.exp(-t * 3.5)
    mod = np.sin(2 * np.pi * f * t) * idx
    car = np.sin(2 * np.pi * f * t + mod)
    tine = np.sin(2 * np.pi * f * 7.1 * t) * np.exp(-t * 18) * 0.25 * vel
    env = adsr(n, 0.002, 1.6, 0.25, release, hold=dur)
    out = (car + tine) * env * 0.33 * vel
    trem = 1 + 0.25 * np.sin(2 * np.pi * 4.5 * t)
    st = pan(out, 0)
    st[0] *= trem
    st[1] *= 2 - trem
    return st


def organ(m, dur, vel=0.7, stops=(1, 0.0, 0.8, 0.5, 0.35, 0.2, 0.15, 0.12), attack=0.08, release=0.6, chiff=0.15):
    f = float(mtof(m))
    ratios = [0.5, 1, 2, 3, 4, 5, 6, 8]
    n = _env_len(dur, release)
    t = secs(n)
    out = np.zeros(n)
    for r, g in zip(ratios, stops):
        if g and f * r < SR / 2.2:
            out += g * np.sin(2 * np.pi * f * r * t * (1 + RNG.uniform(-0.0006, 0.0006)) + RNG.random() * 6)
    env = adsr(n, attack, 0.2, 0.92, release, hold=dur)
    out *= env
    if chiff:
        c = bp(noise(ns(0.12)), f * 1.5, min(f * 6, 16000)) * exp_decay(ns(0.12), 0.1) * chiff
        out[:len(c)] += c
    trem = 1 + 0.06 * np.sin(2 * np.pi * 5.6 * t)
    return pan(out * trem * 0.16 * vel, RNG.uniform(-0.25, 0.25))


def strings(m, dur, vel=0.6, attack=0.35, release=0.7, voices=5, bright=0.6):
    f = float(mtof(m))
    n = _env_len(dur, release)
    out = np.zeros((2, n))
    for v in range(voices):
        det = 2 ** (RNG.uniform(-9, 9) / 1200)
        sig = saw(f * det * vibrato(n, RNG.uniform(4.6, 5.6), 9, 0.15), n)
        out += pan(sig, RNG.uniform(-0.7, 0.7))
    out = lp(out, 1500 + 4500 * bright * vel)
    out = peak(out, 450, 3, 0.9)
    out = peak(out, 2600, 2, 1.2)
    env = adsr(n, attack, 0.3, 0.85, release, hold=dur)
    return out * env * 0.09 * vel


def spiccato(m, dur, vel=0.7):
    f = float(mtof(m))
    n = ns(max(dur, 0.06) + 0.12)
    sig = saw(f, n) + 0.6 * saw(f * 1.004, n)
    sig = bp(sig, f * 0.9, min(f * 10, 12000))
    bow = bp(noise(n), 1800, 6000) * 0.15
    env = np.exp(-secs(n) / 0.07) * (1 - np.exp(-secs(n) / 0.004))
    return pan((sig + bow) * env * 0.22 * vel, RNG.uniform(-0.4, 0.4))


def brass(m, dur, vel=0.7, attack=0.04, release=0.25, voices=3, growl=0.0):
    f = float(mtof(m))
    n = _env_len(dur, release)
    out = np.zeros((2, n))
    for v in range(voices):
        sig = saw(f * 2 ** (RNG.uniform(-6, 6) / 1200) * vibrato(n, 5.0, 6, 0.3), n)
        out += pan(sig, RNG.uniform(-0.5, 0.5))
    env = adsr(n, attack, 0.25, 0.75, release, hold=dur)
    bright = lp(out, 900 + 5200 * vel)
    dark = lp(out, 700)
    swell = np.clip(env * 1.2, 0, 1)
    out = dark * (1 - swell) + bright * swell
    if growl:
        out = saturate(out * (1 + growl * 2), 1 + growl)
    return out * env * 0.14 * vel


def choir(m, dur, vel=0.6, vowel='a', attack=0.5, release=0.9, voices=4):
    f = float(mtof(m))
    n = _env_len(dur, release)
    out = np.zeros((2, n))
    for v in range(voices):
        src = saw(f * 2 ** (RNG.uniform(-12, 12) / 1200) * vibrato(n, RNG.uniform(4.8, 5.8), 14, 0.2), n)
        out += pan(formant(src, vowel) + 0.04 * bp(noise(n), 2000, 7000), RNG.uniform(-0.6, 0.6))
    env = adsr(n, attack, 0.4, 0.9, release, hold=dur)
    return out * env * 0.32 * vel


def whistle(m, dur, vel=0.7, glide_from=None, glide=0.08, release=0.15):
    f = float(mtof(m))
    n = _env_len(dur, release)
    freq = np.full(n, f)
    if glide_from is not None:
        g = ns(glide)
        freq[:g] = np.geomspace(float(mtof(glide_from)), f, g)
    freq = freq * vibrato(n, 5.6, 18, 0.18)
    tone = sine(freq, n) + 0.08 * sine(freq * 2, n)
    breath = bp(noise(n), f * 0.8, f * 1.4) * 0.12
    env = adsr(n, 0.04, 0.1, 0.85, release, hold=dur)
    return pan((tone + breath) * env * 0.28 * vel, 0.1)


def clarinet(m, dur, vel=0.6, release=0.12):
    f = float(mtof(m))
    n = _env_len(dur, release)
    fr = f * vibrato(n, 5.0, 8, 0.3)
    sig = square(fr, n, pw=0.5) * 0.7 + sine(fr, n) * 0.3
    sig = lp(sig, 1800 + 2200 * vel)
    sig += bp(noise(n), 1500, 4000) * 0.04
    env = adsr(n, 0.03, 0.1, 0.9, release, hold=dur)
    return pan(sig * env * 0.16 * vel, -0.15)


def reed_harmonica(m, dur, vel=0.6, release=0.1):
    f = float(mtof(m))
    n = _env_len(dur, release)
    fr = f * vibrato(n, 6.2, 22, 0.1)
    sig = square(fr, n, pw=0.32) * 0.6 + saw(fr * 1.003, n) * 0.4
    sig = bp(sig, 400, 3500) + bp(noise(n), 1800, 5000) * 0.05
    env = adsr(n, 0.02, 0.1, 0.85, release, hold=dur)
    return pan(sig * env * 0.18 * vel, 0.2)


def pluck(m, dur, vel=0.7, brightness=0.6, body='guitar', release=0.25, decay=1.6, pos=0.18):
    f = float(mtof(m))
    n = _env_len(dur, release + decay)
    t = secs(n)
    out = np.zeros(n)
    kmax = int(min(40, (SR / 2.2) / f))
    for k in range(1, kmax + 1):
        a = abs(np.sin(np.pi * k * pos)) / k ** (1.4 - 0.8 * brightness)
        d = decay / (1 + 0.25 * (k - 1) * (1.2 - brightness))
        out += a * np.sin(2 * np.pi * f * k * (1 + 0.00003 * k * k) * t + RNG.random()) * np.exp(-t / d)
    out[:ns(0.004)] += noise(ns(0.004)) * 0.3 * vel
    off = ns(dur)
    if off < n:
        out[off:] *= np.exp(-(t[off:] - t[off]) / max(release * 0.3, 0.01))
    if body == 'guitar':
        out = peak(out, 110, 4, 1.5)
        out = peak(out, 220, 3, 1.2)
        out = peak(out, 3000, 2, 1.0)
    elif body == 'banjo':
        out = peak(hp(out, 180), 2200, 5, 1.4)
    elif body == 'bass':
        out = lp(out, 1600)
    return pan(fade(out) * 0.3 * vel, RNG.uniform(-0.2, 0.2))


def upright_bass(m, dur, vel=0.7):
    st = pluck(m, dur, vel, brightness=0.25, body='bass', decay=1.4, pos=0.12)
    thump = lp(noise(ns(0.02)), 300) * np.linspace(1, 0, ns(0.02)) * 0.3 * vel
    st[:, :len(thump)] += thump
    return st * 1.6


def modal(freq, ratios, amps, decays, n, strike=0.004):
    t = secs(n)
    out = np.zeros(n)
    for r, a, d in zip(ratios, amps, decays):
        if freq * r < SR / 2.1:
            out += a * np.sin(2 * np.pi * freq * r * t + RNG.random() * 6) * np.exp(-t / d)
    out[:ns(strike)] += noise(ns(strike)) * 0.2
    return out


GLASS = ([1, 2.32, 4.25, 6.63, 9.38], [1, 0.45, 0.25, 0.12, 0.06], [2.8, 1.4, 0.8, 0.45, 0.3])
BELL = ([0.56, 0.92, 1.19, 1.71, 2.0, 2.74, 3.0, 3.76, 4.07], [1, 0.67, 1, 1.8, 1.47, 1.33, 1.33, 1.0, 1.33],
        [6, 4, 3.5, 2.6, 2.2, 1.8, 1.5, 1.2, 1.0])
ALUMINUM = ([1, 2.756, 5.404, 8.933, 13.34, 18.64], [1, 0.75, 0.55, 0.35, 0.2, 0.1], [0.9, 0.55, 0.35, 0.22, 0.14, 0.09])


def glass(m, dur=1.5, vel=0.6):
    f = float(mtof(m))
    n = ns(dur + 2.5)
    r, a, d = GLASS
    return pan(modal(f, r, a, d, n) * 0.16 * vel, RNG.uniform(-0.5, 0.5))


def bell(m, dur=2.0, vel=0.6):
    f = float(mtof(m))
    n = ns(dur + 5)
    r, a, d = BELL
    return pan(modal(f, r, np.array(a) / 1.8, d, n) * 0.12 * vel, RNG.uniform(-0.3, 0.3))


def vibes(m, dur, vel=0.6, motor=5.0):
    f = float(mtof(m))
    n = ns(dur + 2.2)
    t = secs(n)
    body = np.sin(2 * np.pi * f * t) + 0.25 * np.sin(2 * np.pi * f * 4.0 * t) * np.exp(-t * 6) + 0.08 * np.sin(2 * np.pi * f * 10 * t) * np.exp(-t * 20)
    env = np.exp(-t / 1.8)
    trem = 1 + 0.35 * np.sin(2 * np.pi * motor * t)
    return pan(body * env * trem * 0.2 * vel, RNG.uniform(-0.4, 0.4))


def celesta(m, dur, vel=0.6):
    f = float(mtof(m))
    n = ns(dur + 1.5)
    t = secs(n)
    s = np.sin(2 * np.pi * f * t) + 0.3 * np.sin(2 * np.pi * f * 2 * t) * np.exp(-t * 4) + 0.15 * np.sin(2 * np.pi * f * 3.98 * t) * np.exp(-t * 9)
    return pan(s * np.exp(-t / 0.9) * 0.18 * vel, RNG.uniform(-0.3, 0.3))


def supersaw(m, dur, vel=0.6, attack=0.01, release=0.3, cutoff=5000, voices=7, detune=18):
    f = float(mtof(m))
    n = _env_len(dur, release)
    out = np.zeros((2, n))
    for v in range(voices):
        d = (v - (voices - 1) / 2) / max(1, (voices - 1) / 2) * detune
        out += pan(saw(f * 2 ** (d / 1200), n), (v / max(1, voices - 1)) * 1.6 - 0.8)
    out = lp(out, cutoff)
    env = adsr(n, attack, 0.2, 0.8, release, hold=dur)
    return out * env * 0.07 * vel


def pulse_lead(m, dur, vel=0.6, glide_from=None, release=0.12, cutoff=3500):
    f = float(mtof(m))
    n = _env_len(dur, release)
    freq = np.full(n, f)
    if glide_from is not None:
        g = ns(0.06)
        freq[:g] = np.geomspace(float(mtof(glide_from)), f, g)
    freq = freq * vibrato(n, 5.5, 10, 0.25)
    pw = 0.5 + 0.2 * np.sin(2 * np.pi * 0.7 * secs(n))
    sig = lp(square(freq, n, pw=pw), cutoff)
    env = adsr(n, 0.005, 0.15, 0.75, release, hold=dur)
    return pan(sig * env * 0.13 * vel, 0)


def synth_bass(m, dur, vel=0.7, cutoff=900, reso_env=2500, release=0.08):
    f = float(mtof(m))
    n = _env_len(dur, release)
    sig = saw(f, n) * 0.6 + square(f * 0.5, n) * 0.4
    env = adsr(n, 0.003, 0.18, 0.7, release, hold=dur)
    out = sweep_lp(sig, cutoff + reso_env * vel, cutoff, steps=24)
    return pan(saturate(out * env * 0.5 * vel, 1.3), 0)


def reese(m, dur, vel=0.7, release=0.1):
    f = float(mtof(m))
    n = _env_len(dur, release)
    t = secs(n)
    a = saw(f * 2 ** (12 / 1200), n) + saw(f * 2 ** (-12 / 1200), n)
    sig = lp(a, 700 + 300 * np.sin(2 * np.pi * 0.25 * t).mean())
    sub = sine(f / 2, n) * 0.5
    env = adsr(n, 0.01, 0.2, 0.85, release, hold=dur)
    return pan(saturate((sig * 0.5 + sub) * env * 0.45 * vel, 1.6), 0)


def sub(m, dur, vel=0.8, release=0.1):
    f = float(mtof(m))
    n = _env_len(dur, release)
    env = adsr(n, 0.005, 0.1, 0.95, release, hold=dur)
    return pan(sine(f, n) * env * 0.5 * vel, 0)


def pad(m, dur, vel=0.5, attack=1.2, release=1.8, cutoff=2200):
    f = float(mtof(m))
    n = _env_len(dur, release)
    out = np.zeros((2, n))
    for v in range(4):
        out += pan(saw(f * 2 ** (RNG.uniform(-14, 14) / 1200), n) * 0.6 + square(f * 2 ** (RNG.uniform(-8, 8) / 1200), n, 0.35) * 0.4,
                   RNG.uniform(-0.8, 0.8))
    out = lp(out, cutoff)
    env = adsr(n, attack, 0.5, 0.9, release, hold=dur)
    return out * env * 0.06 * vel


def kick(vel=0.9, tone=52, punch=1.0, length=0.45):
    n = ns(length)
    t = secs(n)
    f = tone + 140 * np.exp(-t * 32) * punch
    body = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / (length * 0.45))
    click = hp(noise(ns(0.006)), 2500) * 0.4
    body[:len(click)] += click
    return pan(saturate(body * vel, 1.2) * 0.8, 0)


def snare(vel=0.8, tone=185, snap=0.6, length=0.25):
    n = ns(length)
    t = secs(n)
    body = np.sin(2 * np.pi * tone * t) * np.exp(-t * 28) * 0.6
    wires = bp(noise(n), 1500, 9000) * np.exp(-t * (14 - 6 * snap)) * 0.9
    return pan((body + wires) * vel * 0.55, 0.05)


def clap(vel=0.8):
    n = ns(0.3)
    t = secs(n)
    env = np.zeros(n)
    for k, d in enumerate((0, 0.011, 0.022, 0.034)):
        i = ns(d)
        env[i:] += np.exp(-(t[i:] - t[i]) * (120 if k < 3 else 22))
    return pan(bp(noise(n), 900, 4500) * env * vel * 0.4, -0.1)


def hat(vel=0.6, open_=False, pitch=1.0):
    n = ns(0.5 if open_ else 0.09)
    t = secs(n)
    freqs = np.array([205.3, 304.4, 369.6, 522.7, 540, 800]) * pitch * 1.7
    s = sum(square(f, n, phase0=RNG.random()) for f in freqs)
    s = hp(bp(s, 6500, 16000), 7000)
    env = np.exp(-t * (6 if open_ else 55))
    return pan(s * env * vel * 0.18, 0.25)


def brush(vel=0.5, length=0.22):
    n = ns(length)
    t = secs(n)
    env = np.sin(np.pi * np.clip(t / length, 0, 1)) ** 2
    return pan(bp(noise(n, 'pink'), 2000, 9000) * env * vel * 0.5, -0.2)


def shaker(vel=0.4):
    n = ns(0.12)
    t = secs(n)
    env = np.sin(np.pi * t / 0.12) ** 3
    return pan(bp(noise(n), 4000, 12000) * env * vel * 0.35, 0.3)


def tom(m=45, vel=0.8, length=0.6):
    n = ns(length)
    t = secs(n)
    f = mtof(m) * (1 + 0.5 * np.exp(-t * 20))
    s = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / (length * 0.35))
    s += lp(noise(n), 1200) * np.exp(-t * 40) * 0.3
    return pan(s * vel * 0.6, RNG.uniform(-0.3, 0.3))


def timpani(m=38, vel=0.8, length=2.2):
    f = float(mtof(m))
    n = ns(length)
    s = modal(f, [1, 1.5, 1.98, 2.44, 2.98], [1, 0.5, 0.35, 0.2, 0.1], [1.8, 1.2, 0.9, 0.6, 0.4], n, strike=0.01)
    s += lp(noise(n), 400) * exp_decay(n, 0.15) * 0.4
    return pan(s * vel * 0.4, 0)


def taiko(vel=0.9, length=1.4):
    n = ns(length)
    t = secs(n)
    f = 58 * (1 + 0.8 * np.exp(-t * 18))
    s = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / 0.45)
    s += lp(noise(n), 700) * np.exp(-t * 25) * 0.5
    return pan(saturate(s * vel, 1.4) * 0.7, 0)


def crash(vel=0.6, length=2.8):
    n = ns(length)
    t = secs(n)
    s = hp(noise(n), 4000) * 0.6 + hp(sum(square(f, n, phase0=RNG.random()) for f in (325, 418, 587, 711, 983, 1250)), 3000) * 0.15
    return pan(s * np.exp(-t / (length * 0.32)) * vel * 0.3, 0.3)


def castanet(vel=0.6):
    n = ns(0.06)
    s = modal(1800, [1, 1.6, 2.4], [1, 0.5, 0.3], [0.02, 0.015, 0.01], n)
    return pan(s * vel * 0.5, 0.35)


def whip(vel=0.7):
    n = ns(0.35)
    t = secs(n)
    s = hp(noise(n), 1500) * np.exp(-((t - 0.05) / 0.025) ** 2) + bp(noise(n), 3000, 9000) * np.exp(-t * 18) * 0.4
    return pan(s * vel * 0.6, -0.3)


def tick(vel=0.5, pitch=3200):
    n = ns(0.04)
    s = modal(pitch, [1, 1.7, 2.9], [1, 0.4, 0.2], [0.012, 0.008, 0.005], n, strike=0.001)
    return pan(s * vel * 0.6, 0.4)


def rim(vel=0.6):
    n = ns(0.08)
    s = modal(1700, [1, 2.3], [1, 0.4], [0.03, 0.02], n) + bp(noise(n), 2000, 8000) * np.exp(-secs(n) * 80) * 0.4
    return pan(s * vel * 0.45, -0.1)


def vinyl_crackle(seconds, density=6.0, vel=0.12):
    n = ns(seconds)
    out = np.zeros(n)
    k = int(seconds * density)
    pos = RNG.integers(0, n - 200, k)
    for p in pos:
        L = int(RNG.integers(20, 160))
        out[p:p + L] += RNG.uniform(-1, 1) * np.exp(-np.arange(L) / (L / 4))
    hiss = lp(noise(n, 'pink'), 6000) * 0.03
    return pan(hp(out, 1200) * vel + hiss * vel, 0)


def riser(seconds, vel=0.6, start=300, end=9000):
    n = ns(seconds)
    t = secs(n)
    s = noise(n)
    s = sweep_lp(s, start, end, steps=40) * (t / seconds) ** 2
    tone = saw(np.geomspace(80, 640, n), n) * 0.15 * (t / seconds) ** 3
    return pan((s + lp(tone, 4000)) * vel * 0.5, 0)


def braam(m=38, dur=2.5, vel=0.9):
    st = np.zeros((2, ns(dur + 1.5)))
    for interval in (0, 7, 12, 15):
        b = brass(m + interval, dur, vel, attack=0.02, release=1.2, voices=3, growl=0.6)
        st[:, :b.shape[1]] += b
    s = sub(m - 12, dur, vel, release=1.0)
    st[:, :s.shape[1]] += s * 0.8
    return saturate(st * 1.6, 1.8) * 0.7


def sub_drop(vel=0.9, length=1.6):
    n = ns(length)
    t = secs(n)
    f = 110 * np.exp(-t * 2.2) + 30
    return pan(np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / 0.9) * vel * 0.7, 0)


def impact(vel=0.9):
    st = taiko(vel, 2.0)
    c = crash(vel * 0.6, 2.5)
    out = np.zeros((2, max(st.shape[1], c.shape[1])))
    out[:, :st.shape[1]] += st
    out[:, :c.shape[1]] += c
    d = sub_drop(vel)
    out[:, :d.shape[1]] += d * 0.7
    return out


def shepard(seconds, vel=0.5, base=110, rate=0.08, up=True):
    n = ns(seconds)
    t = secs(n)
    out = np.zeros(n)
    octaves = 7
    for k in range(octaves):
        pos = (k + (t * rate if up else -t * rate)) % octaves
        f = base * 2 ** pos
        amp = np.exp(-((pos - octaves / 2) ** 2) / 2.2)
        out += amp * np.sin(2 * np.pi * np.cumsum(f) / SR)
    return pan(out * vel * 0.12, 0)
