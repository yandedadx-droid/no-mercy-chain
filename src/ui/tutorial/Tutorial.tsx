import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { cardImageKey, type Card } from '../../app';
import { useI18n } from '../../i18n';
import { localizedCardName } from '../../i18n/tableCards';
import { playSfx, type SfxKey } from '../audio/bus';
import { cardUrl } from '../cardAssets';
import { cardReference } from '../cardReference';
import { CardFace } from '../cards';
import { Icon } from '../icons/Icon';
import { QuickReference } from '../QuickReference';
import { advanceTutorial, initialTutorial, loadTutorial, tutorialPlayable, type TutorialScript } from './script';
import './tutorial.css';

interface TutorialProps {
  skip: () => void;
  complete: () => void;
  start: () => void;
}

export function Tutorial(props: TutorialProps) {
  const {t} = useI18n();
  const [script, setScript] = useState<TutorialScript | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    void loadTutorial().then(value => { if (active) setScript(value); }, () => { if (active) setFailed(true); });
    return () => { active = false; };
  }, []);
  return script ? <Lesson {...props} script={script}/> : <main className="tutorial-loading">
    <p role="status">{t(failed ? 'tutorial.unavailable' : 'loading.status.preparing')}</p>
    <button onClick={props.skip}>{t('tutorial.skip')}</button>
  </main>;
}

const completionCue: Partial<Record<number, SfxKey>> = {
  4:'card.carry', 5:'chain.plus', 6:'chain.dodge', 7:'kill.eye',
};

