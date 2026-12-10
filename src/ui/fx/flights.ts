import type { Card, GameEvent, PlayerView } from '../../app';
import type { SfxKey } from '../audio/bus';

export type FlightAnchor = 'draw' | 'discard' | 'hand' | 'seat';

export interface FlightLeg {

  face: Card | null;
  from: FlightAnchor;
  fromSeat?: number;
  to: FlightAnchor;
  toSeat?: number;
  sound: SfxKey;
}

export interface CardMotion {
  flights: FlightLeg[];

  total: number;

  stagger: number;

  flightMs: number;

  counter: boolean;

  replaces: readonly SfxKey[];
}

export const maxFlights = 12;

export function cardMotion(event: GameEvent, view: PlayerView, base: number): CardMotion | null {
  const instant = base <= 0;
  const flightMs = instant ? 0 : Math.min(560, Math.max(150, Math.round(base * .55)));
  const stagger = instant ? 0 : Math.min(110, Math.max(70, Math.round(base * .09)));
  const handSeat = (seat: number): Pick<FlightLeg, 'to' | 'toSeat'> =>
    seat === view.seat ? {to:'hand'} : {to:'seat', toSeat:seat};
  const sourceSeat = (seat: number): Pick<FlightLeg, 'from' | 'fromSeat'> =>
    seat === view.seat ? {from:'hand'} : {from:'seat', fromSeat:seat};
  const packet = (total: number) => Math.min(maxFlights, Math.max(0, total));
  switch (event.type) {
    case 'drew': {
      const shown = packet(event.count);
      if (!shown) return null;
      return {
        flights: Array.from({length:shown}, () => ({
          face:null, from:'draw', ...handSeat(event.seat), sound:'card.draw',
        })),
        total:event.count, stagger, flightMs, counter:event.count > 1, replaces:['card.draw'],
      };
    }
    case 'took': {

      const shown = packet(event.flipped);
      if (!shown) return null;
      return {
        flights: Array.from({length:shown}, () => ({
          face:null, from:'discard', ...handSeat(event.seat), sound:'card.draw',
        })),
        total:event.flipped, stagger, flightMs, counter:false, replaces:[],
      };
    }
    case 'discardedFromHand': {
      const shown = packet(event.cards.length);
      if (!shown) return null;
      return {
        flights: event.cards.slice(0,shown).map(card => ({
          face:card, ...sourceSeat(event.seat), to:'discard', sound:'card.discard',
        })),
        total:event.cards.length, stagger, flightMs, counter:false, replaces:['card.discard'],
      };
    }
    case 'lastStandDiscarded': {
      const shown = packet(event.count);
      if (!shown) return null;
      return {
        flights: Array.from({length:shown}, () => ({
          face:null, ...sourceSeat(event.seat), to:'draw', sound:'card.discard',
        })),
        total:event.count, stagger, flightMs, counter:event.count > 1, replaces:[],
      };
    }
    case 'flipped':
      return {
        flights:[{face:event.card, from:'draw', to:'discard', sound:'chain.flip'}],
        total:1, stagger, flightMs, counter:false, replaces:['chain.flip'],
      };
    default:
      return null;
  }
}
