import type { Card, GameEvent, PlayerView } from '../../app';
import type { Egg } from '../../app/atmosphere';
import { playSfx, playVoice, type VoiceKey, type SfxKey } from './bus';

export type AudioEgg = Egg;

function cue(sfx: SfxKey, voice?: VoiceKey) {
  playSfx(sfx);
  if (voice) playVoice(voice);
}
const plusVoices: Partial<Record<Card['kind'], VoiceKey>> = {
  plus2:'vo.plus2', plus4:'vo.plus4', wild6:'vo.plus6', wild10:'vo.plus10', parry4:'vo.plus4',
};

export function nearKillLine(view: PlayerView) {
  return !!view.chain && view.chain.total >= view.killLine - 5;
}

export function playEventAudio(e: GameEvent, view: PlayerView, previouslyNear: boolean, emit = cue, eggs: readonly AudioEgg[] = []) {
  const hasEgg = (egg: AudioEgg) => eggs.includes(egg);
  switch (e.type) {
    case 'turnStarted': if (e.seat === view.seat) emit('turn.yours','vo.yourturn'); break;
    case 'cardPlayed': emit(hasEgg('playAlt') ? 'card.play.alt' : 'card.play'); if (e.carry) emit('card.carry'); break;
    case 'drew': emit('card.draw'); break;
    case 'discardedFromHand': emit('card.discard'); break;
    case 'reshuffled': emit('card.shuffle'); break;
    case 'uno': emit('uno.call','vo.uno'); break;
    case 'chainStarted': case 'chainPassed': case 'chainBounced': {
      const chain = e.type === 'chainStarted' ? e.chain : view.chain;
      const step = chain?.steps.at(-1);
      if (e.type === 'chainStarted') emit('chain.start','vo.chain');
      if (step) {
        const cards = e.type === 'chainStarted' ? [step.card, step.carry] : [step.carry ?? step.card];
        let plusAltUsed = false;
        for (const card of cards) {
          if (card && (plusVoices[card.kind] || card.kind === 'parry8' || card.kind === 'lastStand')) {
            const alt: boolean = hasEgg('plusAlt') && !plusAltUsed;
            if (alt) plusAltUsed = true;
            emit(alt ? 'chain.plus.alt' : 'chain.plus', plusVoices[card.kind]);
          }
        }
      }
      if (e.type === 'chainBounced') {
        const kind = (step?.carry ?? step?.card)?.kind;
        if (kind === 'parry4' || kind === 'parry8') emit('chain.parry','vo.parry');
        else emit('chain.counter','vo.counter');
      } else if (e.type === 'chainPassed') emit('chain.pass');
      break;
    }
    case 'chainLocked': emit('chain.lock','vo.lock'); break;
    case 'protectedSet': if (e.active) emit('chain.dodge','vo.dodge'); break;
    case 'verdictColorSet': emit('chain.verdict','vo.verdict'); break;
    case 'flipped': emit('chain.flip'); break;
    case 'took': emit('chain.take','vo.take'); break;
    case 'killMoment': emit('kill.moment','vo.killmoment'); break;
    case 'saveRevealed': if (e.card.kind === 'deathEye') emit('kill.eye','vo.deatheye'); else emit('kill.laststand','vo.laststand'); break;
    case 'deathEyeUsed': emit('kill.eye','vo.deatheye'); break;
    case 'lastStandDiscarded': emit('kill.laststand','vo.laststand'); break;
    case 'backlash': emit('kill.backlash'); break;
    case 'eliminated': emit('kill.eliminated','vo.eliminated'); break;
    case 'killLineChanged': emit('killline.drop'); break;
    case 'mercyUsed': emit('coin.mercy','vo.mercy'); break;
    case 'betPlaced': emit('coin.malice','vo.malice'); break;
    case 'coinMoved':
      if (e.reason === 'refund' || e.reason === 'reward' || e.reason === 'payout' || e.reason === 'inherit') emit('coin.payout');
      break;
    case 'duelStarted': emit('number.duel','vo.duel'); break;
    case 'duelRevealed': emit('number.reveal'); break;
    case 'swapDone': emit('number.swap','vo.swap'); break;
    case 'shuffleDone': emit('number.shuffle','vo.bigshuffle'); break;
    case 'gameOver': if (e.result.winners.includes(0)) emit('game.victory','vo.victory'); else emit('game.defeat','vo.defeat'); break;
  }
  if (hasEgg('combo')) emit('egg.combo', 'vo.combo');
  if (hasEgg('overkill')) emit('egg.overkill', 'vo.overkill');
  if (hasEgg('revenge')) emit('egg.revenge', 'vo.revenge');
  if (hasEgg('photofinish')) emit('egg.photofinish', 'vo.photofinish');
  if (nearKillLine(view) && !previouslyNear) emit('kill.warning');
}
