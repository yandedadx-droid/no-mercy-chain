import { expect, it } from 'vitest';
import { createRandomAgent } from '../../src/ai';
import { createGame, eventForSeat, eventMessage, runGame, toPlayerView,
  type Agent, type DecisionRequest, type EngineMessage, type GameEvent, type PlayerView } from '../../src/engine';
import { GameRuntime } from '../../src/engine/runtime';
import { table } from '../helpers/table';

function checkMessage(value: EngineMessage | undefined, key: string | RegExp) {
  expect(value).toEqual({ key: typeof key === 'string' ? key : expect.stringMatching(key), params: expect.any(Object) });
  expect(JSON.stringify(value)).not.toMatch(/\p{Script=Han}/u);
}

const prompts = {
  play: /^prompt\.(play|afterDraw)$/, color: 'prompt.color', respond: 'prompt.respond',
  selectCards: /^prompt\.(deathEye|lastStand|discardExtras)$/, orderCards: 'prompt.orderCards',
  save: 'prompt.save', confirm: 'prompt.activate', target: 'prompt.target', duelPick: 'prompt.duelPick',
  react: /^prompt\.(duelChallenge|duelMode|swap|swapBounced|shuffle)$/,
} satisfies Record<DecisionRequest['type'], string | RegExp>;

function checkDecision(req: DecisionRequest, view: PlayerView) {
  checkMessage(req.promptMessage, prompts[req.type]);
  if (req.type === 'confirm' || req.type === 'target') expect(req.promptMessage?.params).toEqual({ digit: req.digit });
  if (req.type === 'react' && req.context !== 'swap') expect(req.promptMessage?.key).toBe('prompt.' + req.context);
  if (req.type === 'play') expect(req.promptMessage?.key).toBe(req.afterDraw ? 'prompt.afterDraw' : 'prompt.play');
  if (req.type === 'play' || req.type === 'respond') {
    for (const option of req.options) {
      const card = view.hand.find(c => c.id === option.cardId);
      const carry = view.hand.find(c => c.id === option.carryId);
      checkMessage(option.labelMessage, card ? carry ? 'option.carry' : 'option.card' : 'option.take');
      const preview = req.type === 'play' ? 'preview.sequence' : card ? 'preview.respond.' + (carry ?? card).kind : 'preview.take';
      checkMessage(option.previewMessage, option.outcome?.immediateWin ? 'outcome.emptyHand' : preview);
    }
  } else if ('options' in req) {
    for (const option of req.options) {
      let key: string;
      switch (req.type) {
        case 'save': key = 'option.save.' + option.key; break;
        case 'confirm': key = option.key === 'yes' ? 'option.activate' : 'option.decline'; break;
        case 'target': key = 'option.target'; break;
        case 'color': key = 'option.color'; break;
        case 'react': key = option.key === 'pass' ? 'option.pass' : 'option.card'; break;
      }
      checkMessage(option.labelMessage, key);
    }
  }
}

