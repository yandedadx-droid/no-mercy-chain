import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import * as engine from '../../src/engine';
import { cardName, createGame, toPlayerView, type DecisionRequest } from '../../src/engine';
import { table } from '../helpers/table';
import { GameController } from '../../src/app/controller';
import { Table } from '../../src/ui/Table';
import { describeEvent } from '../../src/app/eventLog';

const settings = {speed: 'instant' as const, players: 4, seed: 100};

it('R-22/R-26 a crafted seed-100 game settles a black +8 carrying a 0 duel', async () => {
  vi.useFakeTimers();
  const crafted = table([['r5', 'w-parry8', 'b0', 'r-counter', 'g7', 'y9'], ['b1'], ['g1'], ['y1']], 'r2');
  crafted.rules.firstRoundProtection = false;
  const setup = vi.spyOn(engine, 'createGame').mockReturnValueOnce(crafted);
  const game = new GameController(settings);
  setup.mockRestore();
  const done = game.start();
  async function request<T extends DecisionRequest['type']>(type: T) {
    await vi.runAllTimersAsync();
    const state = game.store.getSnapshot();
    expect(state.error).toBeNull();
    if (state.request?.type !== type) throw Error('Expected ' + type + ', received ' + state.request?.type);
    return state.request as Extract<DecisionRequest, {type: T}>;
  }
  const render = () => renderToStaticMarkup(createElement(Table, {game, menu: () => {}, replay: () => {}}));
  try {
    const first = await request('play');
    expect(game.answer(first.id, {optionKey: first.options.find(o => o.label === '红 5')!.key})).toBe(true);
    const second = await request('play');
    game.answer(second.id, {optionKey: second.options.find(o => o.label === '弹反 +8 带 蓝 0')!.key});
    const confirm = await request('confirm');
    expect(game.useCoin('malice')).toBe(true);
    const refreshed = await request('confirm');
    expect(refreshed.id).not.toBe(confirm.id);
    expect(render()).toContain('已押注');
    game.answer(refreshed.id, {optionKey: 'yes'});
    const target = await request('target');
    game.answer(target.id, {optionKey: target.options[0].key});
    const pick = await request('duelPick');
    expect(game.store.getSnapshot().duel?.faces).toEqual(['待扣牌', '待扣牌']);
    game.answer(pick.id, {cardIds: [pick.candidates[0].id]});
    const high = await request('react');
    expect(high).toMatchObject({context: 'duelMode', high: true});
    expect(game.store.getSnapshot().duel?.faces).toEqual(['已扣牌', '已扣牌']);
    expect(render()).toContain('决斗 · 比大');
    game.answer(high.id, {optionKey: high.options.find(o => o.key !== 'pass')!.key});
    const secondReaction = await request('react');
    expect(secondReaction.id).not.toBe(high.id);
    expect(secondReaction.high).toBe(false);
    expect(game.store.getSnapshot().log).toContainEqual(expect.objectContaining({
      event: expect.objectContaining({type: 'duelModeFlipped', seat: 0, high: false}),
    }));
    game.answer(secondReaction.id, {optionKey: 'pass'});
    for (let i = 0; i < 4 && !game.store.getSnapshot().duel?.result; i++) {
      await vi.runAllTimersAsync();
      const pending = game.store.getSnapshot().request;
      if (pending?.type === 'react') game.answer(pending.id, {optionKey: 'pass'});
    }
    const snapshot = game.store.getSnapshot();
    const penalty = snapshot.log.find(entry => entry.text.includes('罚摸'))?.text ?? '';
    expect(penalty).toContain('你 受罚摸 18 张');
    expect(snapshot.view?.seats[0].bet).toBeNull();
    expect(snapshot.view?.evilPot).toBe(1);
  } finally {
    game.dispose();
    await done;
    vi.useRealTimers();
  }
});

it('R-20/R-29 a crafted seed-100 Death Eye returns five reserved cards in the chosen order', async () => {
  vi.useFakeTimers();
  const crafted = table([['w-deatheye', 'r1', 'b1'], ['g1'], ['y1'], ['b2']], 'r2', ['b3', 'b4', 'b5', 'b6', 'b7']);
  const setup = vi.spyOn(engine, 'createGame').mockReturnValueOnce(crafted);
  const game = new GameController(settings);
  setup.mockRestore();
  const done = game.start();
  async function request<T extends DecisionRequest['type']>(type: T) {
    await vi.runAllTimersAsync();
    const state = game.store.getSnapshot();
    expect(state.error).toBeNull();
    if (state.request?.type !== type) throw Error('Expected ' + type + ', received ' + state.request?.type);
    return state.request as Extract<DecisionRequest, {type: T}>;
  }
  const render = () => renderToStaticMarkup(createElement(Table, {game, menu: () => {}, replay: () => {}}));
  try {
    const play = await request('play');
    const deathEye = play.options.find(o => o.label === '死亡之眼' && o.carryId === null)!;
    game.answer(play.id, {optionKey: deathEye.key});
    const color = await request('color');
    game.answer(color.id, {optionKey: 'B'});
    const choose = await request('selectCards');
    expect(choose).toMatchObject({min: 5, max: 5, reason: '死亡之眼'});
    const chosen = choose.candidates.slice(0, 5);
    game.answer(choose.id, {cardIds: chosen.map(c => c.id)});
    const order = await request('orderCards');
    expect(render()).toContain('aria-label="待选牌"');
    expect(order.cards).toEqual(chosen);
    expect(order.cards.every(c => !game.store.getSnapshot().view?.hand.some(h => h.id === c.id))).toBe(true);
    const reversed = [...order.cards].reverse();
    game.answer(order.id, {cardIds: reversed.map(c => c.id)});
    await vi.runAllTimersAsync();
    expect(game.store.getSnapshot().log.some(entry => entry.text.includes(
      '从牌堆顶向下放回' + reversed.map(cardName).join('、')
    ))).toBe(true);
  } finally {
    game.dispose();
    await done;
    vi.useRealTimers();
  }
});

