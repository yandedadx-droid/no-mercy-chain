import io
import json
import subprocess
import sys
from pathlib import Path

import numpy as np
import soundfile as sf

sys.path.insert(0, str(Path(__file__).parent))
from build_sfx import hit_ms  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
mp = ROOT / 'public' / 'audio' / 'manifest.json'
m = json.loads(mp.read_text())
for pack, entries in m['voice'].items():
    for key, e in entries.items():
        raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', str(ROOT / 'public' / e['file']), '-ac', '2', '-ar', '44100', '-f', 'wav', '-'],
                             capture_output=True, check=True).stdout
        x, _ = sf.read(io.BytesIO(raw))
        e['hitMs'] = hit_ms(np.asarray(x).T)
tmp = mp.with_suffix('.json.tmp')
tmp.write_text(json.dumps(m, ensure_ascii=False, indent=2) + '\n')
tmp.replace(mp)
print({p: [v['hitMs'] for v in list(e.values())[:6]] for p, e in m['voice'].items()})
