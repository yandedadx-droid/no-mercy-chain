import { expect, it } from 'vitest';
import { createHeuristicAgent, createRandomAgent } from '../../src/ai';
import { createGame, runGame, toPlayerView, type Agent, type DecisionRequest, type PlayerView } from '../../src/engine';

it('R-29 exchanging hidden cards preserves the request, the full player view and both seeded AI choices', async () => {
  for (let seed = 0; seed < 32; seed++) {
    const players = 3 + seed % 4;
    const observer = seed % players;
    async function capture(exchange: boolean) {
      const state = createGame({ seed, players, firstSeat: observer, humanSeat: null });
      if (exchange) {
        const other = state.seats[(observer + 1) % players];
        [other.hand[0], state.drawPile[0]] = [state.drawPile[0], other.hand[0]];
      }

      const stop = new AbortController();
      let captured: { req: DecisionRequest; view: PlayerView } | undefined;
      const agent: Agent = { async decide(req, view) {
        captured = { req, view };
        stop.abort();
        return { cardIds: [] };
      } };
      await expect(runGame(state, { agents: state.seats.map(() => agent), signal: stop.signal }))
        .rejects.toMatchObject({ name: 'AbortError' });
      if (!captured) throw new Error('R-29 missing first decision, seed=' + seed);
      return { ...captured, spectator: toPlayerView(state, null) };
    }
    const a = await capture(false);
    const b = await capture(true);
    expect(b).toEqual(a);
    expect(a.spectator.hand).toEqual([]);
    for (const policy of [() => createHeuristicAgent({ seed }), () => createRandomAgent(seed)]) {
      const first = policy(), second = policy();
      expect(first.pollCoin?.(a.view)).toEqual(second.pollCoin?.(b.view));
      expect(await first.decide(a.req, a.view)).toEqual(await second.decide(b.req, b.view));
    }
  }
});
