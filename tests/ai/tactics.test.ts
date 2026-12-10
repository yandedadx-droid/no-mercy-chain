import { expect, it } from 'vitest';
import { chooseTactic, clearsHand, tacticForOption, tacticPriority } from '../../src/ai/tactics';
import { cardImageKey, createGame, legalPlays, toPlayerView, type ChainPublic } from '../../src/engine';
import { responseOptions } from '../../src/engine/chain';
import { table } from '../helpers/table';

const base = { id: 1, prompt: '', coinActions: [] as const };

function playRequest(state: ReturnType<typeof createGame>, seat = 0, coinActions: readonly ('mercy' | 'malice')[] = []) {
  const view = toPlayerView(state, seat);
  const options = legalPlays(view.hand, view.currentColor, view.currentSymbol);
  return {
    view,
    request: {
      ...base, type: 'play' as const, seat, person: view.seats[seat].person,
      coinActions, afterDraw: false, options,
    },
  };
}

it('QUICKREF §8 锁喉 is exactly a black +10 carried with a coloured ban', () => {
  const state = table([['w-d10', 'r-ban', 'r1'], ['b1'], ['g1']], 'r2');
  const { view, request } = playRequest(state);
  const option = request.options.find(item => item.carryId !== null &&
    view.hand.find(card => card.id === item.cardId)?.kind === 'wild10' &&
    view.hand.find(card => card.id === item.carryId)?.kind === 'ban');
  expect(option).toBeDefined();
  expect(tacticForOption(request, option!, view)).toBe('throatLock');
  expect(chooseTactic(request, view)).toMatchObject({ tactic: 'throatLock', optionKey: option!.key });
});

it('R-32 Death Eye and Last Stand can never carry another card', () => {
  for (const legend of ['w-deatheye', 'w-laststand'] as const) {
    const state = table([[legend, 'r-dodge', 'b3'], ['g1'], ['y1']], 'r2');
    const { view, request } = playRequest(state);
    const card = view.hand.find(item => cardImageKey(item) === legend)!;
    const legendOptions = request.options.filter(option => option.cardId === card.id);
    expect(legendOptions.some(option => option.carryId === null)).toBe(true);
    expect(legendOptions.every(option => option.carryId === null)).toBe(true);
    for (const option of legendOptions) expect(tacticForOption(request, option, view)).toBeUndefined();
  }
});

it('QUICKREF §8 借刀杀人 takes a lethal packet only when the initiator has no coin, then chooses Last Stand', () => {
  const state = table([['r1'], ['w-laststand', 'b1'], ['g1']], 'r2');
  state.persons[state.seats[0].person].coins = 0;
  const chain: ChainPublic = { total: state.killLine, target: 1, deliverer: 0, initiator: 0,
    lastAdder: 0, locked: true, verdictColor: null, protected: [], steps: [] };
  state.chain = chain;
  const view = toPlayerView(state, 1);
  const respond = {
    ...base, type: 'respond' as const, seat: 1, person: view.seats[1].person, chain,
    options: responseOptions(state, chain),
  };
  expect(chooseTactic(respond, view)).toMatchObject({ tactic: 'borrowedBlade', optionKey: 'take' });
  const save = {...base, type: 'save' as const, seat: 1, person: view.seats[1].person,
    options: [{key: 'deathEye', label: '亮出死亡之眼'}, {key: 'lastStand', label: '亮出背水一战'}]};
  expect(chooseTactic(save, view)).toMatchObject({ tactic: 'borrowedBlade', optionKey: 'lastStand' });
});

it('QUICKREF §8 午夜决斗 confirms black +10 with zero after protection and keeps a high number/反', () => {
  const state = table([['w-d10', 'r0', 'b8', 'g-counter'], ['b1'], ['y1']], 'r2');
  state.normalTurns = state.seats.length + 1;
  const { view, request } = playRequest(state);
  const option = request.options.find(item => item.carryId !== null &&
    view.hand.find(card => card.id === item.cardId)?.kind === 'wild10' &&
    view.hand.find(card => card.id === item.carryId)?.value === 0);
  expect(option).toBeDefined();
  expect(tacticForOption(request, option!, view)).toBe('midnightDuel');
  state.seats[0].hand = state.seats[0].hand.filter(card => card.id !== option!.cardId && card.id !== option!.carryId);
  state.discardPile.push(view.hand.find(card => card.id === option!.cardId)!);
  state.discardPile.push(view.hand.find(card => card.id === option!.carryId)!);
  const after = toPlayerView(state, 0);
  const confirm = {...base, type: 'confirm' as const, seat: 0, person: after.seats[0].person, digit: 0 as const,
    options: [{key: 'yes', label: '发动决斗'}, {key: 'no', label: '不发动'}]};
  expect(chooseTactic(confirm, after)).toMatchObject({ tactic: 'midnightDuel', optionKey: 'yes' });
});

it('QUICKREF §8 偷天换日 confirms and targets the living one-card opponent', () => {
  const state = table([['w-d6', 'r7', 'b3'], ['b1'], ['g1']], 'r2');
  const { view, request } = playRequest(state);
  const option = request.options.find(item => item.carryId !== null &&
    view.hand.find(card => card.id === item.carryId)?.value === 7);
  expect(option).toBeDefined();
  expect(tacticForOption(request, option!, view)).toBe('daySwap');
  const confirm = {...base, type: 'confirm' as const, seat: 0, person: view.seats[0].person, digit: 7 as const,
    options: [{key: 'yes', label: '发动换位'}, {key: 'no', label: '不发动'}]};
  expect(chooseTactic(confirm, view)).toMatchObject({ tactic: 'daySwap', optionKey: 'yes' });
  const target = {...base, type: 'target' as const, seat: 0, person: view.seats[0].person, digit: 7 as const,
    options: [{key: '1', label: '座位 2', seat: 1}, {key: '2', label: '座位 3', seat: 2}]};
  expect(chooseTactic(target, view)).toMatchObject({ tactic: 'daySwap', optionKey: '1' });
});

it('QUICKREF §8 先押后杀 returns malice before a lethal attack', () => {
  const state = table([['w-d10', 'r-d4', 'b3'], ['b1'], ['g1']], 'r2');
  state.killLine = 10;
  const { view, request } = playRequest(state, 0, ['malice']);
  const option = request.options.find(item => item.carryId !== null &&
    view.hand.find(card => card.id === item.cardId)?.kind === 'wild10' &&
    view.hand.find(card => card.id === item.carryId)?.kind === 'plus4');
  expect(option).toBeDefined();
  expect(chooseTactic(request, view)).toMatchObject({ tactic: 'betThenKill', optionKey: option!.key, coin: 'malice' });
});

it('R-19 clean hand wins over a named tactic', () => {
  const state = table([['w-d10', 'r-ban'], ['b1'], ['g1']], 'r2');
  const { view, request } = playRequest(state);
  const option = request.options.find(item => item.carryId !== null);
  expect(option).toBeDefined();
  expect(clearsHand(request, option!, view)).toBe(true);
  expect(tacticPriority(request, option!, view)).toBe(1_000_000);
  expect(tacticForOption(request, option!, view)).toBeUndefined();
});
