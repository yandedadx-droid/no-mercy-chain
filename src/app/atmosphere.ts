import { createRng, DEFAULT_RULES, DRAW_VALUES, nextRandom, type Card, type GameEvent, type PlayerView } from '../engine';

export type Mood = 'neutral' | 'bright' | 'dark';
export type Egg = 'combo' | 'overkill' | 'revenge' | 'photofinish' | 'playAlt' | 'plusAlt';

export interface Atmosphere {
  intensity: number;
  mood: Mood;
  danger: number;
  eyePhase: 'opening' | 'scan' | 'closing' | null;
  handReaction: 'hit' | 'relief' | 'victory' | 'defeat' | null;
  hitSeat: number | null;
  unoSeat: number | null;
  powerCardIds: readonly number[];
  eggs: readonly Egg[];
  eggHistory: readonly {kind: Egg; turn: number}[];
  comboDigit: number | null;
  curve: readonly {intensity:number; mood:Mood}[];
}

export const quietTable: Atmosphere = {
  intensity:.08, mood:'neutral', danger:0, eyePhase:null, handReaction:null, hitSeat:null, unoSeat:null,
  powerCardIds:[], eggs:[], eggHistory:[], comboDigit:null, curve:[],
};

const unit = (value:number) => Math.min(1,Math.max(0,value));
const powerKinds = new Set<Card['kind']>(['wild10','wild6','deathEye','lastStand','parry8','verdict']);

export function nextMood(previous:Mood, balance:number): Mood {
  if (balance >= .42) return 'bright';
  if (balance <= -.42) return 'dark';
  if (previous === 'bright' && balance >= .18) return 'bright';
  if (previous === 'dark' && balance <= -.18) return 'dark';
  return 'neutral';
}

class EggTracker {
  private readonly rng;
  private history: Atmosphere['eggHistory'] = [];
  private digits: {digit:number; person:number}[] = [];
  private backlashTarget: number | null = null;
  private finalLegend: number | null = null;
  private previousTotal = 0;

  constructor(seed:number) { this.rng = createRng(seed ^ 0x173b99); }

  advance(event: GameEvent, view:PlayerView) {
    const eggs: Egg[] = [];
    const add = (kind:Egg, odds = 1) => {
      if (this.history.some(entry => entry.kind === kind)) return;
      if (odds > 1 && nextRandom(this.rng) >= 1/odds) return;
      this.history = [...this.history,{kind,turn:view.normalTurns}];
      eggs.push(kind);
    };
    let comboDigit: number | null = null;
    if (event.type === 'cardPlayed' || event.type === 'saveRevealed') {
      const {person, handCount} = view.seats[event.seat];
      const carry = event.type === 'cardPlayed' ? event.carry : null;
      const legend = event.card.kind === 'deathEye' || event.card.kind === 'lastStand';
      this.finalLegend = legend && !carry && handCount === 0 ? person : null;
      const face = carry ?? event.card;
      if (event.type === 'cardPlayed') add('playAlt',40);
      if (event.type === 'cardPlayed' && face.kind === 'num' && face.value !== null) {
        this.digits = [...this.digits.slice(-2),{digit:face.value,person}];
        if (this.digits.length === 3 && this.digits.every(row => row.digit === face.value)
          && new Set(this.digits.map(row => row.person)).size === 3) {
          add('combo');
          if (eggs.includes('combo')) comboDigit = face.value;
        }
      } else this.digits = [];
    }
    if (event.type === 'chainStarted' || event.type === 'chainPassed' || event.type === 'chainBounced') {
      const chain = event.type === 'chainStarted' ? event.chain : view.chain;
      const step = chain?.steps.at(-1);
      const before = event.type === 'chainStarted' ? 0 : this.previousTotal;
      if (step && chain && chain.total > before && [step.card,step.carry].some(
        card => card && (DRAW_VALUES[card.kind] || card.kind === 'lastStand'))) add('plusAlt',30);
      this.previousTotal = chain?.total ?? 0;
    }
    if (event.type === 'took' && event.total >= 40) add('overkill');
    if (event.type === 'backlash') this.backlashTarget = event.to;
    if (event.type === 'eliminated' && event.seat === this.backlashTarget) add('revenge');
    if (['saveRevealed','mercyUsed','eliminated','chainEnded','turnStarted','gameOver'].includes(event.type)) {
      this.backlashTarget = null;
    }
    if (event.type === 'gameOver' && event.result.reason === 'emptyHand' && this.finalLegend !== null
      && event.result.winners.includes(this.finalLegend)) add('photofinish');
    return {eggs,eggHistory:this.history,comboDigit};
  }
}

