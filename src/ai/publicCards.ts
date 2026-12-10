import type { GameEvent } from '../engine/events';
import type { Card, Seat } from '../engine/types';

export interface PublicCards {
  readonly discard: readonly Card[];
  readonly hands: ReadonlyMap<Seat, readonly Card[]>;
}

export class PublicCardHistory {
  private readonly discarded = new Map<number, Card>();
  private readonly hands = new Map<Seat, Card[]>();
  private packet: Card[] = [];
  private top?: Card;

  readonly current = (): PublicCards => ({discard: [...this.discarded.values()], hands: this.hands});

  private discard(seat: Seat, cards: readonly Card[]) {
    for (const card of cards) this.discarded.set(card.id, card);
    const known = this.hands.get(seat);
    if (known) this.hands.set(seat, known.filter(c => !this.discarded.has(c.id)));
  }

  observe(event: GameEvent, tableTop?: Card) {
    switch (event.type) {
      case 'gameStarted':
        this.discarded.clear();
        this.hands.clear();
        this.packet = [];
        this.top = tableTop;
        if (tableTop) this.discarded.set(tableTop.id, tableTop);
        break;
      case 'cardPlayed':
        this.top = event.carry ?? event.card;
        this.discard(event.seat, event.carry ? [event.card, event.carry] : [event.card]);

        if (event.card.kind === 'deathEye') {
          if (event.carry?.kind === 'num' && event.carry.value === 7) this.hands.clear();
          else this.hands.delete(event.seat);
        }
        break;
      case 'discardedFromHand': this.discard(event.seat, event.cards); break;
      case 'saveRevealed':
      case 'duelCancelled':
      case 'shuffleOptOut':
      case 'shuffleVetoChanged':
      case 'swapBounced': this.discard(event.seat, [event.card]); break;
      case 'flipped': this.packet.push(event.card); break;
      case 'chainEnded':
        if (event.taker !== null && this.packet.length) {
          this.hands.set(event.taker, [...(this.hands.get(event.taker) ?? []), ...this.packet]);
        }
        this.packet = [];
        break;
      case 'mercyUsed':
        if (event.backlash) this.packet = [];
        else this.hands.delete(event.seat);
        break;
      case 'eliminated':
        this.packet = [];
        this.hands.delete(event.seat);
        break;
      case 'duelPicked':
      case 'deathEyeUsed':
      case 'lastStandDiscarded': this.hands.delete(event.seat); break;
      case 'swapCancelled': this.hands.clear(); break;
      case 'shuffleDone':
        for (const seat of event.seats) this.hands.delete(seat);
        break;
      case 'reshuffled':

        this.discarded.clear();
        if (this.top) this.discarded.set(this.top.id, this.top);
        break;
    }
  }
}
