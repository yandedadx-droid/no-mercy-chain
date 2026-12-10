import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from adaptive import encode  # noqa: E402
from build_sfx import hit_ms, trim_lead  # noqa: E402
import stations_extra  # noqa: E402,F401  (registers talkbox / sample instruments)
from song import Song  # noqa: E402
from synth import SR  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]


def comic():
    s = Song('Loading Comic', bpm=120, key='F', mode='major', bars=2, master_lufs=-14,
             bus_fx={'s': {'reverb': 0.35}, 'saw': {'reverb': 0.4, 'gain': 0.7}, 'drums': {'comp': -12}})
    s.add('riser', 0, 0, 4, 60, 0.6, bus='s')
    for i, m in enumerate((65, 69, 72, 77, 81, 84)):
        s.add('celesta', 0, 2.5 + i * 0.25, 0.3, m, 0.45, bus='s')
    for m in (53, 65, 69, 72, 77):
        s.add('brass', 1, 0, 1.5, m, 0.75, bus='s', attack=0.01, release=0.6)
        s.add('supersaw', 1, 0, 2.0, m + 12, 0.35, bus='saw')
    s.add('impact', 1, 0, 0.5, None, 0.9)
    s.add('crash', 1, 0, 0.5, None, 0.6)
    s.add('sub', 1, 0, 2, 29, 0.7, bus='s')
    return s


def vintage():
    s = Song('Loading Vintage', bpm=96, key='Eb', mode='major', bars=2, master_lufs=-15,
             bus_fx={'s': {'reverb': 0.55, 'warm': 2}, 'str': {'reverb': 0.6, 'gain': 0.7}})
    for i, m in enumerate((63, 67, 70, 75, 79, 82)):
        s.add('piano', 0, 1.0 + i * 0.4, 1.2, m, 0.5, bus='s')
    for m in (51, 58, 63, 67):
        s.add('strings', 0, 1.0, 3.0, m, 0.45, bus='str')
    for m in (39, 58, 63, 67, 70, 74):
        s.add('piano', 1, 0, 2.5, m, 0.7, bus='s')
        s.add('vibes', 1, 0, 2.0, m + 12, 0.35, bus='s')
    s.add('timpani', 1, 0, 0.5, None, 0.5)
    s.add('bell', 1, 0, 3.0, 75, 0.35, bus='s')
    return s


if __name__ == '__main__':
    mp = ROOT / 'public' / 'audio' / 'manifest.json'
    m = json.loads(mp.read_text())
    m['loading'] = {}
    for skin, fn in (('comic', comic), ('vintage', vintage)):
        st = trim_lead(fn().render(tail=2.0))
        rel = f'audio/music/_loading/{skin}.m4a'
        encode(st, ROOT / 'public' / rel, '128k')
        m['loading'][skin] = {'file': rel, 'seconds': round(st.shape[1] / SR, 3), 'hitMs': hit_ms(st)}
        print(skin, m['loading'][skin])
    tmp = mp.with_suffix('.json.tmp')
    tmp.write_text(json.dumps(m, ensure_ascii=False, indent=2) + '\n')
    tmp.replace(mp)
