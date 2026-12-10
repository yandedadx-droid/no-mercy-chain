import { cardImageKey } from '../../app';
import { cardUrl, type CardKey } from '../cardAssets';
import type { FlightLeg } from './flights';

const pools = new WeakMap<Element, HTMLElement[]>();

function tableOf(root: HTMLElement) {
  return root.closest('.table-page') ?? root;
}

export function acquireFlights(root: HTMLElement, legs: readonly FlightLeg[]): HTMLElement[] {
  const table = tableOf(root);
  const pool = pools.get(table) ?? [];
  pools.set(table, pool);
  while (pool.length < legs.length) {
    const flight = root.ownerDocument.createElement('div');
    flight.className = 'fx-flight';
    flight.setAttribute('aria-hidden', 'true');
    const image = root.ownerDocument.createElement('img');
    image.alt = '';
    flight.append(image);
    pool.push(flight);
  }
  const used = pool.slice(0, legs.length);
  used.forEach((flight, i) => {
    const leg = legs[i];
    const image = flight.querySelector('img')!;
    const source = cardUrl((leg.face ? cardImageKey(leg.face) : 'back') as CardKey);

    if (image.getAttribute('src') !== source) image.src = source;
    flight.style.animation = 'none';
    flight.style.opacity = '0';
    flight.style.left = '0px';
    flight.style.top = '0px';
    flight.style.removeProperty('will-change');
    flight.removeAttribute('data-fade');
    root.append(flight);
  });
  return used;
}

export function releaseFlights(flights: readonly HTMLElement[]) {
  for (const flight of flights) {
    flight.remove();
    flight.style.opacity = '0';
  }
}
