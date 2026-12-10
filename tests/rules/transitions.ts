import { expect } from 'vitest';
import type { Card, GameEvent, GameSnapshot } from '../../src/engine';

const ids = (cards: readonly Card[]) => cards.map(card => card.id);

export function transitionChecks() {
  let before: GameSnapshot | undefined;
  let packetSize = 0;
  let high = true;
  let duelWinner = -1;
  let reflectedBy: number | null = null;
  return (seed: number, event: GameEvent, after: GameSnapshot) => {
    const context = 'seed=' + seed + ', turn=' + after.normalTurns + ', event=' + event.type;
    if (event.type === 'gameStarted') before = undefined;
    switch (event.type) {
      case 'deathEyeUsed': {
        const topFirst = [...after.drawPile].reverse().slice(0, event.count);
        expect(ids(topFirst), context).toEqual(ids(event.privateTo!.returned));
        expect(event.privateTo!.drawn, context).toHaveLength(event.count);
        break;
      }
      case 'duelStarted': high = true; break;
      case 'duelModeFlipped':
        high = !high;
        expect(event.card.kind, context).toBe('counter');
        expect(event.high, context).toBe(high);
        break;
      case 'duelRevealed': {
        const a = event.actorCard?.value ?? 0, b = event.targetCard?.value ?? 0;
        duelWinner = (high ? a > b : a < b) ? event.seat : event.target;
        break;
      }
      case 'duelResult': expect(event.winner, context).toBe(duelWinner); break;
      case 'swapDone': {
        const people = before!.seats.map(s => s.person);
        [people[event.seat], people[event.target]] = [people[event.target], people[event.seat]];
        expect(after.seats.map(s => s.person), context).toEqual(people);
        expect(after.persons, context).toEqual(before!.persons);
        expect(after.seats.map(s => ids(s.hand)), context).toEqual(before!.seats.map(s => ids(s.hand)));
        break;
      }
      case 'shuffleDone': {
        const pooled = (state: GameSnapshot) => event.seats.flatMap(s => ids(state.seats[s].hand)).sort();
        expect(pooled(after), context).toEqual(pooled(before!));
        for (const [seat, player] of after.seats.entries()) {
          expect(player.hand.length, context).toBe(before!.seats[seat].hand.length);
          if (!event.seats.includes(seat)) expect(player.hand, context).toEqual(before!.seats[seat].hand);
        }
        break;
      }
      case 'discardedFromHand': {
        const top = after.discardPile.at(-1)!;
        expect(top.id, context).toBe(before!.discardPile.at(-1)!.id);
        expect(event.cards.every(c => c.color === after.currentColor), context).toBe(true);
        break;
      }
      case 'backlash': reflectedBy = event.from; break;
      case 'killMoment': packetSize = event.count; break;
      case 'saveRevealed': reflectedBy = null; break;
      case 'coinMoved':
        if (event.reason === 'backlash') {
          const actor = event.from;
          if (typeof actor !== 'number') throw new Error(context + ': missing backlash actor');
          expect(after.seats[actor].hand, context).toEqual(before!.seats[actor].hand);
          expect(after.drawPile.slice(0, packetSize), context).toEqual(before!.pendingCards.slice(-packetSize));
          expect(after.publicPool, context).toBe(before!.publicPool + 1);
          reflectedBy = null;
        }
        break;
      case 'eliminated': {
        if (reflectedBy !== null) expect(event.lastAdder, context).toBe(reflectedBy);
        reflectedBy = null;
        const returned = [...before!.seats[event.seat].hand, ...before!.pendingCards.slice(-packetSize)];
        expect(ids(after.drawPile.slice(0, returned.length)).sort(), context).toEqual(ids(returned).sort());
        break;
      }
      case 'reshuffled':
        expect(after.discardPile, context).toEqual(before!.discardPile.slice(-1));
        expect(ids(after.drawPile).sort(), context).toEqual(ids(before!.discardPile.slice(0, -1)).sort());
        break;
    }
    before = after;
  };
}
