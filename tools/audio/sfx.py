from __future__ import annotations

import numpy as np

import instruments as I
from synth import (RNG, SR, adsr, bp, convolve, exp_decay, fade, hp, lp, mtof, noise, ns, pan, reverb_ir, saturate,
                   saw, secs, sine, sweep_lp)


def mix(*parts, length=None):
    parts = [p if p.ndim == 2 else pan(p, 0) for p, _ in parts], [t for _, t in parts]
    sounds, offsets = parts
    n = length or max(ns(o) + s.shape[1] for s, o in zip(sounds, offsets))
    out = np.zeros((2, n))
    for s, o in zip(sounds, offsets):
        i = ns(o)
        j = min(n, i + s.shape[1])
        out[:, i:j] += s[:, :j - i]
    return out


def at(sound, t=0.0):
    return (sound, t)


def metal(freq, dur=0.9, vel=0.8, ratios=None, p=0.0):
    r, a, d = I.ALUMINUM
    d = [x * dur for x in d]
    return pan(I.modal(freq, ratios or r, a, d, ns(dur * 1.5 + 0.2)) * vel * 0.35, p)


def glass_tone(freq, dur=1.5, vel=0.7, p=0.0):
    r, a, d = I.GLASS
    d = [x * dur / 2.8 for x in d]
    return pan(I.modal(freq, r, a, d, ns(dur * 1.2 + 0.3)) * vel * 0.3, p)


def whoosh(dur=0.35, lo=400, hi=6000, vel=0.6, p_from=-0.6, p_to=0.6, up=True):
    n = ns(dur)
    t = secs(n)
    s = noise(n, 'pink')
    s = sweep_lp(s, lo if up else hi, hi if up else lo, steps=24)
    env = np.sin(np.pi * np.clip(t / dur, 0, 1)) ** 1.5
    mono = s * env * vel * 0.9
    pos = np.linspace(p_from, p_to, n)
    th = (pos + 1) * np.pi / 4
    return np.vstack([mono * np.cos(th), mono * np.sin(th)])


def slap(vel=0.8, tone=180):
    n = ns(0.12)
    t = secs(n)
    s = bp(noise(n), 800, 7000) * np.exp(-t * 60) + np.sin(2 * np.pi * tone * t) * np.exp(-t * 45) * 0.6
    return pan(s * vel * 0.6, 0)


def riffle(dur=0.7, rate=55, vel=0.5):
    n = ns(dur)
    out = np.zeros(n)
    k = int(dur * rate)
    for i in range(k):
        p = int(i / k * (n - 400) + RNG.integers(0, 60))
        L = 220
        out[p:p + L] += bp(noise(L), 2000, 8000) * np.exp(-np.arange(L) / 40) * RNG.uniform(0.5, 1)
    return pan(out * vel * 0.5, 0)


def motor(dur=0.6, f0=300, f1=1800, vel=0.5, buzz=0.35):
    n = ns(dur)
    t = secs(n)
    f = np.geomspace(f0, f1, n)
    s = sine(f, n) + buzz * saw(f * 2.01, n) + 0.15 * sine(f * 3, n)
    s = bp(s, 200, 9000)
    env = adsr(n, 0.05, 0.1, 0.9, 0.15)
    return pan(s * env * vel * 0.25, 0)


def hiss(dur=0.4, vel=0.5, lo=2500, hi=11000):
    n = ns(dur)
    return pan(bp(noise(n), lo, hi) * np.exp(-secs(n) / (dur * 0.35)) * vel * 0.5, 0)


def thump(vel=0.8, f=60, dur=0.5):
    n = ns(dur)
    t = secs(n)
    fr = f * (1 + 1.5 * np.exp(-t * 25))
    return pan(np.sin(2 * np.pi * np.cumsum(fr) / SR) * np.exp(-t / (dur * 0.35)) * vel * 0.8, 0)


def harp_gliss(notes, dur=0.45, vel=0.5, up=True):
    notes = notes if up else notes[::-1]
    step = dur / len(notes)
    return mix(*[at(I.pluck(m, 0.6, vel * 0.8, brightness=0.55, body='harp' if False else 'guitar', decay=1.2), i * step) for i, m in enumerate(notes)])


def piano_chord(ms, vel=0.7, dur=1.5, spread=0.0):
    return mix(*[at(I.piano(m, dur, vel), i * spread) for i, m in enumerate(ms)])


