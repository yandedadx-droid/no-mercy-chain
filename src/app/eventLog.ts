import { translate, type Locale } from '../i18n';
import { eventsEn, eventsZh } from '../i18n/events';
import { cardKeyName, colorName, playerName } from '../i18n/tableCards';
import { cardName, COLOR_NAMES, eventMessage, type EngineMessage, type CoinAccount, type CoinReason, type LocalizedLogFields, type GameEvent, type PlayerView } from '../engine';

const accounts: Record<Exclude<CoinAccount, number>, string> = {
  public: '公共区', stake: '押注本金', pot: '邪恶奖池',
};
const coinReasons: Record<CoinReason, string> = {
  mercy: '仁慈重摸', backlash: '仁慈免除背水反扑', bet: '邪恶押注', refund: '押中退还本金',
  miss: '押空', deadStake: '押注者出局', reward: '最后加码奖励', payout: '分配奖池', inherit: '分配出局者的硬币',
};
const betOutcomes: Record<Extract<GameEvent, {type: 'betResolved'}>['outcome'], string> = {
  hit: '押中', miss: '押空', dead: '因本人出局而失效',
};

export interface LogEntry extends Partial<LocalizedLogFields> {

  group?: {id:number; kind:'chain' | 'duel'};
  event: GameEvent;

  text: string;

  intent?: string;
}

