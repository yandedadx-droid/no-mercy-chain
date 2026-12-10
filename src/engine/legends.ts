import { lastStandLimit } from './outcomes';
import { message } from './messages';
import { receiveCards } from './draw';
import { GameRuntime, type RunOptions } from './runtime';
import type { Card, GameState, Seat } from './types';

export async function lastStand(runtime: GameRuntime, seat: Seat) {

  const { state } = runtime;
  const player = state.seats[seat];
  const max = lastStandLimit(state.rules, player.hand.length);
  const selected = new Set(await runtime.selectCards({ type: 'selectCards', seat, reason: '背水一战',
    promptMessage: message('prompt.lastStand', { max }), prompt: `选择暗弃到牌堆底的牌，最多 ${max} 张`, candidates: player.hand, min: 0, max }));
  state.drawPile.unshift(...player.hand.filter(card => selected.has(card.id)));
  player.hand = player.hand.filter(card => !selected.has(card.id));
  await runtime.emit({ type: 'lastStandDiscarded', seat, count: selected.size });
  if (selected.size) await runtime.checkHand(seat);
  return selected.size;
}

export function makeOrderCards(state: GameState, options: RunOptions) {
  const ordering = new GameRuntime(state, {
    signal: options.signal,
    agents: options.agents.map(agent => ({
      decide(request, view, signal) {
        if (request.type !== 'selectCards') throw new Error('死亡之眼排序请求类型错误');
        const { id, seat, person, prompt, coinActions, candidates: cards } = request;
        return agent.decide(Object.freeze({ type: 'orderCards', id, seat, person, prompt, promptMessage: message('prompt.orderCards'), coinActions, cards }), view, signal);
      },
    })),
  });
  return (seat: Seat, cards: Card[]) => ordering.selectCards({
    type: 'selectCards', seat, candidates: cards, min: cards.length, max: cards.length,
    reason: '死亡之眼', promptMessage: message('prompt.orderCards'), prompt: '排列放回顺序，第一张在最上面',
  });
}

export async function deathEye(runtime: GameRuntime, seat: Seat, orderCards: ReturnType<typeof makeOrderCards>) {
  const { state } = runtime;
  const hand = state.seats[seat].hand;

  const count = Math.min(state.rules.deathEyeCount, state.drawPile.length);
  const { drawn } = await receiveCards(runtime, seat, count);
  const selected = await runtime.selectCards({ type: 'selectCards', seat, reason: '死亡之眼',
    promptMessage: message('prompt.deathEye', { count }), prompt: `选择放回牌堆顶的 ${count} 张牌`, candidates: hand, min: count, max: count });
  const byId = new Map(hand.map(card => [card.id, card]));
  const ordered = await orderCards(seat, selected.map(id => byId.get(id)!));
  const returned = ordered.map(id => byId.get(id)!);
  state.seats[seat].hand = hand.filter(card => !ordered.includes(card.id));
  state.drawPile.push(...returned.slice().reverse());
  await runtime.emit({ type: 'deathEyeUsed', seat, count, privateTo: { seat, drawn, returned } });
}