it('R-06/RV-006 describes a zero-total opening as a lock', () => {
  const view = toPlayerView(createGame(settings), 0);
  const chain = {total:0, locked:true, verdictColor:null, target:1, protected:[], steps:[], deliverer:0, initiator:0, lastAdder:null};
  expect(describeEvent({type:'chainStarted',chain}, view)).toBe('你 发起连锁（上锁）');
});

it('RV-010 seed 15 groups duplicate black carries and shows the engine previews', async () => {
  vi.useFakeTimers();
  const game = new GameController({...settings, seed: 15});
  const done = game.start();
  try {
    await vi.runAllTimersAsync();
    const {request} = game.store.getSnapshot();
    if (request?.type !== 'respond') throw Error('Expected a chain');
    expect(request.options.filter(o => o.label === '黑弃 带 黄 反')).toHaveLength(2);
    const html = renderToStaticMarkup(createElement(Table, {game, menu: () => {}, replay: () => {}}));
    expect(html.match(/<b>黑弃 带 黄 反<\/b>/g)).toHaveLength(1);
    expect(html).toContain(request.options.find(o => o.label === '黑弃 带 黄 反')!.preview);
    expect(html).toContain('接下实收 ' + request.chain.total + '，达不到斩杀线 / 斩杀线 20');
  } finally {
    game.dispose();
    await done;
    vi.useRealTimers();
  }
});

it.each(['mercy', 'take'] as const)('R-25/RV-009 seed 561 takes the first chain and chooses %s on the second', async action => {
  vi.useFakeTimers();
  const game = new GameController({...settings, seed: 561});
  const done = game.start();
  try {
    await vi.runAllTimersAsync();
    const first = game.store.getSnapshot().request!;
    expect(first.type).toBe('respond');
    game.answer(first.id, {optionKey: 'take'});
    await vi.runAllTimersAsync();
    const second = game.store.getSnapshot();
    expect(second.view?.hand).toHaveLength(14);
    expect(second.request?.type).toBe('respond');
    if (action === 'mercy') {
      expect(game.useCoin('mercy')).toBe(true);
      await vi.runAllTimersAsync();
      const {request, view} = game.store.getSnapshot();
      expect(request?.type).toBe('respond');
      expect(view?.hand).toHaveLength(10);
      expect(view?.publicPool).toBe(1);
      expect(view?.seats[0].coins).toBe(0);
    } else {
      game.answer(second.request!.id, {optionKey: 'take'});
      await vi.runAllTimersAsync();
      const {request, view} = game.store.getSnapshot();
      expect(view?.hand).toHaveLength(30);
      if (request?.type !== 'play') throw Error('Expected play');
      expect(request.options.some(o => o.cardId === view?.hand.at(-1)?.id)).toBe(true);
      const html = renderToStaticMarkup(createElement(Table, {game, menu: () => {}, replay: () => {}}));
      expect(html.match(/class="hand-card"/g)).toHaveLength(30);
    }
  } finally {
    game.dispose();
    await done;
    vi.useRealTimers();
  }
});

it('RULEBOOK §3 / R-23 shows the original starter in the log and result after a seat swap', async () => {
  vi.useFakeTimers();
  const game = new GameController({...settings, seed:93, players:3, autoplay:true});
  const render = () => renderToStaticMarkup(createElement(Table, {game, menu:() => {}, replay:() => {}}));
  try {
    expect(render()).toMatch(/<aside>.*先手：你.*<\/aside>/);
    const done = game.start();
    await vi.runAllTimersAsync();
    await done;
    const {view} = game.store.getSnapshot();
    expect(view?.result).toBeTruthy();
    expect(view?.seats[0].name).toBe('电脑 1');
    expect(render()).toMatch(/class="end-sheet".*先手：你/);
  } finally { game.dispose(); vi.useRealTimers(); }
});
