from __future__ import annotations

import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np
import soundfile as sf
from scipy import signal

sys.path.insert(0, str(Path(__file__).parent))
import sfx  # noqa: E402
from instruments import vinyl_crackle  # noqa: E402
from synth import SR, bitcrush, bp, compress, convolve, fade, hp, lp, ns, pan, peak, reverb_ir, saturate  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
PUB = ROOT / 'public' / 'audio'
VOICE_LINES = {
    'vo.chain': 'Chain!', 'vo.plus2': 'Plus two!', 'vo.plus4': 'Plus four!', 'vo.plus6': 'Plus six!', 'vo.plus10': 'Plus ten!',
    'vo.counter': 'Counter!', 'vo.parry': 'Parry!', 'vo.dodge': 'Dodge!', 'vo.lock': 'Locked!', 'vo.verdict': 'Verdict!',
    'vo.take': 'Take it!', 'vo.killmoment': 'Kill moment!', 'vo.deatheye': 'Death Eye!', 'vo.laststand': 'Last Stand!',
    'vo.eliminated': 'Eliminated!', 'vo.uno': 'Uno!', 'vo.mercy': 'Mercy!', 'vo.malice': 'Malice!', 'vo.duel': 'Duel!',
    'vo.swap': 'Swap!', 'vo.bigshuffle': 'Big shuffle!', 'vo.victory': 'Victory!', 'vo.defeat': 'Defeat!', 'vo.yourturn': 'Your turn!',
    'vo.power': 'Power card!', 'vo.overkill': 'Overkill!', 'vo.revenge': 'Sweet revenge!', 'vo.combo': 'Combo!',
    'vo.photofinish': 'Photo finish!',
}


def tts(text, voice='Daniel', rate=185):
    with tempfile.TemporaryDirectory() as d:
        out = Path(d) / 'v.wav'
        subprocess.run(['say', '-v', voice, '-r', str(rate), '-o', str(out), '--file-format=WAVE', f'--data-format=LEF32@{SR}', text], check=True)
        x, sr = sf.read(out)
    if x.ndim > 1:
        x = x.mean(axis=1)
    nz = np.nonzero(np.abs(x) > 1e-3)[0]
    return x[max(0, nz[0] - 200): nz[-1] + 400] if len(nz) else x


def pitch_shift(x, semitones):
    factor = 2 ** (semitones / 12)
    n = int(len(x) / factor)
    return signal.resample(x, n)


def comb(x, ms=3.1, fb=0.45):
    d = ns(ms / 1000)
    a = np.zeros(d + 1)
    a[0], a[d] = 1, -fb
    return signal.lfilter([1], a, x) * (1 - fb)


KOKORO_DIR = Path(os.environ.get('KOKORO_DIR', Path.home() / '.cache' / 'nomercy-kokoro'))
_KOKORO = None


def kokoro_tts(text, voice, speed=1.2, lang='en-us'):
    global _KOKORO
    if _KOKORO is None:
        model, voices = KOKORO_DIR / 'kokoro-v1.0.fp16.onnx', KOKORO_DIR / 'voices-v1.0.bin'
        if not model.exists() or not voices.exists():
            raise SystemExit(f'Kokoro model files not found in {KOKORO_DIR} (set KOKORO_DIR); see tools/audio/README.md')
        from kokoro_onnx import Kokoro
        _KOKORO = Kokoro(str(model), str(voices))
    x, sr = _KOKORO.create(text, voice=voice, speed=speed, lang=lang)
    x = signal.resample_poly(np.asarray(x, dtype=np.float64), 147, 80) if sr == 24000 else signal.resample(x, int(len(x) * SR / sr))
    nz = np.nonzero(np.abs(x) > 2e-3)[0]
    return x[max(0, nz[0] - 100): nz[-1] + 300] if len(nz) else x


def _f0_voiced(x, hop=0.005, win=0.03, fmin=70, fmax=650):
    n, h = int(win * SR), int(hop * SR)
    lo, hi = int(SR / fmax), int(SR / fmin)
    out = []
    for i in range(0, max(1, len(x) - n), h):
        fr = x[i:i + n] * np.hanning(n)
        if np.sqrt(np.mean(fr ** 2)) < 0.01:
            out.append(False)
            continue
        ac = np.correlate(fr, fr, 'full')[n - 1:]
        out.append(bool(ac[lo + np.argmax(ac[lo:hi])] > 0.45 * ac[0]))
    return h, np.array(out)


