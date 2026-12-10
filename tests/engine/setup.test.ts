import { describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import { buildDeck, cardImageKey, matchesCard } from '../../src/engine/cards';
import { DEFAULT_RULES } from '../../src/engine/config';
import { assertInvariants } from '../../src/engine/invariants';
import { createGame, selectOpeningCard } from '../../src/engine/state';
import { createRng } from '../../src/engine/rng';

describe('card sets and setup', () => {
  it.each([
    { version: 'simple', size: 106, copies: 1, colored: [2, 2, 2, 1, 1, 2], black: [2, 2, 4, 2, 4, 4, 2, 2] },
    { version: 'complex', size: 192, copies: 2, colored: [3, 3, 2, 3, 2, 3], black: [4, 4, 8, 4, 8, 8, 2, 2] },
  ] as const)('RULEBOOK §2 $version has $size stable sequential ids and the printed quantities', spec => {
    const deck = buildDeck(spec.version);
    expect(deck.map(card => card.id)).toEqual(Array.from({ length: spec.size }, (_, i) => i));
    expect(buildDeck(spec.version)).toEqual(deck);
    for (const color of ['R', 'Y', 'G', 'B']) {
      const cards = deck.filter(card => card.color === color);
      for (let value = 0; value <= 10; value++) {
        expect(cards.filter(card => card.kind === 'num' && card.value === value)).toHaveLength(spec.copies);
      }
      const actions = ['counter', 'ban', 'dodge', 'plus2', 'plus4', 'discardAll'];
      expect(actions.map(kind => cards.filter(card => card.kind === kind).length)).toEqual(spec.colored);
    }
    const wilds = ['wild6', 'wild10', 'parry4', 'parry8', 'verdict', 'wildDiscard', 'lastStand', 'deathEye'];
    expect(wilds.map(kind => deck.filter(card => card.kind === kind && card.color === null).length)).toEqual(spec.black);
  });

  it('§2 maps every card to an existing asset key and preserves the 10 key in ASSETS.md', () => {
    const deck = buildDeck('simple');
    const keys = new Set(deck.map((card) => cardImageKey(card)));
    for (const key of keys) {
      expect(existsSync(new URL(`../../public/cards/${key}.jpg`, import.meta.url))).toBe(true);
    }
    for (const color of ['R', 'Y', 'G', 'B'] as const) {
      const ten = deck.find((card) => card.color === color && card.kind === 'num' && card.value === 10);
      expect(ten).toBeDefined();
      expect(cardImageKey(ten!)).toBe(`${color.toLowerCase()}10`);
    }
  });

  it('supports same-colour, same-number and same-symbol matching with negatives R-05', () => {
    const deck = buildDeck('simple');
    const redFive = deck.find((card) => card.color === 'R' && card.kind === 'num' && card.value === 5)!;
    const blueFive = deck.find((card) => card.color === 'B' && card.kind === 'num' && card.value === 5)!;
    const blueSix = deck.find((card) => card.color === 'B' && card.kind === 'num' && card.value === 6)!;
    const blueCounter = deck.find((card) => card.color === 'B' && card.kind === 'counter')!;
    const redCounter = deck.find((card) => card.color === 'R' && card.kind === 'counter')!;
    const black = deck.find((card) => card.kind === 'wild6')!;
    expect(matchesCard(redFive, 'R', 1)).toBe(true);
    expect(matchesCard(blueFive, 'R', 5)).toBe(true);
    expect(matchesCard(blueSix, 'R', 5)).toBe(false);
    expect(matchesCard(blueCounter, 'R', 'counter')).toBe(true);
    expect(matchesCard(redCounter, 'Y', 'counter')).toBe(true);
    expect(matchesCard(blueCounter, 'R', 'ban')).toBe(false);
    expect(matchesCard(black, 'R', 1)).toBe(true);
  });

  it('deals ten cards and one coin to every player at setup §3', () => {
    for (const players of [3, 4, 5, 6]) {
      const game = createGame({ seed: 42, players });
      expect(game.seats).toHaveLength(players);
      expect(game.seats.every((seat) => seat.hand.length === DEFAULT_RULES.handSize)).toBe(true);
      expect(game.persons.map((person) => person.coins)).toEqual(new Array(players).fill(1));
      expect(game.killLine).toBe(20);
      expect(game.direction).toBe(1);
      expect([game.publicPool, game.evilPot, game.normalTurns]).toEqual([0, 0, 0]);
      expect([game.currentColor, game.currentSymbol]).toEqual([game.discardPile[0].color, game.discardPile[0].value]);
      expect(game.drawPile).toHaveLength(106 - 10 * players - 1);
      expect(game.discardPile).toHaveLength(1);
      expect(game.discardPile[0].kind).toBe('num');
    }
  });

  it('§3 defaults the omitted human seat to seat 0 while null means all computers', () => {
    expect(createGame({ seed: 42, players: 3 }).persons.map((person) => person.isHuman)).toEqual([true, false, false]);
    expect(createGame({ seed: 42, players: 3, humanSeat: null }).persons.map((person) => person.isHuman))
      .toEqual([false, false, false]);
  });

  it('chooses a deterministic first seat from the seed §3', () => {
    const one = createGame({ seed: 123, players: 4 });
    const two = createGame({ seed: 123, players: 4 });
    expect(one.current).toBe(two.current);
    expect(one.drawPile.map((card) => card.id)).toEqual(two.drawPile.map((card) => card.id));
    expect(one.seats.map((seat) => seat.hand.map((card) => card.id))).toEqual(
      two.seats.map((seat) => seat.hand.map((card) => card.id)),
    );
  });

  it('moves scanned non-number cards to the bottom in their R-27 order', () => {
    const deck = buildDeck('simple');
    const number = deck.find((card) => card.kind === 'num');
    const first = deck.find((card) => card.kind === 'counter');
    const second = deck.find((card) => card.kind === 'ban');
    if (!number || !first || !second) throw new Error('fixture cards missing');
    const drawPile = [number, second, first];
    const opening = selectOpeningCard(drawPile, [], createRng(1));
    expect(opening.id).toBe(number.id);
    expect(drawPile.map((card) => card.id)).toEqual([second.id, first.id]);
    expect(drawPile.pop()?.id).toBe(first.id);
    expect(drawPile.pop()?.id).toBe(second.id);
  });

  it('R-27 uses an undealt non-number card for the Appendix C no-number fallback', () => {
    const deck = buildDeck('simple');
    const number = deck.find((card) => card.kind === 'num');
    const first = deck.find((card) => card.kind === 'counter');
    const second = deck.find((card) => card.kind === 'ban');
    if (!number || !first || !second) throw new Error('fixture cards missing');
    const seat = { person: 0, alive: true, hand: [number] };
    const drawPile = [first, second];
    const opening = selectOpeningCard(drawPile, [seat], createRng(1));
    expect(opening.id).toBe(number.id);
    expect(seat.hand[0].id).toBe(first.id);
    expect(seat.hand).toHaveLength(1);
    expect(drawPile.map((card) => card.id)).toEqual([second.id]);
    expect(new Set([opening.id, ...drawPile.map((card) => card.id), ...seat.hand.map((card) => card.id)]).size).toBe(3);
  });

  it('rejects Appendix C fallback when no undealt card exists R-27', () => {
    const number = buildDeck('simple').find((card) => card.kind === 'num')!;
    expect(() => selectOpeningCard([], [{ person: 0, alive: true, hand: [number] }], createRng(1)))
      .toThrow(/R-27.*未发牌/);
  });

  it('R-28 rejects non-terminating or invalid setup rule values', () => {
    expect(() => createGame({ seed: 1, players: 3, rules: { turnCap: Number.NaN } })).toThrow(/turnCap/);
    expect(() => createGame({ seed: 1, players: 3, rules: { killLineStart: Number.NaN } })).toThrow(/killLineStart/);
  });

  it('§2 checks conservation, id range and finite kill line invariants', () => {
    const valid = createGame({ seed: 7, players: 3 });
    expect(() => assertInvariants(valid)).not.toThrow();

    const invalidId = createGame({ seed: 7, players: 3 });
    invalidId.seats[0].hand[0] = { ...invalidId.seats[0].hand[0], id: invalidId.deckSize };
    expect(() => assertInvariants(invalidId)).toThrow(/牌 id 非法/);

    const fractionalId = createGame({ seed: 7, players: 3 });
    fractionalId.seats[0].hand[0] = { ...fractionalId.seats[0].hand[0], id: 1.5 };
    expect(() => assertInvariants(fractionalId)).toThrow(/牌 id 非法/);

    const invalidKillLine = createGame({ seed: 7, players: 3 });
    invalidKillLine.killLine = Number.NaN;
    expect(() => assertInvariants(invalidKillLine)).toThrow(/斩杀线越界/);
  });
});
