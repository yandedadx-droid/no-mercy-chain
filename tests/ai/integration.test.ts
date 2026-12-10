import { expect, it, vi } from 'vitest';
import * as ai from '../../src/ai';
import { createGame, legalPlays, toPlayerView } from '../../src/engine';

it('G-08 offers four bot levels and rotates distinct personalities through five opponents', () => {
  expect(ai.levels).toEqual(['beginner', 'standard', 'expert', 'master']);
  expect(new Set(Array.from({length: 5}, (_, i) => ai.seatPersonality(17, i))).size).toBe(5);
});

it('G-17 returns every offered play once with a finite score and a Chinese reason', async () => {
  const state = createGame({seed: 91, players: 4});
  const view = toPlayerView(state, state.current);
  const options = legalPlays(view.hand, view.currentColor, view.currentSymbol);
  const request = {type: 'play', afterDraw: false, id: 1, seat: state.current,
    person: view.seats[state.current].person, prompt: '', coinActions: [], options} as const;
  expect(options.length).toBeGreaterThan(1);
  for (const method of ['model', 'search'] as const) {
    const rows = method === 'search'
      ? await ai.advise(view, request, {method})
      : ai.advise(view, request, {method});
    expect(rows.map(r => r.optionKey).sort()).toEqual(options.map(o => o.key).sort());
    expect(rows.every((r, i) => Number.isFinite(r.score) && /[\u3400-\u9fff]/u.test(r.reason)
      && (i === 0 || rows[i - 1].score >= r.score))).toBe(true);
  }
});

it('G-17 / R-29 / R-32 logs public tactics but keeps the Death Eye order and carry private', async () => {
  const { publicBotIntent } = await import('../../src/ai/publicIntent');
  const card = {id: 10, kind: 'deathEye', color: null, value: null} as const;
  const carry = {id: 22, kind: 'dodge', color: 'R', value: null} as const;

  expect(publicBotIntent({type: 'cardPlayed', seat: 2, card, carry})).toBeUndefined();
  expect(publicBotIntent({type: 'cardPlayed', seat: 2, card, carry: null})).toBeUndefined();
  expect(publicBotIntent({type: 'deathEyeUsed', seat: 2, count: 1,
    privateTo: {seat: 2, drawn: [carry], returned: [card]}})).toBeUndefined();
  const choke = {id: 23, kind: 'wild10', color: null, value: null} as const;
  const ban = {id: 24, kind: 'ban', color: 'R', value: null} as const;
  expect(publicBotIntent({type: 'cardPlayed', seat: 2, card: choke, carry: ban}))
    .toMatchObject({seat: 2, text: expect.stringContaining('锁喉')});
});

it('G-08 offers the four bot levels on the start page, standard by default, and keeps a saved master choice', async () => {
  const { createElement } = await import('react');
  const { renderToStaticMarkup } = await import('react-dom/server');
  const { Menu } = await import('../../src/ui/Menu');
  const { defaults } = await import('../../src/app/settings');
  vi.stubGlobal('location', {search: ''});
  try {
    for (const aiLevel of ['standard', 'master'] as const) {
      const html = renderToStaticMarkup(createElement(Menu, {start() {}, panel: null, prefs: {...defaults, aiLevel}, change() {}}));
      const select = html.match(/电脑难度<\/span><select[^>]*>(.*?)<\/select>/)?.[1] ?? '';
      expect(select.match(/<option /g)).toHaveLength(4);
      expect(select).toContain('<option value="' + aiLevel + '" selected="">');
    }
  } finally {
    vi.unstubAllGlobals();
  }
});

it.each(['beginner', 'standard', 'expert', 'master'] as const)(
  'G-08 / G-17 starts and replays a complete %s game through the controller', async difficulty => {
    const { GameController } = await import('../../src/app/controller');
    const { verifyReplay } = await import('../../src/app/replay');
    const game = new GameController({players: 4, autoplay: true, speed: 'instant', seed: 176, difficulty});
    try {
      game.spectate('finish');
      await game.start();
      const log = game.exportLog();
      expect(log.config.difficulty).toBe(difficulty);
      expect(game.replaySettings(177).difficulty).toBe(difficulty);
      expect(log.status).toBe('finished');
      if (log.events.some(e => ['duelStarted','swapRequested','backlash','betPlaced'].includes(e.event.type))) {
        expect(game.store.getSnapshot().log.some(e => /激进加码|谨慎保命|赌徒押注|记仇反击|赶牌冲刺/.test(e.intent ?? ''))).toBe(true);
      }
      await expect(verifyReplay(log)).resolves.toBe('一致');
    } finally {
      game.dispose();
    }
  });