def wsola(x, factor, frame=0.03, search=0.008):
    n, hs = int(frame * SR), int(frame * SR) // 2
    ha, tol = hs / factor, int(search * SR)
    win = np.hanning(n)
    out = np.zeros(int(len(x) * factor) + n)
    norm = np.zeros_like(out)
    pos, prev = 0.0, None
    for k in range(int((len(x) - n - tol) / ha)):
        c = int(pos)
        if prev is not None:
            lo, hi = max(0, c - tol), min(len(x) - n, c + tol)
            cands = [np.dot(x[j:j + n], prev) for j in range(lo, hi)]
            c = lo + int(np.argmax(cands)) if cands else c
        out[k * hs:k * hs + n] += x[c:c + n] * win
        norm[k * hs:k * hs + n] += win
        prev = x[c + hs:c + hs + n] if c + hs + n <= len(x) else x[c:c + n]
        pos += ha
    norm[norm < 1e-3] = 1.0
    return (out / norm)[:int(len(x) * factor)]


def hold_and_vibrato(x, hold=0.34, rate=5.8, cents=38.0, ramp=0.09, tremolo=0.14):
    h, voiced = _f0_voiced(x)
    v = voiced.copy()
    for i in range(1, len(v) - 2):
        if not v[i] and v[i - 1] and (v[i + 1] or v[i + 2]):
            v[i] = True
    runs, i = [], 0
    while i < len(v):
        if v[i]:
            j = i
            while j + 1 < len(v) and v[j + 1]:
                j += 1
            runs.append((i, j))
            i = j + 1
        else:
            i += 1
    runs = [r for r in runs if (r[1] - r[0] + 1) * h / SR >= 0.06]
    if not runs:
        return x
    start, end = runs[-1]
    a, b = start * h, min(len(x), (end + 1) * h + int(0.03 * SR))
    seg_len = (b - a) / SR
    if seg_len < 0.05:
        return x
    factor = max(1.0, hold / seg_len)
    held = wsola(x[a:b], factor) if factor > 1.05 else x[a:b].copy()
    n = len(held)
    t = np.arange(n) / SR
    depth = np.clip((t - max(0.25 * n / SR, n / SR - hold * 0.8)) / ramp, 0, 1)
    amp = (2 ** (cents / 1200) - 1) / (2 * np.pi * rate)
    d = amp * SR * (1 + np.sin(2 * np.pi * rate * t)) * depth
    held = np.interp(np.arange(n) - d, np.arange(n), held)
    held *= 1 - tremolo * depth * 0.5 * (1 - np.cos(2 * np.pi * rate * t))
    fade = min(int(0.008 * SR), n // 4, a)
    head = x[:a].copy()
    if fade:
        r = np.linspace(0, 1, fade)
        held[:fade] = held[:fade] * r + x[a:a + fade] * (1 - r)
    return np.concatenate([head, held, x[b:]])


def voice_alloy(text):
    x = hold_and_vibrato(kokoro_tts(text, 'am_fenrir', speed=1.2, lang='en-us'), hold=0.30, cents=32)
    x = hp(x, 90)
    x = peak(x, 3000, 4, 1.0)
    x = peak(x, 180, 2.5, 0.9)
    x = saturate(x * 1.6, 1.3)
    x = compress(pan(x, 0), threshold_db=-26, ratio=4.5, attack=0.002, release=0.07)
    ir = reverb_ir(0.5, 0.006, damp=0.35, size=0.5, seed=3)
    xp = np.pad(x, ((0, 0), (0, ir.shape[1])))
    return xp + convolve(xp, ir) * 0.14 + 0.12 * pan(comb(xp.mean(axis=0)), 0)


def voice_glass(text):
    x = hold_and_vibrato(kokoro_tts(text, 'bf_alice', speed=1.22, lang='en-gb'), hold=0.40, cents=42)
    x = bp(x, 300, 4500, order=3)
    x = peak(x, 2000, 4, 0.8)
    x = saturate(x * 1.4, 1.3)
    st = compress(pan(x, 0), threshold_db=-24, ratio=3.5, attack=0.004, release=0.1)
    ir = reverb_ir(0.9, 0.012, damp=0.5, size=0.8, seed=11)
    st = np.pad(st, ((0, 0), (0, ir.shape[1])))
    st = st + convolve(st, ir) * 0.15
    cr = vinyl_crackle(st.shape[1] / SR, density=10, vel=0.35)[:, :st.shape[1]]
    return st + cr * 0.35


def trim_lead(st, floor_db=-50.0, keep=0.001):
    env = np.abs(st).max(axis=0)
    above = np.flatnonzero(env > env.max() * 10 ** (floor_db / 20))
    start = max(0, (above[0] if above.size else 0) - int(keep * SR))
    return st[:, start:]


def hit_ms(st):
    win = int(0.005 * SR)
    e = np.convolve((st ** 2).mean(axis=0), np.ones(win) / win, mode='same')
    return int(round(np.argmax(e) / SR * 1000))


def encode(st, path, peak_db):
    st = fade(st, 0.002, 0.03)
    st = st * (10 ** (peak_db / 20) / (np.abs(st).max() + 1e-12))
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as d:
        wav = Path(d) / 'x.wav'
        sf.write(wav, st.T.astype(np.float32), SR, subtype='FLOAT')
        subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-i', str(wav), '-c:a', 'aac_at', '-b:a', '128k', str(path)], check=True)


def main():
    manifest_path = PUB / 'manifest.json'
    manifest = json.loads(manifest_path.read_text()) if manifest_path.exists() else {}
    manifest['sfx'], manifest['voice'] = {}, {}
    report = []
    for pack, builder, eggs in (('alloy', sfx.alloy, sfx.alloy_eggs), ('glass', sfx.glass, sfx.glass_eggs)):
        sounds = {**builder(), **eggs()}
        manifest['sfx'][pack] = {}
        for key, st in sounds.items():
            st = trim_lead(sfx.normalise(key, st))
            rel = f'audio/sfx/{pack}/{key}.m4a'
            encode(st, ROOT / 'public' / rel, sfx.CATEGORY_PEAK_DB[key.split('.')[0]])
            manifest['sfx'][pack][key] = {'file': rel, 'seconds': round(st.shape[1] / SR, 3), 'hitMs': hit_ms(st)}
            report.append(f'sfx   {pack:6s} {key:18s} {st.shape[1] / SR:5.2f}s')
        manifest['voice'][pack] = {}
        for key, text in VOICE_LINES.items():
            st = trim_lead(voice_alloy(text) if pack == 'alloy' else voice_glass(text), floor_db=-45.0)
            rel = f'audio/voice/{pack}/{key}.m4a'
            encode(st, ROOT / 'public' / rel, -3)
            manifest['voice'][pack][key] = {'file': rel, 'text': text, 'seconds': round(st.shape[1] / SR, 3), 'hitMs': hit_ms(st)}
            report.append(f'voice {pack:6s} {key:18s} {st.shape[1] / SR:5.2f}s  "{text}"')
    manifest['credits'] = {
        'music': 'Original compositions synthesised by tools/audio (Claude). Station "New World Overdrive" re-orchestrates the Largo theme of Dvorak\'s Symphony No. 9 (1893, public domain).',
        'sfx': 'Original, synthesised by tools/audio/sfx.py (no samples).',
        'voice': 'Kokoro-82M text-to-speech (Apache-2.0, hexgrad/Kokoro-82M via kokoro-onnx, MIT): am_fenrir (alloy) and bf_alice (glass), processed by tools/audio/build_sfx.py.',
    }
    manifest_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + '\n')
    (ROOT / 'evidence' / 'audio').mkdir(parents=True, exist_ok=True)
    (ROOT / 'evidence' / 'audio' / 'sfx-report.txt').write_text('\n'.join(report) + '\n')
    print('\n'.join(report[:6]), '\n...', f'\n{len(report)} files')


if __name__ == '__main__':
    main()
