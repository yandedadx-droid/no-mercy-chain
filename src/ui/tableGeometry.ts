import type { GameEvent } from '../app';
import type { LogEntry } from '../app/eventLog';

export function vertex(k:number, n:number) {
  const a = (90 + k * 360 / n) * Math.PI / 180;
  return {x: 50 + 50 * Math.cos(a), y: 50 + 50 * Math.sin(a)};
}
export function polygonPoints(n:number) {
  return Array.from({length:n}, (_, k) => vertex(k, n)).map(({x, y}) => x.toFixed(2) + ',' + y.toFixed(2)).join(' ');
}

export function polygonClipPath(n:number) {
  return 'polygon(' + Array.from({length:n}, (_, k) => vertex(k, n))
    .map(({x, y}) => x.toFixed(4) + '% ' + y.toFixed(4) + '%').join(', ') + ')';
}

export const TABLE_METRICS = {
  seatWidth: 128,
  seatHeight: 80,
  seatGap: 8,
  youWidth: 66,
  youHeight: 20,
  margin: 5,
} as const;

export interface TablePoint {x:number; y:number}
export interface TableRect {left:number; top:number; width:number; height:number}
export interface SeatPlacement extends TableRect {center:TablePoint}
export interface TableGeometry {

  n: number;

  width: number;
  height: number;
  radius: number;
  inradius: number;
  center: TablePoint;

  points: TablePoint[];

  box: TableRect;

  seats: SeatPlacement[];

  you: TablePoint;

  centerWidth: number;

  centerHeight: number;
}

function directions(n:number) {
  return Array.from({length:n}, (_, k) => {
    const a = (90 + k * 360 / n) * Math.PI / 180;
    return {x:Math.cos(a), y:Math.sin(a)};
  });
}

export function tableGeometry(n:number, width:number, height:number): TableGeometry {
  const count = Math.max(3, Math.round(n));
  const {seatWidth, seatHeight, seatGap, youWidth, youHeight, margin} = TABLE_METRICS;
  const halfSeatW = seatWidth / 2, halfSeatH = seatHeight / 2;
  const dirs = directions(count);
  const safeWidth = Math.max(1, width - margin * 2);
  const safeHeight = Math.max(1, height - margin * 2);

  function extent(r:number) {
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    const include = (left:number, top:number, right:number, bottom:number) => {
      if (left < minX) minX = left;
      if (right > maxX) maxX = right;
      if (top < minY) minY = top;
      if (bottom > maxY) maxY = bottom;
    };
    for (let k = 0; k < count; k++) {
      const {x, y} = dirs[k];
      include(r * x, r * y, r * x, r * y);
      if (k === 0) continue;

      const support = Math.abs(x) * halfSeatW + Math.abs(y) * halfSeatH;
      const cx = r * x + x * (seatGap + support);
      const cy = r * y + y * (seatGap + support);
      include(cx - halfSeatW, cy - halfSeatH, cx + halfSeatW, cy + halfSeatH);
    }

    include(-youWidth / 2, r - youHeight / 2, youWidth / 2, r + youHeight / 2);
    return {minX, maxX, minY, maxY, width:maxX - minX, height:maxY - minY};
  }

  let low = 0, high = Math.max(0, Math.min(safeWidth, safeHeight) / 2);
  for (let step = 0; step < 36; step++) {
    const middle = (low + high) / 2;
    const box = extent(middle);
    if (box.width <= safeWidth && box.height <= safeHeight) low = middle;
    else high = middle;
  }
  const radius = Math.max(12, low);
  const bounds = extent(radius);
  const cx = width / 2;

  const cy = margin + (height - margin * 2 - bounds.height) / 2 - bounds.minY;

  const points = dirs.map(({x, y}) => ({x:cx + radius * x, y:cy + radius * y}));
  const seats = dirs.slice(1).map(({x, y}) => {
    const support = Math.abs(x) * halfSeatW + Math.abs(y) * halfSeatH;
    const center = {x:cx + radius * x + x * (seatGap + support), y:cy + radius * y + y * (seatGap + support)};
    return {left:center.x - halfSeatW, top:center.y - halfSeatH, width:seatWidth, height:seatHeight, center};
  });

  const polygonWidth = Math.max(...points.map(point => point.x)) - Math.min(...points.map(point => point.x));
  const centerHeight = Math.max(120, Math.min(200, height - margin * 2 - 24));

  let clearance = polygonWidth;
  for (const seat of seats) {
    const vertical = Math.abs(seat.center.y - cy) < centerHeight / 2 + seat.height / 2 + 6;
    if (vertical) clearance = Math.min(clearance, Math.abs(seat.center.x - cx) - seat.width / 2 - 6);
  }
  const centerWidth = Math.max(140, Math.min(320, polygonWidth - 10, clearance * 2));

  return {
    n: count, width, height, radius, inradius: radius * Math.cos(Math.PI / count),
    center: {x:cx, y:cy}, points,
    box: {left:cx - radius, top:cy - radius, width:radius * 2, height:radius * 2},
    seats, you: {x:cx, y:cy + radius}, centerWidth, centerHeight,
  };
}

export function pickedBy(e: GameEvent | undefined, seat: number) {
  if (!e || !('seat' in e) || e.seat !== seat) return 0;
  switch (e.type) {
    case 'cardPlayed': return e.carry ? 2 : 1;
    case 'discardedFromHand': return e.cards.length;
    case 'lastStandDiscarded': return e.count;
    case 'duelCancelled': case 'duelModeFlipped': case 'shuffleVetoChanged': case 'shuffleOptOut': return 1;
    default: return 0;
  }
}
export type TableMode = 'normal' | 'chain' | 'duel' | 'shuffle' | 'swap' | 'kill';
export function numberMode(log: readonly LogEntry[]): TableMode | undefined {
  for (const {event} of log) {
    if (event.type === 'turnStarted') return undefined;
    if (event.type === 'numberActivated') return event.digit === 7 ? 'swap' : event.digit === 10 ? 'shuffle' : 'duel';
  }
}
