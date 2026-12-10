from __future__ import annotations

import zlib

import numpy as np

import world  # noqa: F401  (registers instruments)
from song import DRUMS

NON_HARMONIC = {'riser', 'braam', 'shepard', 'sample', 'uplifter', 'downlifter'} | set(DRUMS)
CHORDS = {'': (0, 4, 7), 'm': (0, 3, 7), '7': (0, 4, 7, 10), 'maj7': (0, 4, 7, 11), 'm7': (0, 3, 7, 10)}

PROFILES = {
    'event-horizon':       {'arp': 'pluck_synth', 'pad': 'pad', 'counter': 'soft_lead', 'colour': 'opera_big'},
    'new-world-overdrive': {'arp': 'pluck_synth', 'pad': 'pad', 'counter': 'strings', 'colour': 'hands'},
    'high-noon-chain':     {'arp': 'pluck', 'pad': 'pad', 'counter': 'soft_lead', 'colour': 'talking'},
    'bund-after-dark':     {'arp': 'vibes', 'pad': 'rhodes', 'counter': 'clarinet', 'colour': 'opera_small'},
    'neon-multiverse':     {'arp': 'pluck_synth', 'pad': 'pad', 'counter': 'soft_lead', 'colour': 'tabla'},
    'filter-disco':        {'arp': 'pluck_synth', 'pad': 'pad', 'counter': 'soft_lead', 'colour': 'disco'},
}
ARP_SHAPES = ((0, 1, 2, 3, 2, 1, 2, 1), (0, 2, 1, 3, 1, 2, 0, 3), (3, 2, 1, 0, 1, 2, 3, 2), (0, 1, 2, 1, 3, 1, 2, 1))