it('R-29 remembers public verdict flips by seat until a hidden exchange, and forgets recycled discards', async () => {
  const { PublicCardHistory } = await import('../../src/ai/publicCards');
  const history = new PublicCardHistory();
  const card = {id: 1, kind: 'num', color: 'G', value: 2} as const;
  const initial = {...card, id: 3};
  history.observe({type: 'gameStarted', firstSeat: 1}, initial);
  history.observe({type: 'flipped', seat: 2, card});
  expect(history.current().hands.size).toBe(0);
  history.observe({type: 'chainEnded', taker: 2});
  history.observe({type: 'swapDone', seat: 1, target: 2});
  expect(history.current().hands.get(2)).toEqual([card]);
  history.observe({type: 'lastStandDiscarded', seat: 2, count: 2});
  expect(history.current().hands.size).toBe(0);
  history.observe({type: 'cardPlayed', seat: 1, card, carry: null});
  expect(history.current().discard).toEqual([initial, card]);
  const top = {...card, id: 2};
  history.observe({type: 'cardPlayed', seat: 1, card: top, carry: null});
  history.observe({type: 'reshuffled', count: 5});
  expect(history.current().discard).toEqual([top]);
});

it.each(['expert', 'master'] as const)('R-29 keeps actual %s choices identical across 16 seeds after legal swaps of hidden cards', async level => {
  const state = createGame({seed: 187, players: 4});
  const seat = state.current;
  const original = toPlayerView(state, seat);
  const others = state.seats.filter((_, i) => i !== seat);
  for (let i = 0; i < others[0].hand.length; i++) {
    [others[0].hand[i], others[1].hand[i]] = [others[1].hand[i], others[0].hand[i]];
  }
  const swapped = toPlayerView(state, seat);
  expect(swapped).toEqual(original);
  const request = {type: 'play', id: 1, seat, person: original.seats[seat].person, prompt: '',
    coinActions: [], afterDraw: false, options: legalPlays(original.hand, original.currentColor, original.currentSymbol)} as const;
  expect(request.options.length).toBeGreaterThan(1);

  const clock = vi.spyOn(Date, 'now').mockReturnValue(1000);
  try {
    for (let seed = 0; seed < 16; seed++) {
      const a = ai.createAgent(level, seed), b = ai.createAgent(level, seed);
      expect(await a.decide(request, original)).toEqual(await b.decide(request, swapped));
    }
  } finally {
    clock.mockRestore();
  }
});

it.each(['standard', 'expert', 'master'] as const)(
  'R-32 the %s AI never produces a Death Eye carry', async level => {
    const { table } = await import('../helpers/table');
    const state = table([['w-deatheye','g-dodge','w-verdict','r-d4','b8','y8'],
      ['y1','b1'], ['g1','r1']], 'r2', ['b2','g2','b3','y3','g3','r5']);
    const view = toPlayerView(state, 0);
    const deathEye = view.hand.find(card => card.kind === 'deathEye')!;
    const dodge = view.hand.find(card => card.kind === 'dodge')!;
    const options = legalPlays(view.hand, view.currentColor, view.currentSymbol);

    expect(options.some(option => option.cardId === deathEye.id && option.carryId === dodge.id)).toBe(false);
    for (let seed = 60; seed < 68; seed++) {
      const request = {type: 'play' as const, afterDraw: false, id: seed, seat: 0,
        person: view.seats[0].person, prompt: '', coinActions: [], options};
      const reply = await ai.createAgent(level, seed, 'guardian').decide(request, view);
      const picked = 'optionKey' in reply && options.find(option => option.key === reply.optionKey);
      if (picked && picked.cardId === deathEye.id) expect(picked.carryId).toBeNull();
    }
  });

