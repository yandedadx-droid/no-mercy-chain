import { describe, expect, it } from 'vitest';
import {
  assertInvariants,
  cardImageKey,
  runGame,
  type Agent,
  type DecisionRequest,
  type GameEvent,
  type GameState,
} from '../../src/engine';
import { createRng } from '../../src/engine/rng';
import { table } from '../helpers/table';

type NumberChoice = {
  readonly digit: 0 | 7 | 10;
  readonly black: string;
  readonly carry: string;
  readonly confirm?: 'yes' | 'no';
  readonly challengeResponse?: string;
  readonly modeFlips?: number;
};

function optionForPair(request: Extract<DecisionRequest, {type: 'play'}>, state: GameState,
  mainKey: string, carryKey: string) {
  const main = state.seats[0].hand.find(card => cardImageKey(card) === mainKey);
  const carry = state.seats[0].hand.find(card => cardImageKey(card) === carryKey);
  if (!main || !carry) throw new Error(`fixture is missing ${mainKey} or ${carryKey}`);
  const option = request.options.find(candidate => candidate.cardId === main.id && candidate.carryId === carry.id);
  if (!option) throw new Error(`no legal pair for ${mainKey} + ${carryKey}`);
  return option.key;
}

function scriptedAgent(state: GameState, choice: NumberChoice): Agent {
  let firstPlay = true;
  let modeFlipsRemaining = choice.modeFlips ?? 0;
  return {
    async decide(request) {
      switch (request.type) {
        case 'play': {
          if (request.seat === 0 && firstPlay) {
            firstPlay = false;
            return { optionKey: optionForPair(request, state, choice.black, choice.carry) };
          }
          return { optionKey: request.options[0].key };
        }
        case 'confirm': return { optionKey: choice.confirm ?? 'yes' };
        case 'target': return { optionKey: request.options.find(option => option.seat === 1)!.key };
        case 'react': {
          if (choice.challengeResponse && (request.context === 'duelChallenge' || request.context === 'swap')) {
            const card = state.seats[request.seat].hand.find(card => cardImageKey(card) === choice.challengeResponse);
            if (card) return { optionKey: `card:${card.id}` };
          }
          if (request.context === 'duelMode' && modeFlipsRemaining > 0) {
            const card = state.seats[request.seat].hand.find(item => item.kind === 'counter');
            if (card) {
              modeFlipsRemaining -= 1;
              return { optionKey: `card:${card.id}` };
            }
          }
          return { optionKey: 'pass' };
        }
        case 'respond': return { optionKey: 'take' };
        case 'duelPick': return { cardIds: request.candidates.slice(0, 1).map(card => card.id) };
        case 'selectCards': return { cardIds: [] };
        case 'color': return { optionKey: request.options[0].key };
        default: throw new Error(`unexpected request ${request.type}`);
      }
    },
  };
}

async function runNumberScenario(choice: NumberChoice, hands: string[][], setup?: (state: GameState) => void) {
  const state = table(hands, 'r2');
  state.rules.firstRoundProtection = false;
  state.rules.turnCap = 1;
  setup?.(state);
  const events: GameEvent[] = [];
  const agent = scriptedAgent(state, choice);
  await runGame(state, { agents: state.seats.map(() => agent), onEvent: event => { events.push(event); } });
  return {state, events};
}

