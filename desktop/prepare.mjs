import { cpSync, existsSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const dist = join(here, '..', 'dist');
if (!existsSync(join(dist, 'index.html'))) throw new Error('Run npm run build in the repository root first.');
rmSync(join(here, 'game'), { recursive: true, force: true });
cpSync(dist, join(here, 'game'), { recursive: true });
console.log('copied dist into desktop/game');