export function describeEvent(event: GameEvent, view: PlayerView): string {
  const name = (seat: number) => seat === view.seat ? '你' : view.seats[seat].name;
  switch (event.type) {
    case 'numberActivated': return name(event.seat) + ' 发动' + ({0: '决斗', 7: '换位', 10: '大洗牌'})[event.digit];
    case 'duelStarted': return name(event.seat) + ' 挑战' + name(event.target);
    case 'duelCancelled': return name(event.seat) + ' 用' + cardName(event.card) + ' 取消决斗';
    case 'duelPicked': return name(event.seat) + ' 已扣牌';
    case 'duelModeFlipped': return name(event.seat) + ' 出反，改为比' + (event.high ? '大' : '小');
    case 'duelRevealed': return name(event.seat) + ' 亮出' + (event.actorCard ? cardName(event.actorCard) : '空牌（0）')
      + '，' + name(event.target) + ' 亮出' + (event.targetCard ? cardName(event.targetCard) : '空牌（0）');
    case 'duelResult': return name(event.winner) + ' 决斗胜出，' + name(event.loser) + ' 受罚摸 ' + event.penalty + ' 张';
    case 'swapRequested': return name(event.seat) + ' 要与' + name(event.target) + ' 换位';
    case 'swapBounced': return name(event.seat) + ' 出反弹回换位请求';
    case 'swapDone': return name(event.seat) + ' 与' + name(event.target) + ' 已交换座位';
    case 'swapCancelled': return name(event.seat) + ' 的换位请求已取消';
    case 'shuffleVetoChanged': return name(event.seat) + (event.veto ? ' 否决大洗牌' : ' 撤销大洗牌否决');
    case 'shuffleOptOut': return name(event.seat) + ' 出闪退出大洗牌';
    case 'shuffleDone': return event.seats.map(name).join('、') + ' 完成大洗牌';
    case 'shuffleCancelled': return name(event.seat) + ' 发动的大洗牌被否决';
    case 'gameStarted': return name(event.firstSeat) + ' 先手';
    case 'turnStarted': return name(event.seat) + ' 开始第 ' + event.normalTurns + ' 回合';
    case 'cardPlayed': return name(event.seat) + ' 打出 ' + cardName(event.card) + (event.carry ? '，带 ' + cardName(event.carry) : '');
    case 'colorChosen': return name(event.seat) + ' 指定' + COLOR_NAMES[event.color];
    case 'directionChanged': return name(view.current) + ' 将方向改为' + (event.direction === 1 ? '顺时针' : '逆时针');
    case 'drew': {
      const text = name(event.seat) + ' 摸了 ' + event.count + ' 张牌';
      return event.privateTo && event.privateTo.seat === view.seat
        ? text + '（' + event.privateTo.cards.map(cardName).join('、') + '）' : text;
    }
    case 'passed': return name(event.seat) + ' 跳过';
    case 'uno': return name(event.seat) + ' 喊出 UNO！';
    case 'discardedFromHand': return name(event.seat) + ' 弃掉 ' + event.cards.length + ' 张牌';
    case 'chainStarted': return name(event.chain.initiator) + (event.chain.total === 0 ? ' 发起连锁（上锁）' : ' 发起连锁（+' + event.chain.total + '）');
    case 'chainPassed': return name(event.from) + ' 把连锁传给' + name(event.to) + '（+' + event.total + '）';
    case 'chainBounced': return name(event.from) + ' 把连锁退回给' + name(event.to) + '（+' + event.total + '）';
    case 'chainLocked': return name(event.seat) + ' 锁住连锁';
    case 'protectedSet': return name(event.seat) + (event.active ? ' 获得闪保护' : ' 解除闪保护');
    case 'verdictColorSet': return name(event.seat) + ' 将猜牌颜色指定为' + COLOR_NAMES[event.color];
    case 'chainEnded': return event.taker === null
      ? name(view.current) + ' 的回合中连锁结束，无人接下'
      : name(event.taker) + ' 接下后，连锁结束';
    case 'flipped': return name(event.seat) + ' 翻出 ' + cardName(event.card);
    case 'took': return name(event.seat) + ' 接下 ' + event.total + ' 张';
    case 'killMoment': return name(event.seat) + ' 进入斩杀时刻，实收 ' + event.count + ' 张，斩杀线 ' + view.killLine;
    case 'saveRevealed': return name(event.seat) + ' 亮出' + cardName(event.card) + '自救';
    case 'backlash': return name(event.from) + ' 发动背水反扑，把 ' + event.count + ' 张交给发起人' + name(event.to);
    case 'eliminated': return name(event.seat) + ' 出局' + (event.lastAdder === null ? '' : '，最后加码者为' + name(event.lastAdder));
    case 'killLineChanged': {
      const lastOut = view.eliminationOrder.at(-1);
      const seat = view.seats.findIndex(s => s.person === lastOut);
      return (seat < 0 ? '牌桌' : name(seat) + ' 出局后，牌桌') + '斩杀线从 ' + event.previous + ' 降至 ' + event.current;
    }
    case 'coinMoved': {
      const account = (id: CoinAccount) => typeof id === 'number' ? name(id) : accounts[id];
      const reason = event.reason ? '（' + coinReasons[event.reason] + '）' : '';
      const amount = event.amount + ' 枚硬币';
      if (typeof event.to === 'number') return name(event.to) + ' 从' + account(event.from) + '获得 ' + amount + reason;

      const context = typeof event.from === 'number' ? '' : name(view.current) + '的回合中，';
      return context + account(event.from) + ' 将 ' + amount + '转入' + accounts[event.to] + reason;
    }
    case 'mercyUsed': return name(event.seat) + (event.backlash
      ? ' 使用仁慈免除背水反扑，保留手牌' : ' 使用仁慈，重新摸了 ' + event.count + ' 张牌');
    case 'betPlaced': return name(event.seat) + ' 押注第 ' + event.eventId + ' 号事件会有人出局';
    case 'betAttached': return name(event.seat) + ' 的押注在第 ' + event.eventId + ' 号事件生效';
    case 'betResolved': return name(event.seat) + ' 的押注已结算（第 ' + event.eventId + ' 号事件，' + betOutcomes[event.outcome] + '）';
    case 'deathEyeUsed': {
      const text = name(event.seat) + ' 使用了死亡之眼';
      const detail = event.privateTo;
      if (!detail || detail.seat !== view.seat) return text;
      if (!event.count) return text + '，摸牌堆已空';
      return text + '，拿到' + detail.drawn.map(cardName).join('、') + '，从牌堆顶向下放回' + detail.returned.map(cardName).join('、');
    }
    case 'lastStandDiscarded': return name(event.seat) + ' 使用背水一战，暗弃 ' + event.count + ' 张';
    case 'reshuffled': return name(view.chain?.target ?? view.current) + ' 取牌时，牌堆重洗 ' + event.count + ' 张';
    case 'gameOver': return view.seats.flatMap((seat, i) => event.result.winners.includes(seat.person) ? [name(i)] : [])
      .join('、') + (event.result.winners.length > 1 ? ' 并列获胜' : ' 获胜');
  }
}

