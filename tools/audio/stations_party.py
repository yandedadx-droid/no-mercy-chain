from __future__ import annotations

from song import Song
from stations import arp, bars_for, bassline, each_bar, fill_drums, pad, strum

SECONDS = 210


def plus_four_parade():
    bpm = 120
    s = Song('Plus Four Parade', bpm=bpm, key='Bb', mode='major', master_lufs=-14.5, bus_fx={
        'brass': {'reverb': 0.22}, 'piano': {'reverb': 0.12}, 'upright': {'reverb': 0.05},
        'drums': {'reverb': 0.1}, 'organ': {'reverb': 0.2}, '_reverb': {'seconds': 1.2, 'predelay': 0.01}})
    verse = ['I', 'V', 'vi', 'IV']
    lift = ['IV', 'V', 'iii', 'vi', 'ii', 'V', 'I', 'I']
    head = [(1, 0.5), (3, 0.5), (5, 1), (5, 0.5), (6, 0.5), (5, 1), (3, 1), (2, 0.5), (3, 0.5), (1, 2),
            (4, 0.5), (5, 0.5), (6, 1), (8, 1), (7, 0.5), (6, 0.5), (5, 2), (3, 1), (5, 1)]
    answer = [(8, 1), (7, 0.5), (8, 0.5), (9, 1), (8, 1), (6, 1), (5, 1), (3, 2), (2, 1), (3, 1), (1, 4)]
    total = bars_for(bpm, SECONDS)
    bar = 0
    section = 0
    while bar < total - 8:
        prog = lift if section % 3 == 2 else verse
        length = 8
        for b, sym in each_bar(prog, bar, length):
            bassline(s, 'upright', b, sym, 'walk', octave=1, vel=0.8)
            for k in (0.5, 1.5, 2.5, 3.5):
                for n in s.chord_notes(sym, 64, None, 3):
                    s.add('piano', b, k, 0.22, n, 0.42)
            s.drums(b, {'kick': 'x.......x.......', 'snare': '....x.......x...', 'hat': 'x.x.x.x.x.x.x.x.',
                        'rim': '..x...x...x...x.'}, vel=0.75)
        if section % 3 == 2:
            s.melody('organ', bar, answer, octave=5, vel=0.45)
            s.melody('brass', bar, answer, octave=4, vel=0.62, voices=2)
            fill_drums(s, bar + length - 1, 'roll')
        else:
            s.melody('brass', bar, head, octave=4, vel=0.68, voices=3)
            if section % 2:
                s.melody('organ', bar + 4, head[:10], octave=5, vel=0.35)
        bar += length
        section += 1
    for b, sym in each_bar(['IV', 'V', 'I', 'I'], bar, 4):
        pad(s, 'brass', b, sym, beats=4 if b < bar + 3 else 2, center=60, size=4, vel=0.6)
        s.drums(b, {'kick': 'x...x...x...x...', 'snare': '....x.......x...'}, vel=0.8)
    s.add('crash', bar + 3, 0, 4, 60, 0.7)
    s.bars = bar + 4
    return s


def color_swap_samba():
    bpm = 116
    s = Song('Color Swap Samba', bpm=bpm, key='G', mode='major', swing=0.06, master_lufs=-15, bus_fx={
        'rhodes': {'reverb': 0.18}, 'whistle': {'reverb': 0.28}, 'synth_bass': {'reverb': 0.02},
        'drums': {'reverb': 0.12}, 'vibes': {'reverb': 0.3}, '_reverb': {'seconds': 1.4, 'predelay': 0.012}})
    prog = ['Imaj7', 'vi7', 'ii7', 'V7']
    bridge = ['IVmaj7', 'iii7', 'ii7', 'V7']
    hook = [(5, 0.75), (6, 0.25), (5, 0.5), (3, 0.5), (5, 1), (0, 0.5), (8, 0.5), (7, 0.75), (6, 0.25), (5, 0.5), (3, 0.5),
            (2, 2), (3, 0.75), (5, 0.25), (6, 0.5), (8, 0.5), (9, 1), (8, 0.5), (6, 0.5), (5, 2), (0, 2)]
    total = bars_for(bpm, SECONDS)
    bar = 0
    n = 0
    while bar < total - 8:
        chords = bridge if n % 4 == 3 else prog
        for b, sym in each_bar(chords, bar, 8):
            r = s.bass_note(sym, 2)
            for beat, dur, up in ((0, 0.7, 0), (1.5, 0.4, 7), (2, 0.7, 0), (3.5, 0.4, 7)):
                s.add('synth_bass', b, beat, dur, r + up, 0.7)
            for k in (0, 0.75, 1.5, 2.5, 3.25):
                for nn in s.chord_notes(sym, 62, None, 4):
                    s.add('rhodes', b, k, 0.3, nn, 0.38)
            s.drums(b, {'kick': '....x.......x...', 'shaker': 'xoxoxoxoxoxoxoxo', 'rim': 'x..x..x...x..x..',
                        'castanet': '..........x.x...'}, vel=0.7)
        lead = 'vibes' if n % 3 == 2 else 'whistle'
        s.melody(lead, bar, hook, octave=5, vel=0.55, glide=lead == 'whistle')
        bar += 8
        n += 1
    s.bars = bar
    return s


