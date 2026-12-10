import { afterEach, expect, it, vi } from 'vitest';
import * as ai from '../../src/ai';
import * as engine from '../../src/engine';
import { createGame, toPlayerView } from '../../src/engine';
import { botsFromQuery, GameController } from '../../src/app/controller';
import { table } from '../helpers/table';
import { verifyReplay } from '../../src/app/replay';
import { HumanAgent } from '../../src/app/humanAgent';

const settings = { players: 4, seed: 7, speed: 'fast' as const };
afterEach(() => vi.useRealTimers());

it('R-29 stores only the projected cards, including during a human request', async () => {
  vi.useFakeTimers();
  const game = new GameController(settings);
  const initial = createGame(settings);
  const done = game.start();
  await vi.advanceTimersByTimeAsync(0);
  const serialized = JSON.stringify(game.store.getSnapshot());
  for (const card of initial.seats.slice(1).flatMap(seat => seat.hand)) {
    expect(serialized).not.toMatch(new RegExp('"id":' + card.id + '[,}]'));
  }
  await vi.runAllTimersAsync();
  const snapshot = game.store.getSnapshot();
  expect(snapshot.request?.person).toBe(0);
  expect(snapshot.view?.seats.every(seat => !('hand' in seat))).toBe(true);
  expect(snapshot.log.every(({event: e}) => e.type !== 'drew' || e.seat === 0 || !e.privateTo)).toBe(true);
  game.dispose();
  await done;
});

it('G-14 abort rejects a pending human request and ignores stale or duplicate answers', async () => {
  const abort = new AbortController();
  const human = new HumanAgent(() => {});
  const view = toPlayerView(createGame(settings), 0);
  const request = { id: 2, person: 0, seat: 0, type: 'confirm', prompt: '', options: [{key: 'yes', label: '是'}], coinActions: ['mercy', 'malice'] } as const;
  expect(human.pollCoin(view)).toBeNull();
  const first = human.decide(request, view, abort.signal);
  expect(human.answer(1, {optionKey: 'yes'})).toBe(false);
  expect(human.answer(2, {optionKey: 'yes'})).toBe(true);
  expect(human.answer(2, {optionKey: 'yes'})).toBe(false);
  await expect(first).resolves.toEqual({optionKey: 'yes'});
  const pending = human.decide({...request, id: 3}, view, abort.signal);
  abort.abort();
  await expect(pending).rejects.toMatchObject({name: 'AbortError'});
});

it('G-14 disposes pacing timers and subscribers across three games; only the latest advances', async () => {
  vi.useFakeTimers();
  const games = [];
  for (let i = 0; i < 3; i++) {
    const game = new GameController(settings);
    const listener = vi.fn();
    game.store.subscribe(listener);
    const done = game.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(vi.getTimerCount()).toBe(1);
    if (i < 2) {
      game.dispose();
      await done;
      expect(vi.getTimerCount()).toBe(0);
      listener.mockClear();
    }
    games.push({game, listener, done});
  }
  await vi.runAllTimersAsync();
  for (const old of games.slice(0, 2)) {
    expect(old.listener).not.toHaveBeenCalled();
    expect(old.game.store.getSnapshot()).toMatchObject({view: null, log: [], request: null});
  }
  const last = games[2];
  expect(last.game.store.getSnapshot().request).not.toBeNull();
  last.game.dispose();
  await last.done;
  expect(last.game.store.getSnapshot().request).toBeNull();
  expect(vi.getTimerCount()).toBe(0);
});

it('G-08 seed 7 autoplay reaches the result and a new controller deals a fresh table', async () => {
  vi.useFakeTimers();
  const game = new GameController({...settings, autoplay: true, speed: 'instant'});
  const done = game.start();
  await vi.runAllTimersAsync();
  await done;
  expect(game.store.getSnapshot().error).toBeNull();
  expect(game.store.getSnapshot().view?.result?.winners.length).toBeGreaterThan(0);
  expect(game.store.getSnapshot().log[0].event.type).toBe('gameOver');
  game.dispose();
  const next = new GameController({...settings, seed: 8});
  const initial = next.store.getSnapshot();
  expect(initial.view?.normalTurns).toBe(0);
  expect(initial.view?.hand).toHaveLength(10);
  expect(initial.log).toEqual([]);
  expect(initial.request).toBeNull();
  next.dispose();
});

it('G-14 pause holds the current event and resume continues exactly once', async () => {
  vi.useFakeTimers();
  const game = new GameController(settings);
  const done = game.start();
  await vi.advanceTimersByTimeAsync(0);
  game.pause();
  const log = game.store.getSnapshot().log;
  await vi.advanceTimersByTimeAsync(5000);
  expect(game.store.getSnapshot().log).toBe(log);
  game.resume();
  await vi.runAllTimersAsync();
  expect(game.store.getSnapshot().request).not.toBeNull();
  game.dispose();
  await done;
});