type EventKey = keyof typeof eventsZh;
function isEventKey(value: string): value is EventKey {
  return Object.hasOwn(eventsZh, value);
}

function templateKey(message: EngineMessage, owner: boolean): EventKey | undefined {
  const {key, params:p} = message;
  switch (key) {
    case 'event.drew.private': return owner ? key : 'event.drew';
    case 'event.deathEyeUsed.private': return !owner ? 'event.deathEyeUsed' : p.count === 0 ? 'log.eyeEmpty' : key;
    case 'event.protectedSet': return p.active ? key : 'log.protectionEnded';
    case 'event.chainEnded': return p.taker === null ? 'log.chainUntaken' : key;
    case 'event.coinMoved':
      if (typeof p.to === 'number') return 'log.coinReceived';
      return typeof p.from === 'number' ? key : 'log.coinAccounts';
    case 'event.mercyUsed': return p.backlash ? 'log.mercyBacklash' : key;
    case 'event.shuffleVetoChanged': return p.veto ? key : 'log.vetoReversed';
    case 'event.gameOver': return Array.isArray(p.winners) && p.winners.length > 1 ? 'log.sharedVictory' : key;
    default: return isEventKey(key) ? key : undefined;
  }
}

export function projectLegacyLog(events: readonly LogEntry[], view: PlayerView): readonly LogEntry[] {
  if (!events.length || events[0].personsBySeat) return events;
  const turns = new Array<number>(events.length);
  let turn = view.current;
  for (let i = events.length - 1; i >= 0; i--) {
    const {event} = events[i];
    if (event.type === 'gameStarted') turn = event.firstSeat;
    if (event.type === 'turnStarted') turn = event.seat;
    turns[i] = turn;
  }
  let roster = view.seats.map(seat => seat.person);
  let killLine = view.killLine;
  let eliminationOrder = view.eliminationOrder;
  return events.map((entry, i) => {
    const {event} = entry;
    const message = eventMessage(event, {...view, seat:null, current:turns[i], killLine, eliminationOrder});
    const recorded = {...entry, personsBySeat:roster, message};

    if (event.type === 'swapDone') {
      roster = [...roster];
      [roster[event.seat], roster[event.target]] = [roster[event.target], roster[event.seat]];
    }
    if (event.type === 'killLineChanged') killLine = event.previous;
    if (event.type === 'eliminated') eliminationOrder = eliminationOrder.slice(0,-1);
    return recorded;
  });
}

