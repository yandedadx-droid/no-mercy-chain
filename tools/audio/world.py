from __future__ import annotations

import numpy as np

import song as SONG
from song import INSTRUMENTS
from synth import RNG, SR, adsr, bp, hp, lp, mtof, noise, ns, pan, saturate, saw, secs, square, sweep_lp

MEMBRANE = (1.0, 1.594, 2.136, 2.296, 2.653, 2.918)


def _modes(f0, n, ratios, amps, decays, glide=0.0, glide_tau=0.05):
    t = secs(n)
    env = 1.0 + glide * np.exp(-t / glide_tau)
    out = np.zeros(n)
    for r, a, d in zip(ratios, amps, decays):
        f = np.full(n, f0 * r) * env
        out += a * np.sin(2 * np.pi * np.cumsum(f) / SR + RNG.random() * 6.283) * np.exp(-t / d)
    return out


def _burst(n, lo, hi, dur, amp):
    m = min(n, ns(dur))
    z = np.zeros(n)
    z[:m] = bp(noise(m), lo, hi) * np.exp(-np.arange(m) / (m / 4 + 1)) * amp
    return z


def _out(x, vel, gain, p=0.0):
    return pan(x * vel * gain, p)


def djembe(vel=0.8, stroke='tone', **k):
    n = ns(0.5)
    if stroke == 'bass':
        x = _modes(70, n, MEMBRANE[:3], (1, .25, .1), (.26, .1, .06), glide=.25, glide_tau=.03) + _burst(n, 80, 600, .02, .3)
    elif stroke == 'slap':
        x = _modes(430, n, MEMBRANE, (.35, .6, .6, .5, .4, .35), (.07, .05, .045, .04, .035, .03)) + _burst(n, 2000, 9000, .025, 1.0)
    else:
        x = _modes(320, n, MEMBRANE, (.6, 1, .6, .45, .3, .2), (.16, .12, .1, .09, .07, .06)) + _burst(n, 900, 5000, .015, .35)
    return _out(x, vel, .45, RNG.uniform(-.3, .3))


def conga(vel=0.8, stroke='open', drum='conga', **k):
    f = {'quinto': 255, 'conga': 205, 'tumba': 168, 'bongo_hi': 520, 'bongo_lo': 385}[drum]
    n = ns(0.45)
    if stroke == 'slap':
        x = _modes(f * 1.3, n, MEMBRANE, (.3, .5, .5, .4, .3, .3), (.06, .05, .04, .035, .03, .03)) + _burst(n, 1800, 8000, .02, .9)
    elif stroke == 'mute':
        x = _modes(f, n, MEMBRANE[:3], (1, .4, .2), (.04, .03, .02)) + _burst(n, 600, 3000, .01, .3)
    else:
        x = _modes(f, n, MEMBRANE, (1, .5, .35, .3, .2, .15), (.22, .14, .1, .08, .06, .05), glide=.04, glide_tau=.02)
    return _out(x, vel, .42, .35 if drum.startswith('bongo') else -.25)


def shaker2(vel=0.5, accent=False, **k):
    n = ns(0.12)
    x = np.zeros(n)
    for _ in range(45 if accent else 28):
        i = int(RNG.uniform(0, n * .7))
        m = min(n - i, ns(.004))
        x[i:i + m] += RNG.standard_normal(m) * np.exp(-np.arange(m) / (m / 3 + 1))
    x = bp(x, 2600, 9500) * np.hanning(n) ** .5
    return _out(x, vel, .18 * (1.4 if accent else 1), RNG.uniform(.2, .6))


def talking(vel=0.8, f_from=190.0, f_to=300.0, glide=0.12, **k):
    n = ns(0.55)
    t = secs(n)
    f = f_to + (f_from - f_to) * np.exp(-t / max(glide / 3, 1e-3))
    x = np.zeros(n)
    for r, a, d in zip(MEMBRANE[:4], (1, .45, .3, .2), (.3, .2, .14, .1)):
        x += a * np.sin(2 * np.pi * np.cumsum(f * r) / SR) * np.exp(-t / d)
    return _out(x + _burst(n, 1000, 5000, .012, .3), vel, .45, -.2)


def tabla(vel=0.8, bol='na', **k):
    n = ns(0.6)
    if bol == 'ge':
        t = secs(n)
        f = 95 * (1 + .3 * (1 - np.exp(-t / .12)))
        x = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / .4) + _burst(n, 100, 800, .02, .2)
    elif bol == 'ka':
        x = _burst(n, 300, 2500, .03, 1.0) * 1.2
    else:
        ring = .45 if bol == 'tin' else .2
        x = _modes(290, n, (1, 2, 3, 4, 5), (1, .6, .45, .3, .2), (ring, ring * .8, ring * .6, ring * .5, ring * .4)) + _burst(n, 2000, 7000, .01, .3)
    return _out(x, vel, .4, .15)


def dagu(vel=0.9, rim=False, **k):
    n = ns(1.4)
    if rim:
        x = _burst(n, 900, 3500, .02, 1.0) + _modes(1150, n, (1, 1.7), (.5, .3), (.03, .02))
        return _out(x, vel, .35, .1)
    x = _modes(56, n, MEMBRANE[:4], (1, .5, .3, .25), (1.1, .55, .35, .3), glide=.15, glide_tau=.04) + _burst(n, 400, 3000, .015, .25)
    return _out(saturate(x, 1.3), vel, .6)


