import { cardImageKey } from './cards';
import { EVENT_DATA_VERSION, type EventDataVersion, type GameEvent } from './events';
import { message } from './messages';
import type { EngineMessage, PersonId } from './types';
import type { PlayerView } from './view';

export function eventMessage(event: GameEvent, view: PlayerView): EngineMessage {
  const key = 'event.' + event.type;
  switch (event.type) {
    case 'gameStarted': return message(key, { firstSeat: event.firstSeat });
    case 'turnStarted': return message(key, { seat: event.seat, normalTurns: event.normalTurns });
    case 'cardPlayed': return message(key, { seat: event.seat, card: cardImageKey(event.card),
      carry: event.carry ? cardImageKey(event.carry) : null });
    case 'colorChosen':
    case 'verdictColorSet': return message(key, { seat: event.seat, color: event.color });
    case 'directionChanged': return message(key, { seat: view.current, direction: event.direction });
    case 'drew':
    case 'deathEyeUsed': {
      const params = { seat: event.seat, count: event.count };
      if (event.privateTo && event.privateTo.seat === view.seat) {
        if (event.type === 'drew') return message(key + '.private', { ...params, cards: event.privateTo.cards.map(cardImageKey) });
        return message(key + '.private', { ...params, drawn: event.privateTo.drawn.map(cardImageKey),
          returned: event.privateTo.returned.map(cardImageKey) });
      }
      return message(key, params);
    }
    case 'passed':
    case 'uno':
    case 'chainLocked':
    case 'duelPicked':
    case 'shuffleCancelled':
    case 'swapCancelled': return message(key, { seat: event.seat });
    case 'discardedFromHand': return message(key, { seat: event.seat, count: event.cards.length });
    case 'chainStarted': return message(key, { initiator: event.chain.initiator, target: event.chain.target,
      total: event.chain.total, locked: event.chain.locked });
    case 'chainBounced':
    case 'chainPassed': return message(key, { from: event.from, to: event.to, total: event.total });
    case 'protectedSet': return message(key, { seat: event.seat, active: event.active });
    case 'chainEnded': return message(key, { seat: view.current, taker: event.taker });
    case 'duelCancelled':
    case 'saveRevealed':
    case 'flipped':
    case 'shuffleOptOut':
    case 'swapBounced': return message(key, { seat: event.seat, card: cardImageKey(event.card) });
    case 'took': return message(key, { seat: event.seat, total: event.total, flipped: event.flipped, drawn: event.drawn });
    case 'killMoment': return message(key, { seat: event.seat, count: event.count, initiator: event.initiator, killLine: view.killLine });
    case 'backlash': return message(key, { from: event.from, to: event.to, count: event.count });
    case 'eliminated': {
      const params = { seat: event.seat, lastRaiser: event.lastAdder };
      if (!event.cause) return message(key, params);
      const { received, flipped, drawn, killLine, source, initiator } = event.cause;
      return message(key, { ...params, received, flipped, drawn, killLine, source, initiator });
    }
    case 'killLineChanged': return message(key, { previous: event.previous, current: event.current,
      eliminatedPerson: view.eliminationOrder.at(-1) ?? null });
    case 'coinMoved': return event.settlement ? message('event.betVoided', { ...event.settlement, seat: event.to })
      : message(key, { from: event.from, to: event.to, amount: event.amount, reason: event.reason ?? null, current: view.current });
    case 'mercyUsed': return message(key, { seat: event.seat, count: event.count, backlash: event.backlash });
    case 'betPlaced':
    case 'betAttached': return message(key, { seat: event.seat, eventId: event.eventId });
    case 'betResolved': return message(key, { seat: event.seat, eventId: event.eventId, outcome: event.outcome, ...event.settlement });
    case 'lastStandDiscarded': return message(key, { seat: event.seat, count: event.count });
    case 'reshuffled': return message(key, { count: event.count });
    case 'numberActivated': return message(key, { seat: event.seat, digit: event.digit });
    case 'duelStarted':
    case 'swapRequested':
    case 'swapDone': return message(key, { seat: event.seat, target: event.target });
    case 'duelModeFlipped': return message(key, { seat: event.seat, high: event.high });
    case 'duelRevealed': return message(key, { seat: event.seat, target: event.target,
      actorCard: event.actorCard ? cardImageKey(event.actorCard) : null,
      targetCard: event.targetCard ? cardImageKey(event.targetCard) : null });
    case 'duelResult': return message(key, { winner: event.winner, loser: event.loser, penalty: event.penalty });
    case 'shuffleVetoChanged': return message(key, { seat: event.seat, veto: event.veto });
    case 'shuffleDone': return message(key, { seats: event.seats });
    case 'gameOver': return message(key, { winners: event.result.winners, reason: event.result.reason,
      normalTurns: event.result.normalTurns });
  }
}

export interface LocalizedLogFields {
  message: EngineMessage;
  personsBySeat: readonly PersonId[];
}

export function eventLogFields(event: GameEvent, view: PlayerView,
  version: EventDataVersion = EVENT_DATA_VERSION): Partial<LocalizedLogFields> {
  if (version === 1) return {};
  return { message: eventMessage(event, view), personsBySeat: view.seats.map(seat => seat.person) };
}
