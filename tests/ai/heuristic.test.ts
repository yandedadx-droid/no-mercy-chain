import { expect, it } from 'vitest';
import * as ai from '../../src/ai';
import { createGame, toPlayerView } from '../../src/engine';
import { responseOptions } from '../../src/engine/chain';
import { legalPlays } from '../../src/engine/play';
import type { Card, CardKind, ChainPublic, Color } from '../../src/engine/types';

const base = { id: 1, seat: 0, person: 0, prompt: '', coinActions: [] };
const card = (id: number, kind: CardKind, color: Color | null = null): Card =>
  ({ id, kind, color, value: kind === 'num' ? 3 : null });
function table(hand: Card[]) {
  const state = createGame({ seed: 9, players: 4 });
  state.seats[0].hand = hand;
  return state;
}
function agent(seed = 1) {
  return ai.createHeuristicAgent({ seed });
}

it('R-19 always empties the hand with the winning carry', async () => {
  const hand = [card(0, 'wild6'), card(1, 'counter', 'R')];
  const view = toPlayerView(table(hand), 0);
  const req = { ...base, type: 'play', afterDraw: false, options: legalPlays(hand, 'R', 'num') } as const;
  for (let seed = 0; seed < 20; seed++)
    expect(await agent(seed).decide(req, view)).toEqual({ optionKey: 'play:0:1' });
});

it('R-15 / R-19 finds a winning same-color discard ahead of an attack', async () => {
  const hand = [card(0, 'wildDiscard'), card(1, 'num', 'R'), card(2, 'ban', 'R')];
  const view = toPlayerView(table(hand), 0);
  const options = legalPlays(hand, 'R', 'num');
  const reply = await agent().decide({ ...base, type: 'play', afterDraw: false, options }, view);
  expect('optionKey' in reply && options.find(o => o.key === reply.optionKey)?.cardId).toBe(0);
});

it.each(['counter', 'dodge'] as const)('RULEBOOK §5 / R-01 lethal locked chain uses legal %s', async kind => {
  const state = table([card(0, 'plus4', 'R'), card(1, kind, 'R'), card(2, 'counter', 'B')]);
  state.currentColor = 'R';
  state.currentSymbol = 'num';
  const chain: ChainPublic = { total: state.killLine, locked: true, target: 0, deliverer: 3,
    initiator: 3, lastAdder: 3, protected: [], steps: [], verdictColor: null };
  const options = responseOptions(state, chain);
  expect(options.map(o => o.key)).toEqual(['respond:1', 'take']);
  expect(options.map(o => o.key)).not.toContain('respond:2');
  expect(await agent().decide({ ...base, type: 'respond', chain, options }, toPlayerView(state, 0)))
    .toEqual({ optionKey: 'respond:1' });
});

it('R-29 replacing opponent hands preserves the seeded decisions', async () => {
  const hand = [card(0, 'num', 'R'), card(1, 'num', 'R'), card(2, 'counter', 'R')];
  const state = table(hand);
  const req = { ...base, type: 'play', afterDraw: false, options: legalPlays(hand, 'R', 'num') } as const;
  const before = toPlayerView(state, 0);
  for (const seat of state.seats.slice(1)) seat.hand = seat.hand.map(c => card(c.id, 'deathEye'));
  const after = toPlayerView(state, 0);
  const first = agent(), second = agent();
  for (let i = 0; i < 15; i++)
    expect(await first.decide(req, before)).toEqual(await second.decide(req, after));
});

it('R-07 / R-17 / R-20 keeps defenses, returns weak cards and chooses backlash', async () => {
  const hand = [card(0, 'num', 'R'), card(1, 'num', 'R'), card(2, 'deathEye')];
  const view = toPlayerView(table(hand), 0);
  const bot = agent();
  for (const reason of ['背水一战', '死亡之眼']) {
    const reply = await bot.decide({ ...base, type: 'selectCards', reason, candidates: hand, min: 0, max: 2 }, view);
    expect('cardIds' in reply && reply.cardIds.sort()).toEqual([0, 1]);
  }
  const options = ['lastStand', 'deathEye'].map(key => ({ key, label: key }));
  expect(await bot.decide({ ...base, type: 'save', options }, view)).toEqual({ optionKey: 'lastStand' });
});

it('RULEBOOK §5 prefers bounce, pass, add, then lock at the kill line', async () => {
  const state = table([card(0, 'counter', 'R'), card(1, 'dodge', 'R'), card(2, 'plus2', 'R'),
    card(3, 'ban', 'R'), card(4, 'num', 'G'), card(5, 'plus2', 'B')]);
  state.currentColor = 'R';
  state.currentSymbol = 'num';
  const chain: ChainPublic = { total: state.killLine, locked: false, target: 0, deliverer: 3,
    initiator: 3, lastAdder: 3, protected: [], steps: [], verdictColor: null };
  expect(responseOptions(state, chain).map(o => o.key)).not.toContain('respond:5');
  for (let id = 0; id < 4; id++) {
    const options = responseOptions(state, chain);
    expect(await agent().decide({ ...base, type: 'respond', chain, options }, toPlayerView(state, 0)))
      .toEqual({ optionKey: 'respond:' + id });
    state.seats[0].hand.shift();
  }
});

it('RULEBOOK §4 locks the next live one-card opponent in reverse direction', async () => {
  const hand = [card(0, 'ban', 'R'), card(1, 'num', 'R'), card(2, 'dodge', 'Y')];
  const state = table(hand);
  state.direction = -1;
  state.seats[3].alive = false;
  state.seats[2].hand.length = 1;
  const req = { ...base, type: 'play', afterDraw: false, options: legalPlays(hand, 'R', 'num') } as const;
  expect(await agent().decide(req, toPlayerView(state, 0))).toEqual({ optionKey: 'play:0' });
  state.seats[2].hand.push(card(4, 'num', 'R'));
  expect(await agent().decide(req, toPlayerView(state, 0))).toEqual({ optionKey: 'play:1' });
});

