import { expect, it } from 'vitest';
import { createGame, legalPlays, toPlayerView } from '../../src/engine';
import { createModelAgent } from '../../src/ai/model/agent';
import { encodeOption, encodeState, guide, infer, makeModelInput, MODEL_FEATURES, modelGuide, rankOptions, STATE_FEATURES, OPTION_FEATURES } from '../../src/ai/model/infer';
import type { DecisionRequest } from '../../src/engine';

const base = { id: 1, seat: 0, person: 0, prompt: '', coinActions: [] as [] };

function playRequest(state: ReturnType<typeof createGame>): Extract<DecisionRequest, {type: 'play'}> {
  const view = toPlayerView(state, 0);
  return { ...base, type: 'play', afterDraw: false, options: legalPlays(view.hand, view.currentColor, view.currentSymbol) };
}

it('M4 model encoder has stable public-view dimensions', () => {
  const state = createGame({ seed: 20261210, players: 4, humanSeat: null });
  const view = toPlayerView(state, 0);
  const request = playRequest(state);
  expect(encodeState(view)).toHaveLength(STATE_FEATURES);
  expect(encodeOption(request, request.options[0], view)).toHaveLength(OPTION_FEATURES);
  expect(makeModelInput(request, request.options[0], view)).toHaveLength(MODEL_FEATURES);
  expect(Number.isFinite(infer(makeModelInput(request, request.options[0], view)))).toBe(true);
  const evaluated = modelGuide(request, view);
  expect(evaluated.logits).toHaveLength(request.options.length);
  expect(evaluated.value).toBeGreaterThanOrEqual(0);
  expect(evaluated.value).toBeLessThanOrEqual(1);
  expect(guide(encodeState(view), [], undefined).value).toBeCloseTo(evaluated.value, 10);
});

it('R-29 model ranking is invariant to hidden opponent hands', () => {
  const state = createGame({ seed: 713, players: 4, humanSeat: null });
  const request = playRequest(state);
  const before = toPlayerView(state, 0);
  for (const seat of state.seats.slice(1)) {
    seat.hand = seat.hand.map(card => ({ id: card.id, kind: 'deathEye', color: null, value: null }));
  }
  const after = toPlayerView(state, 0);
  expect(rankOptions(request, before).map(item => [item.option.key, item.score]))
    .toEqual(rankOptions(request, after).map(item => [item.option.key, item.score]));
});

it('model agent always returns one of the materialised legal options', async () => {
  const state = createGame({ seed: 17, players: 4, humanSeat: null });
  const request = playRequest(state);
  const view = toPlayerView(state, 0);
  const response = await createModelAgent({ seed: 88 }).decide(request, view);
  expect('optionKey' in response && request.options.some(option => option.key === response.optionKey)).toBe(true);
});
