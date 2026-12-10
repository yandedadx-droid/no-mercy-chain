import { expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Feedback } from '../../src/ui/fx/Feedback';
import { cardImageKey, createGame, toPlayerView, type GameEvent } from '../../src/engine';
import { eventDuration, GameController } from '../../src/app/controller';
import { playEventAudio } from '../../src/ui/audio/events';
import { recentCalls } from '../../src/ui/audio/bus';

const view = toPlayerView(createGame({seed: 7, players: 4}), 0);
it('G-11 dispatches card, chain, receipt and result keys in order', () => {
  const events: GameEvent[] = [
    {type:'cardPlayed', seat:1, card:{id:1, kind:'wild6', color:null, value:null}, carry:view.hand[0]},
    {type:'chainLocked', seat:1}, {type:'protectedSet', active:true, seat:2},
    {type:'verdictColorSet', color:'B', seat:3}, {type:'flipped', seat:0, card:view.hand[0]},
    {type:'took', seat:0, total:19, drawn:18, flipped:1}, {type:'killMoment', seat:0, count:20, initiator:1},
    {type:'gameOver', result:{winners:[1], normalTurns:22, reason:'emptyHand'}},
  ];
  for (const e of events) playEventAudio(e, view, false);
  expect(recentCalls().slice(-15)).toEqual(['card.play','card.carry','chain.lock','vo.lock','chain.dodge','vo.dodge','chain.verdict','vo.verdict','chain.flip','chain.take','vo.take','kill.moment','vo.killmoment','game.defeat','vo.defeat']);
});
it('G-11 caps the kill moment and omits all instant motion', () => {
  const kill = {type:'killMoment', seat:0, count:24, initiator:1} as const;
  expect(eventDuration(kill,'slow')).toBeLessThanOrEqual(2400);
  expect(eventDuration(kill,'medium')).toBeGreaterThan(eventDuration(kill,'fast'));
  expect(eventDuration(kill,'instant')).toBe(0);
});

it('G-11 differentiates a counter from a parry and warns once on entering danger', () => {
  const counter = {id:10, kind:'counter', color:'B', value:null} as const;
  const parry = {id:11, kind:'parry8', color:null, value:null} as const;
  const plus = {id:12, kind:'plus4', color:'R', value:null} as const;
  const chain = {target:1, deliverer:0, initiator:0, lastAdder:0, total:4, locked:false, verdictColor:null,
    protected:[], steps:[{card:plus, carry:null, seat:0}]};
  playEventAudio({type:'chainStarted', chain}, {...view,chain}, false);
  const high = {...chain, total:16, steps:[{card:parry, carry:null, seat:1}]};
  playEventAudio({type:'chainBounced', from:1, to:0, total:16}, {...view, chain:high}, false);
  playEventAudio({type:'chainBounced', from:0, to:1, total:16}, {...view, chain:{...high, steps:[{card:counter, carry:null, seat:0}]}}, true);
  expect(recentCalls().slice(-10)).toEqual(['chain.start','vo.chain','chain.plus','vo.plus4','chain.plus',
    'chain.parry','vo.parry','kill.warning','chain.counter','vo.counter']);
});

it('G-11 saves, elimination, coins, UNO and victory use the documented audio keys', () => {
  const events: GameEvent[] = [
    {type:'saveRevealed', seat:0, card:{id:42, kind:'deathEye', color:null, value:null}},
    {type:'saveRevealed', seat:1, card:{id:43, kind:'lastStand', color:null, value:null}},
    {type:'backlash', from:1, to:2, count:24}, {type:'eliminated', seat:2, lastAdder:1},
    {type:'killLineChanged', previous:20, current:15}, {type:'mercyUsed', seat:0, count:0, backlash:true},
    {type:'betPlaced', seat:1, eventId:5}, {type:'coinMoved', from:'pot', to:1, amount:1, reason:'payout'},
    {type:'uno', seat:0}, {type:'gameOver', result:{winners:[0], normalTurns:7, reason:'emptyHand'}},
  ];
  for (const e of events) playEventAudio(e, view, false);
  const keys = ['kill.eye','vo.deatheye','kill.laststand','vo.laststand','kill.backlash','kill.eliminated','vo.eliminated',
    'killline.drop','coin.mercy','vo.mercy','coin.malice','vo.malice','coin.payout','uno.call','vo.uno','game.victory','vo.victory'];
  expect(recentCalls().slice(-keys.length)).toEqual(keys);
  expect(recentCalls().length).toBeLessThanOrEqual(20);
});

it('G-14 skipping the current kill advances immediately and disposal cancels the next event wait', async () => {
  vi.useFakeTimers();

  const game = new GameController({seed:1050, players:4, speed:'slow', autoplay:true});
  const done = game.start();
  try {
    for (let i = 0; i < 50 && game.store.getSnapshot().log[0]?.event.type !== 'killMoment'; i++)
      await vi.advanceTimersToNextTimerAsync();
    const kill = game.store.getSnapshot().log[0].event;
    expect(kill.type).toBe('killMoment');
    game.skipKillMoment(kill);
    await vi.advanceTimersByTimeAsync(0);
    const next = game.store.getSnapshot().log[0].event;
    expect(next.type).toBe('eliminated');
    game.skipKillMoment(kill);
    await vi.advanceTimersByTimeAsync(0);
    expect(game.store.getSnapshot().log[0].event).toBe(next);
  } finally {
    game.dispose();
    await done;
    expect(vi.getTimerCount()).toBe(0);
    vi.useRealTimers();
  }
});

it('G-11/R-29 renders only public faces, stages carried cards and bounds large receipts', () => {
  const render = (event: GameEvent) => renderToStaticMarkup(createElement(Feedback, {
    event, view, duration:eventDuration(event,'medium'), finish:() => {}, skip:() => {},
  }));
  const carry = render({type:'cardPlayed', seat:1, card:view.hand[1], carry:view.hand[0]});
  expect(carry.match(/class="fx-flight"/g)).toHaveLength(2);
  expect(carry).toMatch(/animation-delay:[1-9]\d*(?:\.\d+)?ms/);
  const draw = render({type:'drew', seat:0, count:1, privateTo:{seat:0, cards:[view.hand[0]]}});
  expect(draw).toContain('data-flight-total="1"');
  expect(draw).not.toContain('flight-counter');
  for (const type of ['flipped','saveRevealed'] as const) {
    expect(render({type, seat:1, card:view.hand[0]})).toContain(cardImageKey(view.hand[0]) + '.jpg');
  }
  const receipt = render({type:'took', seat:0, drawn:100, flipped:6, total:106});
  expect(receipt).toContain('接下 106 张');

  expect(receipt).toContain('data-flight-total="6"');
  expect(receipt).toContain('data-flight-shown="6"');
  expect(receipt).not.toContain('flight-counter');
  const victory = render({type:'gameOver', result:{winners:[0], reason:'emptyHand', normalTurns:9}});
  expect(victory).toContain('fx-screen');
  expect(victory).toContain('胜利！');
  expect(victory).not.toContain('<button');
  expect(render({type:'killMoment', seat:1, count:23, initiator:0})).toContain('跳过演出');
});
