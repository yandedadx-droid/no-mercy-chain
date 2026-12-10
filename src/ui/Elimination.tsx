import { useI18n, type Locale } from '../i18n';
import { localizedCardName, playerName } from '../i18n/tableCards';
import { Icon } from './icons/Icon';
import { buildDeck, cardImageKey, type GameEvent, type PlayerView } from '../app';
import type { LogEntry } from '../app/eventLog';
import { tableCopy } from './tableCopy';

type EliminationEvent = Extract<GameEvent, {type:'eliminated'}>;
type Summary = NonNullable<NonNullable<EliminationEvent['cause']>['yourLastOptions']>;
let deck: Map<string,ReturnType<typeof buildDeck>[number]> | undefined;
function readableOptions(summary:Summary, locale:Locale) {
  deck ??= new Map(buildDeck().map(card => [cardImageKey(card),card]));
  const face = (key:unknown) => { const card = deck!.get(String(key)); return card && localizedCardName(locale,card); };
  const names = summary.options.map(option => {
    const label = option.labelMessage;
    if (option.key === 'take') return tableCopy.takeOption;
    const card = face(label?.params.card);
    const carry = face(label?.params.carry);
    return card ? card + (carry ? tableCopy.carry + carry : '') : option.key;
  });
  return [...new Set([...names,...summary.coinActions.map(coin => tableCopy[coin])])];
}

export function Elimination({view, seat}: {view: PlayerView; seat: number}) {
  const {t} = useI18n();
  const player = view.seats[seat];
  if (player.alive) return null;
  const order = view.eliminationOrder.indexOf(player.person) + 1;
  return <b className="elimination"><Icon name="skull"/>{order ? t('shell.place',{place:order}) : t('shell.eliminated')}</b>;
}

export function EliminationFacts({view, entry}: {view:PlayerView; entry:LogEntry}) {
  const {locale} = useI18n();
  if (entry.event.type !== 'eliminated' || !entry.event.cause) return null;
  const {cause,seat} = entry.event;
  function name(at:number) {
    const person = entry.personsBySeat?.[at];
    return playerName(locale, view.seats.find(s => s.person === person)?.name ?? view.seats[at].name);
  }
  const own = view.seat !== null && (entry.personsBySeat?.[seat] ?? view.seats[seat].person) === view.seats[view.seat].person;
  const responded = cause.source === 'chain' && cause.yourLastOptions?.type === 'respond';
  return <div className="receipt-facts">
    <b>{name(seat)} · {tableCopy.receipt(cause.received,cause.flipped,cause.drawn)}</b>
    <p>{tableCopy.cause(tableCopy.source[cause.source],name(cause.initiator),
      cause.lastRaiser === null ? null : name(cause.lastRaiser), cause.killLine)}</p>
    {own && <p>{responded && cause.yourLastOptions ? tableCopy.yourChoices(readableOptions(cause.yourLastOptions,locale)) : tableCopy.noResponse}</p>}
  </div>;
}

export function BetLedger({view, history=false}: {view:PlayerView; history?:boolean}) {
  const {locale} = useI18n();
  const all = view.bets ?? [];

  const lastEvent = all.reduce((max,b) => Math.max(max,b.eventId),0);
  const bets = history ? all : all.filter(b => b.status === 'waiting' || b.status === 'attached' || b.eventId === lastEvent);
  if (!bets.length) return null;
  return <section className="bet-ledger" aria-label={tableCopy.stakes}>
    <b>{tableCopy.stakes}</b>{history && <small>{tableCopy.eventClosed(view.eventCounter)}</small>}
    <ul>{bets.map(bet => {
      const name = playerName(locale, view.seats.find(s => s.person === bet.person)!.name);
      return <li key={bet.person + '/' + bet.eventId}><b>{tableCopy.wager(name,bet.eventId)}</b>
        {'outcome' in bet ? <span>{tableCopy[bet.outcome]} · {tableCopy.payout(bet.principalReturned,bet.potShare,bet.estateShare)}</span>
          : <span>{tableCopy[bet.status]}</span>}</li>;
    })}</ul>
  </section>;
}
