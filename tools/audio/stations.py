from __future__ import annotations

import numpy as np

import instruments as I
from song import INSTRUMENTS, Song
from synth import RNG, SR, adsr, bp, hp, lp, noise, ns, pan, saturate, saw, secs, sine

def _motor(m, dur, vel=0.5, **k):
    n = ns(dur + 0.3)
    t = secs(n)
    f = float(440 * 2 ** ((m - 69) / 12)) * (0.7 + 0.3 * np.clip(t / max(dur, 0.1), 0, 1))
    s = sine(f * (1 + 0.003 * sine(f * 6, n)), n) + 0.3 * saw(f * 2, n)
    s = bp(s, 300, 6000) * adsr(n, 0.15, 0.2, 0.8, 0.3, hold=dur)
    return pan(s * 0.07 * vel, RNG.uniform(-0.6, 0.6))


INSTRUMENTS.update({
    'riser': lambda m, dur, vel=0.6, **k: I.riser(dur, vel),
    'braam': lambda m, dur, vel=0.9, **k: I.braam(m, dur, vel),
    'shepard': lambda m, dur, vel=0.5, **k: I.shepard(dur, vel, base=55 + (m % 12)),
    'motor': _motor,
    'aluminum': lambda m, dur, vel=0.6, **k: pan(I.modal(float(440 * 2 ** ((m - 69) / 12)), *I.ALUMINUM, ns(1.6)) * 0.2 * vel, RNG.uniform(-0.5, 0.5)),
})


def bars_for(bpm, seconds, beats=4):
    return int(round(seconds / (beats * 60 / bpm)))


def each_bar(prog, start, count):
    for i in range(count):
        yield start + i, prog[i % len(prog)]


def pad(s, inst, bar, sym, beats=4, center=60, size=4, vel=0.5, prev=None, **kw):
    notes = s.chord_notes(sym, center, prev, size)
    for n in notes:
        s.add(inst, bar, 0, beats, n, vel, **kw)
    return notes


def arp(s, inst, bar, sym, pattern, step=0.5, center=64, vel=0.55, octave_up=(), **kw):
    notes = s.chord_notes(sym, center, None, 4)
    beat = 0.0
    for i, idx in enumerate(pattern):
        if idx is not None:
            n = notes[idx % len(notes)] + (12 if i in octave_up else 0)
            s.add(inst, bar, beat, step * 0.95, n, vel * (1.1 if i % 4 == 0 else 1.0), **kw)
        beat += step


def bassline(s, inst, bar, sym, style='root', octave=2, vel=0.75, **kw):
    r = s.bass_note(sym, octave)
    f = s.bass_note(sym, octave, fifth=True)
    bpb = s.beats_per_bar
    if style == 'root':
        s.add(inst, bar, 0, bpb, r, vel, **kw)
    elif style == 'half':
        s.add(inst, bar, 0, bpb / 2, r, vel, **kw)
        s.add(inst, bar, bpb / 2, bpb / 2, f, vel * 0.9, **kw)
    elif style == 'eighths':
        for k in range(bpb * 2):
            s.add(inst, bar, k * 0.5, 0.45, r + (12 if k % 4 == 3 else 0), vel * (1.0 if k % 2 == 0 else 0.8), **kw)
    elif style == 'gallop':
        for k in range(bpb):
            s.add(inst, bar, k, 0.4, r, vel, **kw)
            s.add(inst, bar, k + 0.5, 0.2, f, vel * 0.7, **kw)
            s.add(inst, bar, k + 0.75, 0.2, f, vel * 0.7, **kw)
    elif style == 'walk':
        rr, ints = s.chord(sym)
        third = r + ints[1]
        s.add(inst, bar, 0, 0.95, r, vel, **kw)
        s.add(inst, bar, 1, 0.95, third, vel * 0.85, **kw)
        s.add(inst, bar, 2, 0.95, f, vel * 0.9, **kw)
        s.add(inst, bar, 3, 0.95, f + (2 if (bar % 2) else -1), vel * 0.8, **kw)
    elif style == 'synco':
        for b in (0, 0.75, 1.5, 2.5, 3.0):
            s.add(inst, bar, b, 0.4, r, vel, **kw)
    elif style == 'dnb':
        s.add(inst, bar, 0, 1.4, r, vel, **kw)
        s.add(inst, bar, 1.75, 0.7, r, vel * 0.9, **kw)
        s.add(inst, bar, 2.5, 1.4, f - 12 if f - 12 > 24 else r, vel, **kw)


def strum(s, inst, bar, beat, sym, center=60, vel=0.5, down=True, spread=0.025, dur=1.0, **kw):
    notes = s.chord_notes(sym, center, None, 5)
    notes = notes if down else notes[::-1]
    for i, n in enumerate(notes):
        s.add(inst, bar, beat + i * spread / s.beat_s, dur, n, vel * (1 - i * 0.05), **kw)


def fill_drums(s, bar, kind='rock'):
    pats = {
        'rock': {'kick': 'x.........x.x...', 'snare': '....x.......x.xx', 'tomhi': '..........x.....', 'crash': 'x...............'},
        'roll': {'snare': 'o-o-o-o-oxoxoxox', 'kick': 'x...............'},
    }
    s.drums(bar, pats[kind])