function Lesson({script, skip, complete, start}: TutorialProps & {script:TutorialScript}) {
  const {t, locale} = useI18n();
  const [state, setState] = useState(() => initialTutorial(script));
  const {step, view, choosingCarry, saving} = state;
  const [before, setBefore] = useState(step);
  const [rules, setRules] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const inspected = view.hand.find(card => card.id === state.selectedId);
  const playable = tutorialPlayable(state);
  const suggested = view.hand.find(card => playable.includes(card.id));
  const nextStep = step === 1 || step === 8 || step === 9;
  useLayoutEffect(() => { heading.current?.focus({preventScroll:true}); }, [step]);
  useEffect(() => { void playSfx('ui.confirm'); }, [step]);
  useEffect(() => {
    if (rules) dialog.current?.showModal();
  }, [rules]);

  function act(action: Parameters<typeof advanceTutorial>[2]) {
    const next = advanceTutorial(script, state, action);
    if (next === state) return;
    if (next.step !== step) {
      void playSfx(completionCue[step] ?? 'card.play');
      setBefore(step);
      if (next.step === 10) complete();
    } else if (next.saving && !saving) {
      void playSfx('kill.moment');
    }
    setState(next);
  }

  function pick(card: Card) {
    if (choosingCarry) act({type:'carry', cardId:card.id});
    else if (saving && card.kind === 'deathEye') act({type:'reveal'});
    else act({type:'inspect', cardId:card.id});
  }
  function play(card: Card) {
    if (step >= 3 && step <= 6 && !choosingCarry) act({type:'play', cardId:card.id});
  }

  return <main className="tutorial-table" data-testid="tutorial" data-step={step} aria-label={t('menu.tutorial')}
    onKeyDown={e => {
      if (e.key === '?' && !rules) { e.preventDefault(); setRules(true); }
    }}>
    <div className="tutorial-toolbar">
      <span>{t('menu.tutorial')}</span>
      <div><button type="button" data-lit={step === 9} onClick={() => setRules(true)}>
        <Icon name="rules"/> {t('shell.rules')} <kbd>?</kbd>
      </button>
      <button type="button" data-cancel onClick={skip}>{t('tutorial.skip')}</button></div>
    </div>

    <div className="tutorial-lesson" aria-live="polite">
      <div className="tutorial-count" key={step} data-transition={before !== step} aria-hidden="true">
        <div className="tutorial-counter-window"><span className="tutorial-counter-reel">
          <i>{before}</i><i>{step}</i>
        </span></div><small>/ 10</small>
      </div>
      <div><h1 ref={heading} tabIndex={-1}><span className="sr-only">{step} / 10 · </span>{t(`tutorial.title.${step}`)}</h1>
        <p>{t(`tutorial.body.${step}`)}</p>
      </div>
    </div>

    <div className="tutorial-board">
      <div className="tutorial-seats">
        {view.seats.map((seat, index) => !seat.isHuman && <div key={seat.person}>
          <img src={cardUrl('back')} alt=""/><div><b>{t('shell.cpu', {number:index})}</b>
            <small>{t('tutorial.cardCount', {count:seat.handCount})}</small></div>
        </div>)}
      </div>
      <div className="tutorial-center">
        <figure><img src={cardUrl('back')} alt=""/><figcaption>{t('tutorial.drawPile')} · {view.drawCount}</figcaption></figure>
        <figure><div className="tutorial-face"><CardFace card={view.topCard}/></div>
          <figcaption>{t('tutorial.discardPile')}</figcaption></figure>
        <div className="tutorial-meters">
          <div data-lit={step === 1 || step === 7}><span><Icon name="kill"/> {t('tutorial.killLine')}</span><strong>{view.killLine}</strong></div>
          {view.chain && <div data-lit={step >= 5 && step <= 7}><span><Icon name="plus"/> {t('tutorial.total')}</span>
            <strong>+{view.chain.total}</strong></div>}
          {view.chain?.locked && <div data-lit={step === 6}><span><Icon name="lock"/> {t('tutorial.locked')}</span></div>}
          <div data-lit={step === 8}><span><Icon name="pool"/> {t('tutorial.pool')}</span><strong>{view.publicPool}</strong></div>
        </div>
      </div>
      <div className="tutorial-actionbar">
        {step === 7 && <button type="button" className="tutorial-action" data-lit onClick={() => act({type:saving ? 'reveal' : 'take'})}>
          <Icon name={saving ? 'shield' : 'deck'}/> {t(saving ? 'tutorial.reveal' : 'tutorial.take')}
        </button>}
        {choosingCarry && <strong className="tutorial-action">{t('tutorial.carry')}</strong>}
        {step === 8 && <div className="tutorial-coins" data-lit>
          <button type="button" onClick={() => setRules(true)}><Icon name="mercy"/> {t('tutorial.mercy')}</button>
          <button type="button" onClick={() => setRules(true)}><Icon name="malice"/> {t('tutorial.malice')}</button>
        </div>}
      </div>
    </div>

    <section className="tutorial-hand" aria-label={t('tutorial.hand')}>
      <div className="tutorial-hand-heading"><b>{t('tutorial.hand')} · {view.hand.length}</b>
        {inspected && step === 3 && <p role="status"><strong>{localizedCardName(locale, inspected)}</strong>
          {' · '}{cardReference(inspected.kind, locale).active}
          {suggested && <> · {t('tutorial.recommend')} {localizedCardName(locale, suggested)}</>}
        </p>}
      </div>
      <div className="tutorial-hand-scroll"><div className="tutorial-cards">
        {view.hand.map(card => {
          const lit = step <= 2 || playable.includes(card.id) || (step === 7 && card.kind === 'deathEye');
          return <button type="button" key={card.id} className="tutorial-card" data-card={cardImageKey(card)}
            data-lit={lit} data-selected={inspected?.id === card.id} aria-label={localizedCardName(locale, card)}
            disabled={step < 2 || step > 7} onClick={() => pick(card)} onDoubleClick={() => play(card)}
            onKeyDown={e => {
              if (e.key === 'Enter' && step >= 3 && step <= 6 && !choosingCarry) { e.preventDefault(); play(card); }
            }}>
            <CardFace card={card}/>
          </button>;
        })}
      </div></div>
    </section>

    <footer className="tutorial-footer">
      {nextStep && <button className="primary" type="button" onClick={() => act({type:'next'})}>{t('tutorial.next')} →</button>}
      {step === 10 && <>
        <button type="button" onClick={() => act({type:'replay'})}>{t('tutorial.replay')}</button>
        <button type="button" className="primary" data-lit onClick={start}>{t('menu.start')}</button>
      </>}
    </footer>
    {rules && <dialog ref={dialog} className="tutorial-reference" aria-label={t('shell.rules')}
      onClose={() => setRules(false)}>
      <QuickReference initialTopic={step === 9 ? 'numbers' : step === 8 ? 'coins' : step === 7 ? 'kill' : step === 6 ? 'lock' : undefined} close={() => dialog.current?.close()}/>
    </dialog>}
  </main>;
}
