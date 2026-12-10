from __future__ import annotations

import re
from dataclasses import dataclass, field

import numpy as np

import instruments as I
from synth import (loudness_lufs, SR, Bus, chorus, compress, convolve, delay, fade, hp, lp, master, ns, pan, reverb_ir, saturate,
                   shelf, sidechain, widen)

SCALES = {
    'major': [0, 2, 4, 5, 7, 9, 11],
    'minor': [0, 2, 3, 5, 7, 8, 10],
    'harmonic': [0, 2, 3, 5, 7, 8, 11],
    'dorian': [0, 2, 3, 5, 7, 9, 10],
    'mixolydian': [0, 2, 4, 5, 7, 9, 10],
    'phrygian': [0, 1, 3, 5, 7, 8, 10],
    'pent_major': [0, 2, 4, 7, 9],
    'pent_minor': [0, 3, 5, 7, 10],
}
NOTE = {'C': 0, 'C#': 1, 'Db': 1, 'D': 2, 'D#': 3, 'Eb': 3, 'E': 4, 'F': 5, 'F#': 6, 'Gb': 6, 'G': 7,
        'G#': 8, 'Ab': 8, 'A': 9, 'A#': 10, 'Bb': 10, 'B': 11}
QUALITY = {
    '': [0, 4, 7], 'm': [0, 3, 7], 'dim': [0, 3, 6], 'aug': [0, 4, 8], 'sus2': [0, 2, 7], 'sus4': [0, 5, 7],
    '7': [0, 4, 7, 10], 'maj7': [0, 4, 7, 11], 'm7': [0, 3, 7, 10], 'm7b5': [0, 3, 6, 10], 'dim7': [0, 3, 6, 9],
    '6': [0, 4, 7, 9], 'm6': [0, 3, 7, 9], 'add9': [0, 4, 7, 14], 'madd9': [0, 3, 7, 14], '9': [0, 4, 7, 10, 14],
    'maj9': [0, 4, 7, 11, 14], 'm9': [0, 3, 7, 10, 14], '5': [0, 7], 'mmaj7': [0, 3, 7, 11], '7sus4': [0, 5, 7, 10],
}
ROMAN = {'I': 0, 'II': 1, 'III': 2, 'IV': 3, 'V': 4, 'VI': 5, 'VII': 6}


def parse_chord(sym: str, key_root: int, mode: str):
    sec = None
    if '/' in sym and not sym.endswith('/'):
        sym, sec = sym.split('/')
    m = re.match(r'^([b#]?)([ivIV]+)(.*)$', sym)
    if not m:
        raise ValueError(sym)
    acc, num, qual = m.groups()
    deg = ROMAN[num.upper()]
    scale = SCALES['major'] if mode in ('major', 'mixolydian', 'pent_major') else SCALES['minor']
    if mode == 'harmonic':
        scale = SCALES['harmonic']
    root = scale[deg] + (-1 if acc == 'b' else 1 if acc == '#' else 0)
    if not qual:
        qual = '' if num.isupper() else 'm'
    elif num.islower() and qual in ('7', '9', '6', 'add9'):
        qual = 'm' + qual
    if sec:
        sdeg = ROMAN[sec.upper()]
        root = (root + SCALES['major'][sdeg]) % 12
    return root % 12, QUALITY[qual]


def voicing(root_pc, ints, key_root, center=60, prev=None, size=4, spread=False):
    pcs = sorted({(key_root + root_pc + i) % 12 for i in ints})
    best, best_cost = None, 1e9
    lo = center - 10
    for start in range(lo, lo + 12):
        notes = []
        n = start
        while len(notes) < size:
            if n % 12 in pcs and (not notes or n > notes[-1]):
                notes.append(n)
            n += 1
        if spread:
            notes = [notes[0] - 12] + notes[1:]
        cost = abs(np.mean(notes) - center) * 0.5
        if prev:
            cost += sum(min(abs(a - b) for b in prev) for a in notes)
        if cost < best_cost:
            best, best_cost = notes, cost
    return best


DRUM_TRIM_DB = -6.0
DRUM_TARGET_DB = -8.5