def pizz(ms, vel=0.7):
    return mix(*[at(I.pluck(m, 0.25, vel, brightness=0.35, body='guitar', decay=0.35, pos=0.3), 0) for m in ms])


def tremolo(ms, dur=1.0, vel=0.5, cresc=True):
    n = ns(dur)
    out = np.zeros((2, n + ns(0.4)))
    for m in ms:
        s = I.strings(m, dur, vel, attack=0.02, release=0.3, voices=4, bright=0.8)
        out[:, :s.shape[1]] += s[:, :out.shape[1]]
    t = secs(out.shape[1])
    trem = 0.55 + 0.45 * np.sign(np.sin(2 * np.pi * 14 * t))
    shape = np.clip(t / dur, 0, 1) if cresc else 1
    return lp(out * trem * (0.3 + 0.7 * shape), 7000)


def stab(ms, vel=0.8):
    out = np.zeros((2, ns(0.9)))
    for m in ms:
        s = I.strings(m, 0.12, vel, attack=0.005, release=0.25, voices=4, bright=1.0)
        out[:, :s.shape[1]] += s[:, :out.shape[1]]
    return out * 1.6


def reverse(st):
    return st[:, ::-1].copy()


def _wet(st, ir, wet):
    padded = np.pad(st, ((0, 0), (0, ir.shape[1])))
    return padded + convolve(padded, ir) * wet


def ticks_decel(dur=1.1, start=26, end=6, vel=0.5, pitch=2600):
    out, t = [], 0.0
    while t < dur:
        rate = start + (end - start) * (t / dur)
        out.append(at(I.tick(vel, pitch), t))
        t += 1 / rate
    return mix(*out)


