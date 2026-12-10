import { describe, expect, it } from 'vitest';
import { buildDeck, createGame, eventForSeat, runGame, toPlayerView, type Agent, type GameEvent } from '../../src/engine';
import { assertInvariants } from '../../src/engine/invariants';
import { selectOpeningCard } from '../../src/engine/state';
import { createRng } from '../../src/engine/rng';
import { GameController } from '../../src/app/controller';
import { table } from '../helpers/table';

const firstOption: Agent = {
  async decide(request) {
    if ('options' in request) return { optionKey: request.options[0].key };
    return { cardIds: [] };
  },
};

describe('T-026 §2/§3 牌组、开局和牌堆性质', () => {
  it('§2 simple mode has exactly 106 stable cards and every id is unique', () => {
    const deck = buildDeck('simple');
    expect(deck).toHaveLength(106);
    expect(deck.map(card => card.id)).toEqual(Array.from({length: 106}, (_, id) => id));
    expect(new Set(deck.map(card => card.id)).size).toBe(106);
    for (const color of ['R', 'Y', 'G', 'B'] as const) {
      for (let value = 0; value <= 10; value += 1) {
        expect(deck.filter(card => card.color === color && card.kind === 'num' && card.value === value)).toHaveLength(1);
      }
      expect(deck.filter(card => card.color === color && card.kind === 'counter')).toHaveLength(2);
      expect(deck.filter(card => card.color === color && card.kind === 'ban')).toHaveLength(2);
      expect(deck.filter(card => card.color === color && card.kind === 'dodge')).toHaveLength(2);
      expect(deck.filter(card => card.color === color && card.kind === 'discardAll')).toHaveLength(2);
      expect(deck.filter(card => card.color === color && card.kind === 'plus2')).toHaveLength(1);
      expect(deck.filter(card => card.color === color && card.kind === 'plus4')).toHaveLength(1);
    }
    expect(deck.filter(card => card.kind === 'wild6')).toHaveLength(2);
    expect(deck.filter(card => card.kind === 'wild10')).toHaveLength(2);
    expect(deck.filter(card => card.kind === 'parry4')).toHaveLength(4);
    expect(deck.filter(card => card.kind === 'parry8')).toHaveLength(2);
    expect(deck.filter(card => card.kind === 'verdict')).toHaveLength(4);
    expect(deck.filter(card => card.kind === 'wildDiscard')).toHaveLength(4);
    expect(deck.filter(card => card.kind === 'lastStand')).toHaveLength(2);
    expect(deck.filter(card => card.kind === 'deathEye')).toHaveLength(2);
  });

  it('§3 deals ten cards, one coin, and a numeric opening card for every supported player count', () => {
    for (const players of [3, 4, 5, 6]) {
      const game = createGame({seed: players * 31, players, humanSeat: null});
      expect(game.seats.map(seat => seat.hand.length)).toEqual(new Array(players).fill(10));
      expect(game.persons.map(person => person.coins)).toEqual(new Array(players).fill(1));
      expect(game.killLine).toBe(20);
      expect(game.discardPile).toHaveLength(1);
      expect(game.discardPile[0].kind).toBe('num');
      expect(game.currentColor).toBe(game.discardPile[0].color);
      expect(game.currentSymbol).toBe(game.discardPile[0].value);
      expect(game.drawPile).toHaveLength(106 - players * 10 - 1);
      expect(() => assertInvariants(game)).not.toThrow();
    }
  });

  it('R-27 scans from the top and returns skipped non-number cards to the bottom in flip order', () => {
    const deck = buildDeck('simple');
    const number = deck.find(card => card.kind === 'num')!;
    const ban = deck.find(card => card.kind === 'ban')!;
    const counter = deck.find(card => card.kind === 'counter')!;
    const below = deck.find(card => card.kind === 'num' && card.id !== number.id)!;
    const pile = [below, number, ban, counter];
    expect(selectOpeningCard(pile, [], createRng(17))).toEqual(number);
    expect(pile).toEqual([ban, counter, below]);
  });

  it('R-27 uses one undealt card to replace a dealt number when the draw pile has no number', () => {
    const deck = buildDeck('simple');
    const number = deck.find(card => card.kind === 'num')!;
    const replacement = deck.find(card => card.kind === 'counter')!;
    const remaining = deck.find(card => card.kind === 'ban')!;
    const hand = {person: 0, alive: true, hand: [number]};
    const pile = [replacement, remaining];
    const opening = selectOpeningCard(pile, [hand], createRng(19));
    expect(opening).toEqual(number);
    expect(hand.hand).toEqual([replacement]);
    expect(pile).toEqual([remaining]);
  });

  it('R-27 reports a deterministic error if neither pile nor dealt hands contain a number', () => {
    const deck = buildDeck('simple');
    const counter = deck.find(card => card.kind === 'counter')!;
    expect(() => selectOpeningCard([counter], [{person: 0, alive: true, hand: []}], createRng(23)))
      .toThrow(/R-27.*数字牌/);
  });

  it('R-27 retains the visible discard top and draws as many cards as remain', async () => {
    const state = table([['r-d4', 'g1'], ['b1'], ['y1']], 'r2');
    state.seats[2].hand.push(...state.drawPile.splice(0));
    state.rules.turnCap = 1;
    const events: GameEvent[] = [];
    await runGame(state, {agents: [firstOption, firstOption, firstOption], onEvent: event => { events.push(event); }});
    expect(events).toContainEqual(expect.objectContaining({type: 'reshuffled', count: 1}));
    expect(events).toContainEqual(expect.objectContaining({type: 'drew', seat: 1, count: 1}));
    expect(events).toContainEqual(expect.objectContaining({type: 'took', seat: 1, drawn: 1, total: 1}));
    expect(state.discardPile.at(-1)).toMatchObject({kind: 'plus4', color: 'R'});
    expect(state.pendingCards).toEqual([]);
  });

  it('§6/§9 returns an eliminated player hand to the draw-pile bottom', async () => {
    const state = table([['r-d4', 'g1', 'g2'], ['w-d10', 'b3'], ['w-d6', 'y3']], 'r2');
    const remaining = state.seats[0].hand.slice(1).map(c => c.id);
    state.rules.turnCap = 1;
    const events: GameEvent[] = [];
    await runGame(state, { agents: [firstOption, firstOption, firstOption], onEvent(e) { events.push(e) } });
    expect(events).toContainEqual({ type: 'took', seat: 0, flipped: 0, drawn: 20, total: 20 });
    expect(state.seats[0].alive).toBe(false);
    const drew = events.find(e => e.type === 'drew' && e.seat === 0);
    if (drew?.type !== 'drew' || !drew.privateTo) throw new Error('Missing 20-card packet');
    const bottom = state.drawPile.slice(0, 22).map(c => c.id);
    expect(bottom.sort()).toEqual([...remaining, ...drew.privateTo.cards.map(c => c.id)].sort());
  });

  it('§3 first-seat configuration is deterministic and the app replay entry point advances it clockwise', () => {
    const a = createGame({seed: 77, players: 4, firstSeat: 2, humanSeat: null});
    const b = createGame({seed: 77, players: 4, firstSeat: 2, humanSeat: null});
    expect(a.current).toBe(2);
    expect(a.current).toBe(b.current);
    expect(a.seats.map(seat => seat.hand.map(card => card.id))).toEqual(b.seats.map(seat => seat.hand.map(card => card.id)));

    const controller = new GameController({seed: 77, players: 4, firstSeat: 2, speed: 'instant', autoplay: true});
    expect(controller.opening.seat).toBe(2);
    expect(controller.replaySettings(78).firstSeat).toBe(3);
    controller.dispose();

    for (const players of [3, 4, 5, 6]) {
      let first = 0;
      for (let round = 0; round < players; round += 1) {
        const nextController = new GameController({seed: 700 + round, players, firstSeat: first, speed: 'instant', autoplay: true});
        const next = nextController.replaySettings(800 + round).firstSeat;
        expect(nextController.opening.seat).toBe(first);
        expect(next).toBe((first + 1) % players);
        nextController.dispose();
        first = next!;
      }
      expect(first).toBe(0);
    }
  });

  it('§2/§3 setup invariants hold across a broad deterministic seed and player matrix', () => {
    for (let seed = 1; seed <= 200; seed += 1) {
      const players = 3 + (seed % 4);
      const game = createGame({seed, players, humanSeat: null});
      expect(game.discardPile[0].kind).toBe('num');
      expect(() => assertInvariants(game)).not.toThrow();
    }
  });
});