export class AtmosphereTracker {
  private readonly eggs: EggTracker;
  private previousView?: PlayerView;
  private state = quietTable;
  private balance = 0;
  private receivedDanger = 0;
  private power = 0;
  private eyeOpen = false;

  constructor(seed:number) { this.eggs = new EggTracker(seed); }

  advance(event:GameEvent, view:PlayerView): Atmosphere {
    const before = this.previousView;
    this.previousView = view;

    const powerCardIds = before && before.seat === view.seat && view.hand.length > before.hand.length
      && event.type !== 'gameStarted' && event.type !== 'shuffleDone' && event.type !== 'swapDone'
      ? view.hand.filter(c => powerKinds.has(c.kind) && !before.hand.some(old => old.id === c.id)).map(c=>c.id) : [];
    const ratio = unit((view.chain?.total ?? 0) / view.killLine);
    const target = view.chain?.target === view.seat;
    const live = view.seat !== null && view.seats[view.seat].alive;
    if ((event.type === 'took' || event.type === 'killMoment') && event.seat === view.seat)
      this.receivedDanger = unit((event.type === 'took' ? event.total : event.count) / view.killLine);
    else if (event.type === 'backlash') this.receivedDanger = event.to === view.seat ? unit(event.count/view.killLine) : 0;
    else this.receivedDanger *= .72;
    const danger = live ? Math.max(target ? ratio : 0, this.receivedDanger) : 0;
    const lowerLine = unit((DEFAULT_RULES.killLineStart-view.killLine)/(DEFAULT_RULES.killLineStart-DEFAULT_RULES.killLineMin));
    const out = view.eliminationOrder.length/(view.seats.length-1);
    const uno = view.seats.some(s => s.alive && s.handCount === 1);
    const rivalUno = view.seats.some((s,i) => i !== view.seat && s.alive && s.handCount === 1);
    const close = live ? unit((6-view.hand.length)/5) : 0;
    const phase = unit(view.normalTurns/view.turnCap);
    this.power = powerCardIds.length ? 1 : this.power*.72;
    const raw = unit(.08 + .40*ratio + .10*lowerLine + .12*Number(uno) + .08*out
      + .12*danger + .06*close + .08*phase + .10*this.power);
    const intensity = this.state.intensity + (raw-this.state.intensity)*(raw > this.state.intensity ? .48 : .24);
    const won = view.result?.winners.includes(0);
    const advantage = view.result ? (won ? 1 : -1)
      : !live ? -.8 : .78*close + .54*this.power - .92*danger - .48*Number(rivalUno) - .22*unit((view.hand.length-10)/10);
    this.balance += (advantage-this.balance)*.55;
    const mood = nextMood(this.state.mood,this.balance);

    const opening = event.type === 'cardPlayed' && event.card.kind === 'deathEye';
    const closing = event.type === 'deathEyeUsed';
    if (opening) this.eyeOpen = true;
    else if (closing || event.type === 'turnStarted' || event.type === 'gameOver') this.eyeOpen = false;
    const eyePhase = opening ? 'opening' : closing ? 'closing' : this.eyeOpen ? 'scan' : null;
    const transfer = event.type === 'chainPassed' || event.type === 'chainBounced' || event.type === 'backlash';
    const hitSeat = transfer ? event.to : event.type === 'chainStarted' ? event.chain.target
      : event.type === 'took' || event.type === 'killMoment' ? event.seat : null;
    const relieved = (transfer && event.from === view.seat) || (event.type === 'cardPlayed' && event.seat === view.seat);
    const handReaction = view.result ? (won ? 'victory' : 'defeat')
      : relieved ? 'relief' : danger >= .66 ? 'hit' : null;
    const unoSeat = event.type === 'uno' ? event.seat : null;
    this.state = {intensity,mood,danger,eyePhase,handReaction,hitSeat,unoSeat,powerCardIds,
      ...this.eggs.advance(event,view),curve:[...this.state.curve.slice(-47),{intensity,mood}]};
    return this.state;
  }
}
