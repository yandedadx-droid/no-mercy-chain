from __future__ import annotations

import json
import subprocess
import sys
import time
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).parent))
from build_sfx import hit_ms, trim_lead  # noqa: E402
from render_music import slug  # noqa: E402
from song import NOTE, Song  # noqa: E402
import world  # noqa: E402,F401  (colour percussion)
from catalog import STATIONS  # noqa: E402
from synth import SR  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
PUB = ROOT / 'public' / 'audio'

KITS = {
    'event-horizon': (
        {'taiko': 'x.......x.....x.', 'tomlo': '....x.......x...', 'tick': 'x.x.x.x.x.x.x.x.'},
        {'taiko': 'x.....x.x.......', 'timpani': '........x.......', 'tick': 'xoxoxoxoxoxoxoxo'},
        {'taiko': 'x...x...x.x.xxxx', 'timpani': 'x...............', 'tick': 'x.x.x.x.x.x.x.x.'},
    ),
    'new-world-overdrive': (
        {'kick': 'x...x...x...x...', 'metal': '..x...x...x...x.', 'shaker': 'xoxoxoxoxoxoxoxo'},
        {'kick': 'x..x..x.x...x...', 'snare': '....x.......x...', 'metal': '..x.......x.....', 'hat': 'x.x.x.x.x.x.x.x.'},
        {'snare': 'o-o-o-o-oxoxoxox', 'kick': 'x.......x.......', 'metal': 'x...............'},
    ),
    'high-noon-chain': (
        {'tomlo': 'x..x..x.x..x..x.', 'castanet': '..x...x...x.xx..', 'brush': 'xoxoxoxoxoxoxoxo'},
        {'tomlo': 'x..x..x.x..x..x.', 'tomhi': '....x.......x...', 'whip': '............x...', 'brush': 'xoxoxoxoxoxoxoxo'},
        {'tomhi': 'x.x.x.x.........', 'tomlo': '........x.x.xxxx', 'whip': 'x...............'},
    ),
    'bund-after-dark': (
        {'brush': 'x.o.x.o.x.o.x.o.', 'rim': '....x.......x...', 'kick': 'x.........x.....'},
        {'brush': 'xoxoxoxoxoxoxoxo', 'rim': '..x...x...x...x.', 'kick': 'x.....x...x.....', 'shaker': '.o.o.o.o.o.o.o.o'},
        {'snare': '..o.o.oxo.oxoxox', 'kick': 'x...............', 'brush': 'x...............'},
    ),
    'filter-disco': (
        {'kick': 'x...x...x...x...', 'ohat': '..x...x...x...x.', 'shaker': 'xoxoxoxoxoxoxoxo'},
        {'kick': 'x...x...x...x...', 'clap': '....x.......x...', 'ohat': '..x...x...x...x.', 'hat': 'o-o-o-o-o-o-o-o-'},
        {'kick': 'x...x...x...x...', 'snare': 'o.o.o.o.oooooooo', 'ohat': '..x...x...x...x.'},
    ),
    'neon-multiverse': (
        {'kick': 'x...x...x...x...', 'clap': '....x.......x...', 'hat': 'xoxoxoxoxoxoxoxo'},
        {'kick': 'x..x..x.x.x..x..', 'clap': '....x.......x..x', 'ohat': '..x...x...x...x.', 'hat': 'x.x.x.x.x.x.x.x.'},
        {'snare': 'x.x.x.x.xxxxXXXX', 'kick': 'x...x...x...x...'},
    ),
    'wild-card-party': (
        {'kick': 'x.......x.......', 'clap': '....x.......x...', 'shaker': 'xoxoxoxoxoxoxoxo'},
        {'kick': 'x..x....x..x....', 'clap': '....x.......x...', 'ohat': '..x...x...x...x.', 'castanet': '......x.......x.'},
        {'snare': 'o.o.o.o.xoxoXXXX', 'kick': 'x...x...x...x...', 'crash': 'x...............'},
    ),
}

VOICES = {
    'event-horizon': ('organ', 'bell', 'braam'),
    'new-world-overdrive': ('brass', 'glass', 'timpani'),
    'high-noon-chain': ('whistle', 'pluck', 'tomlo'),
    'bund-after-dark': ('rhodes', 'vibes', 'upright'),
    'neon-multiverse': ('supersaw', 'pulse_lead', 'sub'),
    'filter-disco': ('rhodes', 'talkbox', 'sub'),
    'wild-card-party': ('brass', 'vibes', 'upright'),
}


def encode(st, path, bitrate):
    path.parent.mkdir(parents=True, exist_ok=True)
    pcm = np.ascontiguousarray(st.T, dtype='<f4').tobytes()
    subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-f', 'f32le', '-ar', str(SR), '-ac', str(st.shape[0]),
                    '-i', 'pipe:0', '-c:a', 'aac_at', '-b:a', bitrate, str(path)], input=pcm, check=True)


PULSE_REL_DB = -11.0


