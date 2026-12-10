import type { DecisionRequest, DecisionResponse } from '../../app';

const origins = new WeakMap<Element, Map<number,DOMRect>>();

export function captureHandOrigin(controls: HTMLElement | null, request: DecisionRequest | null, reply: DecisionResponse) {
  if (!controls || !request || (request.type !== 'play' && request.type !== 'respond') || !('optionKey' in reply)) return;
  const table = controls.closest('.table-page');
  const option = request.options.find(o => o.key === reply.optionKey);
  if (!table || !option || option.cardId === null) return;
  const cards = new Map<number,DOMRect>();
  for (const id of [option.cardId,option.carryId]) {
    if (id === null) continue;
    const face = controls.querySelector('.hand-card[data-card-id="' + id + '"] .face');
    if (face) cards.set(id,face.getBoundingClientRect());
  }
  origins.set(table,cards);
}

export function takeHandOrigins(table:Element) {
  const cards = origins.get(table);
  origins.delete(table);
  return cards;
}