def bar_chords(s):
    bars, bar_s = s.bars, s.beats_per_bar * s.beat_s
    pcs, low = np.zeros((bars, 12)), np.full(bars, 999)
    for t, inst, dur, midi, vel, bus, kw in s.events:
        if midi is None or inst in NON_HARMONIC:
            continue
        for b in range(max(0, int(t // bar_s)), min(bars - 1, int((t + dur) // bar_s)) + 1):
            ov = min(t + dur, (b + 1) * bar_s) - max(t, b * bar_s)
            if ov > 0:
                pcs[b, midi % 12] += ov * vel * (1.6 if midi < 52 else 1.0)
                low[b] = min(low[b], midi)
    out, prev = [], None
    for b in range(bars):
        v = pcs[b]
        if v.sum() <= 0:
            out.append(prev)
            continue
        best = None
        for r in range(12):
            for q, ints in CHORDS.items():
                hit = sum(v[(r + i) % 12] for i in ints) / v.sum()
                score = hit - 0.04 * (len(ints) - 3) + (0.12 if low[b] < 999 and low[b] % 12 == r else 0)
                if best is None or score > best[0]:
                    best = (score, r, ints)
        prev = (best[1], best[2])
        out.append(prev)
    return out


def bar_energy(s):
    bars, bar_s = s.bars, s.beats_per_bar * s.beat_s
    e = np.zeros(bars)
    for t, inst, dur, midi, vel, bus, kw in s.events:
        b = int(t // bar_s)
        if 0 <= b < bars:
            e[b] += (1.0 if inst in DRUMS else 0.35) * vel
    e = np.convolve(e, np.ones(4) / 4, 'same')
    hi = np.percentile(e, 92) or 1.0
    return np.clip(e / hi, 0, 1)


def _voicing(root, ints, center):
    notes = sorted(((root + i - center + 6) % 12) + center - 6 for i in ints)
    return notes


def _colour(s, prof, bar, level, phrase_bar, rng):
    c = PROFILES[prof]['colour']
    bus = 'xperc'
    if c == 'opera_big':
        if phrase_bar == 0 and level == 2:
            s.add('daluo', bar, 0, 1, None, 0.55, bus=bus)
        if phrase_bar == 7:
            for b in (2, 2.5, 3, 3.5):
                s.add('dagu', bar, b, 0.5, None, 0.5 + 0.1 * (b - 2), bus=bus)
            s.add('nao_choke', bar, 3.75, 0.25, None, 0.45, bus=bus)
    elif c == 'opera_small':
        if phrase_bar % 4 == 3:
            s.add('xiaoluo', bar, 3, 1, None, 0.35, bus=bus)
        if level >= 1 and phrase_bar % 2 == 0:
            for b in (1.5, 3.5):
                s.add('muyu' if rng.random() < .7 else 'muyu_hi', bar, b, 0.25, None, 0.3, bus=bus)
        if phrase_bar == 7:
            s.add('nao_choke', bar, 3.5, 0.25, None, 0.3, bus=bus)
    elif c == 'hands' and level == 2 and phrase_bar in (3, 6, 7):
        for i, st in enumerate('t.s.t.tsb.t.s.ts'):
            inst = {'t': 'djembe_tone', 's': 'djembe_slap', 'b': 'djembe_bass'}.get(st)
            if inst and rng.random() < 0.85:
                s.add(inst, bar, i * 0.25, 0.25, None, 0.28 + 0.08 * (i % 4 == 0), bus=bus)
        for k in range(8):
            s.add('shekere', bar, k * 0.5, 0.25, None, 0.35, bus=bus, accent=(k % 2 == 1))
    elif c == 'talking':
        if phrase_bar in (3, 7):
            s.add('talking', bar, 3, 0.5, None, 0.45, bus=bus, f_from=170.0, f_to=290.0)
            s.add('talking', bar, 3.5, 0.5, None, 0.4, bus=bus, f_from=290.0, f_to=200.0)
        if level == 2 and phrase_bar in (5, 6, 7):
            for k in range(8):
                s.add('shekere', bar, k * 0.5, 0.25, None, 0.3, bus=bus, accent=(k % 4 == 2))
    elif c == 'tabla' and level >= 1 and phrase_bar in (3, 7):
        bols = ('tabla_ge', 'tabla_na', 'tabla_tin', 'tabla_na', 'tabla_ge', 'tabla_tin', 'tabla_na', 'tabla_ka')
        for i, b in enumerate(bols):
            if rng.random() < (0.9 if level == 2 else 0.5):
                s.add(b, bar, i * 0.5 + (0.25 if i % 4 == 3 else 0), 0.25, None, 0.3, bus=bus)
    elif c == 'disco' and level == 2 and phrase_bar in (2, 3, 6, 7):
        for i, st in enumerate('o..m.s.oo.m..s.m'):
            inst = {'o': 'conga_open', 'm': 'conga_mute', 's': 'conga_slap'}.get(st)
            if inst:
                s.add(inst, bar, i * 0.25, 0.25, None, 0.3, bus=bus)
        if phrase_bar % 2 == 1:
            for b in (0.5, 1.5, 2.5, 3.5):
                s.add('cowbell', bar, b, 0.25, None, 0.25, bus=bus, high=(b != 2.5))


def enrich(s, sid, seed=None):
    if sid not in PROFILES or getattr(s, '_enriched', False):
        return s
    prof = PROFILES[sid]
    rng = np.random.default_rng(seed if seed is not None else zlib.crc32(s.title.encode()))
    chords, energy = bar_chords(s), bar_energy(s)
    bpb, fast = s.beats_per_bar, s.bpm >= 140
    s.bus_fx.setdefault('xpad', {'reverb': 0.55, 'duck': 0.25, 'gain': 0.55, 'width': 1.3})
    s.bus_fx.setdefault('xarp', {'delay': 0.75, 'feedback': 0.3, 'delay_mix': 0.2, 'duck': 0.35, 'reverb': 0.3, 'gain': 0.42, 'width': 1.4, 'lp': 6500})
    s.bus_fx.setdefault('xcounter', {'reverb': 0.35, 'gain': 0.55})
    s.bus_fx.setdefault('xfx', {'reverb': 0.3, 'gain': 0.6})
    s.bus_fx.setdefault('xperc', {'reverb': 0.22, 'gain': 0.3})
    phrases = range(0, s.bars, 8)
    levels = []
    for p in phrases:
        e = float(energy[p:p + 8].mean())
        levels.append(0 if e < 0.35 else 1 if e < 0.7 else 2)
    prev_note = 64
    for pi, p in enumerate(phrases):
        level = levels[pi]
        shape = ARP_SHAPES[pi % len(ARP_SHAPES)]
        counter_on = level >= 1 and pi % 2 == 1
        nxt = levels[pi + 1] if pi + 1 < len(levels) else level
        for k in range(8):
            bar = p + k
            if bar >= s.bars or chords[bar] is None:
                continue
            root, ints = chords[bar]
            if level == 0 and bar >= 2:
                for n in _voicing(root, ints, 60):
                    s.add(prof['pad'], bar, 0, bpb, n, 0.2, bus='xpad')
            if level >= 1 and bar >= 4:
                notes = _voicing(root, ints + ((12,) if len(ints) == 3 else ()), 69)
                step = 0.5 if fast else 0.25
                cutoff = 900 + 2800 * round(k / 7 * 3) / 3
                for j in range(int(bpb / step)):
                    if level == 1 and j % 2 == 1:
                        continue
                    n = notes[shape[j % len(shape)] % len(notes)]
                    kw = {'cutoff': float(cutoff)} if prof['arp'] == 'pluck_synth' else {}
                    s.add(prof['arp'], bar, j * step, step * 0.9, n, 0.22 if j % 4 == 0 else 0.17, bus='xarp', **kw)
            if counter_on:
                tones = [(root + i) % 12 for i in ints[1:]]
                for half in (0, bpb / 2):
                    cands = [pc + 12 * o for pc in tones for o in range(4, 7) if 60 <= pc + 12 * o <= 76]
                    if cands:
                        n = min(cands, key=lambda c: abs(c - prev_note) + (0.5 if c == prev_note else 0))
                        s.add(prof['counter'], bar, half, bpb / 2 * 0.95, n, 0.3, bus='xcounter')
                        prev_note = n
            _colour(s, sid, bar, level, k, rng)
        end = p + 8
        if end < s.bars:
            if nxt > level:
                s.add('uplifter', end - 1, 0, bpb, 60, 0.45, bus='xfx')
                s.add('crash', end, 0, 0.5, None, 0.35, bus='xfx')
            elif nxt < level:
                s.add('downlifter', end, 0, bpb * 2, 60, 0.5, bus='xfx')
    s._enriched = True
    return s