@dataclass
class Song:
    title: str
    bpm: float
    key: str = 'C'
    mode: str = 'major'
    beats_per_bar: int = 4
    swing: float = 0.0
    bus_fx: dict = field(default_factory=dict)
    events: list = field(default_factory=list)
    bars: int = 0
    master_lufs: float = -16.0
    lofi: bool = False

    def __post_init__(self):
        self.root = NOTE[self.key]

    @property
    def beat_s(self):
        return 60.0 / self.bpm

    def t(self, bar, beat=0.0):
        b = beat
        frac = b % 1
        if self.swing and abs(frac - 0.5) < 1e-6:
            b += self.swing * 0.5
        return (bar * self.beats_per_bar + b) * self.beat_s

    def length_s(self):
        return self.bars * self.beats_per_bar * self.beat_s

    def deg(self, d, octave=4, mode=None):
        if d in (0, None):
            return None
        acc = 0
        if isinstance(d, str):
            acc = d.count('#') - d.count('b')
            d = int(d.strip('#b'))
        sc = SCALES[mode or self.mode]
        k = len(sc)
        idx = d - 1
        o, i = divmod(idx, k)
        return 12 * (octave + 1) + self.root + sc[i] + 12 * o + acc

    def chord(self, sym):
        return parse_chord(sym, self.root, self.mode)

    def chord_notes(self, sym, center=60, prev=None, size=4, spread=False):
        r, ints = self.chord(sym)
        return voicing(r, ints, self.root, center, prev, size, spread)

    def bass_note(self, sym, octave=2, fifth=False):
        r, ints = self.chord(sym)
        base = 12 * (octave + 1) + (self.root + r) % 12
        return base + (7 if fifth else 0)

    def add(self, inst, bar, beat, dur_beats, midi=None, vel=0.7, bus=None, **kw):
        if midi is None and inst not in DRUMS:
            return
        self.events.append((self.t(bar, beat), inst, dur_beats * self.beat_s, midi, vel, bus or inst, kw))

    def melody(self, inst, bar, seq, octave=4, vel=0.7, bus=None, legato=1.0, mode=None, **kw):
        beat = 0.0
        prev_midi = None
        for item in seq:
            d, b = item[0], item[1]
            v = item[2] if len(item) > 2 else vel
            midi = self.deg(d, octave, mode)
            if midi is not None:
                extra = dict(kw)
                if inst in ('whistle', 'pulse_lead') and prev_midi is not None and kw.get('glide'):
                    extra = {k: val for k, val in kw.items() if k != 'glide'}
                    extra['glide_from'] = prev_midi
                else:
                    extra.pop('glide', None)
                bb, bt = divmod(beat, self.beats_per_bar)
                self.add(inst, bar + int(bb), bt, b * legato, midi, v, bus, **extra)
                prev_midi = midi
            beat += b
        return beat

    def drums(self, bar, pattern: dict, steps=16, vel=1.0, bus='drums', humanize=0.006):
        rng = np.random.default_rng(bar * 7919)
        for inst, pat in pattern.items():
            st = len(pat)
            for i, ch in enumerate(pat):
                if ch in 'xXo-':
                    v = {'x': 1.0, 'X': 1.25, 'o': 0.55, '-': 0.3}[ch] * vel
                    beat = i * self.beats_per_bar / st
                    t = self.t(bar, beat) + rng.normal(0, humanize)
                    self.events.append((max(0, t), inst, 0.1, None, v * rng.uniform(0.92, 1.05), bus, {}))

    def render(self, tail=4.0, extra=None, raw=False, only=None):
        length = self.length_s() + tail
        by_bus: dict[str, list] = {}
        for ev in self.events:
            if only is None or only(ev[1], ev[5]):
                by_bus.setdefault(ev[5], []).append(ev)
        cache, cache_bytes = {}, 0
        from synth import pan as _pan

        def note(t, inst, dur, midi, vel, kw):
            nonlocal cache_bytes
            key = (inst, midi, round(vel, 2), round(dur, 2), tuple(sorted((k, v) for k, v in kw.items() if not isinstance(v, (list, np.ndarray)))))
            snd = cache.get(key)
            if snd is None:
                fn = INSTRUMENTS[inst]
                snd = fn(vel=vel, **kw) if inst in DRUMS else fn(midi, dur, vel, **kw)
                if snd.ndim == 1:
                    snd = _pan(snd, 0)
                snd = snd.astype(np.float32)
                if cache_bytes + snd.nbytes < 300e6:
                    cache[key] = snd
                    cache_bytes += snd.nbytes
            return snd
        mix_m = np.zeros((2, ns(length)), dtype=np.float32)
        mix_d, rev_m, rev_d = np.zeros_like(mix_m), np.zeros_like(mix_m), np.zeros_like(mix_m)
        trig = [t for (t, inst, *_r) in self.events if inst == 'kick']
        for name, evs in by_bus.items():
            drum_bus = sum(1 for e in evs if e[1] in DRUMS) >= 0.6 * len(evs)
            b = Bus(length, dtype=np.float32)
            for (t, inst, dur, midi, vel, _bus, kw) in evs:
                b.add(note(t, inst, dur, midi, vel, kw), t)
            fx = self.bus_fx.get(name, {})
            x = b.out(length)
            del b
            if fx.get('hp'):
                x = hp(x, fx['hp'])
            if fx.get('lp'):
                x = lp(x, fx['lp'])
            if fx.get('bright'):
                x = shelf(x, 3500, fx['bright'], True)
            if fx.get('warm'):
                x = shelf(x, 250, fx['warm'], False)
            if fx.get('chorus'):
                x = chorus(x, mix=fx['chorus'])
            if fx.get('delay'):
                x = delay(x, fx['delay'] * self.beat_s, fx.get('feedback', 0.35), fx.get('delay_mix', 0.25))
            if fx.get('drive'):
                x = saturate(x, fx['drive'])
            if fx.get('comp'):
                x = compress(x, threshold_db=fx['comp'], ratio=3.0)
            if fx.get('duck') and trig:
                x = sidechain(x, trig, depth=fx['duck'])
            if fx.get('width'):
                x = widen(x, fx['width'])
            x *= fx.get('gain', 1.0)
            if drum_bus:
                mix_d += x
                rev_d += x * fx.get('reverb', 0.15)
            else:
                mix_m += x
                rev_m += x * fx.get('reverb', 0.15)
        g = 10 ** (DRUM_TRIM_DB / 20)
        if np.abs(mix_d).max() > 0 and np.abs(mix_m).max() > 0:
            pd, pm = 10 ** (loudness_lufs(mix_d) / 10), 10 ** (loudness_lufs(mix_m) / 10)
            r = 10 ** (DRUM_TARGET_DB / 10)
            g = min(g, float(np.sqrt(r * pm / (pd * (1 - r)))))
        self.drum_gain_db = round(20 * np.log10(g), 1)
        mix = mix_m + mix_d * g
        ir = reverb_ir(**self.bus_fx.get('_reverb', {'seconds': 2.6}))
        wet = convolve(rev_m + rev_d * g, ir)
        del mix_m, mix_d, rev_m, rev_d
        mix = mix + wet * self.bus_fx.get('_reverb_gain', 0.6)
        if extra is not None:
            mix[:, :extra.shape[1]] += extra[:, :mix.shape[1]]
        if self.lofi:
            mix = lp(mix, 7000)
            mix = shelf(mix, 200, -3, False)
        mix = fade(mix, 0.01, min(3.0, tail))
        return mix if raw else master(mix, self.master_lufs)