it('R-05 / R-20 declares majority color and puts the strongest returned card on top', async () => {
  const hand = [card(0, 'parry4'), card(1, 'num', 'B'), card(2, 'num', 'B'), card(3, 'counter', 'R')];
  const view = toPlayerView(table(hand), 0);
  const options = ['R', 'Y', 'G', 'B'].map(key => ({ key, label: key }));
  expect(await agent().decide({ ...base, type: 'color', reason: '黑牌单出', options }, view))
    .toEqual({ optionKey: 'B' });
  const reply = await agent().decide({ ...base, type: 'orderCards', cards: hand }, view);
  expect('cardIds' in reply && reply.cardIds.slice(0, 2)).toEqual([0, 3]);
});

it('R-01 accepts a small packet to preserve the last stand defense', async () => {
  const state = table([card(0, 'lastStand'), card(1, 'num', 'R')]);
  const chain: ChainPublic = { total: 2, locked: false, target: 0, deliverer: 3,
    initiator: 3, lastAdder: 3, protected: [], steps: [], verdictColor: null };
  const options = responseOptions(state, chain);
  expect(await agent().decide({ ...base, type: 'respond', chain, options }, toPlayerView(state, 0)))
    .toEqual({ optionKey: 'take' });
});

it('§8/R-25 spends mercy on an undefended large hand or a lethal take-only request', async () => {
  const state = table(Array.from({ length: 16 }, (_, i) => card(i, 'num', 'R')));
  const bot = agent();
  expect(bot.pollCoin?.(toPlayerView(state, 0))).toBe('mercy');
  state.seats[0].hand = [card(0, 'num', 'R')];
  const chain: ChainPublic = { total: 20, locked: true, target: 0, deliverer: 3,
    initiator: 3, lastAdder: 3, protected: [], steps: [], verdictColor: null };
  expect(await bot.decide({ ...base, coinActions: ['mercy'], type: 'respond', chain,
    options: responseOptions(state, chain) }, toPlayerView(state, 0))).toEqual({ coin: 'mercy' });
});

it('§8/R-26 bets before its own heavy attack and respects disabled actions', async () => {
  const hand = [card(0, 'wild10'), card(1, 'wild6'), card(2, 'parry8')];
  const state = table(hand);
  const req = { ...base, type: 'play', afterDraw: false, options: legalPlays(hand, 'R', 2) } as const;
  expect(await agent().decide({ ...req, coinActions: ['malice'] }, toPlayerView(state, 0))).toEqual({ coin: 'malice' });
  expect(await agent().decide(req, toPlayerView(state, 0))).toHaveProperty('optionKey');
});

it('R-21/R-23/R-24 weighs its own hand and public opponent counts', async () => {
  const hand = [card(1,'num','R'), card(2,'counter','B')];
  const state = table(hand);
  state.seats[2].hand.length = 1;
  const view = toPlayerView(state,0);
  const options = ['yes','no'].map(key => ({key,label:key}));
  const bot = agent();
  for (const [digit, key] of [[0,'yes'],[7,'yes'],[10,'no']] as const) {
    expect(await bot.decide({...base,type:'confirm',digit,options},view)).toEqual({optionKey:key});
  }
  const targets = [1,2].map(seat => ({seat,key:String(seat),label:String(seat)}));
  expect(await bot.decide({...base,type:'target',digit:7,options:targets},view)).toEqual({optionKey:'2'});
  expect(await bot.decide({...base,type:'target',digit:0,options:targets},view)).toEqual({optionKey:'1'});
  state.seats[0].hand = [card(1,'num','R'), card(2,'num','B')];
  expect(await bot.decide({...base,type:'confirm',digit:10,options},toPlayerView(state,0))).toEqual({optionKey:'yes'});
});

it('R-22 uses its own commitment to decide whether to flip', async () => {
  const view = toPlayerView(table([card(7,'counter','B')]),0);
  const req = {...base,type:'react',context:'duelMode',high:true,
    options:[{key:'card:7',label:'蓝反'},{key:'pass',label:'不出'}]} as const;
  expect(await agent().decide({...req,ownValue:2},view)).toEqual({optionKey:'card:7'});
  expect(await agent().decide({...req,ownValue:9},view)).toEqual({optionKey:'pass'});
});

it('R-22 refuses a challenge with a weak hand and a dodge', async () => {
  const view = toPlayerView(table([card(7,'dodge','B'),card(8,'num','R')]),0);
  const req = {...base,type:'react',context:'duelChallenge',
    options:[{key:'card:7',label:'蓝闪'},{key:'pass',label:'不出'}]} as const;
  expect(await agent().decide(req,view)).toEqual({optionKey:'card:7'});
});

it('R-22/RV-016 standard and random agents always commit a candidate, including a zero', async () => {
  const zero = {...card(10, 'num', 'R'), value: 0};
  for (const candidates of [[zero], [zero, card(11, 'num', 'B')]]) {
    const view = toPlayerView(table(candidates), 0);
    for (const bot of [agent(), ai.createRandomAgent(1)]) {
      const reply = await bot.decide({...base, type:'duelPick', candidates}, view);
      if (!('cardIds' in reply)) throw Error('Expected duelPick cardIds');
      expect(reply.cardIds).toHaveLength(1);
      expect(candidates.map(c => c.id)).toContain(reply.cardIds[0]);
    }
  }
});
