import { buildDeck, cardImageKey } from '../../src/engine/cards';
import { createGame } from '../../src/engine/state';
import type { GameState } from '../../src/engine/types';

export function table(hands: string[][], top = 'r2', next: string[] = []): GameState {
  const state = createGame({ seed: 731, players: hands.length, firstSeat: 0, humanSeat: null });
  const deck = buildDeck();
  function take(key: string) {
    const index = deck.findIndex(card => cardImageKey(card) === key);
    if (index < 0) throw new Error(`No remaining fixture card for ${key}`);
    return deck.splice(index, 1)[0];
  }
  const discard = take(top);
  if (discard.color === null) throw new Error('A fixture starting on black needs a declared color');
  state.discardPile = [discard];
  state.currentColor = discard.color;
  state.currentSymbol = discard.value ?? discard.kind;
  hands.forEach((keys, seat) => { state.seats[seat].hand = keys.map(take) });
  const upcoming = next.map(take);
  state.drawPile = [...deck, ...upcoming.reverse()];
  return state;
}