it('R-29 redacts every opponent draw in the event log during an entire game', async () => {
  vi.useFakeTimers();
  const game = new GameController({...settings, autoplay: true, speed: 'instant'});
  const done = game.start();
  await vi.runAllTimersAsync();
  await done;
  const {log, debugSnapshot} = game.store.getSnapshot();
  const draws = log.map(entry => entry.event).filter(e => e.type === 'drew' && e.seat !== 0);
  expect(draws.length).toBeGreaterThan(0);
  for (const draw of draws) expect(Object.keys(draw).sort()).toEqual(['count', 'seat', 'type']);
  expect(debugSnapshot).toBeUndefined();
  game.dispose();
});

it('G-14 controller disposal rejects the actual decision awaited by runGame', async () => {
  vi.useFakeTimers();
  const decide = vi.spyOn(HumanAgent.prototype, 'decide');
  const game = new GameController(settings);
  try {
    const done = game.start();
    await vi.runAllTimersAsync();
    expect(decide).toHaveBeenCalledTimes(1);
    const pending = expect(decide.mock.results[0].value).rejects.toMatchObject({name: 'AbortError'});
    game.dispose();
    await pending;
    await done;
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    game.dispose();
    decide.mockRestore();
  }
});

it.each(['fast', 'finish'] as const)('G-08 an eliminated player can spectate to the real result (%s)', async mode => {
  vi.useFakeTimers();

  const table = createGame(settings);
  table.seats[0].alive = false;
  const setup = vi.spyOn(engine, 'createGame').mockReturnValueOnce(table);
  const game = new GameController(settings);
  setup.mockRestore();
  const done = game.start();
  await vi.runAllTimersAsync();
  expect(game.store.getSnapshot()).toMatchObject({watching: 'choice', paused: true});
  game.spectate(mode);
  await vi.runAllTimersAsync();
  await done;
  const end = game.store.getSnapshot();
  expect(end.error).toBeNull();
  expect(end.view?.result?.winners.length).toBeGreaterThan(0);
  expect(end.view?.result?.winners).not.toContain(0);
  game.dispose();
});

it('RV-004 records player names for every event in a real game, including chain participants', async () => {
  vi.useFakeTimers();
  const game = new GameController({...settings, autoplay: true, speed: 'instant'});
  const done = game.start();
  await vi.runAllTimersAsync();
  await done;
  const {log, view} = game.store.getSnapshot();
  expect(view?.result).toBeTruthy();
  expect(log.every(entry => /^(你|电脑 [1-3])/.test(entry.text))).toBe(true);
  expect(log.every(entry => !/座位 ?\d/.test(entry.text))).toBe(true);
  for (const {event, text, personsBySeat} of log) {
    const roster = personsBySeat ?? view!.seats.map(seat => seat.person);
    const nameAt = (seat: number) => view!.seats.find(seatView => seatView.person === roster[seat])!.name;
    if (event.type === 'chainStarted') {
      const total = event.chain.total === 0 ? '上锁' : '+' + event.chain.total;
      expect(text).toBe(nameAt(event.chain.initiator) + ' 发起连锁（' + total + '）');
    }
    if (event.type === 'took') expect(text).toBe(nameAt(event.seat) + ' 接下 ' + event.total + ' 张');
  }
  game.dispose();
});

it.each([
  {query: '', autoplay: true, random: false},
  {query: '?bots=random', autoplay: true, random: true},
  {query: '', autoplay: false, random: false},
])('G-09 chooses seeded agents with query "$query" and autoplay=$autoplay', async ({query, autoplay, random}) => {
  const standard = vi.spyOn(ai, 'createHeuristicAgent');
  const fallback = vi.spyOn(ai, 'createRandomAgent');
  const game = new GameController({...settings, autoplay, bots: botsFromQuery(new URLSearchParams(query))});
  try {
    const done = game.start();
    const seeds = Array.from({length: 4}, (_, i) => settings.seed + i + 1).slice(autoplay ? 0 : 1);
    expect(standard.mock.calls.map(([{seed}]) => seed)).toEqual(random ? [] : seeds);
    expect(fallback.mock.calls.map(([seed]) => seed)).toEqual(random ? seeds : []);
    game.dispose();
    await done;
  } finally {
    game.dispose();
    standard.mockRestore();
    fallback.mockRestore();
  }
});