DRUMS = {'kick', 'snare', 'clap', 'hat', 'ohat', 'brush', 'shaker', 'tom', 'timpani', 'taiko', 'crash', 'castanet',
         'whip', 'tick', 'rim', 'impact', 'sub_drop', 'tomlo', 'tomhi', 'metal'}

INSTRUMENTS = {
    'piano': I.piano, 'rhodes': I.rhodes, 'organ': I.organ, 'strings': I.strings, 'spiccato': I.spiccato,
    'brass': I.brass, 'choir': I.choir, 'whistle': I.whistle, 'clarinet': I.clarinet, 'harmonica': I.reed_harmonica,
    'pluck': I.pluck, 'upright': I.upright_bass, 'glass': I.glass, 'bell': I.bell, 'vibes': I.vibes,
    'celesta': I.celesta, 'supersaw': I.supersaw, 'pulse_lead': I.pulse_lead, 'synth_bass': I.synth_bass,
    'reese': I.reese, 'sub': I.sub, 'pad': I.pad,
    'kick': I.kick, 'snare': I.snare, 'clap': I.clap, 'hat': I.hat,
    'ohat': lambda vel=0.6, **k: I.hat(vel, open_=True), 'brush': I.brush, 'shaker': I.shaker,
    'tom': I.tom, 'tomlo': lambda vel=0.8, **k: I.tom(40, vel), 'tomhi': lambda vel=0.8, **k: I.tom(52, vel),
    'timpani': I.timpani, 'taiko': I.taiko, 'crash': I.crash, 'castanet': I.castanet, 'whip': I.whip,
    'tick': I.tick, 'rim': I.rim, 'impact': I.impact, 'sub_drop': I.sub_drop,
    'metal': lambda vel=0.6, **k: pan(I.modal(523.0, *I.ALUMINUM, ns(1.2)) * 0.22 * vel, 0.2),
}
