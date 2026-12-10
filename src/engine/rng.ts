import type { RngState } from './types';

const UINT32_RANGE = 0x1_0000_0000;
const SPLITMIX_INCREMENT = 0x9e37_79b9;

function splitmix32(seed: number): RngState {
  let state = seed >>> 0;
  const values: number[] = [];
  for (let index = 0; index < 4; index += 1) {
    state = (state + SPLITMIX_INCREMENT) >>> 0;
    let mixed = state;
    mixed = Math.imul(mixed ^ (mixed >>> 16), 0x21f0_aaad) >>> 0;
    mixed = Math.imul(mixed ^ (mixed >>> 15), 0x735a_2d97) >>> 0;
    values.push((mixed ^ (mixed >>> 15)) >>> 0);
  }
  return values as RngState;
}

export function createRng(seed: number): RngState {
  return splitmix32(seed);
}

export function nextRandom(rng: RngState): number {
  let [a, b, c, d] = rng;
  const t = (a + b + d) >>> 0;
  d = (d + 1) >>> 0;
  a = (b ^ (b >>> 9)) >>> 0;
  b = (c + (c << 3)) >>> 0;
  c = ((c << 21) | (c >>> 11)) >>> 0;
  c = (c + t) >>> 0;
  rng[0] = a;
  rng[1] = b;
  rng[2] = c;
  rng[3] = d;
  return t / UINT32_RANGE;
}

export function shuffle<T>(items: T[], rng: RngState): T[] {
  for (let index = items.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(nextRandom(rng) * (index + 1));
    [items[index], items[swapIndex]] = [items[swapIndex], items[index]];
  }
  return items;
}