it('R-17/R-20/R-21/R-29 all live decision types and public messages use semantic keys in two seeded games', async () => {
  const seen = new Set<string>();

  for (const seed of [32, 0]) {
    const s = createGame({ seed, players: 4, humanSeat: null });
    const agents: Agent[] = s.persons.map((_, i) => {
      const bot = createRandomAgent(((seed ^ 0xa5a5a5a5) + i * 0x9e3779b9) >>> 0);
      return { pollCoin: bot.pollCoin, decide(req, view, signal) {
        seen.add(req.promptMessage?.key ?? '');
        checkDecision(req, view);
        return bot.decide(req, view, signal);
      } };
    });
    await runGame(s, { agents, onEvent(event, snapshot) {
      const spectator = toPlayerView(snapshot, null);
      const visible = eventForSeat(event, null);
      const publicText = eventMessage(event, spectator);
      expect(eventMessage(visible, spectator)).toEqual(publicText);
      const key = event.type === 'coinMoved' && event.settlement ? 'event.betVoided' : 'event.' + event.type;
      checkMessage(publicText, key);
      if (event.type === 'duelPicked') expect(publicText.params).toEqual({ seat: event.seat });
      if (event.type === 'drew' || event.type === 'deathEyeUsed' || event.type === 'lastStandDiscarded') {
        expect(publicText.params).toEqual({ seat: event.seat, count: event.count });
      }
      if (event.type === 'eliminated') {
        expect(visible).toMatchObject({ cause: { yourLastOptions: null } });
        expect(Object.keys(publicText.params).sort()).toEqual([
          'seat', 'flipped', 'drawn', 'initiator', 'killLine', 'lastRaiser', 'received', 'source',
        ].sort());
      }
    } });
  }
  expect([...seen].sort()).toEqual([
    'play', 'afterDraw', 'color', 'respond', 'deathEye', 'discardExtras', 'lastStand', 'orderCards', 'save',
    'activate', 'target', 'duelPick', 'duelMode', 'duelChallenge', 'swap', 'swapBounced', 'shuffle',
  ].map(name => 'prompt.' + name).sort());
});

class SummaryRuntime extends GameRuntime {
  remember(request: DecisionRequest) { this.recordDecision(request); }
}

it('R-20 the order adapter summary records the exact returned set', () => {
  const state = table([['w-deatheye', 'r-d4', 'g1'], ['w-laststand', 'y1'], ['g2']], 'r2', ['b3', 'b4', 'b5', 'b6', 'b7']);
  const cards = [...state.seats[0].hand, ...state.drawPile.slice(-2)];
  const runtime = new SummaryRuntime(state, { agents: [] });
  runtime.remember({ type: 'orderCards', id: 42, seat: 0, person: 0, prompt: '',
    promptMessage: { key: 'prompt.orderCards', params: {} }, coinActions: [], cards });
  expect(runtime.lastOptionsFor(0)).toMatchObject({ id: 42, type: 'orderCards', options: [],
    selection: { min: 5, max: 5, cardIds: cards.map(card => card.id) } });
});

it('R-18/R-20/R-25 summaries record the final request through the retry adapter', async () => {
  const s = table([['w-d10', 'r1', 'g2'], ['r-counter', 'y1'], ['g3']], 'r2', ['b-counter', 'b1']);
  s.rules.turnCap = 1;
  s.rules.mercyRedraw = 2;
  s.killLine = 10;
  s.persons[0].coins = 0;
  s.publicPool = 1;
  const [black, carry] = s.seats[0].hand;
  const events: GameEvent[] = [];
  const offered: DecisionRequest[] = [];
  const agent: Agent = { async decide(req) {
    offered.push(req);
    switch (req.type) {
      case 'play': return { optionKey: req.options.find(o => o.cardId === black.id && o.carryId === carry.id)!.key };
      case 'respond': return req.coinActions.includes('mercy') ? { coin: 'mercy' } : { optionKey: 'take' };
      case 'selectCards': return { cardIds: req.candidates.slice(0, req.min).map(c => c.id) };
      case 'orderCards': return { cardIds: req.cards.map(c => c.id).reverse() };
      case 'save': return { optionKey: 'lastStand' };
      default: throw Error(req.type);
    }
  } };
  await runGame(s, { agents: [agent, agent, agent], onEvent(e) { events.push(e) } });
  const out = events.find(e => e.type === 'eliminated')!;
  const last = offered.filter(req => req.person === out.seat).at(-1)!;
  const summary = out.cause?.yourLastOptions;
  expect(summary).toMatchObject({ id: last.id, type: last.type, coinActions: last.coinActions });
  const responses = offered.filter(req => req.type === 'respond');
  expect(responses).toHaveLength(2);
  expect(responses[0].options[0].key).not.toBe(responses[1].options[0].key);
  expect(summary?.options).toEqual(responses[1].options.map(({ key, labelMessage }) => ({ key, labelMessage })));
  expect(eventForSeat(out, null)).toMatchObject({ cause: { yourLastOptions: null } });
});