def alloy():
    A = 440.0
    return {
        'ui.click': metal(2400, 0.12, 0.5),
        'ui.confirm': mix(at(metal(1318, 0.35, 0.6)), at(metal(1976, 0.4, 0.6), 0.06), at(motor(0.12, 1200, 2600, 0.3), 0)),
        'ui.cancel': mix(at(motor(0.16, 1400, 500, 0.3)), at(metal(659, 0.3, 0.5), 0.05)),
        'ui.hover': metal(3200, 0.06, 0.25),
        'card.draw': mix(at(whoosh(0.22, 800, 7000, 0.45, -0.3, 0.2)), at(I.tick(0.4, 3000), 0.18)),
        'card.play': mix(at(slap(0.9)), at(metal(1046, 0.5, 0.55), 0.01), at(thump(0.4, 90, 0.2), 0)),
        'card.carry': mix(at(slap(0.8)), at(slap(0.9), 0.09), at(metal(784, 0.6, 0.5), 0.09), at(metal(1175, 0.6, 0.45), 0.1)),
        'card.shuffle': mix(at(riffle(0.75, 60, 0.6)), at(motor(0.6, 400, 900, 0.18), 0.05)),
        'card.discard': mix(at(whoosh(0.18, 2000, 500, 0.35, 0.2, -0.2, up=False)), at(I.tick(0.35, 1800), 0.14)),
        'chain.start': mix(at(motor(0.45, 220, 1600, 0.55)), at(metal(440, 0.8, 0.8), 0.42), at(thump(0.6, 70, 0.4), 0.42)),
        'chain.plus': mix(at(hiss(0.18, 0.6)), at(thump(0.8, 55, 0.4)), at(metal(880, 0.5, 0.6), 0.02), at(metal(1320, 0.4, 0.5), 0.09)),
        'chain.pass': mix(at(whoosh(0.32, 500, 7000, 0.6, -0.8, 0.8)), at(metal(1568, 0.25, 0.3), 0.28)),
        'chain.counter': mix(at(metal(2093, 0.45, 0.7)), at(reverse(whoosh(0.3, 600, 6000, 0.5, 0.8, -0.8)), 0.02), at(motor(0.25, 2400, 700, 0.3), 0.05)),
        'chain.parry': mix(at(metal(1568, 0.6, 0.8)), at(thump(0.9, 50, 0.5), 0), at(reverse(whoosh(0.35, 400, 7000, 0.6, 0.8, -0.8)), 0.03), at(metal(523, 0.8, 0.6), 0.08)),
        'chain.dodge': mix(at(whoosh(0.2, 1500, 9000, 0.55, -0.9, 0.9)), at(motor(0.12, 900, 3200, 0.3), 0.02)),
        'chain.lock': mix(at(hiss(0.35, 0.7, 1500, 9000)), at(thump(1.0, 45, 0.6), 0.12), at(metal(330, 1.2, 0.9), 0.12), at(I.tick(0.8, 1400), 0.36), at(I.tick(0.7, 2100), 0.42)),
        'chain.verdict': mix(at(ticks_decel(1.2, 30, 5, 0.5, 2400)), at(metal(988, 0.9, 0.7), 1.2), at(metal(1480, 0.9, 0.5), 1.22)),
        'chain.flip': mix(at(whoosh(0.08, 3000, 9000, 0.35, 0, 0)), at(I.tick(0.4, 2800), 0.05)),
        'chain.take': mix(at(I.taiko(0.9, 1.0)), at(I.crash(0.5, 1.2), 0.02), at(metal(196, 1.0, 0.8), 0.02), at(riffle(0.5, 40, 0.5), 0.1)),
        'kill.warning': mix(at(motor(0.35, 700, 1400, 0.5)), at(motor(0.35, 700, 1400, 0.5), 0.45)),
        'kill.moment': mix(at(I.riser(0.6, 0.5)), at(I.impact(1.0), 0.6), at(metal(110, 2.4, 1.0), 0.6), at(metal(165, 2.0, 0.8), 0.62), at(I.sub_drop(1.0, 1.8), 0.6)),
        'kill.eye': mix(at(reverse(metal(1760, 1.0, 0.6))), at(metal(1760, 1.6, 0.6), 0.9), at(metal(2637, 1.4, 0.45), 0.95), at(metal(1318, 1.8, 0.5), 1.0)),
        'kill.laststand': mix(at(I.riser(0.8, 0.6)), at(I.braam(38, 1.2, 0.9), 0.8), at(metal(220, 1.6, 1.0), 0.8), at(I.crash(0.8, 2.0), 0.82)),
        'kill.backlash': mix(at(reverse(whoosh(0.5, 300, 8000, 0.7, 0.9, -0.9))), at(I.taiko(0.9, 1.0), 0.5), at(metal(147, 1.2, 0.9), 0.5)),
        'kill.eliminated': mix(at(I.crash(0.9, 2.4)), at(metal(98, 2.0, 1.0)), at(motor(1.6, 1600, 60, 0.6, 0.6), 0.05), at(riffle(0.8, 30, 0.6), 0.1)),
        'killline.drop': mix(at(motor(0.7, 1200, 180, 0.5)), at(thump(0.9, 45, 0.6), 0.65), at(metal(262, 0.8, 0.7), 0.65)),
        'coin.mercy': mix(at(metal(1760, 1.2, 0.6)), at(metal(2217, 1.0, 0.4), 0.08), at(metal(2637, 1.0, 0.35), 0.16)),
        'coin.malice': mix(at(metal(392, 1.0, 0.8)), at(thump(0.9, 48, 0.6)), at(I.braam(31, 0.6, 0.5), 0.02)),
        'coin.payout': mix(*[at(metal(1760 * 2 ** (RNG.integers(0, 5) / 12), 0.5, 0.5, p=RNG.uniform(-0.6, 0.6)), k * 0.07) for k in range(8)]),
        'number.duel': mix(at(whoosh(0.4, 3000, 9000, 0.6, -0.8, 0)), at(whoosh(0.4, 3000, 9000, 0.6, 0.8, 0), 0.15), at(metal(587, 1.0, 0.8), 0.5), at(metal(622, 1.0, 0.7), 0.5)),
        'number.reveal': mix(at(mix(*[at(I.snare(0.4), k * 0.045) for k in range(14)])), at(metal(784, 0.9, 0.9), 0.65), at(thump(0.9, 60, 0.5), 0.65)),
        'number.swap': mix(at(whoosh(0.45, 600, 7000, 0.55, -0.9, 0.9)), at(whoosh(0.45, 600, 7000, 0.55, 0.9, -0.9), 0.08), at(motor(0.5, 500, 1500, 0.3), 0)),
        'number.shuffle': mix(at(riffle(1.2, 70, 0.7)), at(motor(1.2, 300, 2200, 0.35)), at(metal(659, 0.8, 0.7), 1.15)),
        'turn.yours': mix(at(metal(1047, 0.6, 0.55)), at(metal(1568, 0.7, 0.55), 0.12)),
        'uno.call': mix(at(metal(1319, 0.5, 0.6)), at(metal(1661, 0.5, 0.6), 0.08), at(metal(1976, 0.7, 0.6), 0.16)),
        'game.victory': mix(*[at(I.brass(m, 0.9, 0.8, attack=0.02, release=0.6), t) for m, t in ((60, 0), (64, 0.18), (67, 0.36), (72, 0.54))],
                            at(metal(2093, 1.6, 0.6), 0.54), at(metal(2637, 1.6, 0.5), 0.6), at(I.crash(0.6, 2.4), 0.54)),
        'game.defeat': mix(at(motor(2.0, 900, 50, 0.5, 0.5)), *[at(I.brass(m, 1.4, 0.6, attack=0.05, release=0.8), 0.3) for m in (45, 48, 52)],
                           at(metal(110, 2.0, 0.8), 0.3)),
    }


