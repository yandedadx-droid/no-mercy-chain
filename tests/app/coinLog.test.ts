import { expect, it } from 'vitest';
import { describeEvent } from '../../src/app/eventLog';
import { createGame, toPlayerView, type CoinAccount, type CoinReason } from '../../src/engine';

const view = toPlayerView(createGame({seed: 1, players: 3, names: ['你', '电脑 1', '电脑 2']}), 0);

it('R-25 / R-26 names the accounts, amount and reason for every coin movement', () => {
  const cases: [CoinAccount, CoinAccount, CoinReason, string[]][] = [
    [0, 'public', 'mercy', ['你', '公共区', '仁慈重摸']],
    [1, 'public', 'backlash', ['电脑 1', '公共区', '仁慈免除背水反扑']],
    [1, 'stake', 'bet', ['电脑 1', '押注本金', '邪恶押注']],
    ['stake', 1, 'refund', ['电脑 1', '押注本金', '退还本金']],
    ['stake', 'pot', 'miss', ['押注本金', '邪恶奖池', '押空']],
    ['stake', 'public', 'deadStake', ['押注本金', '公共区', '押注者出局']],
    ['public', 2, 'reward', ['电脑 2', '公共区', '最后加码奖励']],
    ['pot', 0, 'payout', ['你', '邪恶奖池', '分配奖池']],
    [1, 2, 'inherit', ['电脑 1', '电脑 2', '出局者的硬币']],
  ];
  for (const [from, to, reason, words] of cases) {
    const text = describeEvent({type: 'coinMoved', from, to, reason, amount: 2}, view);
    for (const word of [...words, '2 枚硬币']) expect(text).toContain(word);
  }
  expect(describeEvent({type: 'coinMoved', from: 'public', to: 0, amount: 1}, view)).toBe('你 从公共区获得 1 枚硬币');
});
