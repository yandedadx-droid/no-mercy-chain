import { expect, it, vi } from 'vitest';
import { GameController } from '../../src/app/controller';

it('T-024 快过三段电脑演出，停在本人决策，重复点击不提交', async () => {
  vi.useFakeTimers();
  const present = vi.fn(() => 800);
  const cancel = vi.fn();
  const game = new GameController({players:4, seed:15, speed:'medium'}, present, cancel);
  const done = game.start();
  try {
    await vi.advanceTimersByTimeAsync(1);
    const before = game.store.getSnapshot().log.length;
    expect(game.fastForwardToDecision()).toBe(true);
    expect(game.fastForwardToDecision()).toBe(false);
    await vi.runAllTimersAsync();
    const {request, log} = game.store.getSnapshot();
    expect(log.length - before).toBeGreaterThanOrEqual(3);
    expect(request?.type).toBe('respond');
    expect(request?.coinActions.length).toBeGreaterThan(0);
    expect(game.fastForwardToDecision()).toBe(false);
    expect(game.fastForwardToDecision()).toBe(false);
    expect(game.exportLog().decisions.filter(d => d.person === 0)).toEqual([]);
    expect(cancel).toHaveBeenCalledOnce();
    expect(game.settings.speed).toBe('medium');
    const shows = present.mock.calls.length;
    game.answer(request!.id, {optionKey:'take'});
    await vi.advanceTimersByTimeAsync(1);
    expect(present.mock.calls.length).toBeGreaterThan(shows);
  } finally {
    game.dispose();
    await done;
    vi.useRealTimers();
  }
});