def docking_protocol():
    s = Song('Docking Protocol', bpm=72, key='A', mode='minor', master_lufs=-17, bus_fx={
        'organ': {'reverb': 0.55, 'warm': 2, 'gain': 0.9}, 'glass': {'reverb': 0.5, 'delay': 0.75, 'delay_mix': 0.2},
        'piano': {'reverb': 0.35}, 'strings': {'reverb': 0.45, 'chorus': 0.25}, 'choir': {'reverb': 0.6},
        'brass': {'reverb': 0.4}, 'drums': {'reverb': 0.3, 'comp': -16}, 'fx': {'reverb': 0.3},
        '_reverb': {'seconds': 4.2, 'predelay': 0.04}, '_reverb_gain': 0.75})
    prog = ['i', 'VI', 'III', 'VII', 'i', 'VI', 'iv', 'V']
    total = bars_for(72, 300)
    s.bars = total
    sections = [('intro', 8), ('pulse', 16), ('rise', 16), ('peak', 16), ('drift', 8), ('final', 16)]
    sections.append(('outro', total - sum(b for _, b in sections)))
    bar = 0
    prev = None
    motif = [(1, 1), (5, 1), (8, 1), (5, 1)]
    hymn = [(5, 2), (6, 1), (5, 1), (3, 4), (4, 2), (3, 1), (2, 1), (1, 4), (5, 2), (8, 2), (7, 2), (6, 2), (5, 6), (0, 2)]
    for name, length in sections:
        for b, sym in each_bar(prog, bar, length):
            prev = pad(s, 'organ', b, sym, 4, center=57, size=4, vel=0.45 if name in ('intro', 'drift', 'outro') else 0.65, prev=prev,
                       stops=(0.9, 0, 0.8, 0.4, 0.3, 0.1, 0.1, 0.05) if name != 'peak' else (1, 0.2, 1, 0.6, 0.5, 0.3, 0.2, 0.15))
            s.add('organ', b, 0, 4, s.bass_note(sym, 1), 0.55, stops=(1, 0.5, 0, 0, 0, 0, 0, 0))
            s.drums(b, {'tick': 'x...x...x...x...'}, vel=0.5 if name != 'drift' else 0.3, bus='drums')
            if name in ('pulse', 'rise', 'peak', 'final'):
                arp(s, 'glass', b, sym, [0, 1, 2, 1, 3, 2, 1, 2], step=0.5, center=69, vel=0.5)
            if name in ('rise', 'peak', 'final'):
                for nn in s.chord_notes(sym, 64, None, 3):
                    s.add('strings', b, 0, 4, nn, 0.35 + 0.15 * (name != 'rise'), attack=1.2)
                if b % 4 == 0:
                    s.add('timpani', b, 0, 2, None, 0.6, m=s.bass_note(sym, 1) + 12)
            if name in ('peak', 'final'):
                for nn in s.chord_notes(sym, 60, None, 3):
                    s.add('choir', b, 0, 4, nn, 0.4, vowel='a')
                if b % 2 == 0:
                    s.add('brass', b, 0, 3.5, s.bass_note(sym, 2) + 12, 0.5)
                s.drums(b, {'taiko': 'x.......x.....o.'}, vel=0.7)
            if name == 'drift':
                arp(s, 'piano', b, sym, [0, 2, 1, 3, 2, 1, 0, 2], step=0.5, center=62, vel=0.45)
        if name in ('rise', 'final'):
            s.add('riser', bar + length - 2, 0, 8, 60, 0.5, bus='fx')
        if name in ('peak', 'final'):
            s.melody('piano', bar, hymn, octave=5, vel=0.6)
            s.melody('strings', bar + 8, hymn, octave=5, vel=0.5, attack=0.2)
        if name == 'pulse':
            s.melody('piano', bar + 4, motif * 6, octave=4, vel=0.45)
        if name == 'peak':
            s.add('impact', bar, 0, 1, None, 0.8, bus='fx')
        bar += length
    return s


