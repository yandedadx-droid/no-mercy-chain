import { expect, it } from 'vitest';
import { runGame, toPlayerView, type Agent, type ChainPublic, type DecisionRequest, type GameState } from '../../src/engine';
import { responseOptions } from '../../src/engine/chain';
import { table } from '../helpers/table';

type PlayRequest = Extract<DecisionRequest, { type: 'play' }>;

async function firstPlay(state: GameState, pollCoin?: Agent['pollCoin']): Promise<PlayRequest> {
  let request: PlayRequest | undefined;
  const stop = new Error('Captured play request');
  const agent: Agent = { pollCoin, async decide(req) {
    if (req.type !== 'play') throw Error(req.type);
    request = req;
    throw stop;
  } };
  await expect(runGame(state, { agents: state.seats.map(() => agent) })).rejects.toBe(stop);
  return request!;
}

function incoming(): ChainPublic {
  return { target: 2, initiator: 0, deliverer: 1, lastAdder: 0, total: 9, locked: true,
    protected: [1], verdictColor: null, steps: [] };
}

it('R-12/R-13/R-15 previews the actual bounce seat for black discard + counter and passes forward through protection', () => {
  const state = table([['r1'], ['y2'], ['w-discard', 'g-counter', 'w-parry8', 'r-dodge', 'r3', 'g-dodge'], ['b1']]);
  const chain = incoming();
  chain.protected.push(3);
  const [black, counter, parry, dodge, , nonFitting] = state.seats[2].hand;
  const options = responseOptions(state, chain);
  const projected = (cardId: number | null, carryId: number | null = null) =>
    options.find(o => o.cardId === cardId && o.carryId === carryId)?.outcome;
  expect(projected(black.id, counter.id)).toMatchObject({ immediateWin: false,
    transfer: { kind: 'bounce', target: 0, total: { min: 9, max: 9 }, locked: true } });
  expect(projected(parry.id)).toMatchObject({ transfer: { kind: 'bounce', target: 0, total: { min: 17, max: 17 } } });
  expect(projected(dodge.id)).toMatchObject({ transfer: { kind: 'pass', target: 3 } });
  expect(projected(null)).toMatchObject({ immediateWin: false, transfer: null });
  expect(options.some(option => option.cardId === nonFitting.id)).toBe(false);
  chain.protected.push(0);
  expect(responseOptions(state, chain).some(o => o.cardId === parry.id || o.cardId === counter.id || o.carryId === counter.id)).toBe(false);
});

it('R-14/R-19 shows the selectable last stand range and suppresses a winning final-card bounce', () => {
  const state = table([['r1'], ['b1'], ['w-laststand', 'g1', 'g2', 'g3', 'g4', 'g5']]);
  const chain = incoming();
  expect(responseOptions(state, chain)[0].outcome).toMatchObject({ lastStand: { min: 0, max: 2 },
    transfer: { kind: 'bounce', target: 0, total: { min: 9, max: 11 }, locked: true } });
  state.seats[2].hand.splice(1);
  expect(responseOptions(state, chain)[0].outcome).toMatchObject({ immediateWin: true, transfer: null,
    lastStand: null, winReason: { key: 'outcome.emptyHand', params: {} } });
});

it.each([0, 7, 10])('R-03/R-19/R-21 exposes protection, availability and empty-hand priority for %i', async digit => {
  const state = table([['w-d6', 'r' + digit, 'b1'], ['g1'], ['y1']]);
  state.normalTurns = 2;
  const [black, carry] = state.seats[0].hand;
  const carried = (q: PlayRequest) => q.options.find(o => o.cardId === black.id && o.carryId === carry.id);
  const protectedRequest = await firstPlay(state);
  expect(carried(protectedRequest)).toMatchObject({ numberEffect: 'protected',
    outcome: { immediateWin: false, transfer: { target: 1, total: { min: 6, max: 6 }, conditions: [] } } });
  expect(protectedRequest.options.find(o => o.cardId === carry.id)).toMatchObject({ numberEffect: 'none' });
  expect(carried(await firstPlay(state))).toMatchObject({ numberEffect: 'available',
    outcome: { transfer: { conditions: ['numberDeclined'] } } });
  state.seats[0].hand.pop();
  expect(carried(await firstPlay(state))).toMatchObject({ numberEffect: 'none', outcome: { immediateWin: true,
    winReason: { key: 'outcome.emptyHand', params: {} }, transfer: null } });
});

