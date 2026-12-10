import type { DeepReadonly, GameState } from './types';

export function assertInvariants(state: DeepReadonly<GameState>): void {
  const locations = [
    ...state.drawPile,
    ...state.discardPile,
    ...state.pendingCards,
    ...state.seats.flatMap((seat) => seat.hand),
  ];
  if (locations.length !== state.deckSize) {
    throw new Error(`牌数守恒失败：当前 ${locations.length}，应为 ${state.deckSize}`);
  }
  const ids = new Set<number>();
  for (const card of locations) {
    if (!Number.isInteger(card.id) || card.id < 0 || card.id >= state.deckSize) {
      throw new Error(`牌 id 非法：${String(card.id)}`);
    }
    if (ids.has(card.id)) {
      throw new Error(`牌重复：id=${card.id}`);
    }
    ids.add(card.id);
  }
  if (ids.size !== state.deckSize) {
    throw new Error(`牌 id 数量失败：当前 ${ids.size}，应为 ${state.deckSize}`);
  }
  const alive = state.seats.filter((seat) => seat.alive).length;
  if (alive < 1) {
    throw new Error('存活人数必须至少为 1');
  }
  if (
    !Number.isFinite(state.killLine)
    || !Number.isInteger(state.killLine)
    || state.killLine < state.rules.killLineMin
    || state.killLine > state.rules.killLineStart
  ) {
    throw new Error(
      `斩杀线越界：${state.killLine}，允许范围 ${state.rules.killLineMin}..${state.rules.killLineStart}`,
    );
  }
  if (state.seats.length !== state.persons.length) {
    throw new Error('座位与玩家数量不一致');
  }
  const people = new Set(state.seats.map((seat) => seat.person));
  if (people.size !== state.seats.length) {
    throw new Error('座位映射包含重复玩家');
  }
}