def glass():
    G = lambda m, d=1.5, v=0.7, p=0.0: glass_tone(float(mtof(m)), d, v, p)  # noqa: E731
    return {
        'ui.click': G(96, 0.2, 0.45),
        'ui.confirm': mix(at(I.piano(72, 0.4, 0.45)), at(I.piano(79, 0.6, 0.45), 0.08)),
        'ui.cancel': mix(at(I.piano(76, 0.3, 0.4)), at(I.piano(75, 0.5, 0.4), 0.08)),
        'ui.hover': G(100, 0.1, 0.2),
        'card.draw': mix(at(whoosh(0.2, 1500, 8000, 0.35, -0.3, 0.2)), at(I.pluck(79, 0.3, 0.35, brightness=0.6), 0.15)),
        'card.play': mix(at(slap(0.75)), at(I.piano(67, 0.5, 0.55), 0.01)),
        'card.carry': mix(at(slap(0.7)), at(slap(0.8), 0.09), at(piano_chord([64, 71], 0.5, 0.6), 0.09)),
        'card.shuffle': mix(at(riffle(0.7, 55, 0.5)), at(harp_gliss([60, 64, 67, 72, 76, 79, 84], 0.5, 0.35), 0.1)),
        'card.discard': mix(at(whoosh(0.16, 3000, 800, 0.3, 0.2, -0.2, up=False)), at(G(76, 0.5, 0.35), 0.12)),
        'chain.start': mix(at(tremolo([55, 62, 67], 0.5, 0.5)), at(G(91, 1.0, 0.6), 0.45)),
        'chain.plus': mix(at(pizz([43, 50, 55, 62], 0.85)), at(I.piano(36, 0.8, 0.7), 0)),
        'chain.pass': harp_gliss([62, 66, 69, 74, 78, 81, 86, 90], 0.36, 0.5),
        'chain.counter': mix(at(harp_gliss([90, 86, 81, 78, 74, 69, 66, 62], 0.34, 0.5)), at(reverse(G(88, 0.5, 0.5)), 0)),
        'chain.parry': mix(at(stab([50, 57, 62, 69], 0.9)), at(G(86, 1.0, 0.7), 0.02), at(I.piano(38, 0.8, 0.8), 0)),
        'chain.dodge': mix(*[at(G(84 + k * 3, 0.4, 0.45, p=-0.8 + k * 0.4), k * 0.035) for k in range(5)]),
        'chain.lock': mix(at(piano_chord([28, 35, 40, 41], 0.9, 1.6)), at(I.rim(0.8), 0.0), at(I.rim(0.7), 0.12)),
        'chain.verdict': mix(at(ticks_decel(1.2, 24, 5, 0.45, 3800)), at(mix(*[at(G(m, 1.2, 0.55), 0) for m in (79, 83, 86)]), 1.2)),
        'chain.flip': mix(at(whoosh(0.07, 3000, 9000, 0.3, 0, 0)), at(G(93, 0.15, 0.35), 0.04)),
        'chain.take': mix(at(piano_chord([24, 31, 36, 37], 1.0, 1.4)), at(tremolo([48, 55], 0.5, 0.5), 0.02)),
        'kill.warning': tremolo([72, 73, 79], 0.9, 0.55, cresc=True),
        'kill.moment': mix(at(reverse(piano_chord([60, 63, 67], 0.6, 0.8))), at(piano_chord([21, 28, 33, 34], 1.0, 2.5), 0.55),
                           at(stab([45, 52, 57, 60, 64], 1.0), 0.55), at(I.timpani(33, 1.0, 2.4), 0.55),
                           at(mix(*[at(G(90 + RNG.integers(0, 12), 0.5, 0.5, p=RNG.uniform(-0.8, 0.8)), RNG.uniform(0, 0.25)) for _ in range(10)]), 0.6)),
        'kill.eye': mix(*[at(G(m, 2.2, 0.55), 0.06 * k) for k, m in enumerate((69, 76, 81, 85, 88))], at(reverse(G(93, 0.9, 0.4)), 0)),
        'kill.laststand': mix(at(tremolo([45, 52, 57], 0.9, 0.7, cresc=True)), at(stab([33, 45, 52, 57, 64], 1.0), 0.9), at(I.timpani(33, 1.0, 2.0), 0.9)),
        'kill.backlash': mix(at(reverse(piano_chord([48, 55, 60, 63], 0.7, 1.0))), at(stab([43, 50, 55], 0.9), 0.95)),
        'kill.eliminated': mix(at(mix(*[at(G(84 + RNG.integers(0, 14), 0.6, 0.6, p=RNG.uniform(-0.9, 0.9)), RNG.uniform(0, 0.3)) for _ in range(16)])),
                               *[at(I.piano(m, 0.4, 0.6), 0.35 + k * 0.11) for k, m in enumerate((72, 68, 65, 63, 60, 56))]),
        'killline.drop': mix(*[at(I.strings(m, 0.18, 0.6, attack=0.01, release=0.2), k * 0.07) for k, m in enumerate((79, 76, 72, 69, 65, 62, 57))]),
        'coin.mercy': mix(*[at(G(m, 1.4, 0.5), 0.05 * k) for k, m in enumerate((76, 80, 83, 88))]),
        'coin.malice': mix(at(piano_chord([36, 43, 46, 51], 0.8, 1.5)), at(G(87, 1.0, 0.4), 0.05)),
        'coin.payout': mix(*[at(I.celesta(84 + (0, 4, 7, 12, 16, 19, 24, 28)[k], 0.4, 0.5), k * 0.06) for k in range(8)]),
        'number.duel': mix(at(tremolo([88, 89], 0.8, 0.35)), *[at(I.rim(0.6), 0.2 + k * 0.18) for k in range(4)]),
        'number.reveal': mix(at(piano_chord([50, 57, 62, 66], 0.9, 1.2)), at(G(90, 0.8, 0.5), 0.01)),
        'number.swap': mix(at(harp_gliss([60, 64, 67, 72, 76, 79], 0.35, 0.45)), at(harp_gliss([79, 76, 72, 67, 64, 60], 0.35, 0.45), 0.08)),
        'number.shuffle': mix(at(riffle(1.1, 60, 0.5)), at(harp_gliss(list(range(55, 91, 3)), 1.0, 0.4), 0.05)),
        'turn.yours': mix(at(I.piano(76, 0.5, 0.45)), at(I.piano(80, 0.8, 0.45), 0.12)),
        'uno.call': mix(*[at(G(m, 0.3, 0.5), k * 0.05) for k, m in enumerate((88, 91, 88, 91, 88, 91))]),
        'game.victory': mix(at(piano_chord([55, 59, 62, 67], 0.8, 1.0)), at(piano_chord([48, 60, 64, 67, 72], 0.9, 2.6), 0.6),
                            at(stab([60, 64, 67, 72], 0.7), 0.6), *[at(G(84 + i * 4, 1.2, 0.45), 0.6 + i * 0.07) for i in range(4)]),
        'game.defeat': mix(*[at(I.piano(m, 0.6, 0.55), k * 0.28) for k, m in enumerate((69, 67, 65, 64))],
                           at(piano_chord([33, 45, 48, 52], 0.7, 2.6), 1.15), at(I.strings(45, 2.0, 0.4, attack=0.6), 1.1)),
    }