it('R-07/R-11/R-26 previews the actual direction, pending bets and optional last stand initiation', async () => {
  const state = table([['w-laststand', 'w-d6', 'r-counter', 'r1', 'r3', 'r4', 'r5'], ['b1'], ['y1'], ['g1']]);
  state.rules.betPlus3 = true;
  state.rules.lastStandCap = 2;
  const [lastStand, draw, counter] = state.seats[0].hand;
  const req = await firstPlay(state, view => view.normalTurns === 1 && view.seat === 1 ? 'malice' : null);
  expect(req.options.find(o => o.cardId === draw.id && o.carryId === counter.id)?.outcome).toMatchObject({
    transfer: { target: 3, kind: 'pass', total: { min: 9, max: 9 }, conditions: [] } });
  expect(req.options.find(o => o.cardId === lastStand.id && o.carryId === null)?.outcome).toMatchObject({
    lastStand: { min: 0, max: 2 }, transfer: { target: 1, total: { min: 4, max: 5 }, conditions: ['positiveDiscard'] } });
});

it('§4/R-04/R-15 distinguishes mandatory same-colour clear and an optional discard before passing', async () => {
  const forced = table([['r-discard', 'r1', 'r3'], ['b1'], ['g1']]);
  expect((await firstPlay(forced)).options[0].outcome).toMatchObject({ immediateWin: true, transfer: null });
  const optional = table([['w-discard', 'r-d2', 'r1'], ['b1'], ['g1']]);
  const req = await firstPlay(optional);
  expect(req.options.find(o => o.carryId === optional.seats[0].hand[1].id)?.outcome).toMatchObject({
    immediateWin: false, transfer: { target: 1, total: { min: 2, max: 2 }, conditions: ['handNotEmptied'] } });
});

it('R-29 gives identical play and response consequences after exchanging unknown hands and reversing the pile', async () => {
  const state = table([['w-d6', 'r7', 'r-counter'], ['b9', 'g3'], ['y8', 'y3']]);
  state.rules.firstRoundProtection = false;
  const chain = { ...incoming(), target: 0, protected: [] };
  const before = { plays: (await firstPlay(state)).options, replies: responseOptions(state, chain) };
  state.normalTurns = 0;
  state.drawPile.reverse();
  [state.seats[1].hand, state.seats[2].hand] = [state.seats[2].hand, state.seats[1].hand];
  expect({ plays: (await firstPlay(state)).options, replies: responseOptions(state, chain) }).toEqual(before);
});

it('R-32 Last Stand cannot carry the 7 that would trigger a swap', async () => {
  const state = table([['w-laststand', 'r7', 'g2'], ['b1', 'b2', 'b3', 'b4'], ['y1']]);
  state.rules.firstRoundProtection = false;
  const [lastStand, seven] = state.seats[0].hand;
  const options = (await firstPlay(state)).options;
  expect(options.some(o => o.cardId === lastStand.id && o.carryId === seven.id)).toBe(false);
  expect(options.find(o => o.cardId === lastStand.id && o.carryId === null)?.outcome?.lastStand)
    .toMatchObject({ min: 0, max: 1, conditions: [] });
});

it('R-03/R-19/R-21 localizes the current numeric choice and gives immediate victory display priority', async () => {
  const state = table([['w-d6', 'r0', 'b1'], ['y1'], ['g1']]);
  const [black, zero] = state.seats[0].hand;
  const option = (q: PlayRequest) => q.options.find(o => o.cardId === black.id && o.carryId === zero.id)!;
  const protectedParts = option(await firstPlay(state)).previewMessage?.params.parts;
  expect(protectedParts).toContainEqual({ key: 'preview.numberProtected', params: { digit: 0 } });
  expect(protectedParts).toContainEqual({ key: 'preview.playTransfer',
    params: { target: 1, min: 6, max: 6, locked: false, conditions: [] } });
  expect(JSON.stringify(protectedParts)).not.toMatch(/duelOrChain|duelFixed/);
  state.rules.firstRoundProtection = false;
  const available = option(await firstPlay(state)).previewMessage?.params.parts;
  expect(available).toContainEqual({ key: 'preview.numberAvailable', params: { digit: 0 } });
  expect(available).toContainEqual({ key: 'preview.duelFixed', params: { amount: 6 } });
  state.seats[0].hand.pop();
  expect(option(await firstPlay(state)).previewMessage).toEqual({ key: 'outcome.emptyHand', params: {} });
});

