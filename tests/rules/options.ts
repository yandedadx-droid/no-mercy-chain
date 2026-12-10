import type { Card, CardKind, Color } from '../../src/engine/types';

function matches(card: Card, color: Color, symbol: CardKind | number): boolean {
  if (card.color === null) return true;
  if (card.color === color) return true;
  if (card.kind === 'num' && typeof symbol === 'number') return card.value === symbol;
  return card.kind !== 'num' && typeof symbol === 'string' && card.kind === symbol;
}

function playKey(card: Card, carry: Card | null): string {
  return carry === null ? `play:${card.id}` : `play:${card.id}:${carry.id}`;
}

function responseKey(card: Card, carry: Card | null): string {
  return carry === null ? `respond:${card.id}` : `respond:${card.id}:${carry.id}`;
}

export function expectedPlays(
  hand: readonly Card[],
  color: Color,
  symbol: CardKind | number,
  drawnId?: number,
): string[] {
  const colored = hand.filter(card => card.color !== null);
  const result: string[] = [];
  for (const card of hand) {
    if (!matches(card, color, symbol)) continue;
    if (drawnId === undefined || card.id === drawnId) result.push(playKey(card, null));
    if (card.color === null && card.kind !== 'deathEye' && card.kind !== 'lastStand') {
      for (const carry of colored) {
        if (drawnId === undefined || card.id === drawnId || carry.id === drawnId) {
          result.push(playKey(card, carry));
        }
      }
    }
  }
  return result;
}

const DRAW_KINDS = new Set<CardKind>(['plus2', 'plus4', 'wild6', 'wild10', 'parry4', 'parry8']);
const BOUNCE_KINDS = new Set<CardKind>(['counter', 'parry4', 'parry8', 'lastStand']);
const UNLOCKED_DIRECT_KINDS = new Set<CardKind>(['ban', 'verdict', ...DRAW_KINDS]);

const BLACK_DISCARD_CARRIES = new Set<CardKind>(['counter', 'ban', 'dodge', 'plus2', 'plus4']);

function responseKindIsAllowed(kind: CardKind, locked: boolean, canBounce: boolean): boolean {
  if (BOUNCE_KINDS.has(kind)) return canBounce;
  if (kind === 'dodge') return true;
  return !locked && UNLOCKED_DIRECT_KINDS.has(kind);
}

function fitsChain(card: Card, color: Color, symbol: CardKind | number): boolean {
  if (matches(card, color, symbol)) return true;
  return typeof symbol === 'string' && DRAW_KINDS.has(symbol) && DRAW_KINDS.has(card.kind);
}

export function expectedResponses(hand: readonly Card[], color: Color, symbol: CardKind | number,
  locked: boolean, canBounce: boolean): string[] {
  const result: string[] = [];
  const add = (card: Card, carry: Card | null) => {
    if (!fitsChain(card, color, symbol)) return;
    const kind = (carry ?? card).kind;
    if (!responseKindIsAllowed(kind, locked, canBounce)) return;
    result.push(responseKey(card, carry));
  };

  for (const card of hand) {
    if (card.kind === 'wildDiscard') {
      for (const carry of hand) {
        if (carry.color !== null && BLACK_DISCARD_CARRIES.has(carry.kind)) add(card, carry);
      }
    } else {
      add(card, null);
    }
  }
  result.push('take');
  return result;
}