export function describeLogEntry(entry: LogEntry, view: PlayerView, locale: Locale): string {
  const message = entry.message ?? eventMessage(entry.event, {...view, seat:null});
  const p = message.params;
  const dictionary = locale === 'en' ? eventsEn : eventsZh;
  const roster = entry.personsBySeat ?? view.seats.map(s => s.person);
  const observer = view.seat === null ? null : view.seats[view.seat].person;
  const key = templateKey(message, typeof p.seat === 'number' && roster[p.seat] === observer);
  if (!key) return entry.text;
  const person = (id: unknown) => {
    if (id === observer && observer !== null) return translate(locale, 'shell.you');
    const player = view.seats.find(s => s.person === id);
    return player ? playerName(locale, player.name) : '—';
  };
  const account = (id: unknown) => {
    if (id === 'public' || id === 'stake' || id === 'pot') return translate(locale, `log.${id}`);
    return typeof id === 'number' ? person(roster[id]) : '—';
  };
  const card = (face: unknown) => typeof face === 'string' ? cardKeyName(locale, face) : translate(locale, 'log.emptyCommit');
  const list = (values: unknown, label: (v:unknown) => string) =>
    Array.isArray(values) ? values.map(label).join(locale === 'en' ? ', ' : '、') : '';
  const cardsUnit = (n: unknown) => translate(locale, n === 1 ? 'log.card' : 'log.cards');
  const numeric = (name: string) => Number(p[name]);
  function field(name: string): string {
    switch (name) {
      case 'firstSeat': case 'seat': case 'initiator': case 'target': case 'taker':
      case 'from': case 'to': case 'winner': case 'loser': return account(p[name]);
      case 'currentPlayer': return account(p.current);
      case 'bettor': return typeof p.person === 'number' ? person(p.person) : account(p.seat);
      case 'winners': return list(p.winners, person);
      case 'seats': return list(p.seats, account);
      case 'card': case 'actorCard': case 'targetCard': return card(p[name]);
      case 'cards': case 'returned': return list(p[name], card);
      case 'drawnFaces': return list(p.drawn, card);
      case 'carry': return p.carry ? translate(locale, 'log.carry',{card:card(p.carry)}) : '';
      case 'color': return colorName(locale, p.color as keyof typeof COLOR_NAMES);
      case 'direction': return translate(locale, p.direction === 1 ? 'log.clockwise' : 'log.counterclockwise');
      case 'mode': return translate(locale, p.high ? 'log.high' : 'log.low');
      case 'chainTotal':

        if (!p.locked || (message.key === 'event.chainStarted' && p.total !== 0)) return '+' + p.total;
        return p.total === 0 ? translate(locale, 'log.lock') : translate(locale,'log.lockedTotal',{total:numeric('total')});
      case 'eliminated': return typeof p.eliminatedPerson === 'number'
        ? translate(locale, 'log.afterElimination',{name:person(p.eliminatedPerson)}) : '';
      case 'lastRaiser': return typeof p.lastRaiser === 'number'
        ? translate(locale, 'log.lastRaiser',{name:account(p.lastRaiser)}) : '';
      case 'reason': {
        const reason = 'log.reason.' + p.reason;
        return isEventKey(reason) ? translate(locale, 'log.reason',{reason:dictionary[reason]}) : '';
      }
      case 'outcome': {
        const outcome = 'log.outcome.' + p.outcome;
        return isEventKey(outcome) ? dictionary[outcome] : '';
      }
      case 'settlement': return typeof p.principalReturned === 'number' ? translate(locale, 'log.settlement',{
        principalReturned:p.principalReturned, potShare:numeric('potShare'), estateShare:numeric('estateShare'),
      }) : '';
      case 'effect': return translate(locale, p.digit === 0 ? 'log.effect.0' : p.digit === 7 ? 'log.effect.7' : 'log.effect.10');
      case 'countUnit': return cardsUnit(p.count);
      case 'penaltyUnit': return cardsUnit(p.penalty);
      case 'totalUnit': return cardsUnit(p.total);
      case 'coinUnit': return translate(locale, p.amount === 1 ? 'log.coin' : 'log.coins');
      default: return String(p[name]);
    }
  }
  return dictionary[key].replace(/\{(\w+)\}/g, (_, name: string) => field(name));
}

export function logLines(events: readonly LogEntry[], view: PlayerView, locale: Locale): string[] {

  return projectLegacyLog(events, view).map(entry => describeLogEntry(entry, view, locale) + (locale === 'zh' ? entry.intent ?? '' : ''));
}