function scriptedController(hands: string[][], turns: number, decide: engine.Agent['decide']) {
  const state = table(hands);
  state.rules.turnCap = turns;
  state.persons.forEach((p,i) => { p.name = i ? '电脑 ' + i : '你'; p.isHuman = i === 0; });
  const setup = vi.spyOn(engine, 'createGame').mockReturnValueOnce(state);
  const bots = vi.spyOn(ai, 'createHeuristicAgent').mockReturnValue({decide});
  try {
    const game = new GameController({...settings, players: hands.length, autoplay: true, speed: 'instant'});
    game.start();
    return game;
  } finally {
    setup.mockRestore();
    bots.mockRestore();
  }
}

it('R-20 / R-29 logs private Death Eye cards and return order only for their owner', async () => {
  vi.useFakeTimers();
  const game = scriptedController([['w-deatheye','r5'], ['w-deatheye','g1'], ['r4']], 2, async req => {
    if (req.type === 'play') return {optionKey: req.options[0].key};
    if (req.type === 'color') return {optionKey: 'R'};
    if (req.type === 'selectCards') return {cardIds: req.candidates.slice(0,req.min).map(c => c.id)};
    if (req.type === 'orderCards') return {cardIds: req.cards.map(c => c.id)};
    throw Error(req.type);
  });
  const done = game.start();
  await vi.runAllTimersAsync();
  await done;
  const entries = game.store.getSnapshot().log.filter(entry => entry.event.type === 'deathEyeUsed');
  const observed = new Set<string>();
  for (const {event, text} of entries) {
    if (event.type !== 'deathEyeUsed') continue;
    if (event.seat === 0) {
      expect(event.privateTo).toBeDefined();
      const cards = event.privateTo!;
      expect(text).toContain('拿到' + cards.drawn.map(engine.cardName).join('、'));
      expect(text).toContain('从牌堆顶向下放回' + cards.returned.map(engine.cardName).join('、'));
      observed.add('own');
    } else {
      expect(event).not.toHaveProperty('privateTo');
      expect(text).toBe('电脑 ' + event.seat + ' 使用了死亡之眼');
      observed.add('opponent');
    }
  }
  expect(observed.size).toBe(2);
  game.dispose();
});

it('R-18 backlash stays directed at the initiator through the second kill moment', async () => {
  vi.useFakeTimers();
  const game = scriptedController([['w-d10','r3'], ['w-d10','g1'], ['w-laststand','b1']], 1, async req => {
    if (req.type === 'play' || req.type === 'color') return {optionKey: req.options[0].key};
    if (req.type === 'respond') return {optionKey: req.seat === 1 ? req.options[0].key : 'take'};
    if (req.type === 'save') return {optionKey: req.options[0].key};
    throw Error(req.type);
  });
  const reflected: string[] = [];
  game.store.subscribe(() => {
    const {killMoment, log} = game.store.getSnapshot();
    if (killMoment?.reflected) reflected.push([log[0].event.type, killMoment.seat, killMoment.count].join('/'));
  });
  const done = game.start();
  await vi.runAllTimersAsync();
  await done;
  expect(reflected).toContain('backlash/0/20');
  expect(reflected).toContain('killMoment/0/20');
  expect(game.store.getSnapshot().killMoment).toBeNull();
  game.dispose();
});

it.each([0,7,10])('§4/R-22/R-23/R-24 person 0 resolves carried %i via the controller', async digit => {
  vi.useFakeTimers();
  const state = table([['w-discard','g'+digit,'r9','r-counter'],['b8','b5','b4'],['y3','y4']]);
  state.persons[0].isHuman = true;
  state.rules.firstRoundProtection = false;
  state.rules.turnCap = 1;
  const setup = vi.spyOn(engine,'createGame').mockReturnValueOnce(state);
  const game = new GameController({...settings, players: 3, speed: 'instant'});
  setup.mockRestore();
  const done = game.start();
  try {
    const types: string[] = [];
    let newHand: string[] | undefined;
    for (let step = 0; step < 16; step++) {
      await vi.runAllTimersAsync();
      const {view,request,error} = game.store.getSnapshot();
      expect(error).toBeNull();
      if (view?.result) break;
      expect(request?.person).toBe(0);
      if (!request || !view) throw Error('缺少人类请求');
      types.push(request.type);
      let reply: engine.DecisionResponse;
      switch (request.type) {
        case 'play': reply = {optionKey: request.options.find(o => o.carryId === view.hand[1].id)!.key}; break;
        case 'confirm': reply = {optionKey:'yes'}; break;
        case 'target': reply = {optionKey:request.options[0].key}; break;
        case 'duelPick': reply = {cardIds:[request.candidates[0].id]}; break;
        case 'react': reply = {optionKey: 'pass'}; break;
        case 'selectCards':
          if (digit === 7) {
            expect(view.seat).toBe(1);
            newHand = view.hand.map(engine.cardImageKey);
          }
          reply = {cardIds:[]};
          break;
        default: throw Error(request.type);
      }
      expect(game.answer(request.id,reply)).toBe(true);
    }
    expect(types).toContain('confirm');
    if (digit === 0) expect(types).toContain('duelPick');
    if (digit === 7) expect(newHand).toEqual(['b8','b5','b4']);
    const end = game.store.getSnapshot();
    expect(end.view?.result).toBeTruthy();
    expect(end.log.some(e => e.event.type === ({0:'duelResult',7:'swapDone',10:'shuffleDone'}[digit]))).toBe(true);
  } finally {
    game.dispose();
    await done;
  }
});

