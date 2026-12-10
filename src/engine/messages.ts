import { cardImageKey } from './cards';
import type { Card, EngineMessage } from './types';

export function message(key: string, params: EngineMessage['params'] = {}): EngineMessage {
  return { key, params };
}

export function cardLabel(card: Card, carry: Card | null = null): EngineMessage {
  return carry
    ? message('option.carry', { card: cardImageKey(card), carry: cardImageKey(carry) })
    : message('option.card', { card: cardImageKey(card) });
}
