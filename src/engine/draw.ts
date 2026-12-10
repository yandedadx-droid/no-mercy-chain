import { shuffle } from './rng';
import type { GameRuntime } from './runtime';
import type { Card, Color, Seat } from './types';

async function reserveTop(runtime: GameRuntime): Promise<Card | undefined> {
  const { state } = runtime;
  if (!state.drawPile.length && state.discardPile.length > 1) {

    state.drawPile = state.discardPile.splice(0, state.discardPile.length - 1);
    shuffle(state.drawPile, state.rng);
    await runtime.emit({ type: 'reshuffled', count: state.drawPile.length });
  }
  const card = state.drawPile.pop();
  if (card) state.pendingCards.push(card);
  return card;
}

export async function receiveCards(runtime: GameRuntime, seat: Seat, count: number, verdictColor: Color | null = null) {
  const { state } = runtime;
  const start = state.pendingCards.length;
  let flipped = 0;
  if (verdictColor !== null) {
    for (;;) {
      const card = await reserveTop(runtime);
      if (!card) break;
      flipped++;
      await runtime.emit({ type: 'flipped', seat, card });
      if (card.color === verdictColor) break;
    }
  }

  const drawn: Card[] = [];
  for (let i = 0; i < count; i++) {
    const card = await reserveTop(runtime);
    if (!card) break;
    drawn.push(card);
  }
  state.seats[seat].hand.push(...state.pendingCards.splice(start));
  if (drawn.length) {
    await runtime.emit({ type: 'drew', seat, count: drawn.length, privateTo: { seat, cards: drawn } });
  }
  return { drawn, flipped };
}