it('R-23 / R-29 an avenger remembers the attacker by person after a seat swap', async () => {
  const state = createGame({seed: 15, players: 4});
  const chain = {initiator: 2, deliverer: 2, target: 0, total: 0, locked: true,
    verdictColor: null, protected: [], lastAdder: null, steps: []};
  const agent = ai.createAgent('standard', 90, 'avenger');
  const base = {seat: 0, person: 0, coinActions: [], prompt: ''} as const;
  await agent.decide({...base, type: 'respond', chain, id: 1, options: [
    {key: 'take', label: '接下', preview: '', cardId: null, carryId: null},
  ]}, toPlayerView(state, 0));
  [state.seats[1].person, state.seats[2].person] = [state.seats[2].person, state.seats[1].person];
  const options = [1, 2, 3].map(seat => ({seat, key: String(seat), label: '座位' + seat}));
  expect(await agent.decide({...base, type: 'target', digit: 0, id: 2, options}, toPlayerView(state, 0)))
    .toEqual({optionKey: '1'});
});

it('G-17 shares the state encoder without changing any deployed option logit', async () => {
  const {rankOptions, makeModelInput, infer} = await import('../../src/ai/model/infer');
  const state = createGame({seed: 170, players: 6});
  const view = toPlayerView(state, state.current);
  const request = {type: 'play', id: 1, seat: state.current, person: view.seats[state.current].person,
    coinActions: [], prompt: '', afterDraw: false, options: legalPlays(view.hand, view.currentColor, view.currentSymbol)} as const;
  expect(request.options.length).toBeGreaterThan(1);
  for (const {option, score} of rankOptions(request, view)) {
    expect(score).toBeCloseTo(infer(makeModelInput(request, option, view)), 10);
  }
});

it('G-17 explains a retained counter using only the requesting player’s hand', async () => {
  const {table} = await import('../helpers/table');
  const state = table([['r3', 'g-counter'], ['g1'], ['b1']], 'r2');
  const view = toPlayerView(state, 0);
  const options = legalPlays(view.hand, view.currentColor, view.currentSymbol);
  const request = {type: 'play', id: 1, seat: 0, person: 0, coinActions: [], prompt: '', afterDraw: false, options} as const;
  expect(ai.advise(view, request)[0].reason).toContain('留反');
});

it('R-20 / R-29 forgets earlier flips before Death Eye reserves private cards for ordering', async () => {
  const {runGame, eventForSeat} = await import('../../src/engine');
  const {PublicCardHistory} = await import('../../src/ai/publicCards');
  const seed = 6200030;
  const state = createGame({seed, players: 5, humanSeat: null});
  const history = new PublicCardHistory();
  let orders = 0;
  const agents = state.persons.map((_, i) => {
    const bot = ai.createAgent('standard', seed + i);
    const decide: typeof bot.decide = (req, view, signal) => {
      if (req.type === 'orderCards') {
        orders++;
        for (const [seat, cards] of history.current().hands) {
          for (const card of cards) expect(state.seats[seat].hand.some(c => c.id === card.id)).toBe(true);
        }
      }
      return bot.decide(req, view, signal);
    };
    return {...bot, decide};
  });
  await runGame(state, {agents, onEvent: event => history.observe(eventForSeat(event, null))});
  expect(orders).toBeGreaterThan(0);
});

it.each(['expert', 'master'] as const)('R-25 %s can spend mercy before a forced lethal take', async level => {
  const {table} = await import('../helpers/table');
  const state = table([['r2', 'b1'], ['b4'], ['y3']], 'r3');
  const view = toPlayerView(state, 0);
  const chain = {total: 21, locked: true, initiator: 1, deliverer: 1, target: 0,
    lastAdder: 1, protected: [], verdictColor: null, steps: []};
  const request = {type: 'respond', seat: 0, person: 0, chain, id: 4, prompt: '',
    coinActions: ['mercy'], options: [{key: 'take', label: '接下', preview: '', cardId: null, carryId: null}]} as const;
  expect(await ai.createAgent(level, 9, 'guardian').decide(request, view)).toEqual({coin: 'mercy'});
});