describe('T-026 附录 B 数字效果独立审计', () => {
  it.each([0, 7, 10] as const)('R-03 protects digit %i through the Nth turn and enables it on N+1', async digit => {
    const carry = `g${digit}`;
    const hands = [['w-discard', carry, 'r4', 'r-counter'], ['b1', 'b-counter', 'b5'], ['y3', 'y4']];

    const protectedState = table(hands, 'r2');
    protectedState.rules.firstRoundProtection = true;
    protectedState.normalTurns = protectedState.seats.length - 1;
    protectedState.rules.turnCap = protectedState.seats.length;
    const protectedEvents: GameEvent[] = [];
    const protectedAgent = scriptedAgent(protectedState, {digit, black: 'w-discard', carry});
    await runGame(protectedState, {
      agents: [protectedAgent, protectedAgent, protectedAgent],
      onEvent: event => { protectedEvents.push(event); },
    });
    expect(protectedState.normalTurns).toBe(protectedState.seats.length);
    expect(protectedEvents.some(event => event.type === 'numberActivated')).toBe(false);

    const enabledState = table(hands, 'r2');
    enabledState.rules.firstRoundProtection = true;
    enabledState.normalTurns = enabledState.seats.length;
    enabledState.rules.turnCap = enabledState.seats.length + 1;
    const enabledEvents: GameEvent[] = [];
    const enabledAgent = scriptedAgent(enabledState, {digit, black: 'w-discard', carry});
    await runGame(enabledState, {
      agents: [enabledAgent, enabledAgent, enabledAgent],
      onEvent: event => { enabledEvents.push(event); },
    });
    expect(enabledEvents).toContainEqual({type: 'numberActivated', seat: 0, digit});
  });

  it('R-09 permits activation after protection and preserves the carried digit', async () => {
    const {state, events} = await runNumberScenario(
      {digit: 7, black: 'w-discard', carry: 'g7'},
      [['w-discard', 'g7', 'r4'], ['b1', 'b2'], ['y3', 'y4']],
      game => { game.normalTurns = game.seats.length; game.rules.turnCap = game.seats.length + 1; },
    );
    expect(events).toContainEqual({type: 'numberActivated', seat: 0, digit: 7});
    expect(events).toContainEqual(expect.objectContaining({type: 'swapDone', seat: 0, target: 1}));
    expect(state.currentColor).toBe('G');
    expect(state.currentSymbol).toBe(7);
  });

  it('R-09 allows a player to carry 0 without activating its effect', async () => {
    const {events, state} = await runNumberScenario(
      {digit: 0, black: 'w-discard', carry: 'g0', confirm: 'no'},
      [['w-discard', 'g0', 'r4', 'b5'], ['b1', 'b2'], ['y3', 'y4']],
    );
    expect(events.some(event => event.type === 'numberActivated')).toBe(false);
    expect(events.some(event => event.type === 'duelStarted')).toBe(false);
    expect(state.currentColor).toBe('G');
    expect(state.currentSymbol).toBe(0);
  });

  it('R-21/R-22 uses the black fixed add only in the duel penalty, never as a chain', async () => {
    const {events} = await runNumberScenario(
      {digit: 0, black: 'w-d10', carry: 'g0'},
      [['w-d10', 'g0', 'r5', 'b-counter'], ['b9', 'b4'], ['y3', 'y4']],
    );
    expect(events).toContainEqual({type: 'numberActivated', seat: 0, digit: 0});
    expect(events).toContainEqual(expect.objectContaining({type: 'duelStarted', seat: 0, target: 1}));
    expect(events).toContainEqual(expect.objectContaining({type: 'duelRevealed', actorCard: expect.objectContaining({value: 5}), targetCard: expect.objectContaining({value: 9})}));
    expect(events).toContainEqual(expect.objectContaining({type: 'duelResult', penalty: 20}));
    expect(events.some(event => event.type === 'chainStarted')).toBe(false);
  });

  it('R-21/R-22 lets the challenged player cancel a duel with parry before committing numbers', async () => {
    const {events} = await runNumberScenario(
      {digit: 0, black: 'w-d6', carry: 'g0', challengeResponse: 'w-parry4'},
      [['w-d6', 'g0', 'r5'], ['w-parry4', 'b9'], ['y3', 'y4']],
    );
    expect(events).toContainEqual(expect.objectContaining({type: 'duelCancelled', seat: 1, card: expect.objectContaining({kind: 'parry4'})}));
    expect(events.some(event => event.type === 'duelPicked')).toBe(false);
    expect(events.some(event => event.type === 'chainStarted')).toBe(false);
  });

  it('R-22 commits one colored number from each hand and reports both cards only at reveal', async () => {
    const {events} = await runNumberScenario(
      {digit: 0, black: 'w-discard', carry: 'g0'},
      [['w-discard', 'g0', 'r8', 'r-counter'], ['b2', 'b4'], ['y3', 'y4']],
    );
    const picks = events.filter(event => event.type === 'duelPicked');
    expect(picks.map(event => event.type)).toEqual(['duelPicked', 'duelPicked']);
    const reveal = events.find(event => event.type === 'duelRevealed');
    expect(reveal).toMatchObject({actorCard: {value: 8}, targetCard: {value: 2}});
  });

  it('R-22 flips comparison mode before reveal and changes the winner to the smaller card', async () => {
    const {events} = await runNumberScenario(
      {digit: 0, black: 'w-discard', carry: 'g0', modeFlips: 1},
      [['w-discard', 'g0', 'r9', 'r-counter'], ['b2', 'b-counter', 'b5'], ['y3', 'y4']],
    );
    expect(events).toContainEqual(expect.objectContaining({type: 'duelModeFlipped', high: false}));
    expect(events).toContainEqual(expect.objectContaining({type: 'duelResult', winner: 1, loser: 0}));
  });

  it('R-22 treats equal revealed values as an initiator loss', async () => {
    const {events} = await runNumberScenario(
      {digit: 0, black: 'w-discard', carry: 'g0'},
      [['w-discard', 'g0', 'r4', 'r-counter'], ['b4', 'b-counter', 'b5'], ['y3', 'y4']],
    );
    expect(events).toContainEqual(expect.objectContaining({type: 'duelResult', winner: 1, loser: 0}));
  });

  it('R-22 scores a player with no colored number as zero without requesting a duel pick', async () => {
    const {events} = await runNumberScenario(
      {digit: 0, black: 'w-discard', carry: 'g0'},
      [['w-discard', 'g0', 'r-counter'], ['b1', 'b-counter', 'b5'], ['y3', 'y4']],
    );
    expect(events.filter(event => event.type === 'duelPicked')).toHaveLength(2);
    expect(events.find(event => event.type === 'duelRevealed')).toMatchObject({actorCard: null, targetCard: {value: 1}});
  });

  it('R-23 swaps occupants while hands remain attached to table seats after a 7', async () => {
    const {state, events} = await runNumberScenario(
      {digit: 7, black: 'w-discard', carry: 'g7'},
      [['w-discard', 'g7', 'r4'], ['b1', 'b2'], ['y3', 'y4']],
      game => { game.persons[0].coins = 0; game.persons[1].coins = 2; },
    );
    expect(events).toContainEqual({type: 'swapDone', seat: 0, target: 1});
    expect(state.seats.map(seat => seat.person)).toEqual([1, 0, 2]);
    expect(state.seats[0].hand.map(cardImageKey)).toContain('r4');
    expect(state.seats[1].hand.map(cardImageKey)).toContain('b1');
    expect(state.persons[state.seats[0].person].coins).toBe(2);
    expect(state.persons[state.seats[1].person].coins).toBe(0);
  });

  it('R-23 lets a target counter bounce a swap and then cancel it when the actor passes', async () => {
    const {state, events} = await runNumberScenario(
      {digit: 7, black: 'w-discard', carry: 'g7', challengeResponse: 'b-counter'},
      [['w-discard', 'g7', 'r4'], ['b-counter', 'b1', 'b2'], ['y3', 'y4']],
    );
    expect(events.find(event => event.type === 'swapBounced')).toMatchObject({seat: 1, card: {kind: 'counter'}});
    expect(events).toContainEqual(expect.objectContaining({type: 'swapCancelled', seat: 0}));
    expect(state.seats.map(seat => seat.person)).toEqual([0, 1, 2]);
  });

  it('R-24 asks every living player, then shuffles the participating hand ID multiset for a 10', async () => {
    const fixture = [['w-discard', 'g10', 'r4'], ['b1', 'b2'], ['y3', 'y4']];
    async function runShuffle(seed: number) {
      const state = table(fixture, 'r2');
      state.seed = seed;
      state.rng = createRng(seed);
      state.rules.firstRoundProtection = false;
      state.rules.turnCap = 1;
      const before = state.seats.map(seat => seat.hand.map(card => card.id));
      const events: GameEvent[] = [];
      const agent = scriptedAgent(state, {digit: 10, black: 'w-discard', carry: 'g10'});
      await runGame(state, {agents: [agent, agent, agent], onEvent: event => { events.push(event); }});
      const expected = before.flatMap((ids, seat) => seat === 0 ? ids.slice(2) : ids);
      const actual = state.seats.flatMap(seat => seat.hand.map(card => card.id));
      expect([...actual].sort((a, b) => a - b)).toEqual([...expected].sort((a, b) => a - b));
      expect(events).toContainEqual({type: 'shuffleDone', seats: [1, 2, 0]});
      expect(state.seats.map(seat => seat.hand.length)).toEqual([1, 2, 2]);
      expect(state.seats.every(seat => seat.alive)).toBe(true);
      return state.seats.map(seat => seat.hand.map(card => card.id).join(','));
    }

    const distributions = new Set<string>();
    for (let seed = 1; seed <= 12; seed += 1) distributions.add((await runShuffle(seed)).join('|'));
    expect(distributions.size).toBeGreaterThan(1);
  });

  it('R-24 removes a player who flashes out and can leave a veto after a second voting round', async () => {
    const state = table([['w-discard', 'g10', 'r4'], ['b-dodge', 'b2'], ['y-counter', 'y3']], 'r2');
    state.rules.firstRoundProtection = false;
    state.rules.turnCap = 1;
    const events: GameEvent[] = [];
    const actor: Agent = {
      async decide(request) {
        if (request.type === 'play') {
          const option = request.options.find(candidate => candidate.cardId === state.seats[0].hand[0].id
            && candidate.carryId === state.seats[0].hand[1].id)!;
          return {optionKey: option.key};
        }
        if (request.type === 'selectCards') return {cardIds: []};
        if (request.type === 'react' && request.context === 'shuffle') {
          if (request.seat === 1) {
            const dodge = state.seats[1].hand.find(card => card.kind === 'dodge')!;
            return {optionKey: `card:${dodge.id}`};
          }
          if (request.seat === 2 && !events.some(event => event.type === 'shuffleVetoChanged')) {
            const counter = state.seats[2].hand.find(card => card.kind === 'counter')!;
            return {optionKey: `card:${counter.id}`};
          }
          return {optionKey: 'pass'};
        }
        if ('options' in request) return {optionKey: request.options[0].key};
        return {cardIds: []};
      },
    };
    await runGame(state, {agents: [actor, actor, actor], onEvent: event => { events.push(event); }});
    expect(events).toContainEqual(expect.objectContaining({type: 'shuffleOptOut', seat: 1}));
    expect(events).toContainEqual(expect.objectContaining({type: 'shuffleVetoChanged', seat: 2, veto: true}));
    expect(events).toContainEqual(expect.objectContaining({type: 'shuffleCancelled', seat: 0}));
  });

  it('R-24 keeps card conservation across deterministic shuffle scenarios', async () => {
    for (const seed of Array.from({length: 40}, (_, index) => index + 1)) {
      const state = table([['w-discard', 'g10', 'r4'], ['b1', 'b2'], ['y3', 'y4']], 'r2');

      state.seed = seed;
      state.rng = createRng(seed);
      state.rules.firstRoundProtection = false;
      state.rules.turnCap = 1;
      const agent = scriptedAgent(state, {digit: 10, black: 'w-discard', carry: 'g10'});
      await runGame(state, {agents: [agent, agent, agent]});
      expect(() => assertInvariants(state)).not.toThrow();
    }
  });
});
