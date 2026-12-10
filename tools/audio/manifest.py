from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from render_music import slug  # noqa: E402
from catalog import STATIONS, STATION_EN  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]


def duration(path):
    out = subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', str(path)],
                         capture_output=True, text=True, check=True).stdout
    return round(float(out.strip()), 2)


def main():
    mp = ROOT / 'public' / 'audio' / 'manifest.json'
    manifest = json.loads(mp.read_text()) if mp.exists() else {}
    stations = []
    previous = {t['file']: t for st in manifest.get('stations', []) for t in st.get('tracks', [])}
    for sid, name, desc, tracks in STATIONS:
        entry = {'id': sid, 'name': name, 'description': desc, 'descriptionEn': STATION_EN.get(sid, ''), 'tracks': []}
        for fn in tracks:
            song = fn()
            rel = f'audio/music/{sid}/{slug(song.title)}.m4a'
            keep = {k: v for k, v in previous.get(rel, {}).items() if k in ('beatsPerBar', 'layers', 'stingers')}
            entry['tracks'].append({'title': song.title, 'file': rel, 'seconds': duration(ROOT / 'public' / rel),
                                    'bpm': song.bpm, 'key': f'{song.key} {song.mode}', **keep})
        entry['seconds'] = round(sum(t['seconds'] for t in entry['tracks']), 1)
        stations.append(entry)
    manifest = {'stations': stations, **{k: v for k, v in manifest.items() if k != 'stations'}}
    mp.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + '\n')
    print(' | '.join(f"{s['id']} {s['seconds'] / 60:.2f}min" for s in stations), '| sfx packs:', list(manifest.get('sfx', {})))


if __name__ == '__main__':
    main()
