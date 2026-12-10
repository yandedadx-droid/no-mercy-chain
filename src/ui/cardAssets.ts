export const cardKeys = [
  'r0', 'r1', 'r2', 'r3', 'r4', 'r5', 'r6', 'r7', 'r8', 'r9', 'r10',
  'r-counter', 'r-ban', 'r-dodge', 'r-d2', 'r-d4', 'r-discard',
  'y0', 'y1', 'y2', 'y3', 'y4', 'y5', 'y6', 'y7', 'y8', 'y9', 'y10',
  'y-counter', 'y-ban', 'y-dodge', 'y-d2', 'y-d4', 'y-discard',
  'g0', 'g1', 'g2', 'g3', 'g4', 'g5', 'g6', 'g7', 'g8', 'g9', 'g10',
  'g-counter', 'g-ban', 'g-dodge', 'g-d2', 'g-d4', 'g-discard',
  'b0', 'b1', 'b2', 'b3', 'b4', 'b5', 'b6', 'b7', 'b8', 'b9', 'b10',
  'b-counter', 'b-ban', 'b-dodge', 'b-d2', 'b-d4', 'b-discard',
  'w-d6', 'w-d10', 'w-parry4', 'w-parry8', 'w-verdict', 'w-discard', 'w-laststand', 'w-deatheye',
  'back', 'coin-mercy', 'coin-malice',
] as const;

export type CardKey = (typeof cardKeys)[number];

export function cardUrl(key: CardKey): string {
  return `${import.meta.env.BASE_URL}cards/${key}.jpg`;
}

export function warmCardFaces(first:readonly string[]) {
  const queue = [...new Set([...first,...cardKeys])];
  let active = true;
  let frame = 0;
  async function batch() {
    const next = queue.splice(0,4);
    await Promise.allSettled(next.map(key => {
      const image = new Image();
      image.decoding = 'async';
      image.src = import.meta.env.BASE_URL + 'cards/' + key + '.jpg';
      return image.decode();
    }));
    if (active && queue.length) frame = requestAnimationFrame(() => void batch());
  }
  frame = requestAnimationFrame(() => void batch());
  return () => { active = false; cancelAnimationFrame(frame); };
}
