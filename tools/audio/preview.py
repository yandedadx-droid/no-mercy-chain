import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
manifest = json.loads((ROOT / 'public' / 'audio' / 'manifest.json').read_text())
template = (Path(__file__).parent / 'preview_template.html').read_text(encoding='utf-8')
(ROOT / 'public' / 'audio' / 'preview.html').write_text(template.replace('__MANIFEST__', json.dumps(manifest, ensure_ascii=False)), encoding='utf-8')
print('preview.html:', len(manifest['stations']), 'stations,', len(manifest['sfx']['alloy']), 'sfx keys,', len(manifest['voice']['alloy']), 'voice keys')