def lucky_draw_funk():
    bpm = 112
    s = Song('Lucky Draw Funk', bpm=bpm, key='E', mode='mixolydian', master_lufs=-14.5, bus_fx={
        'pulse_lead': {'reverb': 0.15}, 'synth_bass': {'reverb': 0.02}, 'pluck': {'reverb': 0.2},
        'drums': {'reverb': 0.08}, '_reverb': {'seconds': 0.9, 'predelay': 0.008}})
    prog = ['I7', 'I7', 'IV7', 'I7', 'bVII', 'IV7', 'I7', 'I7']
    riff = [(1, 0.5), (1, 0.25), (8, 0.25), (0, 0.5), (7, 0.5), (8, 0.5), (5, 0.5), (0, 0.5), (3, 0.5)]
    lead = [(5, 0.5), (6, 0.5), (8, 1), (6, 0.5), (5, 0.5), (3, 1), (5, 0.5), (3, 0.5), (2, 0.5), (1, 1.5),
            (0, 1), (8, 0.5), (9, 0.5), (10, 1), (9, 0.5), (8, 0.5), (7, 1), (8, 3)]
    total = bars_for(bpm, SECONDS)
    bar = 0
    n = 0
    while bar < total - 8:
        for b, sym in each_bar(prog, bar, 8):
            r = s.bass_note(sym, 2)
            for beat, dur, up, v in ((0, 0.4, 0, 0.8), (0.75, 0.2, 12, 0.6), (1.5, 0.4, 0, 0.7), (2.5, 0.2, 12, 0.6),
                                     (3, 0.4, 10, 0.65), (3.5, 0.4, 7, 0.65)):
                s.add('synth_bass', b, beat, dur, r + up, v)
            arp(s, 'pluck', b, sym, [0, 2, 1, 3, 2, 1, 3, 2], step=0.5, center=66, vel=0.32)
            s.drums(b, {'kick': 'x.....x...x.....', 'clap': '....x.......x...', 'hat': 'x.xxx.xxx.xxx.xx',
                        'ohat': '......x.......x.'}, vel=0.72)
        s.melody('pulse_lead', bar, riff * 2, octave=4, vel=0.45)
        if n % 2:
            s.melody('pulse_lead', bar + 4, lead, octave=5, vel=0.5, glide=True)
        bar += 8
        n += 1
    s.bars = bar
    return s


def uno_more_round():
    bpm = 124
    s = Song('One More Round', bpm=bpm, key='F', mode='major', swing=0.24, master_lufs=-15, bus_fx={
        'brass': {'reverb': 0.25}, 'vibes': {'reverb': 0.32}, 'upright': {'reverb': 0.06}, 'piano': {'reverb': 0.18},
        'drums': {'reverb': 0.14}, '_reverb': {'seconds': 1.6, 'predelay': 0.014}})
    A = ['Imaj7', 'VI7', 'ii7', 'V7', 'Imaj7', 'VI7', 'ii7', 'V7']
    B = ['IVmaj7', 'iv7', 'iii7', 'VI7', 'ii7', 'V7', 'Imaj7', 'V7']
    shout = [(5, 0.5), (5, 0.5), (6, 0.5), (8, 1), (6, 0.5), (5, 1), (3, 1), (5, 0.5), (3, 0.5), (2, 1), (1, 2),
             (3, 0.5), (4, 0.5), (5, 1), (8, 1), (10, 1.5), (9, 0.5), (8, 2), (0, 2)]
    vibes = [(8, 1), (7, 0.5), (6, 0.5), (5, 1), (3, 1), (2, 1.5), (3, 0.5), (5, 2)]
    total = bars_for(bpm, SECONDS)
    bar = 0
    n = 0
    for part, prog in [('A', A), ('A', A), ('B', B), ('A', A)] * 3:
        if bar >= total - 8:
            break
        for b, sym in each_bar(prog, bar, 8):
            bassline(s, 'upright', b, sym, 'walk', octave=1, vel=0.78)
            for k in (1, 3):
                strum(s, 'piano', b, k, sym, center=62, vel=0.36, dur=0.45)
            s.drums(b, {'hat': 'x..ox..ox..ox..o', 'kick': 'x.......x.......', 'rim': '....x.......x...'}, vel=0.6)
        if part == 'A':
            s.melody('brass', bar, shout, octave=4, vel=0.62, voices=3)
            s.melody('vibes', bar + 4, vibes, octave=5, vel=0.42)
        else:
            s.melody('vibes', bar, vibes * 2, octave=5, vel=0.5)
            fill_drums(s, bar + 7, 'rock')
        bar += 8
        n += 1
    s.add('crash', bar, 0, 4, 60, 0.7)
    pad(s, 'brass', bar, 'Imaj7', beats=4, center=62, size=4, vel=0.6)
    s.bars = bar + 1
    return s


STATIONS = [
    ('wild-card-party', 'Wild Card Party', '欢乐派对：斯卡铜管、桑巴、芯片放克、摇摆大乐队，112–124 BPM，全部大调，节拍对齐出牌节奏',
     [plus_four_parade, color_swap_samba, lucky_draw_funk, uno_more_round]),
]
