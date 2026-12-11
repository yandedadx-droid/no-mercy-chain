import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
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
const svg = (name, sw) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"><path d="${icons[name]}"/></svg>`;

const INK = '#211936';
const PAPER = '#fffcf4';
const SUIT = { r: ['#ff4d4f', '#c8102e'], y: ['#ffc928', '#e89a00'], g: ['#2ecc71', '#0f8a43'], b: ['#2f80ff', '#1546c9'], w: ['#2b2540', '#16122a'] };
const FOUR = `conic-gradient(from -30deg, #ff4d4f 0 25%, #ffc928 0 50%, #2ecc71 0 75%, #2f80ff 0)`;
const ICON_OF = { counter: 'counter', ban: 'lock', dodge: 'shield', discard: 'cards', verdict: 'palette',
  deatheye: 'eye', laststand: 'kill' };
const LEGEND = new Set(['deatheye', 'laststand']);

const fonts = `@font-face{font-family:Title;src:url('${font('SmileySans-Oblique.subset.woff2')}') format('woff2')}`;

function inkIcon(name, size, fill, outline = 4.4, line = 2.3) {
  return `<span class="ink" style="width:${size}px;height:${size}px"><b style="color:${INK}">${svg(name, outline)}</b><em style="color:${fill}">${svg(name, line)}</em></span>`;
}

function face({ suit, kind, n }) {
  const [base, deep] = SUIT[suit];
  const wild = suit === 'w';
  const legend = LEGEND.has(kind);
  const label = kind === 'num' ? String(n) : /^d\d+$/.test(kind) ? '+' + kind.slice(1) : /^parry/.test(kind) ? '+' + kind.slice(5) : '';
  const icon = ICON_OF[kind] ?? (/^parry/.test(kind) ? 'counter' : null);
  const fill = wild ? PAPER : base;
  const ul = label === '6' || label === '9' ? ' ul' : '';
  const size = label.length > 2 ? 'l3' : label.length > 1 ? 'l2' : 'l1';
  const centre = label
    ? `<div class="n ${size}${ul}">${label}</div>${icon ? `<div class="sub">${inkIcon(icon, 54, fill)}</div>` : ''}`
    : `<div class="i">${inkIcon(icon, 150, fill, 4.2, 2.2)}</div>`;
  const corner = label ? `<span class="k-t ${size}${ul}">${label}</span>` : inkIcon(icon, 58, PAPER);
  const panel = legend
    ? `radial-gradient(#00000030 1.2px,transparent 1.6px) 0 0/9px 9px, repeating-conic-gradient(from 0deg at 50% 50%, #ffd166 0 8deg, #f59e0b 8deg 16deg)`
    : `radial-gradient(#00000026 1.2px,transparent 1.6px) 0 0/9px 9px, linear-gradient(160deg, ${base}, ${deep})`;
  return `<style>${fonts}
.c{position:relative;width:330px;height:512px;overflow:hidden;background:${PAPER}}
.p{position:absolute;inset:12px;border-radius:18px;border:4px solid ${INK};overflow:hidden;background:${panel}}
.ov{position:absolute;left:50%;top:50%;width:230px;height:330px;margin:-165px 0 0 -115px;border-radius:50%;
  background:${wild ? FOUR : PAPER};border:4px solid ${INK};transform:rotate(28deg);box-shadow:6px 6px 0 ${INK}}
.n{position:absolute;inset:0;display:grid;place-items:center;font-family:Title;line-height:1;color:${fill};
  -webkit-text-stroke:7px ${INK};paint-order:stroke fill;text-shadow:7px 7px 0 ${INK}}
.n.l1{font-size:200px}.n.l2{font-size:142px;letter-spacing:-.04em}.n.l3{font-size:108px;letter-spacing:-.05em}
.ul{text-decoration:underline;text-decoration-thickness:.07em;text-underline-offset:.08em;text-decoration-color:currentColor}
.sub{position:absolute;left:50%;top:64%;transform:translateX(-50%)}
.i{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%)}
.ink{position:relative;display:block}.ink b,.ink em{position:absolute;inset:0}.ink b{transform:translate(3px,3px)}.ink svg{width:100%;height:100%}
.k{position:absolute;left:22px;top:20px;z-index:2}.k.f{left:auto;top:auto;right:22px;bottom:20px;transform:rotate(180deg)}
.k-t{display:block;font-family:Title;line-height:1;color:${PAPER};-webkit-text-stroke:6px ${INK};paint-order:stroke fill;text-shadow:4px 4px 0 ${INK}}
.k-t.l1{font-size:78px}.k-t.l2{font-size:60px;letter-spacing:-.04em}.k-t.l3{font-size:46px;letter-spacing:-.05em}
</style><div class="c"><div class="p"></div><div class="ov"></div>${centre}<div class="k">${corner}</div><div class="k f">${corner}</div></div>`;
}

function back() {
  return `<style>${fonts}
.c{position:relative;width:330px;height:512px;overflow:hidden;background:${PAPER}}
.p{position:absolute;inset:12px;border-radius:18px;border:4px solid ${INK};overflow:hidden;
  background:radial-gradient(#ffffff22 1.4px,transparent 1.8px) 0 0/10px 10px, repeating-conic-gradient(from 0deg at 50% 50%, #2b2540 0 9deg, #1d1832 9deg 18deg)}
.ov{position:absolute;left:50%;top:50%;width:220px;height:320px;margin:-160px 0 0 -110px;border-radius:50%;background:${FOUR};
  border:5px solid ${INK};transform:rotate(28deg);box-shadow:7px 7px 0 ${INK}}
.i{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%)}
.ink{position:relative;display:block}.ink b,.ink em{position:absolute;inset:0}.ink b{transform:translate(4px,4px)}.ink svg{width:100%;height:100%}
</style><div class="c"><div class="p"></div><div class="ov"></div><div class="i">${inkIcon('sparkle', 150, PAPER, 4, 2.2)}</div></div>`;
}

function coin(kind) {
  const tone = kind === 'mercy' ? ['#ffd166', '#f59e0b'] : ['#c084fc', '#6d28d9'];
  return `<style>
.c{position:relative;width:459px;height:450px;overflow:hidden;background:${PAPER}}
.d{position:absolute;left:24px;top:16px;width:400px;height:400px;border-radius:50%;border:8px solid ${INK};box-shadow:10px 10px 0 ${INK};
  background:radial-gradient(#00000026 1.6px,transparent 2px) 0 0/12px 12px, radial-gradient(70% 70% at 30% 25%, ${tone[0]}, ${tone[1]});display:grid;place-items:center}
.ink{position:relative;display:block}.ink b,.ink em{position:absolute;inset:0}.ink b{transform:translate(5px,5px)}.ink svg{width:100%;height:100%}
</style><div class="c"><div class="d">${inkIcon(kind, 260, PAPER, 3.4, 1.8)}</div></div>`;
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
  writeFileSync(tmp, `<!doctype html><meta charset="utf-8"><body style="margin:0">${html}</body>`);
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
unlinkSync(tmp);
console.log('rendered into', out);