it('R-25 consumes a queued mercy once at the next safe point', async () => {
  vi.useFakeTimers();
  const game = new GameController({...settings, speed: 'instant'});
  const done = game.start();
  try {
    expect(game.useCoin('mercy')).toBe(true);
    expect(game.store.getSnapshot().queuedCoin).toBe('mercy');
    expect(game.useCoin('malice')).toBe(false);
    await vi.runAllTimersAsync();
    const state = game.store.getSnapshot();
    expect(state.queuedCoin).toBeNull();
    expect(state.log.filter(e => e.event.type === 'mercyUsed' && e.event.seat === 0))
      .toMatchObject([{event: {count: 10}}]);
    expect(state.error).toBeNull();
  } finally {
    game.dispose();
    await done;
  }
});

it('R-25 a queued coin reaches the first safe point during a long opening presentation', async () => {
  vi.useFakeTimers();
  const game = new GameController({...settings,seed:37,speed:'medium'},
    (event,_view,_speed,duration) => event.type === 'gameStarted' ? 2923 : duration);
  const done = game.start();
  try {
    expect(game.useCoin('mercy')).toBe(true);
    expect(game.exportLog().decisions).toEqual([]);
    await vi.advanceTimersByTimeAsync(2000);
    const {view,queuedCoin,log} = game.store.getSnapshot();
    expect(queuedCoin).toBeNull();
    expect(view?.publicPool).toBe(1);
    expect(log.filter(l => l.event.type === 'mercyUsed')).toHaveLength(1);
    game.pause();
    const partial = game.exportLog();
    expect(partial.status).toBe('unfinished');
    expect(partial.decisions).toContainEqual(expect.objectContaining({type: 'pollCoin', poll: 1, person: 0, reply: 'mercy'}));
    await expect(verifyReplay(partial)).resolves.toBe('一致（未结束）');
  } finally { game.dispose(); await done; vi.useRealTimers(); }
});

it('RULEBOOK §3 rotates the opening seat through three consecutive rematches', async () => {
  vi.useFakeTimers();
  const initial = {...settings, players:3, autoplay:true, speed:'instant' as const};
  const first = createGame(initial).current;
  let game = new GameController(initial);
  try {
    for (let round = 0; round <= 3; round++) {
      const expected = (first + round) % initial.players;
      const {view} = game.store.getSnapshot();
      expect(view?.current).toBe(expected);
      const name = view!.seats[expected].name;
      const done = game.start();
      await vi.runAllTimersAsync();
      await done;
      const {log, view:end} = game.store.getSnapshot();
      expect(end?.result).toBeTruthy();
      expect(log.find(({event}) => event.type === 'turnStarted' && event.normalTurns === 1)?.event)
        .toMatchObject({seat:expected});
      expect(game.opening).toEqual({seat:expected, name});
      if (round < 3) {
        const next = game.replaySettings(initial.seed + round + 1);
        game.dispose();
        game = new GameController(next);
      }
    }
  } finally { game.dispose(); }
});

it('G-14 debug counts reflect three replacements, pacing waits and actual subscriptions', async () => {
  vi.useFakeTimers();
  for (let deal = 0; deal < 4; deal++) {
    const game = new GameController({...settings, debug: true});
    const unsubscribe = game.store.subscribe(() => {});
    const done = game.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(GameController.resourceCounts()).toEqual({games: 1, timers: 1, subscribers: 1});
    unsubscribe();
    await vi.runAllTimersAsync();
    expect(GameController.resourceCounts()).toEqual({games: 1, timers: 0, subscribers: 0});
    game.dispose();
    await done;
    expect(vi.getTimerCount()).toBe(0);
    expect(GameController.resourceCounts()).toEqual({games: 0, timers: 0, subscribers: 0});
  }
});
