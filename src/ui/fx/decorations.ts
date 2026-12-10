import { cardUrl } from '../cardAssets';

type Decoration = 'dust' | 'riffle' | 'seat-shards';
const pools = new WeakMap<Element, Partial<Record<Decoration,HTMLElement>>>();

export function attachDecoration(table:Element, stage:HTMLElement, kind:Decoration) {
  const pool = pools.get(table) ?? {};
  pools.set(table,pool);
  let node = pool[kind];
  if (!node) {
    node = document.createElement(kind === 'dust' ? 'i' : 'div');
    node.className = kind;
    node.setAttribute('aria-hidden','true');
    const count = kind === 'riffle' ? 8 : kind === 'seat-shards' ? 2 : 0;
    for (let i = 0; i < count; i++) {
      const back = new Image();
      back.src = cardUrl('back');
      back.alt = '';
      back.style.setProperty('--i',String(i));
      back.style.setProperty('--side',String(i % 2 ? 1 : -1));
      node.append(back);
    }
    pool[kind] = node;
  }
  stage.append(node);
  return node;
}