def pulse_layer(sid, song):
    import zlib
    a, b, fill = KITS[sid]
    c = dict(b)
    c.update({'hat': 'x-x-x-x-x-x-x-x-'} if 'hat' in a or 'hat' in b else {'shaker': 'xoxoxoxoxoxoxoxo'})
    plan = 'AAAB' 'AACF' 'BBAC' 'ABCF'
    rng = np.random.default_rng(zlib.crc32(song.title.encode()))
    p = Song(song.title + ' (pulse)', bpm=song.bpm, key=song.key, mode=song.mode, beats_per_bar=song.beats_per_bar,
             swing=song.swing, bars=song.bars, master_lufs=song.master_lufs + PULSE_REL_DB, lofi=song.lofi,
             bus_fx={'drums': {'reverb': 0.12, 'comp': -16, 'gain': 1.0}, 'ghost': {'reverb': 0.2, 'gain': 0.55},
                     '_reverb': {'seconds': 1.4}})
    colour = {'event-horizon': 'dagu', 'new-world-overdrive': 'djembe_tone', 'high-noon-chain': 'talking',
              'bund-after-dark': 'muyu', 'neon-multiverse': 'tabla_na', 'filter-disco': 'conga_open'}.get(sid)
    for bar in range(song.bars):
        kind = plan[bar % 16]
        pat = dict({'A': a, 'B': b, 'C': c, 'F': fill}[kind])
        if bar % 16 == 0 and sid != 'bund-after-dark':
            pat['crash'] = 'x' + '.' * 15
        p.drums(bar, pat, vel=0.85 if kind == 'A' else 0.95)
        steps = 16
        for i in range(steps):
            if rng.random() < 0.12:
                p.add('shaker' if sid in ('bund-after-dark', 'new-world-overdrive') else 'hat', bar, i * 4 / steps, 0.1, None,
                      0.25 + 0.1 * rng.random(), bus='ghost')
        if colour and (bar % 8 in (3, 7)):
            for i in (2.5, 3.0, 3.5):
                if rng.random() < 0.7:
                    kw = {'f_from': 180.0, 'f_to': 280.0} if colour == 'talking' else {}
                    p.add(colour, bar, i, 0.25, None, 0.45, bus='ghost', **kw)
    return p.render()


def _midi(pc, octave):
    return 12 * (octave + 1) + pc


def stinger(sid, song, kind):
    sus, spark, low = VOICES[sid]
    root = NOTE[song.key]
    s = Song(f'{song.title} {kind}', bpm=song.bpm, key=song.key, mode=song.mode, bars=1, master_lufs=-15,
             bus_fx={'s': {'reverb': 0.45, 'gain': 1.0}, 'drums': {'reverb': 0.3}, '_reverb': {'seconds': 2.4}})
    if kind == 'major':
        ints, pick = [0, 4, 7, 14], [0, 4, 7]
    elif kind == 'minor':
        ints, pick = [0, 3, 7, 10], [10, 7, 3]
    else:
        ints, pick = [0, 4, 7, 11, 14], [0, 2, 4, 7, 9, 12]
    step = 1.0 / len(pick)
    for i, iv in enumerate(pick):
        s.add(spark, 0, 3 + i * step, step * 1.2, _midi(root, 5) + iv, 0.55, bus='s')
    for iv in ints:
        s.add(sus, 1, 0, 2.0, _midi(root, 4) + iv, 0.62, bus='s')
    s.add(spark, 1, 0, 1.5, _midi(root, 6) + ints[-1], 0.5, bus='s')
    if low in ('braam', 'upright', 'sub'):
        s.add(low, 1, 0, 2.0, _midi(root, 2), 0.8, bus='s')
    else:
        s.add(low, 1, 0, 0.5, None, 0.9)
    if kind == 'power':
        s.add('impact', 1, 0, 0.5, None, 0.7)
        s.add('riser', 0, 2, 1.0, 60, 0.5, bus='s')
    elif kind == 'minor':
        s.add('timpani', 1, 0, 0.5, None, 0.6)
    st = trim_lead(s.render(tail=2.2))
    return st


def main(only):
    manifest_path = PUB / 'manifest.json'
    manifest = json.loads(manifest_path.read_text())
    by_id = {st['id']: st for st in manifest['stations']}
    report = []
    for sid, _name, _desc, tracks in STATIONS:
        if only and sid not in only:
            continue
        for fn in tracks:
            t0 = time.time()
            song = fn()
            sl = slug(song.title)
            entry = next(t for t in by_id[sid]['tracks'] if t['file'].endswith(f'/{sl}.m4a'))
            pulse = pulse_layer(sid, song)
            rel = f'audio/music/{sid}/{sl}.pulse.m4a'
            encode(pulse, ROOT / 'public' / rel, '64k')
            entry['beatsPerBar'] = song.beats_per_bar
            entry['layers'] = {'pulse': rel}
            entry['stingers'] = {}
            for kind in ('major', 'minor', 'power'):
                st = stinger(sid, song, kind)
                srel = f'audio/music/{sid}/{sl}.{kind}.m4a'
                encode(st, ROOT / 'public' / srel, '128k')
                entry['stingers'][kind] = {'file': srel, 'seconds': round(st.shape[1] / SR, 3), 'hitMs': hit_ms(st)}
            line = f'{sid:22s} {song.title:28s} pulse {pulse.shape[1] / SR / 60:5.2f} min  stingers ' + \
                   ' '.join(f"{k}:{v['hitMs']}ms" for k, v in entry['stingers'].items()) + f'  {time.time() - t0:5.1f}s'
            print(line, flush=True)
            report.append(line)
    tmp = manifest_path.with_suffix('.json.tmp')
    tmp.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + '\n')
    tmp.replace(manifest_path)
    (ROOT / 'evidence' / 'audio' / 'adaptive-report.txt').write_text('\n'.join(report) + '\n')


if __name__ == '__main__':
    main(set(sys.argv[1:]))
