from __future__ import annotations

from pathlib import Path

import numpy as np
import soundfile as sf

from song import INSTRUMENTS, Song
from stations import bars_for, pad
from synth import RNG, SR, adsr, formant, hp, lp, mtof, ns, pan, saturate, saw, square, sweep_lp

SAMPLES = Path(__file__).parent / 'samples' / 'ref'
_LOOPS: dict[str, np.ndarray] = {}


def _loop(name):
    if name not in _LOOPS:
        x, sr = sf.read(SAMPLES / f'{name}.flac', always_2d=True)
        assert sr == SR, sr
        _LOOPS[name] = x.T.astype(np.float64)
    return _LOOPS[name]


def _sample(m, dur, vel=0.8, name='s51-1', start=0.0, src_bpm=126.0, cut0=18000.0, cut1=18000.0, hpf=0.0, **k):
    x = _loop(name)
    n = ns(dur)
    s0 = int(round(start * 60.0 / src_bpm * SR)) % x.shape[1]
    y = x[:, (s0 + np.arange(n)) % x.shape[1]].copy()
    if hpf:
        y = hp(y, hpf, order=2)
    if min(cut0, cut1) < 17000:
        y = sweep_lp(y, cut0, cut1, steps=24) if abs(cut0 - cut1) > 1 else lp(y, cut0)
    f = min(ns(0.004), n // 4)
    y[:, :f] *= np.linspace(0, 1, f)
    y[:, -f:] *= np.linspace(1, 0, f)
    return y * vel


def _talkbox(m, dur, vel=0.6, vowel='a', vowel2='', glide_from=None, **k):
    n = ns(dur + 0.12)
    f = np.full(n, float(mtof(m)))
    if glide_from is not None:
        g = min(n, ns(0.07))
        f[:g] = np.geomspace(float(mtof(glide_from)), float(mtof(m)), g)
    f *= 1 + 0.004 * np.sin(2 * np.pi * 5.5 * np.arange(n) / SR) * np.clip(np.arange(n) / ns(0.25), 0, 1)
    car = saw(f, n) + 0.45 * square(f * 1.002, n, pw=0.3)
    a = formant(car, vowel)
    if vowel2:
        b = formant(car, vowel2)
        w = np.clip(np.arange(n) / max(1, ns(dur)), 0, 1)
        a = a * (1 - w) + b * w
    y = saturate(a * 2.2, 1.6) * adsr(n, 0.008, 0.08, 0.85, 0.1, hold=dur)
    return pan(y * 0.22 * vel, RNG.uniform(-0.15, 0.15))


INSTRUMENTS.update({'sample': _sample, 'talkbox': _talkbox})

SW16 = (0.0, 1 / 3, 0.5, 5 / 6)


def loop_bar(s, bar, name, bpm, beats=4, start=None, vel=0.8, cut0=18000.0, cut1=18000.0, hpf=0.0, bus='loop'):
    st = (bar % 2) * 4 if start is None else start
    s.add('sample', bar, 0, beats, 60, vel, bus=bus, name=name, start=float(st), src_bpm=bpm,
          cut0=float(cut0), cut1=float(cut1), hpf=float(hpf))


def four_floor(s, bar, clap=True, ohat=True, hat16=False, vel=1.0):
    pat = {'kick': 'x...x...x...x...'}
    if clap:
        pat['clap'] = '....x.......x...'
    if ohat:
        pat['ohat'] = '..x...x...x...x.'
    if hat16:
        pat['hat'] = 'o-o-o-o-o-o-o-o-'
    s.drums(bar, pat, vel=vel)


def house_bass(s, bar, root, vel=0.8, style='off'):
    if style == 'off':
        for b in range(4):
            s.add('synth_bass', bar, b + 0.5, 0.42, root + (12 if b == 3 else 0), vel, bus='bass', cutoff=700, reso_env=1800)
    else:
        for k in range(8):
            s.add('synth_bass', bar, k * 0.5, 0.4, root + (12 if k % 2 else 0), vel * (1 if k % 2 == 0 else 0.85),
                  bus='bass', cutoff=900, reso_env=2200)


def tb_phrase(s, bar, notes, vowels='aoeu', vel=0.65, bus='lead'):
    beat, i = 0.0, 0
    prev = None
    for m, b in notes:
        if m is not None:
            bb, bt = divmod(beat, 4)
            v1 = vowels[i % len(vowels)]
            v2 = vowels[(i + 1) % len(vowels)] if b >= 1.5 else ''
            s.add('talkbox', bar + int(bb), bt, b * 0.92, m, vel, bus=bus, vowel=v1, vowel2=v2,
                  **({'glide_from': prev} if prev is not None and abs(prev - m) <= 5 else {}))
            prev, i = m, i + 1
        beat += b


def velvet_sidechain():
    bpm = 126.0
    s = Song('Velvet Sidechain', bpm=bpm, key='F', mode='major', master_lufs=-15, bus_fx={
        'loop': {'duck': 0.55, 'reverb': 0.06, 'gain': 0.95}, 'bass': {'duck': 0.45, 'gain': 1.0},
        'keys': {'duck': 0.4, 'reverb': 0.3, 'chorus': 0.25}, 'lead': {'delay': 0.75, 'delay_mix': 0.18, 'reverb': 0.25},
        'pad': {'reverb': 0.5, 'duck': 0.3, 'gain': 0.7}, 'drums': {'comp': -14, 'reverb': 0.05}})
    s.bars = bars_for(bpm, 300)
    roots = [34, 34, 31, 31, 38, 38, 36, 36]
    chords = ['IVmaj7', 'IVmaj7', 'ii7', 'ii7', 'vi7', 'vi7', 'V7sus4', 'V7sus4']
    lead_a = [(65, 1), (67, 0.5), (69, 1.5), (72, 1), (69, 1), (67, 1), (65, 2), (None, 1), (62, 0.5), (65, 0.5), (67, 1), (69, 3), (None, 2)]
    lead_b = [(72, 1.5), (74, 0.5), (72, 1), (69, 1), (67, 1.5), (65, 0.5), (67, 2), (None, 0.5), (69, 0.5), (72, 1), (77, 2), (76, 1), (74, 1), (72, 2)]
    loopname = lambda b: 's51-3' if (b // 8) % 2 == 0 else 's51-1'   # noqa: E731
    total = s.bars
    for bar in range(total):
        sec = ('intro' if bar < 16 else 'a' if bar < 48 else 'brk' if bar < 64 else 'build' if bar < 72 else
               'drop' if bar < 104 else 'chop' if bar < 120 else 'a2' if bar < total - 8 else 'outro')
        r = roots[(bar // 2) % 4 * 2] if sec != 'brk' else roots[(bar // 4) % 4 * 2]
        ch = chords[(bar // 2) % 4 * 2]
        if sec == 'intro':
            loop_bar(s, bar, 's51-3', bpm, cut0=250 + 140 * bar, cut1=250 + 140 * (bar + 1))
            if bar >= 8:
                s.drums(bar, {'hat': 'o-o-o-o-o-o-o-o-'}, vel=0.6)
            if bar >= 12:
                s.drums(bar, {'kick': 'x...x...x...x...'}, vel=0.8)
        elif sec in ('a', 'a2', 'drop'):
            loop_bar(s, bar, loopname(bar), bpm)
            four_floor(s, bar, hat16=sec != 'a')
            house_bass(s, bar, r, style='off' if sec == 'a' else 'disco')
            for b in (0.5, 1.75, 2.5, 3.75):
                for n in s.chord_notes(ch, 64, None, 4):
                    s.add('rhodes', bar, b, 0.3, n, 0.45, bus='keys')
            if sec in ('drop', 'a2'):
                tb_phrase(s, bar, (lead_a if (bar // 4) % 2 == 0 else lead_b)[:] if bar % 4 == 0 else [], vel=0.7)
            if bar % 8 == 0:
                s.drums(bar, {'crash': 'x' + '.' * 15}, vel=0.7)
        elif sec == 'brk':
            loop_bar(s, bar, 's51-3', bpm, cut0=500 + 90 * (bar - 48), cut1=500 + 90 * (bar - 47), vel=0.7)
            pad(s, 'strings', bar, ch, 4, 60, 4, 0.4, bus='pad')
            s.add('sub', bar, 0, 4, r + 12, 0.55, bus='bass')
            if bar % 4 == 0:
                tb_phrase(s, bar, lead_a, vowels='ouae', vel=0.6)
        elif sec == 'build':
            k = bar - 64
            loop_bar(s, bar, 's51-1', bpm, cut0=1200 * 1.6 ** k, cut1=1200 * 1.6 ** (k + 1))
            s.drums(bar, {'snare': ('o.o.o.o.o.o.o.o.' if k < 4 else 'oooooooooooooooo') if k < 7 else 'xxxxxxxxXXXXXXXX',
                          'kick': 'x...x...x...x...' if k < 6 else 'x.x.x.x.x.x.x.x.'}, vel=0.6 + 0.05 * k)
            if k == 4:
                s.add('riser', bar, 0, 16, 60, 0.6, bus='pad')
        elif sec == 'chop':
            order = (0, 1, 0, 3, 2, 1, 0, 3) if bar % 2 == 0 else (4, 5, 4, 7, 6, 6, 7, 7)
            for i, beat_src in enumerate(order[:4] if bar % 4 < 2 else order[4:]):
                s.add('sample', bar, i, 1, 60, 0.8, bus='loop', name='s51-1', start=float(beat_src), src_bpm=bpm,
                      cut0=18000.0, cut1=18000.0, hpf=0.0)
            four_floor(s, bar, hat16=True)
            house_bass(s, bar, r, style='off')
        else:
            k = bar - (total - 8)
            loop_bar(s, bar, 's51-3', bpm, cut0=9000 / 1.6 ** k, cut1=9000 / 1.6 ** (k + 1))
            if k < 6:
                s.drums(bar, {'kick': 'x...x...x...x...', 'hat': 'o-o-o-o-o-o-o-o-'}, vel=0.8 - 0.1 * k)
    return s


def third_floor_shuffle():
    bpm = 135.1
    s = Song('Third-Floor Shuffle', bpm=bpm, key='F', mode='major', master_lufs=-15, bus_fx={
        'loop': {'duck': 0.35, 'gain': 0.9}, 'bass': {'duck': 0.35, 'gain': 1.0}, 'keys': {'reverb': 0.25, 'duck': 0.3},
        'lead': {'delay': 0.5, 'delay_mix': 0.2, 'reverb': 0.3}, 'pad': {'reverb': 0.5, 'gain': 0.6}, 'drums': {'comp': -14}})
    s.bars = bars_for(bpm, 300)
    prog = ['vi7', 'ii7', 'V7', 'Imaj7']
    total = s.bars
    tops = ('s118-0', 's118-1', 's118-2', 's118-3')
    hook = [(62, 0.5), (None, 0.25), (65, 0.25), (69, 0.5), (67, 1.0), (None, 0.5), (65, 0.5), (62, 0.5), (60, 1), (None, 3)]
    for bar in range(total):
        ch = prog[(bar // 2) % 4]
        r = s.bass_note(ch, 2)
        body = 16 <= bar < total - 8
        brk = 80 <= bar < 96
        loop_bar(s, bar, tops[(bar // 16) % 4], bpm, hpf=3500, vel=0.95 if body else 0.6)
        if body and not brk:
            for b in range(4):
                s.add('kick', bar, b + SW16[0], 0.1, None, 1.0 if b in (0, 2) else 0.75)
                if b in (1, 3):
                    s.add('kick', bar, b + SW16[3], 0.1, None, 0.45)
            s.drums(bar, {'clap': '....x.......x...'}, vel=0.85)
            for b in range(4):
                for st in ((1,) if b % 2 == 0 else (1, 3)):
                    for n in s.chord_notes(ch, 62, None, 4):
                        s.add('organ', bar, b + SW16[st], 0.22, n, 0.35, bus='keys', attack=0.005, release=0.08)
            for b, st in ((0, 0), (0, 3), (1, 2), (2, 1), (3, 2), (3, 3)):
                s.add('synth_bass', bar, b + SW16[st], 0.35, r, 0.8, bus='bass', cutoff=500, reso_env=900)
        else:
            pad(s, 'pad', bar, ch, 4, 60, 4, 0.45, bus='pad')
            if bar >= 8 or brk:
                s.add('sub', bar, 0, 4, r, 0.5, bus='bass')
        if (body and bar % 4 == 0 and bar >= 32) or (brk and bar % 4 == 0):
            notes = [(m + (5 if (bar // 8) % 2 else 0) if m else None, d) for m, d in hook]
            tb_phrase(s, bar, notes, vowels='oeau', vel=0.6)
        if body and bar % 16 == 0:
            s.drums(bar, {'crash': 'x' + '.' * 15}, vel=0.6)
    return s


def vocoder_boulevard():
    bpm = 134.9
    s = Song('Vocoder Boulevard', bpm=bpm, key='F', mode='major', master_lufs=-14.5, bus_fx={
        'loop': {'duck': 0.5, 'gain': 0.95}, 'bass': {'duck': 0.45}, 'lead': {'delay': 0.75, 'delay_mix': 0.2, 'reverb': 0.2},
        'saw': {'duck': 0.5, 'reverb': 0.35, 'gain': 0.55}, 'drums': {'comp': -13}})
    s.bars = bars_for(bpm, 300)
    total = s.bars
    loops = ('s04-0', 's04-1', 's04-2', 's04-3')
    lead_f = [(77, 0.5), (76, 0.5), (74, 1), (72, 0.5), (69, 1.5)]
    lead_a = [(73, 0.5), (76, 0.5), (79, 1), (76, 0.5), (73, 1.5)]
    for bar in range(total):
        odd = bar % 2 == 1
        root = 33 if odd else 29
        phase = bar % 32
        cut = 18000.0
        if bar < 16:
            cut = 300 * 1.25 ** bar
        elif phase >= 24:
            k = phase - 24
            cut = 6000 / 1.5 ** min(k, 4) if k < 5 else 1200 * 2.2 ** (k - 4)
        loop_bar(s, bar, loops[(bar // 8) % 4], bpm, cut0=min(cut, 18000.0), cut1=min(cut * 1.1, 18000.0))
        if 8 <= bar < total - 4:
            four_floor(s, bar, clap=bar >= 16, ohat=bar >= 16, hat16=phase < 24 and bar >= 32)
            if phase >= 28 and bar >= 32:
                s.drums(bar, {'snare': 'o.o.o.o.oooooooo' if phase < 31 else 'xxxxxxxxXXXXXXXX'}, vel=0.7)
        if bar >= 16:
            house_bass(s, bar, root, style='disco' if phase < 24 else 'off', vel=0.75)
        if bar >= 32 and phase < 24:
            if bar % 2 == 0:
                tb_phrase(s, bar, lead_f + [(None, 0)], vowels='aeoa', vel=0.68)
            else:
                tb_phrase(s, bar, lead_a, vowels='oaeu', vel=0.68)
        if bar >= 48 and phase < 16:
            for n in ([65, 69, 72, 76] if not odd else [64, 67, 69, 73]):
                s.add('supersaw', bar, 0, 3.5, n, 0.35, bus='saw')
        if phase == 0 and bar >= 16:
            s.drums(bar, {'crash': 'x' + '.' * 15}, vel=0.75)
    return s


STATIONS = [
    ('filter-disco', 'Filter Disco',
     '法式滤波 house：从你提供的参考音乐切片采样，滤波扫频、侧链泵感、机器人声合成器（126 / 135 BPM，F 大调）',
     [velvet_sidechain, third_floor_shuffle, vocoder_boulevard]),
]
