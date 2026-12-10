import { expect, it } from 'vitest';
import { table } from '../helpers/table';
import { toPlayerView } from '../../src/engine/view';
import { withSearchResources } from '../../src/ai/searchResources';

const bot = withSearchResources({decide: async () => ({optionKey: 'pass'})});
const pub = (own: string[]) => toPlayerView(table([own, ['g4', 'y2', 'r5'], ['b6']], 'r2'), 0);
it('R-25 redraws an unproductive ten-card hand and keeps a near-winning hand', () => {
  expect(bot.pollCoin!(pub(['b0','b1','b2','b3','g0','g1','g2','g3','y0','y1']))).toBe('mercy');
  expect(bot.pollCoin!(pub(['b0','b1']))).toBeNull();
});
it('R-22 a final legal reaction empties the hand even if the duel mode already favors us', async () => {
  const view = pub(['r-counter']);
  const key = 'card:' + view.hand[0].id;
  const req = {id: 1, type: 'react', context: 'duelMode', high: true, ownValue: 10, seat: 0, person: 0,
    prompt: '', coinActions: [], options: [{key, label: '反'}, {key: 'pass', label: '不出'}]} as const;
  expect(await bot.decide(req, view)).toEqual({optionKey: key});
});

it('R-08 takes a guaranteed empty-hand line through two color-changing dodges', async () => {
  const {legalPlays} = await import('../../src/engine');
  const view = pub(['r-dodge','g-dodge','g9']);
  const options = legalPlays(view.hand, view.currentColor, view.currentSymbol);
  const req = {id: 1, type: 'play', afterDraw: false, seat: 0, person: 0, prompt: '',
    coinActions: [], options} as const;
  expect(await bot.decide(req, view)).toEqual({optionKey: 'play:' + view.hand[0].id});
});

it('R-05 / R-15 estimates fewer remaining turns with a carry and a same-colour discard', async () => {
  const {estimatedTurns} = await import('../../src/ai/handTempo');
  expect(estimatedTurns(pub(['b0','b1','b2','g1']).hand)).toBeGreaterThan(
    estimatedTurns(pub(['b0','b1','b-discard','w-d6']).hand));
  expect(estimatedTurns([])).toBe(0);
});