def shutter(vel=0.6):
    click = lambda v: mix(at(hp(noise(ns(0.012)) * v, 2500)), at(slap(v * 0.4, 900)))  # noqa: E731
    return mix(at(click(vel)), at(hiss(0.08, vel * 0.4, 4000, 12000), 0.01), at(click(vel * 0.8), 0.09))


def alloy_eggs():
    return {
        'card.play.alt': mix(at(slap(0.9)), at(motor(0.25, 600, 2400, 0.45, 0.2), 0.0), at(metal(2093, 0.6, 0.5), 0.12),
                             at(metal(2637, 0.5, 0.4), 0.18)),
        'chain.plus.alt': mix(at(hiss(0.25, 0.7)), at(thump(0.9, 50, 0.5)), at(hiss(0.18, 0.6, 1800, 9000), 0.16),
                              at(metal(660, 0.6, 0.6), 0.02), at(metal(990, 0.5, 0.55), 0.17), at(motor(0.4, 400, 1600, 0.4), 0.2)),
        'egg.combo': mix(*[at(metal(f, 0.7, 0.7), t) for f, t in ((1046, 0), (1318, 0.12), (1568, 0.24), (2093, 0.36))],
                         at(ticks_decel(0.9, 30, 10, 0.35, 3200), 0.45)),
        'egg.overkill': mix(at(motor(0.5, 200, 2200, 0.5, 0.5)), at(thump(1.0, 40, 1.2), 0.5), at(I.crash(1.0, 2.6), 0.5),
                            at(metal(73, 2.4, 1.0), 0.5), at(motor(1.4, 1800, 50, 0.6, 0.6), 0.55)),
        'egg.revenge': mix(at(reverse(metal(523, 1.0, 0.8))), at(slap(1.0, 140), 1.0), at(thump(0.9, 55, 0.6), 1.0),
                           at(metal(1046, 0.8, 0.6), 1.02)),
        'egg.photofinish': mix(at(shutter(0.8)), *[at(I.brass(m, 0.5, 0.75, attack=0.01, release=0.4), 0.25 + i * 0.12)
                                                   for i, m in enumerate((67, 72, 76, 79))], at(metal(2093, 1.2, 0.5), 0.61)),
    }


