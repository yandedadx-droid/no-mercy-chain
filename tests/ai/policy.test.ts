import { expect, it } from 'vitest';
import { createBeginnerAgent, createHeuristicAgent, PERSONALITIES, personalityForSeat, tacticReason } from '../../src/ai';
import { createGame, legalPlays, toPlayerView } from '../../src/engine';

it('G-08 rotates five named personalities across a six-player table', () => {
  const seats = Array.from({ length: 6 }, (_, seat) => personalityForSeat(seat));
  expect(new Set(seats.slice(0, 5)).size).toBe(5);
  expect(seats[5]).toBe(seats[0]);
  expect(PERSONALITIES.map(profile => profile.name)).toEqual(['激进加码', '谨慎保命', '赌徒押注', '记仇反击', '赶牌冲刺']);
});

it('G-08 beginner picks an offered legal key and keeps its coin in this seeded opening', async () => {
  const state = createGame({ seed: 18, players: 4 });
  const view = toPlayerView(state, state.current);
  const options = legalPlays(view.hand, view.currentColor, view.currentSymbol);
  const request = {
    type: 'play', id: 1, seat: state.current, person: view.seats[state.current].person,
    prompt: '', coinActions: ['malice'] as const, afterDraw: false, options,
  } as const;
  const agent = createBeginnerAgent({ seed: 41, personality: 'gambler' });
  const response = await agent.decide(request, view);
  expect('optionKey' in response && options.some(option => option.key === response.optionKey)).toBe(true);
  expect(agent.pollCoin?.({...view, coinActions: ['mercy']})).toBeNull();
});

it('G-08 default heuristic remains deterministic while an explicit personality is accepted', async () => {
  const state = createGame({ seed: 19, players: 4 });
  const view = toPlayerView(state, state.current);
  const options = legalPlays(view.hand, view.currentColor, view.currentSymbol);
  const request = {
    type: 'play', id: 2, seat: state.current, person: view.seats[state.current].person,
    prompt: '', coinActions: [], afterDraw: false, options,
  } as const;
  const first = await createHeuristicAgent({ seed: 42, personality: 'guardian' }).decide(request, view);
  const second = await createHeuristicAgent({ seed: 42, personality: 'guardian' }).decide(request, view);
  expect(first).toEqual(second);
});

it('QUICKREF page 8 tactics expose concise Chinese intent phrases', () => {
  for (const id of ['throatLock', 'borrowedBlade', 'midnightDuel', 'daySwap', 'betThenKill'] as const) {
    expect(tacticReason(id)).toMatch(/[\u3400-\u9fff]/u);
  }
});