def fission_clock():
    s = Song('Fission Clock', bpm=132, key='D', mode='minor', master_lufs=-15.5, bus_fx={
        'spiccato': {'reverb': 0.25, 'gain': 1.1}, 'strings': {'reverb': 0.4}, 'brass': {'reverb': 0.35, 'drive': 1.2},
        'drums': {'reverb': 0.12, 'comp': -14}, 'fx': {'reverb': 0.3}, 'piano': {'reverb': 0.3}, 'organ': {'reverb': 0.5},
        'shepard': {'reverb': 0.3, 'gain': 0.8}, '_reverb': {'seconds': 2.8}})
    prog = ['i', 'i', 'VI', 'VI', 'iv', 'iv', 'V', 'V']
    total = bars_for(132, 300)
    s.bars = total
    sections = [('tick', 8), ('ostinato', 24), ('lift', 24), ('fission', 32), ('hollow', 16), ('chain', 32)]
    sections.append(('outro', total - sum(b for _, b in sections)))
    bar = 0
    for name, length in sections:
        for b, sym in each_bar(prog, bar, length):
            s.drums(b, {'tick': 'x.x.x.x.x.x.x.x.'}, vel=0.45)
            if name != 'tick' and name != 'outro':
                notes = s.chord_notes(sym, 62, None, 3)
                for k in range(16):
                    n = notes[(k * 2 + (k // 4)) % 3] + (12 if k % 8 == 6 else 0)
                    s.add('spiccato', b, k * 0.25, 0.2, n, 0.5 + 0.25 * (k % 4 == 0))
            if name in ('lift', 'fission', 'chain'):
                s.add('strings', b, 0, 4, s.bass_note(sym, 2) + 12, 0.45, attack=0.4)
                s.drums(b, {'kick': 'x.......x.......', 'snare': '................' if name == 'lift' else '....x.......x...'}, vel=0.8)
            if name in ('fission', 'chain'):
                s.drums(b, {'taiko': 'x..x..x...x..x..', 'hat': '..x...x...x...x.'}, vel=0.7)
                if b % 8 == 0:
                    s.add('braam', b, 0, 3, s.bass_note(sym, 1) + 12, 0.75, bus='brass')
            if name == 'hollow':
                if b % 2 == 0:
                    s.add('piano', b, 0, 6, s.bass_note(sym, 3) + 12, 0.5)
                s.add('organ', b, 0, 4, s.bass_note(sym, 2), 0.4)
            if name == 'chain' and (b - bar) % 8 == 0:
                s.add('shepard', b, 0, 8 * 4 * s.beat_s / s.beat_s, 50, 0.6, bus='shepard')
        if name in ('lift', 'chain'):
            s.add('riser', bar + length - 4, 0, 16, 60, 0.6, bus='fx')
        if name == 'fission':
            s.add('impact', bar, 0, 1, None, 0.9, bus='fx')
            for k in range(0, length, 4):
                s.melody('brass', bar + k, [(5, 2), (4, 1), (3, 1), (2, 2), (3, 2), ('#7', 2), (1, 6)], octave=4, vel=0.6)
        bar += length
    return s


def tesseract_lullaby():
    s = Song('Tesseract Lullaby', bpm=64, key='C', mode='major', master_lufs=-18, bus_fx={
        'piano': {'reverb': 0.45, 'warm': 1.5}, 'glass': {'reverb': 0.55, 'delay': 1.5, 'delay_mix': 0.18},
        'organ': {'reverb': 0.6, 'gain': 0.7}, 'strings': {'reverb': 0.5, 'chorus': 0.3}, 'celesta': {'reverb': 0.5},
        '_reverb': {'seconds': 4.8, 'predelay': 0.05}, '_reverb_gain': 0.8})
    prog = ['I', 'V', 'vi', 'IV', 'I', 'V', 'IV', 'IVsus2']
    prog_b = ['vi', 'iii', 'IV', 'I', 'ii7', 'V', 'Isus4', 'I']
    total = bars_for(64, 300)
    s.bars = total
    theme = [(3, 1.5), (2, 0.5), (1, 2), (5, 1.5), (4, 0.5), (3, 2), (6, 1), (5, 1), (4, 1), (3, 1), (2, 4)]
    answer = [(3, 1.5), (4, 0.5), (5, 2), (8, 1.5), (7, 0.5), (6, 2), (5, 1), (4, 1), (3, 1), (2, 1), (1, 4)]
    sections = [('A', 16, prog), ('A2', 16, prog), ('B', 16, prog_b), ('A3', 16, prog)]
    sections.append(('coda', total - sum(x[1] for x in sections), prog))
    bar = 0
    prev = None
    for name, length, pr in sections:
        for b, sym in each_bar(pr, bar, length):
            arp(s, 'piano', b, sym, [0, 2, 1, 3, 2, 1, 2, 3], step=0.5, center=60, vel=0.4)
            s.add('piano', b, 0, 4, s.bass_note(sym, 2), 0.45)
            if name != 'A':
                prev = pad(s, 'organ', b, sym, 4, center=55, size=3, vel=0.35, prev=prev, stops=(0.6, 0, 0.7, 0.2, 0.1, 0, 0, 0), attack=0.6)
            if name in ('B', 'A3'):
                for nn in s.chord_notes(sym, 67, None, 3):
                    s.add('strings', b, 0, 4, nn, 0.3, attack=1.0)
            if name == 'coda' and b % 2 == 0:
                s.add('celesta', b, 2, 2, s.chord_notes(sym, 79, None, 3)[2], 0.4)
        if name in ('A', 'A2', 'A3', 'coda'):
            for k in range(0, min(length, 16), 8):
                s.melody('glass' if name != 'A3' else 'piano', bar + k, theme + answer if k == 0 else answer + theme, octave=5, vel=0.55)
        if name == 'B':
            s.melody('strings', bar, [(6, 2), (5, 2), (4, 4), (3, 2), (5, 2), (8, 4), (6, 2), (5, 2), (4, 2), (2, 2), (5, 8)] * 2, octave=5, vel=0.45)
        bar += length
    return s


LARGO_A = [(3, 1.5), (5, 0.5), (5, 2), (3, 1.5), (2, 0.5), (1, 2), (2, 1), (3, 1), (5, 1), (3, 1), (2, 4)]
LARGO_B = [(3, 1.5), (5, 0.5), (5, 2), (3, 1.5), (2, 0.5), (1, 2), (2, 1), (3, 1), (2, 1), (1, 1), (1, 4)]


def largo_glass_steel():
    s = Song('Largo for Glass and Steel', bpm=56, key='Db', mode='major', master_lufs=-17.5, bus_fx={
        'glass': {'reverb': 0.55}, 'clarinet': {'reverb': 0.4}, 'strings': {'reverb': 0.45, 'chorus': 0.3},
        'pad': {'reverb': 0.4, 'gain': 0.8}, 'aluminum': {'reverb': 0.35, 'delay': 0.75, 'delay_mix': 0.3},
        'drums': {'reverb': 0.25}, 'motor': {'reverb': 0.4, 'gain': 0.7}, 'piano': {'reverb': 0.4},
        '_reverb': {'seconds': 4.4}, '_reverb_gain': 0.75})
    prog = ['I', 'V', 'vi', 'IV', 'I', 'IV', 'V', 'I']
    total = bars_for(56, 300)
    s.bars = total
    bar = 0
    sections = [('chorale', 8), ('theme_glass', 8), ('theme_clar', 8), ('steel', 16), ('theme_str', 8), ('theme_full', 8)]
    sections.append(('coda', total - sum(x[1] for x in sections)))
    prev = None
    for name, length in sections:
        for b, sym in each_bar(prog, bar, length):
            prev = pad(s, 'pad', b, sym, 4, center=58, size=4, vel=0.45, prev=prev, attack=1.5)
            s.add('strings', b, 0, 4, s.bass_note(sym, 2), 0.35, attack=0.8)
            if name in ('steel', 'theme_str', 'theme_full'):
                s.drums(b, {'tick': 'x..x..x.x..x..x.'}, vel=0.35)
                s.add('aluminum', b, 0, 1, s.bass_note(sym, 4), 0.5)
                s.add('aluminum', b, 2.5, 1, s.bass_note(sym, 4, fifth=True), 0.4)
                if b % 4 == 0:
                    s.add('motor', b, 0, 6, s.bass_note(sym, 4), 0.5)
            if name == 'steel':
                arp(s, 'piano', b, sym, [0, 1, 2, 3, 2, 1, 2, 1], step=0.5, center=65, vel=0.4)
        if name == 'theme_glass':
            s.melody('glass', bar, LARGO_A + LARGO_B, octave=5, vel=0.6)
        elif name == 'theme_clar':
            s.melody('clarinet', bar, LARGO_A + LARGO_B, octave=4, vel=0.55)
        elif name == 'theme_str':
            s.melody('strings', bar, LARGO_A + LARGO_B, octave=5, vel=0.55, attack=0.25)
        elif name == 'theme_full':
            s.melody('clarinet', bar, LARGO_A + LARGO_B, octave=5, vel=0.55)
            s.melody('glass', bar, LARGO_A + LARGO_B, octave=6, vel=0.4)
        elif name == 'coda':
            s.melody('glass', bar, LARGO_B, octave=5, vel=0.45)
        bar += length
    return s


def allegro_machine():
    s = Song('Allegro Machine', bpm=128, key='E', mode='minor', master_lufs=-15, bus_fx={
        'brass': {'reverb': 0.3, 'drive': 1.3}, 'strings': {'reverb': 0.3}, 'spiccato': {'reverb': 0.2},
        'drums': {'reverb': 0.1, 'comp': -13}, 'aluminum': {'reverb': 0.25, 'delay': 0.5, 'delay_mix': 0.2},
        'motor': {'reverb': 0.3}, 'synth_bass': {'reverb': 0.05, 'duck': 0.4}, 'glass': {'reverb': 0.4},
        'fx': {'reverb': 0.3}, '_reverb': {'seconds': 2.4}})
    prog = ['i', 'i', 'VII', 'VII', 'VI', 'VI', 'V', 'V']
    total = bars_for(128, 300)
    s.bars = total
    motto = [(1, 1.5), (5, 0.5), (4, 1), (3, 1), (5, 2), (1, 2), (1, 0.5), (3, 0.5), (5, 1), (8, 2), (7, 2), (5, 4)]
    sections = [('engine', 8), ('motto', 32), ('largo_bridge', 16), ('motto2', 32), ('breakdown', 16), ('final', 32)]
    sections.append(('end', total - sum(x[1] for x in sections)))
    bar = 0
    for name, length in sections:
        for b, sym in each_bar(prog, bar, length):
            if name != 'largo_bridge' and name != 'breakdown':
                s.drums(b, {'kick': 'x...x...x...x...', 'metal': '..x...x...x...x.', 'hat': 'xxxxxxxxxxxxxxxx'}, vel=0.75)
                bassline(s, 'synth_bass', b, sym, 'eighths', octave=1, vel=0.7, cutoff=600)
                if b % 2 == 0:
                    s.add('aluminum', b, 0, 1, s.bass_note(sym, 4), 0.6)
            if name in ('motto', 'motto2', 'final'):
                notes = s.chord_notes(sym, 64, None, 3)
                for k in range(8):
                    s.add('spiccato', b, k * 0.5, 0.4, notes[k % 3], 0.5)
                s.drums(b, {'snare': '....x.......x...'}, vel=0.8)
            if name == 'largo_bridge':
                for nn in s.chord_notes(sym, 64, None, 4):
                    s.add('strings', b, 0, 4, nn, 0.4, attack=0.6)
                if b % 4 == 0:
                    s.add('motor', b, 0, 12, s.bass_note(sym, 4), 0.5)
            if name == 'breakdown':
                s.drums(b, {'tick': 'x.x.x.x.x.x.x.x.', 'kick': 'x...............'}, vel=0.6)
                arp(s, 'glass', b, sym, [0, 1, 2, 3, 2, 1, 2, 3], step=0.5, center=72, vel=0.45)
        if name in ('motto', 'motto2', 'final'):
            for k in range(0, length, 8):
                s.melody('brass', bar + k, motto, octave=4, vel=0.65)
            s.add('crash', bar, 0, 1, None, 0.6)
        if name == 'largo_bridge':
            s.melody('glass', bar, [(d, b * 0.5) for d, b in LARGO_A + LARGO_B], octave=5, vel=0.5, mode='major')
            s.melody('glass', bar + 8, [(d, b * 0.5) for d, b in LARGO_A + LARGO_B], octave=5, vel=0.5, mode='major')
        if name in ('breakdown',):
            s.add('riser', bar + length - 4, 0, 16, 60, 0.6, bus='fx')
        if name == 'final':
            s.add('impact', bar, 0, 1, None, 0.9, bus='fx')
        bar += length
    return s


def coming_home_again():
    s = Song('Coming Home Again', bpm=60, key='Db', mode='major', master_lufs=-17, bus_fx={
        'strings': {'reverb': 0.5, 'chorus': 0.3}, 'choir': {'reverb': 0.6}, 'piano': {'reverb': 0.4},
        'brass': {'reverb': 0.45}, 'glass': {'reverb': 0.5}, 'drums': {'reverb': 0.3}, 'organ': {'reverb': 0.55, 'gain': 0.7},
        '_reverb': {'seconds': 4.6}, '_reverb_gain': 0.8})
    prog = ['I', 'IV', 'I', 'V', 'vi', 'IV', 'V', 'I']
    total = bars_for(60, 300)
    s.bars = total
    sections = [('piano', 8), ('strings', 8), ('choir', 8), ('swell', 16), ('hymn', 16)]
    sections.append(('home', total - sum(x[1] for x in sections)))
    bar = 0
    prev = None
    for name, length in sections:
        for b, sym in each_bar(prog, bar, length):
            arp(s, 'piano', b, sym, [0, 2, 1, 3, 0, 2, 1, 3], step=0.5, center=60, vel=0.35 if name == 'home' else 0.42)
            s.add('piano', b, 0, 4, s.bass_note(sym, 2), 0.4)
            if name != 'piano':
                prev = pad(s, 'strings', b, sym, 4, center=62, size=4, vel=0.35 + (0.15 if name in ('swell', 'hymn') else 0), prev=prev, attack=0.9)
            if name in ('choir', 'swell', 'hymn'):
                for nn in s.chord_notes(sym, 57, None, 3):
                    s.add('choir', b, 0, 4, nn, 0.35, vowel='o')
            if name == 'hymn':
                s.add('organ', b, 0, 4, s.bass_note(sym, 1), 0.5)
                if b % 2 == 0:
                    s.add('timpani', b, 0, 2, None, 0.5, m=s.bass_note(sym, 1) + 12)
        if name in ('piano', 'strings', 'choir', 'home'):
            inst = {'piano': 'piano', 'strings': 'strings', 'choir': 'glass', 'home': 'piano'}[name]
            s.melody(inst, bar, LARGO_A + LARGO_B, octave=5, vel=0.55)
        if name in ('swell', 'hymn'):
            s.melody('brass', bar, LARGO_A + LARGO_B, octave=4, vel=0.55)
            s.melody('strings', bar + 8, LARGO_A + LARGO_B, octave=5, vel=0.55, attack=0.2)
        bar += length
    return s


def last_card_in_town():
    s = Song('The Last Card in Town', bpm=96, key='A', mode='minor', master_lufs=-16, bus_fx={
        'pluck': {'reverb': 0.35, 'delay': 0.75, 'delay_mix': 0.18, 'bright': 2}, 'whistle': {'reverb': 0.5},
        'choir': {'reverb': 0.55}, 'brass': {'reverb': 0.4}, 'drums': {'reverb': 0.25}, 'bell': {'reverb': 0.5},
        'upright': {'reverb': 0.1}, '_reverb': {'seconds': 3.4}, '_reverb_gain': 0.7})
    andalusian = ['i', 'VII', 'VI', 'V']
    total = bars_for(96, 300)
    s.bars = total
    whistle_theme = [(5, 1), (8, 2), (7, 0.5), (6, 0.5), (5, 2), (4, 1), (3, 1), (2, 1.5), (1, 0.5), ('#7', 4), (0, 2),
                     (5, 1), (8, 1), (10, 2), (9, 0.5), (8, 0.5), (7, 2), (6, 1), (5, 1), (4, 1), (3, 1), (2, 4), (0, 2)]
    trumpet = [(8, 0.5), (8, 0.5), (8, 1), (7, 1), (6, 1), (5, 3), (0, 1), (6, 0.5), (6, 0.5), (6, 1), (5, 1), (4, 1), ('#3', 4)]
    sections = [('wind', 8), ('guitar', 16), ('whistle', 16), ('posse', 16), ('trumpet', 16), ('whistle2', 16)]
    sections.append(('sunset', total - sum(x[1] for x in sections)))
    bar = 0
    for name, length in sections:
        for b, sym in each_bar(andalusian, bar, length):
            if name == 'wind':
                s.add('bell', b, 0, 4, s.bass_note(sym, 4), 0.35)
                continue
            strum(s, 'pluck', b, 0, sym, center=55, vel=0.5, body='guitar', brightness=0.75, decay=2.2)
            strum(s, 'pluck', b, 1.5, sym, center=55, vel=0.35, down=False, body='guitar', brightness=0.75)
            strum(s, 'pluck', b, 2.5, sym, center=55, vel=0.4, body='guitar', brightness=0.75)
            s.add('upright', b, 0, 2, s.bass_note(sym, 1) + 12, 0.7)
            s.add('upright', b, 2, 2, s.bass_note(sym, 1, fifth=True) + 12, 0.6)
            if name in ('posse', 'trumpet', 'whistle2'):
                s.drums(b, {'tomlo': 'x..x..x.x..x..x.', 'snare': '....o.......o...', 'castanet': '..x...x...x.x.x.'}, vel=0.6)
                for nn in s.chord_notes(sym, 57, None, 3):
                    s.add('choir', b, 0, 4, nn, 0.3, vowel='o')
            if b % 8 == 7 and name != 'sunset':
                s.add('whip', b, 3.5, 1, None, 0.7)
        if name in ('whistle', 'whistle2'):
            s.melody('whistle', bar, whistle_theme, octave=4, vel=0.65, glide=True)
        if name == 'trumpet':
            for k in (0, 8):
                s.melody('brass', bar + k, trumpet, octave=4, vel=0.7, voices=2)
        if name == 'guitar':
            s.melody('pluck', bar + 8, [(d, b) for d, b in whistle_theme[:11]], octave=4, vel=0.6, body='guitar', brightness=0.9)
        if name == 'sunset':
            s.melody('whistle', bar, whistle_theme[:11], octave=4, vel=0.5, glide=True)
            s.add('bell', bar + length - 2, 0, 4, s.deg(1, 3), 0.5)
        bar += length
    return s


def duel_at_discard():
    s = Song('Duel at the Discard Pile', bpm=76, key='D', mode='minor', master_lufs=-16.5, bus_fx={
        'celesta': {'reverb': 0.5}, 'harmonica': {'reverb': 0.4}, 'pluck': {'reverb': 0.4, 'delay': 1.0, 'delay_mix': 0.2},
        'brass': {'reverb': 0.45}, 'choir': {'reverb': 0.6}, 'drums': {'reverb': 0.3}, 'bell': {'reverb': 0.6},
        'strings': {'reverb': 0.5}, '_reverb': {'seconds': 3.8}})
    prog = ['i', 'i', 'iv', 'iv', 'VI', 'VI', 'V', 'V']
    total = bars_for(76, 300)
    s.bars = total
    watch = [(5, 0.5), (8, 0.5), (7, 0.5), (5, 0.5), (6, 1), (5, 1), (4, 0.5), (3, 0.5), (2, 0.5), (3, 0.5), ('#7', 2), (0, 2)]
    lament = [(1, 2), (2, 1), (3, 1), (4, 3), (3, 1), (2, 2), ('#7', 2), (1, 4), (5, 2), (6, 1), (5, 1), (4, 2), (3, 2), (2, 4), (1, 4)]
    sections = [('watch', 16), ('harmonica', 16), ('stare', 16), ('draw', 16), ('fanfare', 16)]
    sections.append(('dust', total - sum(x[1] for x in sections)))
    bar = 0
    for name, length in sections:
        for b, sym in each_bar(prog, bar, length):
            s.drums(b, {'tick': 'x...x...x...x...'}, vel=0.35)
            if name != 'watch':
                for k in range(8):
                    n = s.chord_notes(sym, 55, None, 3)[k % 3]
                    s.add('pluck', b, k * 0.5, 0.45, n, 0.4, body='guitar', brightness=0.6)
                s.add('upright', b, 0, 4, s.bass_note(sym, 1) + 12, 0.6)
            if name in ('stare', 'draw', 'fanfare'):
                s.add('strings', b, 0, 4, s.bass_note(sym, 2) + 12, 0.35, attack=1.0)
            if name in ('draw', 'fanfare'):
                s.drums(b, {'snare': 'o-o-o-o-o-o-o-o-', 'kick': 'x.......x.......'}, vel=0.55)
                for nn in s.chord_notes(sym, 60, None, 3):
                    s.add('choir', b, 0, 4, nn, 0.35, vowel='a')
            if name == 'fanfare' and b % 4 == 0:
                s.add('bell', b, 0, 4, s.bass_note(sym, 3), 0.5)
        if name == 'watch':
            for k in range(0, length, 2):
                s.melody('celesta', bar + k, watch, octave=5, vel=0.5)
        if name == 'harmonica':
            s.melody('harmonica', bar, lament, octave=4, vel=0.6)
        if name == 'stare':
            s.melody('celesta', bar, watch * 4, octave=5, vel=0.4)
            s.melody('harmonica', bar + 8, lament[:8], octave=4, vel=0.5)
        if name == 'fanfare':
            for k in (0, 8):
                s.melody('brass', bar + k, lament[:9], octave=4, vel=0.75)
            s.add('crash', bar, 0, 1, None, 0.6)
        if name == 'dust':
            s.melody('celesta', bar, watch, octave=5, vel=0.4)
        bar += length
    return s


def tumbleweed_shuffle():
    s = Song('Tumbleweed Shuffle', bpm=168, key='E', mode='minor', beats_per_bar=4, master_lufs=-15.5, bus_fx={
        'pluck': {'reverb': 0.25, 'bright': 2}, 'harmonica': {'reverb': 0.35}, 'upright': {'reverb': 0.08},
        'drums': {'reverb': 0.15}, 'whistle': {'reverb': 0.45}, 'brass': {'reverb': 0.35},
        '_reverb': {'seconds': 2.6}})
    prog = ['i', 'i', 'iv', 'i', 'VII', 'VII', 'V', 'V']
    total = bars_for(168, 300)
    s.bars = total
    tune = [(1, 1), (3, 1), (5, 1), (6, 1), (5, 2), (3, 2), (4, 1), (5, 1), (4, 1), (2, 1), (1, 4),
            (8, 1), (7, 1), (5, 1), (6, 1), (5, 2), (4, 2), (3, 1), (2, 1), (3, 1), ('#7', 1), (1, 4)]
    sections = [('trot', 16), ('tune', 32), ('banjo', 32), ('tune2', 32), ('whistle', 32), ('ride', 32)]
    sections.append(('fade', total - sum(x[1] for x in sections)))
    bar = 0
    for name, length in sections:
        for b, sym in each_bar(prog, bar, length):
            bassline(s, 'upright', b, sym, 'half', octave=1, vel=0.7)
            s.drums(b, {'snare': '..o...o...o...o.', 'castanet': 'x..x..x.x..x..x.', 'kick': 'x.......x.......'}, vel=0.55)
            strum(s, 'pluck', b, 1, sym, 57, 0.35, body='banjo', brightness=0.9, dur=0.4)
            strum(s, 'pluck', b, 3, sym, 57, 0.35, body='banjo', brightness=0.9, dur=0.4)
            if name == 'banjo':
                arp(s, 'pluck', b, sym, [0, 2, 1, 3, 0, 2, 1, 3], step=0.5, center=66, vel=0.45, body='banjo', brightness=1.0)
        if name in ('tune', 'tune2'):
            for k in range(0, length, 8):
                s.melody('harmonica', bar + k, tune, octave=4, vel=0.6)
        if name == 'whistle':
            for k in range(0, length, 8):
                s.melody('whistle', bar + k, tune, octave=5, vel=0.55, glide=True)
        if name == 'ride':
            for k in range(0, length, 8):
                s.melody('brass', bar + k, tune, octave=4, vel=0.55, voices=2)
        bar += length
    return s


def peace_hotel_foxtrot():
    s = Song('Peace Hotel Foxtrot', bpm=132, key='F', mode='major', swing=0.18, lofi=True, master_lufs=-16, bus_fx={
        'clarinet': {'reverb': 0.3}, 'piano': {'reverb': 0.2}, 'upright': {'reverb': 0.08}, 'drums': {'reverb': 0.15},
        'brass': {'reverb': 0.3}, 'vibes': {'reverb': 0.35}, '_reverb': {'seconds': 1.8, 'predelay': 0.015}})
    A = ['Imaj7', 'vi7', 'ii7', 'V7', 'Imaj7', 'vi7', 'ii7', 'V7']
    B = ['III7', 'III7', 'VI7', 'VI7', 'II7', 'II7', 'V7', 'V7']
    total = bars_for(132, 300)
    s.bars = total
    head = [(5, 1), (6, 0.5), (5, 0.5), (3, 1), (2, 1), (1, 2), (6, 1), (5, 1), (3, 0.5), (5, 0.5), (6, 1), (8, 1), (6, 1), (5, 4),
            (3, 1), (5, 1), (6, 1), (8, 1), (9, 2), (8, 1), (6, 1), (5, 1), (3, 1), (2, 1), (3, 1), (1, 4)]
    bridge = [(7, 2), ('#5', 1), (7, 1), (6, 4), (6, 2), ('#4', 1), (6, 1), (5, 4), (5, 2), (3, 1), (5, 1), (4, 2), (2, 2), (5, 4), (0, 4)]
    form = [('A', A), ('A', A), ('B', B), ('A', A)]
    bar = 0
    chorus_n = 0
    while bar < total - 4:
        for part, prog in form:
            if bar >= total - 4:
                break
            for b, sym in each_bar(prog, bar, 8):
                bassline(s, 'upright', b, sym, 'walk', octave=1, vel=0.75)
                for k in (0, 2):
                    s.add('piano', b, k, 0.4, s.bass_note(sym, 2), 0.45)
                for k in (1, 3):
                    for nn in s.chord_notes(sym, 62, None, 4):
                        s.add('piano', b, k, 0.35, nn, 0.35)
                s.drums(b, {'brush': 'x...x...x...x...', 'rim': '....x.......x...', 'hat': '..o...o...o...o.'}, vel=0.6)
            lead = 'clarinet' if chorus_n % 3 != 1 else 'vibes'
            if part == 'A':
                s.melody(lead, bar, head[:14] if (bar // 8) % 2 == 0 else head[14:], octave=4 if lead == 'clarinet' else 5, vel=0.6)
            else:
                s.melody('brass' if chorus_n % 2 else lead, bar, bridge, octave=4, vel=0.55, voices=2) if chorus_n % 2 else \
                    s.melody(lead, bar, bridge, octave=4 if lead == 'clarinet' else 5, vel=0.55)
            bar += 8
        chorus_n += 1
    s.bars = bar
    return s


def neon_nanjing_road():
    s = Song('Neon Over Nanjing Road', bpm=100, key='D', mode='minor', lofi=True, master_lufs=-16, bus_fx={
        'vibes': {'reverb': 0.4}, 'pulse_lead': {'reverb': 0.35, 'delay': 0.75, 'delay_mix': 0.2},
        'pluck': {'reverb': 0.3}, 'strings': {'reverb': 0.45, 'chorus': 0.3}, 'upright': {'reverb': 0.08},
        'drums': {'reverb': 0.2}, 'clarinet': {'reverb': 0.35}, '_reverb': {'seconds': 2.4}})
    prog = ['i7', 'iv7', 'VIImaj7', 'IIImaj7', 'VImaj7', 'iim7b5', 'V7', 'i7']
    total = bars_for(100, 300)
    s.bars = total
    pent = [(1, 1), (4, 1), (5, 2), (7, 1), (5, 1), (4, 2), (5, 1), (7, 1), (8, 1), (7, 1), (5, 4),
            (4, 1), (5, 1), (7, 2), (5, 1), (4, 1), (2, 2), (1, 1), (2, 1), (4, 1), (2, 1), (1, 4)]
    sections = [('lamp', 8), ('pent', 16), ('vibes', 16), ('strings', 16), ('pent2', 16), ('clar', 16)]
    sections.append(('rain', total - sum(x[1] for x in sections)))
    bar = 0
    for name, length in sections:
        for b, sym in each_bar(prog, bar, length):
            s.add('upright', b, 0, 1.5, s.bass_note(sym, 1) + 12, 0.7)
            s.add('upright', b, 1.5, 0.5, s.bass_note(sym, 1, fifth=True) + 12, 0.55)
            s.add('upright', b, 2, 2, s.bass_note(sym, 1) + 12, 0.6)
            s.drums(b, {'castanet': 'x..x..x...x.x...', 'shaker': 'xoxoxoxoxoxoxoxo', 'kick': 'x.....x...x.....'}, vel=0.5)
            for k in (0, 1.5, 3):
                strum(s, 'pluck', b, k, sym, 58, 0.3, body='guitar', brightness=0.5, dur=0.6, spread=0.015)
            if name in ('strings', 'pent2', 'clar', 'rain'):
                for nn in s.chord_notes(sym, 66, None, 3):
                    s.add('strings', b, 0, 4, nn, 0.28, attack=0.8)
        if name in ('pent', 'pent2'):
            s.melody('pulse_lead', bar, pent * 2, octave=5, vel=0.55, glide=True, mode='minor', cutoff=2500)
        if name == 'vibes':
            s.melody('vibes', bar, pent * 2, octave=5, vel=0.6)
        if name == 'clar':
            s.melody('clarinet', bar, pent * 2, octave=4, vel=0.55)
        if name == 'lamp':
            for k in range(0, 8, 2):
                s.add('vibes', bar + k, 0, 4, s.deg(5, 5), 0.4)
        bar += length
    return s


def midnight_ante():
    s = Song('Midnight Ante', bpm=68, key='Bb', mode='major', swing=0.2, lofi=True, master_lufs=-17, bus_fx={
        'rhodes': {'reverb': 0.35, 'chorus': 0.25}, 'upright': {'reverb': 0.1}, 'drums': {'reverb': 0.2},
        'clarinet': {'reverb': 0.4}, 'whistle': {'reverb': 0.45}, 'vibes': {'reverb': 0.4},
        '_reverb': {'seconds': 2.8}, '_reverb_gain': 0.7})
    prog = ['Imaj7', 'vi7', 'ii9', 'V7', 'iii7', 'VI7', 'ii9', 'V7', 'IVmaj7', 'iv6', 'iii7', 'VI7', 'ii9', 'V7', 'Imaj7', 'Imaj7']
    total = bars_for(68, 300)
    s.bars = total
    tune = [(3, 1.5), (2, 0.5), (1, 1), (6, 1), (5, 3), (0, 1), (4, 1.5), (3, 0.5), (2, 1), (7, 1), (6, 3), (0, 1),
            (5, 1), (6, 0.5), (5, 0.5), (3, 1), (2, 1), (4, 2), (3, 1), (2, 1), (1, 4), (0, 4)]
    bar = 0
    turn = 0
    while bar < total - 2:
        for b, sym in each_bar(prog, bar, 16):
            if b >= total:
                break
            bassline(s, 'upright', b, sym, 'walk', octave=1, vel=0.65)
            for k in (0.0, 1.5, 2.5):
                for nn in s.chord_notes(sym, 62, None, 4):
                    s.add('rhodes', b, k, 0.9 if k == 0 else 0.5, nn, 0.38)
            s.drums(b, {'brush': 'x.x.x.x.x.x.x.x.', 'rim': '....o.......o...'}, vel=0.45)
        lead = ['clarinet', 'vibes', 'whistle'][turn % 3]
        s.melody(lead, bar, tune * 2, octave=4 if lead == 'clarinet' else 5, vel=0.5, glide=(lead == 'whistle'))
        bar += 16
        turn += 1
    s.bars = min(bar, total)
    return s


def leap_of_faith():
    s = Song('Leap of Faith', bpm=100, key='F', mode='minor', master_lufs=-14.5, bus_fx={
        'supersaw': {'reverb': 0.3, 'duck': 0.35, 'width': 0.4}, 'pulse_lead': {'reverb': 0.3, 'delay': 0.75, 'delay_mix': 0.25},
        'synth_bass': {'reverb': 0.02, 'duck': 0.5}, 'pad': {'reverb': 0.45, 'duck': 0.4}, 'drums': {'reverb': 0.12, 'comp': -12},
        'glass': {'reverb': 0.4}, 'fx': {'reverb': 0.3}, '_reverb': {'seconds': 2.6}})
    prog = ['i', 'VI', 'III', 'VII']
    total = bars_for(100, 300)
    s.bars = total
    hook = [(5, 1), (5, 0.5), (4, 0.5), (3, 1), (4, 1), (5, 1.5), (8, 0.5), (7, 2), (6, 1), (5, 1), (4, 1), (3, 1), (2, 2), (1, 2)]
    sections = [('rooftop', 8), ('drive', 16), ('hook', 16), ('drop', 16), ('fall', 8), ('hook2', 16), ('drop2', 24)]
    sections.append(('land', total - sum(x[1] for x in sections)))
    bar = 0
    prev = None
    for name, length in sections:
        for b, sym in each_bar(prog, bar, length):
            prev = pad(s, 'pad', b, sym, 4, 60, 4, 0.45, prev, attack=0.6, cutoff=1800 if name in ('rooftop', 'fall', 'land') else 3200)
            if name not in ('rooftop', 'fall', 'land'):
                bassline(s, 'synth_bass', b, sym, 'eighths', octave=1, vel=0.75)
                s.drums(b, {'kick': 'x...x...x...x...', 'snare': '....X.......X...', 'hat': '..x...x...x...x.'}, vel=0.85)
                arp(s, 'pulse_lead', b, sym, [0, 1, 2, 3, 2, 1, 2, 3, 0, 1, 2, 3, 2, 1, 3, 2], step=0.25, center=72, vel=0.3, cutoff=4500)
            if name in ('drop', 'drop2'):
                for nn in s.chord_notes(sym, 64, None, 4):
                    s.add('supersaw', b, 0, 3.5, nn, 0.5)
                s.drums(b, {'clap': '....x.......x...', 'ohat': '..x...x...x...x.'}, vel=0.7)
            if name == 'rooftop':
                arp(s, 'glass', b, sym, [0, 2, 1, 3, 0, 2, 1, 3], step=0.5, center=72, vel=0.4)
        if name in ('hook', 'hook2', 'drop', 'drop2'):
            for k in range(0, length, 4):
                s.melody('pulse_lead', bar + k, hook, octave=5, vel=0.6, glide=True, cutoff=5000)
        if name in ('hook', 'hook2', 'fall'):
            s.add('riser', bar + length - 2, 0, 8, 60, 0.55, bus='fx')
        if name in ('drop', 'drop2'):
            s.add('impact', bar, 0, 1, None, 0.7, bus='fx')
        bar += length
    return s


def hexagon_tunnel():
    s = Song('Hexagon Tunnel', bpm=172, key='G', mode='minor', master_lufs=-14, bus_fx={
        'reese': {'reverb': 0.02, 'duck': 0.5}, 'pad': {'reverb': 0.5, 'duck': 0.3}, 'drums': {'reverb': 0.08, 'comp': -11},
        'supersaw': {'reverb': 0.35, 'duck': 0.3}, 'glass': {'reverb': 0.45, 'delay': 0.75, 'delay_mix': 0.25},
        'fx': {'reverb': 0.3}, 'pulse_lead': {'reverb': 0.3, 'delay': 0.75, 'delay_mix': 0.2}, '_reverb': {'seconds': 3.0}})
    prog = ['i', 'i', 'VI', 'VII']
    total = bars_for(172, 300)
    s.bars = total
    stab = [(5, 0.75), (5, 0.75), (4, 0.5), (3, 1), (2, 1), (1, 0.75), (7, 0.75), (1, 2.5), (0, 3.5)]
    sections = [('portal', 16), ('break', 32), ('drop', 32), ('void', 16), ('drop2', 48)]
    sections.append(('exit', total - sum(x[1] for x in sections)))
    bar = 0
    amen = {'kick': 'x.........x.....', 'snare': '....x..o.o..x...', 'hat': 'x.xxx.xxx.xxx.xx'}
    for name, length in sections:
        for b, sym in each_bar(prog, bar, length):
            for nn in s.chord_notes(sym, 62, None, 3):
                s.add('pad', b, 0, 4, nn, 0.4, attack=0.8)
            if name in ('break', 'drop', 'drop2'):
                s.drums(b, amen, vel=0.85)
                if name != 'break':
                    bassline(s, 'reese', b, sym, 'dnb', octave=1, vel=0.8)
            if name in ('portal', 'void', 'exit'):
                arp(s, 'glass', b, sym, [0, 1, 2, 3, 2, 1, 2, 3], step=0.5, center=74, vel=0.35)
        if name in ('drop', 'drop2'):
            for k in range(0, length, 4):
                s.melody('supersaw', bar + k, stab, octave=5, vel=0.55)
            s.add('impact', bar, 0, 1, None, 0.8, bus='fx')
        if name in ('break', 'void'):
            s.add('riser', bar + length - 4, 0, 16, 60, 0.6, bus='fx')
            for k in range(0, length, 8):
                s.melody('pulse_lead', bar + k, stab, octave=5, vel=0.45, glide=True)
        bar += length
    return s


def spider_lines():
    s = Song('Spider Lines', bpm=112, key='E', mode='dorian', master_lufs=-14.5, bus_fx={
        'synth_bass': {'reverb': 0.03, 'drive': 1.3}, 'pluck': {'reverb': 0.2, 'bright': 3}, 'brass': {'reverb': 0.25},
        'drums': {'reverb': 0.1, 'comp': -12}, 'choir': {'reverb': 0.4}, 'pulse_lead': {'reverb': 0.3, 'delay': 0.75, 'delay_mix': 0.2},
        'fx': {'reverb': 0.3}, '_reverb': {'seconds': 2.2}})
    prog = ['i7', 'i7', 'IV7', 'IV7', 'i7', 'i7', 'VIImaj7', 'IV7']
    total = bars_for(112, 300)
    s.bars = total
    riff = [(1, 0.5), (0, 0.25), (1, 0.25), (3, 0.5), (4, 0.5), (5, 0.5), (0, 0.5), (7, 0.5), (8, 0.5)]
    hits = [(5, 0.5), (0, 1), (5, 0.25), (6, 0.75), (0, 1.5)]
    sections = [('intro', 8), ('groove', 24), ('hits', 16), ('groove2', 24), ('bridge', 16), ('finale', 32)]
    sections.append(('out', total - sum(x[1] for x in sections)))
    bar = 0
    for name, length in sections:
        for b, sym in each_bar(prog, bar, length):
            if name != 'intro':
                s.drums(b, {'kick': 'x..x..x...x..x..', 'clap': '....x.......x...', 'hat': 'xxxxxxxxxxxxxxxx', 'ohat': '......x.......x.'}, vel=0.8)
            bass_root = s.bass_note(sym, 1)
            for k, (d, dur) in enumerate([(0, 0.5), (12, 0.25), (0, 0.25), (10, 0.5), (0, 0.5), (7, 0.5), (12, 0.5), (0, 0.5)]):
                s.add('synth_bass', b, k * 0.5, dur, bass_root + d, 0.7, cutoff=700, reso_env=3500)
            for k in (0.5, 1.5, 2.5, 3.5):
                strum(s, 'pluck', b, k, sym, 64, 0.3, body='banjo', brightness=1.0, dur=0.2, spread=0.008)
            if name in ('bridge',):
                for nn in s.chord_notes(sym, 60, None, 3):
                    s.add('choir', b, 0, 4, nn, 0.3, vowel='u')
        if name in ('groove', 'groove2', 'finale'):
            for k in range(0, length, 2):
                s.melody('pulse_lead', bar + k, riff, octave=5, vel=0.5, cutoff=4000)
        if name in ('hits', 'finale'):
            for k in range(0, length, 2):
                s.melody('brass', bar + k, hits, octave=4, vel=0.75, voices=3, growl=0.3)
        if name == 'bridge':
            s.add('riser', bar + length - 4, 0, 16, 60, 0.55, bus='fx')
        bar += length
    return s


STATIONS = [
    ('event-horizon', 'Event Horizon', '电影感极简：管风琴、钟表滴答、弦乐顿弓与谢泼德音调', [docking_protocol, fission_clock, tesseract_lullaby]),
    ('new-world-overdrive', 'New World Overdrive', '德沃夏克《自新大陆》重编：玻璃、钢铁与工业打击乐', [largo_glass_steel, allegro_machine, coming_home_again]),
    ('high-noon-chain', 'High Noon Chain', '意式西部：颤音吉他、口哨、安达卢西亚终止式', [last_card_in_town, duel_at_discard, tumbleweed_shuffle]),
    ('bund-after-dark', 'Bund After Dark', '1930 年代上海爵士：单簧管、行进贝斯、刷鼓与唱片底噪', [peace_hotel_foxtrot, neon_nanjing_road, midnight_ante]),
    ('neon-multiverse', 'Neon Multiverse', '现代电子：合成器浪潮、鼓打贝斯、电子放克', [leap_of_faith, hexagon_tunnel, spider_lines]),
]
