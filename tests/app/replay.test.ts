import { readFile } from 'node:fs/promises';
import { expect, it } from 'vitest';
import { createRandomAgent } from '../../src/ai';
import { GameController } from '../../src/app/controller';
import type { GameLog } from '../../src/app/gameLog';
import { COLOR_NAMES, type Color } from '../../src/engine';
import { verifyReplay } from '../../src/app/replay';

async function autoplay(seed: number) {
  const game = new GameController({seed, players: 4, autoplay: true, speed: 'instant'});
  try {
    game.spectate('finish');
    await game.start();
    const log = game.exportLog();
    expect(log.result).not.toBeNull();
    expect(log.result).toEqual(game.store.getSnapshot().view?.result);
    return log;
  } finally {
    game.dispose();
  }
}

it.each([
  [1, 'deathEyeUsed', 'orderCards'],
  [3, 'duelRevealed', 'duelPick'],
  [75, 'swapDone', 'target'],
] as const)('G-17 seed %i replays %s and its %s decision', async (seed, event, request) => {
  const log = await autoplay(seed);
  expect(log.events.some(entry => entry.event.type === event)).toBe(true);
  expect(log.decisions.some(d => d.type === request)).toBe(true);
  const file = JSON.stringify(log);
  expect(file).not.toContain('privateTo');
  expect(Buffer.byteLength(file)).toBeLessThan(1_000_000);
  await expect(verifyReplay(JSON.parse(file))).resolves.toBe('一致');
});

it('G-17 / R-25 replays a complete game with a queued human coin and ordinary answers', async () => {
  const game = new GameController({seed: 37, players: 4, speed: 'instant'});
  const agent = createRandomAgent(38);
  game.spectate('finish');
  game.store.subscribe(() => {
    const {request, view} = game.store.getSnapshot();
    if (request && view) void agent.decide(request, view).then(reply => game.answer(request.id, reply));
  });
  try {
    const done = game.start();
    expect(game.useCoin('mercy')).toBe(true);
    await done;
    const log = game.exportLog();
    expect(log.decisions).toContainEqual(expect.objectContaining({person: 0, type: 'pollCoin', poll: 1, reply: 'mercy'}));
    expect(log.result).not.toBeNull();
    await expect(verifyReplay(log)).resolves.toBe('一致');
  } finally {
    game.dispose();
  }
});

it('G-17 reports the first divergent event after a legal color reply is changed', async () => {
  const log = await autoplay(7);
  const choice = log.decisions.find(d => d.type === 'color')!;
  const original = (choice.reply as {optionKey: Color}).optionKey;
  const changed: Color = original === 'B' ? 'R' : 'B';
  choice.reply = {optionKey: changed};
  await expect(verifyReplay(log)).rejects.toThrow(new RegExp(
    '第 ' + (choice.afterEvents + 1) + ' 个事件不一致.*期望.*' + COLOR_NAMES[original] +
    '.*实际.*' + COLOR_NAMES[changed]));
});

it('G-17 locates an invalid decision before the next event in the example file', async () => {
  const file = new URL('../fixtures/nomercy-seed7.json', import.meta.url);
  const log: GameLog = JSON.parse(await readFile(file, 'utf8'));
  await expect(verifyReplay(log)).resolves.toBe('一致');
  log.decisions[0].reply = {optionKey: 'invalid'};
  await expect(verifyReplay(log)).rejects.toThrow(/第 3 个事件不一致.*期望.*cardPlayed.*实际.*invalid/);
});