it('R-25/R-19 rebuilds a winning single-card response after the responder spends mercy', async () => {
  const state = table([['r-d2', 'g9'], ['w-parry8'], ['y1']], 'r2', ['w-parry4', 'g1']);
  state.rules.mercyRedraw = 2;
  state.rules.turnCap = 1;
  const oldId = state.seats[1].hand[0].id;
  let requests = 0;
  const agent: Agent = { async decide(req, view) {
    if (req.type === 'play') return { optionKey: req.options[0].key };
    if (req.type !== 'respond') throw Error(req.type);
    requests++;
    if (requests === 1) {
      expect(req.options.find(o => o.cardId === oldId)?.outcome).toMatchObject({ immediateWin: true, transfer: null });
      return { coin: 'mercy' };
    }
    expect(req.options.some(o => o.cardId === oldId)).toBe(false);
    const current = req.options.find(o => o.cardId === view.hand.find(c => c.kind === 'parry4')?.id);
    expect(current?.outcome).toMatchObject({ immediateWin: false, transfer: { kind: 'bounce', target: 0, total: { min: 6, max: 6 } } });
    expect(current?.previewMessage).toMatchObject({ key: 'preview.respond.parry4', params: { target: 0, min: 6, max: 6 } });
    return { optionKey: 'take' };
  } };
  await runGame(state, { agents: [agent, agent, agent] });
  expect(requests).toBe(2);
});

it('R-01/R-25/R-27 refreshes the take button when another seat returns cards at the response safe point', async () => {
  const state = table([['r-d4', 'g8'], ['y9'], ['b1', 'g1', 'r1', 'y1']]);
  state.seats[0].hand.push(...state.drawPile.splice(0));
  state.rules.mercyRedraw = 1;
  state.rules.turnCap = 1;
  state.killLine = 4;
  const main = state.seats[0].hand[0].id;
  const stop = new Error('Checked take projection');
  const agent: Agent = {
    pollCoin(view) { return view.chain && view.seat === 2 && view.coinActions.includes('mercy') ? 'mercy' : null; },
    async decide(req, view) {
      if (req.type === 'play') return { optionKey: req.options.find(o => o.cardId === main && o.carryId === null)!.key };
      if (req.type !== 'respond') throw Error(req.type);
      expect(view.takePreview).toMatchObject({ min: 4, max: 4, killLine: 4, verdict: 'certain' });
      expect(req.options.find(o => o.key === 'take')?.previewMessage).toEqual({
        key: 'preview.take', params: { base: 4, color: null, min: 4, max: 4, killLine: 4, verdict: 'certain' },
      });
      throw stop;
    },
  };
  await expect(runGame(state, { agents: [agent, agent, agent] })).rejects.toBe(stop);
});

it('R-05/R-14 hides the prior take preview during the committed last stand colour and discard decisions', async () => {
  const state = table([['r-d2', 'g8'], ['w-laststand', 'b1', 'b3'], ['y1']]);
  state.rules.turnCap = 1;
  const seen: string[] = [];
  const agent: Agent = { async decide(req, view) {
    if (req.type === 'play') return { optionKey: req.options[0].key };
    if (req.type === 'respond') {
      expect(view.takePreview).toMatchObject({ min: 2, max: 2 });
      return { optionKey: req.seat === 1 ? req.options[0].key : 'take' };
    }
    seen.push(req.type);
    expect(view.takePreview).toBeNull();
    if (req.type === 'color') return { optionKey: 'B' };
    if (req.type === 'selectCards') return { cardIds: [] };
    throw Error(req.type);
  } };
  await runGame(state, { agents: [agent, agent, agent] });
  expect(seen).toEqual(['color', 'selectCards']);
});

it('R-26 includes the opening stakes in both betAttached and chainStarted previews', async () => {
  const state = table([['r-d2', 'r3'], ['g1'], ['b1']]);
  state.rules.betPlus3 = true;
  state.rules.turnCap = 1;
  const previews: (number | null)[] = [];
  const agent: Agent = {
    pollCoin(view) { return view.seat === 2 && view.eventCounter === 0 && view.coinActions.includes('malice') ? 'malice' : null; },
    async decide(req) {
      if (req.type === 'play') return { optionKey: req.options[0].key };
      if (req.type === 'respond') return { optionKey: 'take' };
      throw Error(req.type);
    },
  };
  await runGame(state, { agents: [agent, agent, agent], onEvent(event, snapshot) {
    if (event.type === 'betAttached' || event.type === 'chainStarted') {
      previews.push(toPlayerView(snapshot, 1).takePreview?.min ?? null);
    }
  } });
  expect(previews).toEqual([5, 5]);
});
