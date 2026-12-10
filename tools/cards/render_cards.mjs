import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const require = createRequire(join(root, 'package.json'));
const { chromium } = require('playwright');
const out = resolve(process.argv[2] ?? join(root, 'public/cards'));
const only = process.argv[3] ? new Set(process.argv[3].split(',')) : null;
mkdirSync(out, { recursive: true });

const iconSource = readFileSync(join(root, 'src/ui/icons/Icon.tsx'), 'utf8');
const icons = Object.fromEntries([...iconSource.matchAll(/([a-zA-Z]+):'([^']+)'/g)].map((m) => [m[1], m[2]]));
const font = (f) => pathToFileURL(join(root, 'public/fonts', f)).href;

const SUITS = {
  r: { base: '#ff3b30', deep: '#b3121f', light: '#ff8a80' },
  y: { base: '#ffcc00', deep: '#c78a00', light: '#fff0a6' },
  g: { base: '#34c759', deep: '#14823a', light: '#a8f0bb' },
  b: { base: '#0a84ff', deep: '#0447a8', light: '#8fc6ff' },
};
const WILD = { base: '#2c2c3a', deep: '#0e0e16', light: '#5a5a78' };
const CATEGORY = {
  attack: { shape: 'polygon(50% 0, 100% 100%, 0 100%)' },
  defence: { shape: 'polygon(50% 0, 100% 22%, 88% 78%, 50% 100%, 12% 78%, 0 22%)' },
  control: { shape: 'polygon(50% 0, 100% 50%, 50% 100%, 0 50%)' },
  legend: { shape: 'polygon(50% 0, 62% 36%, 100% 38%, 70% 60%, 81% 100%, 50% 76%, 19% 100%, 30% 60%, 0 38%, 38% 36%)' },
};

const ICON_OF = { counter: 'counter', ban: 'lock', dodge: 'shield', discard: 'cards', verdict: 'palette',
  deatheye: 'eye', laststand: 'kill', parry4: 'counter', parry8: 'counter' };
const CATEGORY_OF = { d2: 'attack', d4: 'attack', d6: 'attack', d10: 'attack', counter: 'defence', dodge: 'defence',
  parry4: 'defence', parry8: 'defence', ban: 'control', discard: 'control', verdict: 'control', deatheye: 'legend', laststand: 'legend' };

function svg(name, stroke = 2.1) {
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round"><path d="${icons[name]}"/></svg>`;
}

function face(spec) {
  const { suit, kind, n, key } = spec;
  const pal = suit === 'w' ? WILD : SUITS[suit];
  const category = CATEGORY_OF[kind];
  const label = kind === 'num' ? String(n) : /^d\d+$/.test(kind) ? '+' + kind.slice(1) : /^parry/.test(kind) ? '+' + kind.slice(5) : '';
  const icon = ICON_OF[kind];
  const underline = label === '6' || label === '9';
  const giant = label
    ? `<div class="giant num ${label.length > 2 ? 'long' : label.length > 1 ? 'mid' : ''}${underline ? ' ul' : ''}">${label}</div>`
    : `<div class="giant icon">${svg(icon, 1.7)}</div>`;
  const chip = (cls) => `<div class="chip ${cls}">${label ? `<b class="${underline ? 'ul' : ''}">${label}</b>` : svg(icon, 2.4)}${icon && label ? `<i>${svg(icon, 2.6)}</i>` : ''}</div>`;
  const cat = category ? `<div class="cat ${category}"><span></span></div>` : '';
  const aurora = suit === 'w'
    ? `radial-gradient(60% 45% at 20% 18%, #ff3b30cc, transparent 70%), radial-gradient(55% 45% at 85% 30%, #ffcc00b3, transparent 70%), radial-gradient(60% 50% at 25% 85%, #34c759b3, transparent 70%), radial-gradient(60% 50% at 88% 82%, #0a84ffcc, transparent 70%)`
    : `radial-gradient(80% 60% at 18% 12%, ${pal.light}, transparent 62%), radial-gradient(70% 60% at 92% 96%, ${pal.deep}, transparent 70%)`;
  const legend = category === 'legend';
  return `<!doctype html><html><head><meta charset="utf-8"><style>
@font-face { font-family: Num; src: url('${font('NotoSansSC.subset.woff2')}') format('woff2'); font-weight: 100 900; }
html, body { margin: 0; width: 330px; height: 512px; overflow: hidden; background: ${pal.deep}; }
.card { position: relative; width: 330px; height: 512px; overflow: hidden; isolation: isolate;
  background: ${aurora}, linear-gradient(155deg, ${pal.base}, ${pal.deep}); }
.card::before { content: ''; position: absolute; inset: 0; opacity: .22; mix-blend-mode: overlay;
  background: repeating-linear-gradient(115deg, #fff 0 1px, transparent 1px 7px); }
.giant { position: absolute; color: #fff; z-index: 1; }
.giant.num { right: -18px; bottom: -66px; font: 900 400px/1 Num; letter-spacing: -.07em;
  background: linear-gradient(170deg, #fff 30%, ${suit === 'w' ? '#d9d9ff' : pal.light} 100%); -webkit-background-clip: text; color: transparent;
  filter: drop-shadow(0 18px 24px rgba(0,0,0,.35)) drop-shadow(0 0 1px rgba(255,255,255,.6)); }
.giant.num.mid { font-size: 210px; right: auto; left: 10px; bottom: 92px; letter-spacing: -.06em; padding-right: .1em; }
.giant.num.long { font-size: 150px; right: auto; left: 8px; bottom: 100px; letter-spacing: -.06em; padding-right: .1em; }

.giant.icon { right: -70px; bottom: -40px; width: 400px; height: 400px; color: #fff;
  filter: drop-shadow(0 18px 24px rgba(0,0,0,.35)); opacity: .96; }
.giant.icon svg { width: 100%; height: 100%; }
.chip { position: absolute; z-index: 3; left: 14px; top: 14px; width: 112px; height: 132px; border-radius: 26px;
  display: grid; place-items: center; align-content: center; gap: 2px;
  background: linear-gradient(160deg, rgba(255,255,255,.62), rgba(255,255,255,.28));
  backdrop-filter: blur(14px) saturate(180%); -webkit-backdrop-filter: blur(14px) saturate(180%);
  box-shadow: inset 1.5px 1.5px 0 rgba(255,255,255,.95), inset -1px -1px 0 rgba(255,255,255,.35), 0 10px 22px rgba(0,0,0,.25); }
.chip b { font: 900 ${label.length > 2 ? 48 : label.length > 1 ? 60 : 78}px/1 Num; letter-spacing: -.05em; color: ${suit === 'w' ? '#1c1c28' : pal.deep}; position: relative; }
.chip b.ul::after { content: ''; position: absolute; left: 10%; right: 10%; bottom: -6px; height: 6px; border-radius: 3px; background: currentColor; }
.chip > svg { width: 70px; height: 70px; color: ${suit === 'w' ? '#1c1c28' : pal.deep}; }
.chip i { width: 30px; height: 30px; color: ${suit === 'w' ? '#1c1c28' : pal.deep}; opacity: .8; }
.chip i svg { width: 100%; height: 100%; }
.chip.flip { left: auto; top: auto; right: 14px; bottom: 14px; transform: rotate(180deg); width: 64px; height: 76px; border-radius: 18px; }
.chip.flip b { font-size: ${label.length > 2 ? 26 : label.length > 1 ? 32 : 42}px; }
.chip.flip > svg { width: 40px; height: 40px; }
.chip.flip i { display: none; }
.cat { position: absolute; z-index: 3; right: 16px; top: 16px; width: 42px; height: 42px; border-radius: 50%;
  display: grid; place-items: center; background: rgba(255,255,255,.3); backdrop-filter: blur(10px);
  box-shadow: inset 1px 1px 0 rgba(255,255,255,.9), 0 6px 14px rgba(0,0,0,.25); }
.cat span { width: 22px; height: 22px; background: ${legend ? '#ffd166' : '#fff'}; clip-path: ${category ? CATEGORY[category].shape : 'none'}; }
.rim { position: absolute; inset: 0; z-index: 4; border-radius: 0; pointer-events: none;
  box-shadow: inset 0 0 0 ${legend ? 7 : 3}px ${legend ? '#ffd166' : 'rgba(255,255,255,.55)'}, inset 0 0 40px rgba(255,255,255,.18); }
</style></head><body><div class="card">${giant}${chip('')}${chip('flip')}${cat}<div class="rim"></div></div></body></html>`;
}

function back() {
  return `<!doctype html><html><head><meta charset="utf-8"><style>
html, body { margin: 0; width: 330px; height: 512px; overflow: hidden; background: #0e0e16; }
.card { position: relative; width: 330px; height: 512px; overflow: hidden;
  background: radial-gradient(60% 45% at 20% 18%, #ff3b30, transparent 70%), radial-gradient(55% 45% at 85% 30%, #ffcc00, transparent 70%),
    radial-gradient(60% 50% at 20% 85%, #34c759, transparent 70%), radial-gradient(60% 50% at 88% 82%, #0a84ff, transparent 70%), #14141f; }
.card::before { content: ''; position: absolute; inset: 0; opacity: .25; mix-blend-mode: overlay;
  background: repeating-linear-gradient(115deg, #fff 0 1px, transparent 1px 7px); }
.lens { position: absolute; left: 35px; right: 35px; top: 116px; height: 280px; border-radius: 140px;
  background: linear-gradient(160deg, rgba(255,255,255,.5), rgba(255,255,255,.12)); backdrop-filter: blur(22px) saturate(180%);
  box-shadow: inset 2px 2px 0 rgba(255,255,255,.9), inset -1px -1px 0 rgba(255,255,255,.3), 0 20px 40px rgba(0,0,0,.35);
  display: grid; place-items: center; }
.lens svg { width: 150px; height: 150px; color: #fff; filter: drop-shadow(0 6px 10px rgba(0,0,0,.3)); }
.rim { position: absolute; inset: 0; box-shadow: inset 0 0 0 3px rgba(255,255,255,.55); }
</style></head><body><div class="card"><div class="lens">${svg('sparkle', 1.6)}</div><div class="rim"></div></div></body></html>`;
}

function coin(kind) {
  const tone = kind === 'mercy' ? ['#ffd166', '#f59e0b'] : ['#c084fc', '#6d28d9'];
  return `<!doctype html><html><head><meta charset="utf-8"><style>
html, body { margin: 0; width: 459px; height: 450px; overflow: hidden; background: #f2f2f7; }
.c { position: absolute; left: 14px; top: 10px; width: 430px; height: 430px; border-radius: 50%;
  background: radial-gradient(70% 70% at 30% 25%, ${tone[0]}, ${tone[1]}); display: grid; place-items: center;
  box-shadow: inset 4px 4px 0 rgba(255,255,255,.7), inset -6px -8px 20px rgba(0,0,0,.25), 0 16px 30px rgba(0,0,0,.25); }
.c svg { width: 300px; height: 300px; color: #fff; filter: drop-shadow(0 8px 12px rgba(0,0,0,.3)); }
</style></head><body><div class="c">${svg(kind, 1.6)}</div></body></html>`;
}

const specs = [];
for (const suit of 'rygb') {
  for (let n = 0; n <= 10; n++) specs.push({ key: `${suit}${n}`, suit, kind: 'num', n });
  for (const kind of ['counter', 'ban', 'dodge', 'd2', 'd4', 'discard']) specs.push({ key: `${suit}-${kind}`, suit, kind });
}
for (const kind of ['d6', 'd10', 'parry4', 'parry8', 'verdict', 'discard', 'laststand', 'deatheye']) specs.push({ key: `w-${kind}`, suit: 'w', kind });

const browser = await chromium.launch();
const tmp = join(out, '.render.html');
async function shoot(html, file, w, h) {
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  writeFileSync(tmp, html);
  await page.goto(pathToFileURL(tmp).href);
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: file, type: 'jpeg', quality: 92 });
  await page.close();
}
for (const spec of specs) if (!only || only.has(spec.key)) await shoot(face(spec), join(out, `${spec.key}.jpg`), 330, 512);
if (!only || only.has('back')) await shoot(back(), join(out, 'back.jpg'), 330, 512);
if (!only || only.has('coin-mercy')) await shoot(coin('mercy'), join(out, 'coin-mercy.jpg'), 459, 450);
if (!only || only.has('coin-malice')) await shoot(coin('malice'), join(out, 'coin-malice.jpg'), 459, 450);
await browser.close();
const { unlinkSync } = await import('node:fs');
unlinkSync(tmp);
console.log('rendered into', out);
