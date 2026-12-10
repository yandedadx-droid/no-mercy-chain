from __future__ import annotations

import json
import os
import subprocess
import sys
import time
from pathlib import Path

import numpy as np
import soundfile as sf

sys.path.insert(0, str(Path(__file__).parent))
from catalog import STATIONS, STATION_EN  # noqa: E402
from synth import SR, loudness_lufs  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'public' / 'audio' / 'music'
WORK = ROOT / 'tools' / 'audio' / 'build'
EVID = ROOT / 'evidence' / 'audio'


def slug(title):
    return ''.join(c.lower() if c.isalnum() else '-' for c in title).strip('-').replace('--', '-')


def spectro_png(mix, path):
    from PIL import Image
    from scipy import signal
    mono = mix.mean(axis=0)[::2]
    f, t, Z = signal.stft(mono, SR / 2, nperseg=1024, noverlap=512)
    M = 20 * np.log10(np.abs(Z[:400]) + 1e-6)
    M = np.clip((M - M.max() + 80) / 80, 0, 1)[::-1]
    Image.fromarray((M * 255).astype('uint8')).resize((900, 120)).save(path)


def main(only):
    OUT.mkdir(parents=True, exist_ok=True)
    EVID.mkdir(parents=True, exist_ok=True)
    manifest_path = ROOT / 'public' / 'audio' / 'manifest.json'
    manifest = json.loads(manifest_path.read_text()) if manifest_path.exists() else {}
    stations = {s['id']: s for s in manifest.get('stations', [])}
    report = []
    for sid, name, desc, tracks in STATIONS:
        if only and sid not in only:
            continue
        (OUT / sid).mkdir(parents=True, exist_ok=True)
        entry = {'id': sid, 'name': name, 'description': desc, 'descriptionEn': STATION_EN.get(sid, ''), 'tracks': []}
        for fn in tracks:
            t0 = time.time()
            song = fn()
            mix = song.render()
            dur = mix.shape[1] / SR
            lufs = loudness_lufs(mix)
            peak = 20 * np.log10(np.abs(mix).max() + 1e-12)
            s = slug(song.title)
            m4a = OUT / sid / f'{s}.m4a'
            pcm = np.ascontiguousarray(mix.T, dtype='<f4').tobytes()
            subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-f', 'f32le', '-ar', str(SR), '-ac', str(mix.shape[0]),
                            '-i', 'pipe:0', '-c:a', 'aac_at', '-b:a', '112k', str(m4a)], input=pcm, check=True)
            if os.environ.get('KEEP_WAV'):
                WORK.mkdir(parents=True, exist_ok=True)
                sf.write(WORK / f'{sid}--{s}.wav', mix.T.astype(np.float32), SR, subtype='FLOAT')
            spectro_png(mix, EVID / f'{sid}--{s}.png')
            entry['tracks'].append({'title': song.title, 'file': f'audio/music/{sid}/{s}.m4a', 'seconds': round(dur, 2),
                                    'bpm': song.bpm, 'key': f'{song.key} {song.mode}'})
            line = f'{sid:22s} {song.title:28s} {dur/60:5.2f} min  {lufs:6.1f} LUFS  peak {peak:5.1f} dBFS  drums {getattr(song, "drum_gain_db", 0):+5.1f} dB  {m4a.stat().st_size/1e6:4.1f} MB  {time.time()-t0:5.1f}s'
            print(line, flush=True)
            report.append(line)
        entry['seconds'] = round(sum(t['seconds'] for t in entry['tracks']), 1)
        stations[sid] = entry
    order = [sid for sid, *_ in STATIONS]
    manifest['stations'] = [stations[k] for k in order if k in stations]
    manifest_path.parent.mkdir(parents=True, exist_ok=True)
    manifest_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + '\n')
    (EVID / 'music-report.txt').write_text('\n'.join(report) + '\n')
    for st in manifest['stations']:
        print(f"{st['id']:22s} total {st['seconds']/60:5.2f} min")


if __name__ == '__main__':
    main(set(sys.argv[1:]))