def daluo(vel=0.8, **k):
    n = ns(2.6)
    x = _modes(150, n, (1, 1.59, 2.02, 2.56, 3.2, 4.1), (1, .7, .55, .4, .3, .2), (2.2, 1.8, 1.4, 1.1, .8, .6), glide=.07, glide_tau=.35)
    x += _burst(n, 300, 2500, .03, .3)
    return _out(x, vel, .32, -.15)


def xiaoluo(vel=0.7, **k):
    n = ns(1.0)
    x = _modes(720, n, (1, 1.48, 2.21), (1, .45, .25), (.8, .5, .3), glide=-.08, glide_tau=.12) + _burst(n, 2000, 7000, .008, .25)
    return _out(x, vel, .28, .25)


def nao(vel=0.7, choke=False, **k):
    n = ns(0.18 if choke else 1.3)
    t = secs(n)
    x = bp(noise(n), 2500, 12000) * np.exp(-t / (.05 if choke else .45))
    x += _modes(3100, n, (1, 1.37, 1.83, 2.41), (.3, .25, .2, .15), (.1, .08, .06, .05) if choke else (.6, .5, .4, .3))
    return _out(x, vel, .22, RNG.uniform(-.4, .4))


def muyu(vel=0.7, high=False, **k):
    n = ns(0.12)
    f = 1250 if high else 880
    return _out(_modes(f, n, (1, 1.52), (1, .4), (.06, .03)) + _burst(n, 1500, 6000, .004, .3), vel, .4, .3 if high else -.3)


def cowbell(vel=0.6, high=True, **k):
    n = ns(0.3)
    f = 800 if high else 540
    x = bp(square(f, n) * .6 + square(f * 1.48, n) * .4, 400, 4000) * np.exp(-secs(n) / .09)
    return _out(x, vel, .18, .4)


def pluck_synth(m, dur, vel=0.5, cutoff=2600, **k):
    n = ns(min(dur, 0.6) + 0.25)
    f = float(mtof(m))
    x = saw(f, n) + .5 * square(f * 1.003, n, pw=.35)
    x = sweep_lp(x, cutoff, max(250, cutoff * .12), steps=12)
    x *= adsr(n, .003, .18, .25, .12, hold=min(dur, 0.6))
    return pan(x * vel * .16, RNG.uniform(-.45, .45))


def soft_lead(m, dur, vel=0.5, **k):
    n = ns(dur + .3)
    f = float(mtof(m)) * (1 + .003 * np.sin(2 * np.pi * 5 * secs(n)) * np.clip(secs(n) / .4, 0, 1))
    x = lp(square(f, n, pw=.42) + .3 * saw(f * 2, n), 1800)
    return pan(x * adsr(n, .06, .2, .7, .25, hold=dur) * vel * .12, RNG.uniform(-.2, .2))


def uplifter(m, dur, vel=0.5, **k):
    n = ns(dur)
    x = sweep_lp(noise(n), 300, 12000, steps=24) * np.linspace(0, 1, n) ** 2
    return pan(hp(x, 200) * vel * .16, 0)


def downlifter(m, dur, vel=0.5, **k):
    n = ns(dur)
    t = secs(n)
    x = sweep_lp(noise(n), 9000, 250, steps=24) * np.exp(-t / (dur / 2.5))
    x += np.sin(2 * np.pi * np.cumsum(70 * np.exp(-t / .5) + 32) / SR) * np.exp(-t / .6) * .6
    return pan(x * vel * .2, 0)


PERC = {
    'djembe_bass': lambda vel=0.8, **k: djembe(vel, 'bass'), 'djembe_tone': lambda vel=0.8, **k: djembe(vel, 'tone'),
    'djembe_slap': lambda vel=0.8, **k: djembe(vel, 'slap'),
    'conga_open': lambda vel=0.8, **k: conga(vel, 'open', 'conga'), 'conga_slap': lambda vel=0.8, **k: conga(vel, 'slap', 'conga'),
    'conga_mute': lambda vel=0.8, **k: conga(vel, 'mute', 'tumba'), 'tumba': lambda vel=0.8, **k: conga(vel, 'open', 'tumba'),
    'bongo_hi': lambda vel=0.8, **k: conga(vel, 'open', 'bongo_hi'), 'bongo_lo': lambda vel=0.8, **k: conga(vel, 'open', 'bongo_lo'),
    'shekere': shaker2, 'talking': talking,
    'tabla_na': lambda vel=0.8, **k: tabla(vel, 'na'), 'tabla_tin': lambda vel=0.8, **k: tabla(vel, 'tin'),
    'tabla_ge': lambda vel=0.8, **k: tabla(vel, 'ge'), 'tabla_ka': lambda vel=0.8, **k: tabla(vel, 'ka'),
    'dagu': dagu, 'dagu_rim': lambda vel=0.8, **k: dagu(vel, rim=True), 'daluo': daluo, 'xiaoluo': xiaoluo,
    'nao': nao, 'nao_choke': lambda vel=0.7, **k: nao(vel, choke=True), 'muyu': muyu, 'muyu_hi': lambda vel=0.7, **k: muyu(vel, True),
    'cowbell': cowbell,
}
INSTRUMENTS.update(PERC)
INSTRUMENTS.update({'pluck_synth': pluck_synth, 'soft_lead': soft_lead, 'uplifter': uplifter, 'downlifter': downlifter})
SONG.DRUMS.update(PERC)
