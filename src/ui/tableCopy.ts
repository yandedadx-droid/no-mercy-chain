import type { DecisionRequest, PlayerView } from '../app';
import { currentLocale, translate, type Locale, type Translate } from '../i18n';
import { playerName } from '../i18n/tableCards';

type Preview = Pick<NonNullable<PlayerView['takePreview']>, 'min' | 'max' | 'verdict'>;
const range = (min:number, max:number) => min === max ? String(min) : min + '–' + max;

function createCopy(language: () => Locale) {
  const t: Translate = (key, ...args) => translate(language(), key, ...args);
  function describeTake(preview: Preview) {
    return t('match.rangeVerdict',{range:range(preview.min,preview.max), verdict:t(`match.${preview.verdict}`)});
  }
  const tableCopy = {
    actor(view: PlayerView, request: DecisionRequest | null) {
      const name = (seat:number) => playerName(language(),view.seats[seat].name)
        + (language() === 'zh' && seat !== view.seat ? ' ' : '');
      const turn = view.current === view.seat ? t('match.yourTurn') : t('match.actor',{owner:name(view.current)});
      if (request && request.type !== 'respond') return t('match.answer',{turn});
      return view.chain ? t('match.waitingFor',{target:name(request?.seat ?? view.chain.target),turn}) : turn;
    },
    protection: (seats:number, enabled:boolean) => enabled ? t('rules.protectionHint',{count:seats}) : t('rules.protectionOff'),
    get skip() { return t('match.skip'); },
    get take() { return t('match.take'); },
    get meter() { return t('match.meter'); },
    get changeRules() { return t('match.changeRules'); },
    get noResponse() { return t('match.noResponse'); },
    get review() { return t('match.review'); },
    get stakes() { return t('match.stakes'); },
    get waiting() { return t('match.waiting'); },
    get attached() { return t('match.attached'); },
    get void() { return t('match.void'); },
    get hit() { return t('match.hit'); },
    get miss() { return t('match.miss'); },
    get dead() { return t('match.dead'); },
    get takeOption() { return t('match.takeOption'); },
    get carry() { return t('match.carry'); },
    get mercy() { return t('match.mercy'); },
    get malice() { return t('match.malice'); },
    get turnArrow() { return t('match.turnArrow'); },
    get recent() { return t('match.recent'); },
    get log() { return t('match.log'); },
    get closeLog() { return t('match.closeLog'); },
    get source() { return {chain:t('match.chain'), duel:t('match.duel'), backlash:t('match.backlash')}; },
    receipt: (total:number, flipped:number, drawn:number) => t('match.receipt',{total,flipped,drawn}),
    cause: (source:string, initiator:string, last:string | null, line:number) =>
      t('match.cause',{source, initiator, raiser:last ? t('match.raiser',{name:last}) : '', line}),
    yourChoices: (options:string[]) => t('match.choices',{options:options.join(language() === 'zh' ? '、' : ', ')}),
    eventClosed: (event:number) => t('match.eventClosed',{event}),
    wager: (name:string, id:number) => t('match.wager',{name,id}),
    payout: (principal:number,pot:number,estate:number) => t('match.payout',{principal,pot,estate}),
    group: (kind:'chain'|'duel', id:number, count:number) => t('match.group',{kind:t(`match.${kind}`),id,count}),
  };
  const audioCopy = {
    get sync() { return t('match.sync'); },
    get adjust() { return t('match.adjust'); },
    get metronome() { return t('match.metronome'); },
    get stop() { return t('match.stop'); },
    get tapTest() { return t('match.tapTest'); },
    get tap() { return t('match.tap'); },
    get tapTip() { return t('match.tapTip'); },
    get alignTip() { return t('match.alignTip'); },
    get muted() { return t('match.muted'); },
    get unavailable() { return t('match.unavailable'); },
    get high() { return t('match.high'); },
    get accent() { return t('match.accent'); },
    get accentOffset() { return t('match.accentOffset'); },
    detected:(ms:number) => t('match.detected',{ms:Math.round(ms)}),
    saved:(ms:number) => t('match.saved',{ms}),
  };
  const decisionCopy = {
    get colorAid() { return t('match.colorAid'); },
    get colors() { return {R:['●',t('card.R')], G:['▲',t('card.G')], B:['■',t('card.B')], Y:['◆',t('card.Y')]}; },
    get immediateWin() { return t('match.immediateWin'); },
    get takeEffect() { return t('match.takeEffect'); },
    receipt: (preview: NonNullable<PlayerView['takePreview']>) => t('match.takeLine',{receipt:describeTake(preview),line:preview.killLine}),
    transfer: (target:string,min:number,max:number,locked:boolean) =>
      t('match.transfer',{target, range:range(min,max), lock:locked ? t('match.lock') : ''}),
    get conditions() { return {numberDeclined:t('match.numberDeclined'),positiveDiscard:t('match.positiveDiscard'),handNotEmptied:t('match.handNotEmptied')}; },
    get number() { return {none:'', protected:t('match.protected'), available:t('match.available')}; },
  };
  return {tableCopy, audioCopy, decisionCopy, describeTake};
}

export const copyForLocale = (locale:Locale) => createCopy(() => locale);
export const {tableCopy, audioCopy, decisionCopy, describeTake} = createCopy(currentLocale);
