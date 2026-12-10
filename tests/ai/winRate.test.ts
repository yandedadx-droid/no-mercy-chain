import { expect, it } from 'vitest';
import { createGame, legalPlays, toPlayerView } from '../../src/engine';
import { optionWinRates } from '../../src/ai/winRate';

const base = {id: 7, person: 0, seat: 0, prompt: '', coinActions: []} as const;
const frozen = () => 0;

it('T-035 rates every legal play between 0 and 1, deterministically for one request', async () => {
  const state = createGame({seed: 21, players: 4});
  const view = toPlayerView(state, 0);
  const options = legalPlays(view.hand, view.currentColor, view.currentSymbol);
  expect(options.length).toBeGreaterThan(0);
  const request = {...base, type: 'play' as const, options, afterDraw: false};
  const first = await optionWinRates(view, request, {samples: 3, clock: frozen});
  const second = await optionWinRates(view, request, {samples: 3, clock: frozen});
  expect([...first.keys()].sort()).toEqual(options.map(o => o.key).sort());
  for (const rate of first.values()) {
    expect(rate).toBeGreaterThanOrEqual(0);
    expect(rate).toBeLessThanOrEqual(1);
  }
  expect([...second]).toEqual([...first]);
});

it('T-035 a play that empties the hand is a certain win', async () => {
  const state = createGame({seed: 21, players: 4});
  const top = state.discardPile.at(-1)!;
  const winner = state.seats[0].hand.find(card => card.color === top.color) ?? {...state.seats[0].hand[0], color: top.color, kind: 'num' as const, value: 3};
  state.seats[0].hand = [winner];
  const view = toPlayerView(state, 0);
  const options = legalPlays(view.hand, view.currentColor, view.currentSymbol);
  const request = {...base, type: 'play' as const, options, afterDraw: false};
  const rates = await optionWinRates(view, request, {samples: 2, clock: frozen});
  expect(rates.get(options[0].key)).toBe(1);
});
