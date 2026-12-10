import { createHeuristicAgent } from '../../src/ai';
import { assertInvariants, createGame, runGame } from '../../src/engine';
import { execFileSync } from 'node:child_process';
import { expect, it } from 'vitest';

it.each(['heuristic', 'mixed', 'random'])('R-28 sim CLI accounts for every %s game and elimination', policy => {
  const output = execFileSync(process.execPath, ['--import', 'tsx', 'scripts/sim.ts',
    '--games', '8', '--players', '3', '--seed', '9', '--policy', policy], { encoding: 'utf8' });
  const result = JSON.parse(output);
  expect(result).toMatchObject({ games: 8, players: 3, seed: 9, policy });
  expect(result.endings.emptyHand + result.endings.lastAlive + result.endings.turnCap).toBe(8);
  expect(result.eliminatedPerGame).toHaveLength(8);
  expect(result.eliminatedPerGame.reduce((sum: number, n: number) => sum + n, 0))
    .toBe(result.eliminationSources.chain + result.eliminationSources.backlash + result.eliminationSources.duel);
  expect(result.seatWinRates).toHaveLength(3);
  expect(result.normalTurns.p90).toBeGreaterThanOrEqual(result.normalTurns.median);
  expect(result.gameMs.average).toBeGreaterThan(0);
  expect(result.maxDecisionMs).toBeGreaterThan(0);
});

it.each([3, 4, 5, 6])('§8/R-26 accounts for all cards and coins at every event in %i-seat games with betPlus3', async players => {
  let mercy = 0, bets = 0;
  for (let seed = 1; seed <= 20; seed++) {
    const state = createGame({ seed, players, humanSeat: null, rules: { betPlus3: true } });
    const agents = state.persons.map((_, person) => createHeuristicAgent({ seed: seed * players + person }));
    await runGame(state, { agents, onEvent(e, snapshot) {
      assertInvariants(snapshot);
      const accounts = snapshot.persons.flatMap(p => [p.coins, Number(p.bet !== null)]);
      accounts.push(snapshot.publicPool, snapshot.evilPot);
      if (accounts.some(n => !Number.isInteger(n) || n < 0) || accounts.reduce((a, b) => a + b) !== players)
        throw Error(`Coin conservation failed at seed ${seed}, ${e.type}`);
      if (e.type === 'mercyUsed') mercy++;
      if (e.type === 'betPlaced') bets++;
    } });
  }
  expect(mercy).toBeGreaterThan(0);
  expect(bets).toBeGreaterThan(0);
});
