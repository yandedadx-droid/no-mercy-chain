export type Shape = 'confetti' | 'spark' | 'ring';
export interface Burst { x: number; y: number; colors: readonly string[]; count?: number; speed?: number; shape?: Shape; size?: number; life?: number }

interface Particle { x: number; y: number; vx: number; vy: number; age: number; life: number; size: number; spin: number; angle: number; color: string; shape: Shape }

export const DOPAMINE = { R: '#ff3b5c', Y: '#ffd21f', G: '#1fe07a', B: '#2f7bff' } as const;
const MAX = 420;

let canvas: HTMLCanvasElement | undefined;
let context: CanvasRenderingContext2D | null = null;
let frame = 0;
let last = 0;
const live: Particle[] = [];
const pool: Particle[] = [];

function reduced() {
  return document.querySelector('[data-reduced="true"]') !== null || matchMedia('(prefers-reduced-motion: reduce)').matches;
}
function light() { return document.querySelector('[data-quality="light"]') !== null; }

function ensureCanvas() {
  if (canvas?.isConnected) return true;
  canvas = document.createElement('canvas');
  canvas.className = 'particle-layer';
  canvas.setAttribute('aria-hidden', 'true');
  document.body.append(canvas);
  context = canvas.getContext('2d');
  resize();
  addEventListener('resize', resize);
  return !!context;
}
function resize() {
  if (!canvas) return;
  const ratio = Math.min(2, devicePixelRatio || 1);
  canvas.width = innerWidth * ratio; canvas.height = innerHeight * ratio;
  context?.setTransform(ratio, 0, 0, ratio, 0, 0);
}

export function burst({x, y, colors, count = 18, speed = 260, shape = 'confetti', size = 6, life = 700}: Burst) {
  if (typeof document === 'undefined' || reduced() || !ensureCanvas()) return;
  const n = Math.min(MAX - live.length, Math.round(count * (light() ? .5 : 1)));
  for (let i = 0; i < n; i++) {
    const p = pool.pop() ?? {} as Particle;
    const angle = shape === 'ring' ? (i / n) * Math.PI * 2 : Math.random() * Math.PI * 2;
    const v = shape === 'ring' ? speed : speed * (.35 + Math.random() * .75);
    Object.assign(p, {x, y, vx: Math.cos(angle) * v, vy: Math.sin(angle) * v - (shape === 'confetti' ? speed * .35 : 0),
      age: 0, life: life * (.7 + Math.random() * .5), size: size * (.6 + Math.random() * .8),
      spin: (Math.random() - .5) * 12, angle: Math.random() * Math.PI, color: colors[i % colors.length], shape});
    live.push(p);
  }
  if (!frame) { last = performance.now(); frame = requestAnimationFrame(step); }
}

export function burstAt(element: Element | null | undefined, options: Omit<Burst, 'x' | 'y'>) {
  if (!element) return;
  const r = element.getBoundingClientRect();
  if (!r.width && !r.height) return;
  burst({...options, x: r.left + r.width / 2, y: r.top + r.height / 2});
}

function step(now: number) {
  const dt = Math.min(.05, (now - last) / 1000);
  last = now;
  const c = context!;
  c.clearRect(0, 0, innerWidth, innerHeight);
  for (let i = live.length - 1; i >= 0; i--) {
    const p = live[i];
    p.age += dt * 1000;
    if (p.age >= p.life) { pool.push(p); live[i] = live[live.length - 1]; live.pop(); continue; }
    const drag = p.shape === 'ring' ? .9 : .96;
    p.vx *= drag; p.vy = p.vy * drag + (p.shape === 'confetti' ? 620 : 120) * dt;
    p.x += p.vx * dt; p.y += p.vy * dt; p.angle += p.spin * dt;
    const t = p.age / p.life, alpha = t < .15 ? t / .15 : 1 - (t - .15) / .85;
    c.globalAlpha = Math.max(0, alpha);
    c.fillStyle = c.strokeStyle = p.color;
    if (p.shape === 'confetti') {
      c.save(); c.translate(p.x, p.y); c.rotate(p.angle);
      c.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2 * (1 + Math.cos(p.angle * 2)) / 2 + 1);
      c.restore();
    } else if (p.shape === 'spark') {
      c.lineWidth = Math.max(1, p.size / 3); c.beginPath(); c.moveTo(p.x, p.y); c.lineTo(p.x - p.vx * .03, p.y - p.vy * .03); c.stroke();
    } else {
      c.beginPath(); c.arc(p.x, p.y, p.size * (1 - t * .5), 0, Math.PI * 2); c.fill();
    }
  }
  c.globalAlpha = 1;
  frame = live.length ? requestAnimationFrame(step) : 0;
  if (!live.length) c.clearRect(0, 0, innerWidth, innerHeight);
}

export function liveParticles() { return live.length; }
