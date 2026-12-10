import { expect, it } from 'vitest';
import { GameController } from '../../src/app/controller';
import { verifyReplay } from '../../src/app/replay';
import {
  type Agent, type DecisionRequest, type EngineMessage, runGame,
} from '../../src/engine';
import { table } from '../helpers/table';

function checkMessage(message: EngineMessage | undefined) {
  expect(message).toEqual({ key: expect.stringMatching(/^[a-z][\w.]+$/), params: expect.any(Object) });
  expect(JSON.stringify(message)).not.toMatch(/\p{Script=Han}/u);
}

it('R-20 / R-29 localizes every prompt, option and preview, including the private order request', async () => {
  const state = table([['w-deatheye', 'y1', 'r3'], ['g1'], ['b1']]);
  state.rules.turnCap = 1;
  const requests: DecisionRequest[] = [];
  const agent: Agent = { async decide(req) {
    requests.push(req);
    if ('options' in req) return { optionKey: req.options[0].key };
    if (req.type === 'orderCards') return { cardIds: req.cards.map(c => c.id).reverse() };
    return { cardIds: req.candidates.slice(0, req.type === 'selectCards' ? req.min : 1).map(c => c.id) };
  }};
  await runGame(state, { agents: [agent, agent, agent] });
  expect(requests.map(req => req.type)).toEqual(['play', 'color', 'selectCards', 'orderCards']);
  for (const request of requests) {
    checkMessage(request.promptMessage);
    if ('options' in request) for (const option of request.options) checkMessage(option.labelMessage);
    if (request.type === 'play') for (const option of request.options) checkMessage(option.previewMessage);
  }
  expect(requests.at(-1)?.promptMessage?.key).toBe('prompt.orderCards');
});

it('R-29 / T-016 exports localizable public messages and detects a changed event parameter', async () => {
  const game = new GameController({ seed: 7, players: 4, autoplay: true, speed: 'instant' });
  try {
    game.spectate('finish');
    await game.start();
    const log = game.exportLog();
    for (const entry of log.events) checkMessage(entry.message);
    const draw = log.events.find(entry => entry.event.type === 'drew')!;
    expect(draw.message?.params).toEqual({ seat: expect.any(Number), count: expect.any(Number) });
    await expect(verifyReplay(log)).resolves.toBe('一致');
    await expect(verifyReplay({ ...log, eventDataVersion: 99 } as unknown as typeof log))
      .rejects.toThrow(/事件数据版本/);
    draw.message = { key: 'event.drew', params: { seat: 0, count: -1 } };
    await expect(verifyReplay(log)).rejects.toThrow(/事件不一致/);
  } finally {
    game.dispose();
  }
});

it('R-23 keeps the event-time player identities when an archived log is translated after a swap', async () => {
  const game = new GameController({ seed: 75, players: 4, autoplay: true, speed: 'instant' });
  try {
    game.spectate('finish');
    await game.start();
    const log = game.exportLog();
    const swapped = log.events.findIndex(entry => entry.event.type === 'swapDone');
    expect(swapped).toBeGreaterThan(0);
    const entry = log.events[swapped];
    expect(log.events[0].personsBySeat).toEqual([0, 1, 2, 3]);
    if (entry.event.type !== 'swapDone') throw Error('Expected swap');
    const previous = log.events[swapped - 1].personsBySeat!;
    expect(entry.personsBySeat?.[entry.event.seat]).toBe(previous[entry.event.target]);
    expect(entry.personsBySeat?.[entry.event.target]).toBe(previous[entry.event.seat]);

    expect(entry.message).toMatchObject({ key: 'event.swapDone' });
  } finally {
    game.dispose();
  }
});
