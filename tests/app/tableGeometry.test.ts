import { expect, it } from 'vitest';
import { numberMode, pickedBy, polygonClipPath, tableGeometry, TABLE_METRICS, vertex } from '../../src/ui/tableGeometry';
import type { LogEntry } from '../../src/app/eventLog';

it('T-030 seats you at the bottom vertex and the others clockwise around a regular polygon', () => {
  for (const n of [3, 4, 5, 6]) {
    const points = Array.from({length: n}, (_, k) => vertex(k, n));
    expect(points[0].x).toBeCloseTo(50); expect(points[0].y).toBeCloseTo(100);

    const side = (k: number) => Math.hypot(points[(k + 1) % n].x - points[k].x, points[(k + 1) % n].y - points[k].y);
    for (let k = 1; k < n; k++) expect(side(k)).toBeCloseTo(side(0));

    expect(points[1].x).toBeLessThan(50);
  }
});

it('T-030 counts the cards an opponent takes out of hand in the event being shown', () => {
  const card = {id: 1, kind: 'num', color: 'R', value: 3} as const;
  expect(pickedBy({type: 'cardPlayed', seat: 2, card, carry: null}, 2)).toBe(1);
  expect(pickedBy({type: 'cardPlayed', seat: 2, card, carry: card}, 2)).toBe(2);
  expect(pickedBy({type: 'cardPlayed', seat: 2, card, carry: null}, 1)).toBe(0);
  expect(pickedBy({type: 'discardedFromHand', seat: 1, cards: [card, card, card]}, 1)).toBe(3);
  expect(pickedBy({type: 'lastStandDiscarded', seat: 3, count: 4}, 3)).toBe(4);
  expect(pickedBy(undefined, 0)).toBe(0);
});

it('T-030 names the table state from the current turn only', () => {
  const entry = (event: object) => ({event, text: ''}) as unknown as LogEntry;
  expect(numberMode([entry({type: 'numberActivated', seat: 1, digit: 7})])).toBe('swap');
  expect(numberMode([entry({type: 'numberActivated', seat: 1, digit: 10})])).toBe('shuffle');
  expect(numberMode([entry({type: 'turnStarted', seat: 2, normalTurns: 3}), entry({type: 'numberActivated', seat: 1, digit: 7})])).toBeUndefined();
});

const stages = {
  '1280x720': {width: 657.8, height: 325.9},
  '1280x800': {width: 657.8, height: 391.4},
  '1920x1080': {width: 1170, height: 632.1},
} as const;

function overlaps(a: {left:number; top:number; width:number; height:number}, b: {left:number; top:number; width:number; height:number}) {
  return Math.min(a.left + a.width, b.left + b.width) - Math.max(a.left, b.left) > .5
    && Math.min(a.top + a.height, b.top + b.height) - Math.max(a.top, b.top) > .5;
}

it('T-036 builds a true regular polygon in pixels, you at the bottom and the others clockwise', () => {
  for (const [label, stage] of Object.entries(stages)) {
    for (const n of [3, 4, 5, 6]) {
      const geometry = tableGeometry(n, stage.width, stage.height);
      const points = geometry.points;
      const side = (k: number) => Math.hypot(points[(k + 1) % n].x - points[k].x, points[(k + 1) % n].y - points[k].y);
      const sides = points.map((_, k) => side(k));
      expect(Math.max(...sides) - Math.min(...sides), label + '/' + n + ' equal sides').toBeLessThanOrEqual(.5);
      expect(geometry.center.x, label + '/' + n + ' horizontal centre').toBeCloseTo(stage.width / 2, 4);
      expect(points[0].x, label + '/' + n + ' bottom x').toBeCloseTo(geometry.center.x, 4);
      expect(points[0].y, label + '/' + n + ' bottom y').toBeCloseTo(geometry.center.y + geometry.radius, 4);
      expect(points[0].y).toBeGreaterThan(Math.max(...points.slice(1).map(point => point.y)));

      const area = points.reduce((sum, point, k) => sum + point.x * points[(k + 1) % n].y - points[(k + 1) % n].x * point.y, 0) / 2;
      expect(area, label + '/' + n + ' clockwise').toBeGreaterThan(0);
      expect(points[1].x).toBeLessThan(geometry.center.x);
      expect(geometry.box.width).toBeCloseTo(geometry.radius * 2, 4);
      expect(geometry.box.height).toBeCloseTo(geometry.radius * 2, 4);
      expect(geometry.box.width).toBeLessThanOrEqual(stage.width + .01);
      expect(geometry.box.height).toBeLessThanOrEqual(stage.height + .01);
      expect(polygonClipPath(n).match(/,/g)?.length).toBe(n - 1);
    }
  }
});

it('T-036 keeps every seat clear of the others, the polygon centre and the stage edges', () => {
  for (const [label, stage] of Object.entries(stages)) {
    for (const n of [3, 4, 5, 6]) {
      const geometry = tableGeometry(n, stage.width, stage.height);
      const centre = {left: geometry.center.x - geometry.centerWidth / 2, top: geometry.center.y - geometry.centerHeight / 2,
        width: geometry.centerWidth, height: geometry.centerHeight};
      const margin = TABLE_METRICS.margin - .01;
      for (const [index, seat] of geometry.seats.entries()) {
        expect(seat.left, label + '/' + n + '/seat ' + index + ' inside left').toBeGreaterThanOrEqual(margin);
        expect(seat.top, label + '/' + n + '/seat ' + index + ' inside top').toBeGreaterThanOrEqual(margin);
        expect(seat.left + seat.width, label + '/' + n + '/seat ' + index + ' inside right').toBeLessThanOrEqual(stage.width - margin);
        expect(seat.top + seat.height, label + '/' + n + '/seat ' + index + ' inside bottom').toBeLessThanOrEqual(stage.height - margin);
        expect(overlaps(seat, centre), label + '/' + n + '/seat ' + index + ' clear of centre').toBe(false);
        expect(Math.hypot(seat.center.x - geometry.center.x, seat.center.y - geometry.center.y),
          label + '/' + n + '/seat ' + index + ' outside polygon').toBeGreaterThan(geometry.radius + TABLE_METRICS.seatGap - .01);
        for (const other of geometry.seats.slice(index + 1)) {
          expect(overlaps(seat, other), label + '/' + n + '/seats ' + index + ' collide').toBe(false);
        }
      }

      expect(geometry.you.x).toBeCloseTo(geometry.center.x, 4);
      expect(geometry.you.y).toBeCloseTo(geometry.center.y + geometry.radius, 4);
      expect(geometry.you.y + TABLE_METRICS.youHeight / 2).toBeLessThanOrEqual(stage.height - margin);
    }
  }
});
