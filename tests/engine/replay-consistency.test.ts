import { expect, it } from 'vitest';
import { createHeuristicAgent } from '../../src/ai';
import { createTable, GameRecorder } from '../../src/app/gameLog';
import { verifyReplay } from '../../src/app/replay';
import {
  eventForSeat, runGame, toPlayerView, type GameSnapshot, type GameState, type Seat,
} from '../../src/engine';

function alternateHiddenCards(snapshot: GameSnapshot, observer: Seat): GameState {
  const state = structuredClone(snapshot) as GameState;
  const piles = [state.drawPile, ...state.seats.filter((_, seat) => seat !== observer).map(s => s.hand)];
  const cards = piles.flat().reverse();
  for (const pile of piles) pile.splice(0, pile.length, ...cards.splice(0, pile.length));
  return state;
}

it.each([14, 836])('R-26/R-29/T-016 seed %i publishes reproducible public consequences independent of hidden hands and deck', async seed => {
  const state = createTable({ seed, players: 4 });
  const recorder = new GameRecorder({ seed, players: 4, firstSeat: null, rules: state.rules,
    bots: 'standard', autoplay: true });
  const agents = state.persons.map((_, person) => recorder.wrap(createHeuristicAgent({
    seed: ((seed ^ 0xa5a5a5a5) + person * 0x9e3779b9) >>> 0,
  }), person));
  let privateCauses = 0;
  await runGame(state, { agents, onEvent(event, snapshot) {
    const seat = snapshot.seats.findIndex(s => s.person === 0);
    const view = toPlayerView(snapshot, seat);
    recorder.record(event, view);
    if (event.type === 'betPlaced' || event.type === 'betResolved' || event.type === 'chainStarted' ||
        event.type === 'chainPassed' || event.type === 'chainBounced' || event.type === 'eliminated') {
      const observer = snapshot.chain?.target ?? seat;
      const alternate = alternateHiddenCards(snapshot, observer);
      expect(toPlayerView(alternate, observer)).toEqual(toPlayerView(snapshot, observer));
    }
    if (event.type === 'eliminated' && event.cause?.yourLastOptions) {
      privateCauses++;
      expect(eventForSeat(event, event.seat)).toEqual(event);
      for (const observer of [null, (event.seat + 1) % 4]) {
        expect(eventForSeat(event, observer)).toMatchObject({ cause: { yourLastOptions: null } });
      }
    }
  } });
  const log = recorder.export();
  if (seed === 14) expect(privateCauses).toBeGreaterThan(0);
  if (seed === 836) {
    expect(log.events.filter(entry => entry.event.type === 'coinMoved' && entry.event.settlement))
      .toMatchObject([{ event: { settlement: { person: 3, eventId: 4, status: 'void', principalReturned: 1 } } }]);
  }
  for (const { event } of log.events) {
    expect(event).not.toHaveProperty('privateTo');
    if (event.type === 'eliminated') expect(event.cause?.yourLastOptions).toBeNull();
  }
  await expect(verifyReplay(log)).resolves.toBe('一致');
});