describe('T-026 §9 / R-19 / R-28 结束条件场景', () => {
  it('R-19 ends immediately when the active player empties their hand before any effect', async () => {
    const state = table([['w-d10'], ['y1'], ['b1']], 'r2');
    const events: GameEvent[] = [];
    const result = await runGame(state, {
      agents: [firstOption, firstOption, firstOption],
      onEvent: event => { events.push(event); },
    });
    expect(result).toEqual({reason: 'emptyHand', winners: [0], normalTurns: 1});
    expect(events.map(event => event.type)).toEqual(['gameStarted', 'turnStarted', 'cardPlayed', 'gameOver']);
  });

  it('R-19 ends when only one living seat remains and records the person winner', async () => {
    const state = table([['r4'], ['y1'], ['b1']], 'r2');
    for (const seat of [1, 2]) {
      state.drawPile.unshift(...state.seats[seat].hand.splice(0));
      state.seats[seat].alive = false;
      state.eliminationOrder.push(seat);
      state.persons[seat].coins = 0;
      state.publicPool++;
    }
    state.killLine = 10;
    const result = await runGame(state, {agents: [firstOption, firstOption, firstOption]});
    expect(result).toEqual({reason: 'lastAlive', winners: [0], normalTurns: 0});
  });

  it('R-28 selects every player tied for the fewest cards at the 120-turn cap', async () => {
    const state = table([['r3', 'g4'], ['y1'], ['b1']], 'r2');
    state.normalTurns = 120;
    state.rules.turnCap = 120;
    const result = await runGame(state, {agents: [firstOption, firstOption, firstOption]});
    expect(result).toEqual({reason: 'turnCap', winners: [1, 2], normalTurns: 120});
  });

  it('R-28 counts a final ordinary play before applying the cap', async () => {
    const state = table([['r3', 'g4'], ['y1'], ['b1']], 'r2');
    state.normalTurns = 119;
    state.rules.turnCap = 120;
    const events: GameEvent[] = [];
    const result = await runGame(state, {agents: [firstOption, firstOption, firstOption], onEvent: event => { events.push(event); }});
    expect(events.filter(event => event.type === 'turnStarted')).toHaveLength(1);
    expect(result).toEqual({reason: 'turnCap', winners: [0, 1, 2], normalTurns: 120});
  });
});

describe('R-29 information projection around deck and public flips', () => {
  it('hides opponent cards while keeping hand counts and verdict flips public', () => {
    const state = createGame({seed: 303, players: 3, humanSeat: null});
    const ownIds = new Set(state.seats[0].hand.map(card => card.id));
    const view = toPlayerView(state, 0);
    expect(view.hand.map(card => card.id)).toEqual([...ownIds]);
    expect(view.seats.map(seat => seat.handCount)).toEqual([10, 10, 10]);
    const visibleIds = new Set(view.hand.map(card => card.id));
    for (const card of state.seats[1].hand) expect(visibleIds.has(card.id)).toBe(false);
    const flipped = state.drawPile.at(-1)!;
    const event: GameEvent = {type: 'flipped', seat: 1, card: flipped};
    expect(eventForSeat(event, 0)).toEqual(event);
  });
});