def glass_eggs():
    G = lambda m, d=1.5, v=0.7, p=0.0: glass_tone(float(mtof(m)), d, v, p)  # noqa: E731
    return {
        'card.play.alt': mix(at(slap(0.7)), *[at(I.celesta(m, 0.4, 0.5), 0.02 + i * 0.06) for i, m in enumerate((79, 83, 86, 91))]),
        'chain.plus.alt': mix(at(harp_gliss([55, 59, 62, 67, 71, 74, 79], 0.35, 0.55)), at(stab([43, 55, 62, 67], 0.85), 0.35)),
        'egg.combo': mix(*[at(G(m, 1.2, 0.7, p), t) for m, t, p in ((84, 0, -0.5), (88, 0.12, 0), (91, 0.24, 0.5), (96, 0.36, 0))],
                         at(I.celesta(103, 0.6, 0.4), 0.5)),
        'egg.overkill': mix(at(piano_chord([24, 31, 36, 37, 43], 1.0, 3.0)), at(tremolo([48, 51, 55], 2.2, 0.6, cresc=False), 0.05)),
        'egg.revenge': mix(at(reverse(piano_chord([60, 64, 67, 72], 0.7, 1.2))), at(stab([36, 48, 55, 60], 1.0), 1.15)),
        'egg.photofinish': mix(at(shutter(0.7)), at(harp_gliss([67, 71, 74, 79, 83, 86, 91], 0.4, 0.55), 0.2),
                               at(piano_chord([55, 67, 71, 74, 79], 0.85, 2.0), 0.6)),
    }


CATEGORY_PEAK_DB = {'egg': -4, 'ui': -16, 'card': -9, 'chain': -6, 'kill': -2.5, 'killline': -4, 'coin': -7, 'number': -6, 'turn': -10, 'uno': -8, 'game': -3}


def normalise(key, st):
    st = fade(st, 0.002, 0.04)
    st = st[:, :max(ns(0.05), np.max(np.nonzero(np.abs(st).max(axis=0) > 1e-4)[0], initial=0) + ns(0.05))]
    peak = np.abs(st).max() + 1e-12
    target = 10 ** (CATEGORY_PEAK_DB[key.split('.')[0]] / 20)
    return st * (target / peak)
