import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { cardImageKey, type Card } from '../../app';
import { useI18n } from '../../i18n';
import { localizedCardName } from '../../i18n/tableCards';
import { tutorialCardLabels, type TutorialPlainKey } from '../../i18n/tutorial';
import type { CardKey } from '../cardAssets';
import { cardUrl } from '../cardAssets';
import { CardFace } from '../cards';
import {
  chapterAt, tutorialChapters, type ChapterCardTile, type PracticeId, type TutorialTag,
} from './chapters';
import {
  advanceTutorial, chapterCount, initialTutorial, killView, loadTutorial, practiceScene,
  type TutorialAction, type TutorialScript, type TutorialState,
} from './script';
import './tutorial.css';

interface TutorialProps {
  skip: () => void;
  complete: () => void;
  start: () => void;
}

const tagKeys: Record<TutorialTag, TutorialPlainKey> = {
  active: 'tutorial.tag.active', chain: 'tutorial.tag.chain', locked: 'tutorial.tag.locked',
  kill: 'tutorial.tag.kill', anytime: 'tutorial.tag.anytime', mercy: 'tutorial.tag.mercy',
  malice: 'tutorial.tag.malice', effect: 'tutorial.tag.effect',
};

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
    <button type="button" onClick={props.skip}>{t('tutorial.skip')}</button>
  </main>;
}

function Lesson({script, skip}: TutorialProps & {script: TutorialScript}) {
  const {t, locale} = useI18n();
  const [state, setState] = useState<TutorialState>(() => initialTutorial());
  const chapter = chapterAt(state.chapter);
  const scene = practiceScene(script, chapter.practice);
  const kill = chapter.practice === 'kill' ? killView(script, state.killPhase) : null;
  const practice = scene?.view ?? kill;
  const heading = useRef<HTMLHeadingElement>(null);

  useLayoutEffect(() => { heading.current?.focus({preventScroll: true}); }, [state.chapter]);
  function act(action: TutorialAction) {
    setState(current => advanceTutorial(script, current, action));
  }

  return <main className="tutorial-page" data-testid="tutorial" data-chapter={chapter.id} data-locale={locale}
    aria-label={t('tutorial.title')}>
    <ComicBackdrop/>
    <header className="tutorial-topbar">
      <div className="tutorial-brand">
        <strong>{t('tutorial.title')}</strong>
        <span>{t('tutorial.subtitle')}</span>
      </div>
      <div className="tutorial-step-number" data-testid="tutorial-step-number" aria-hidden="true">
        <b>{chapter.badge}</b><small>/ {String(chapterCount).padStart(2, '0')}</small>
      </div>
      <button type="button" className="tutorial-skip" data-skip onClick={skip}>{t('tutorial.skip')}</button>
    </header>

    <nav className="tutorial-strip" aria-label={t('tutorial.chapters')}>
      {tutorialChapters.map(item => <button type="button" key={item.id} data-chapter-jump={item.id}
        data-done={state.completed.includes(item.id)} aria-current={item.id === state.chapter ? 'step' : undefined}
        aria-label={t('tutorial.goChapter', {number: item.badge, title: t(item.titleKey)})}
        onClick={() => act({type: 'go', chapter: item.id})}>{item.badge}</button>)}
    </nav>

    <div className="tutorial-main">
      <section className="tutorial-chapter-panel" data-testid="tutorial-chapter-panel" data-rank={chapter.id % 2}>
        <div className="tutorial-copy">
          <header className="tutorial-chapter-heading">
            <span className="tutorial-badge-number" aria-hidden="true">{chapter.badge}</span>
            <div>
              <p className="tutorial-label">{t(chapter.labelKey)}</p>
              <h1 ref={heading} tabIndex={-1}>{t(chapter.titleKey)}</h1>
            </div>
          </header>
          <div className="tutorial-lines">
            {chapter.lines.map(line => <p key={line.key} className={'tutorial-line tutorial-line--' + line.tone}>{t(line.key)}</p>)}
          </div>
        </div>
        <div className="tutorial-tiles" data-count={chapter.cards.length}>
          {chapter.cards.map(card => <CardTile key={card.face + card.name} card={card}/>)}
        </div>
        {chapter.stampKey && <span className="tutorial-stamp" aria-hidden="true">{t(chapter.stampKey)}</span>}
      </section>

      {practice && <Practice chapter={chapter.practice} state={state} act={act} script={script}/>}
    </div>

    <footer className="tutorial-nav">
      <button type="button" data-nav="prev" disabled={state.chapter === 1} onClick={() => act({type: 'prev'})}>
        ← {t('tutorial.prev')}
      </button>
      <span className="tutorial-nav-progress">{t('tutorial.stepNumber', {current: chapter.badge, total: String(chapterCount).padStart(2, '0')})}</span>
      <div className="tutorial-nav-next">
        <button type="button" data-nav="next" disabled={state.chapter === chapterCount} onClick={() => act({type: 'next'})}>
          {t('tutorial.next')} →
        </button>
        {state.chapter === chapterCount && <button type="button" className="primary" data-nav="finish" onClick={skip}>
          {t('tutorial.finish')}
        </button>}
      </div>
    </footer>
  </main>;
}

function ComicBackdrop() {
  return <div className="tutorial-backdrop" aria-hidden="true">
    <svg className="tutorial-hexagons" viewBox="-100 -100 200 200" preserveAspectRatio="xMidYMid meet">
      {[18, 30, 42, 54, 66, 78, 90].map((size, index) => <polygon key={size}
        points={hexagon(size)}
        fill="none"
        stroke={['#ff5fae', '#3fd2f0', '#ffd84a'][index % 3]}
        strokeWidth={index % 2 ? 0.9 : 1.4}/>)}
    </svg>
    <div className="tutorial-halftone"/>
  </div>;
}

function hexagon(size: number) {
  const points: string[] = [];
  for (let index = 0; index < 6; index++) {
    const angle = (Math.PI / 3) * index - Math.PI / 2;
    points.push(`${(Math.cos(angle) * size).toFixed(2)},${(Math.sin(angle) * size).toFixed(2)}`);
  }
  return points.join(' ');
}

function CardTile({card}: {card: ChapterCardTile}) {
  const {t} = useI18n();
  const label = tutorialCardLabels[card.name];
  return <article className="tutorial-card-tile" data-testid="tutorial-card-tile" data-face={card.face}>
    <img src={cardUrl(card.face)} alt={label.en + ' · ' + label.zh} draggable={false}/>
    <div className="tutorial-card-names"><b>{label.en}</b><span>{label.zh}</span></div>
    <dl className="tutorial-card-rules">
      {card.lines.map(line => <div key={line.textKey}>
        <dt>{t(tagKeys[line.tag])}</dt><dd>{t(line.textKey)}</dd>
      </div>)}
    </dl>
  </article>;
}

interface PracticeProps {
  chapter: PracticeId | undefined;
  state: TutorialState;
  act: (action: TutorialAction) => void;
  script: TutorialScript;
}

function Practice({chapter, state, act, script}: PracticeProps) {
  const {t, locale} = useI18n();
  const current = chapterAt(state.chapter);
  const scene = practiceScene(script, chapter);
  const kill = chapter === 'kill' ? killView(script, state.killPhase) : null;
  const view = scene?.view ?? kill;
  if (!view) return null;
  const response = chapter !== 'kill';
  const chainTotal = view.chain?.total ?? 0;
  const filtered = chapter === 'kill' && state.killPhase !== 'take'
    ? view.hand.filter(card => card.kind === 'deathEye' || card.kind === 'lastStand')
    : view.hand;
  function promptText() {
    if (chapter === 'kill') {
      if (state.killPhase === 'take') return t('tutorial.killPrompt.take', {total: chainTotal});
      return state.killPhase === 'save' ? t('tutorial.killPrompt.save') : t('tutorial.killPrompt.done');
    }
    if (chapter === 'draw') return t('tutorial.practicePrompt.draw');
    if (chapter === 'counter') return t('tutorial.practicePrompt.counter');
    return t('tutorial.practicePrompt.dodge');
  }
  function feedbackText() {
    if (state.feedback === 'done') return chapter === 'kill' ? t('tutorial.killPrompt.done') : t('tutorial.practiceDone');
    if (state.feedback === 'wrong') {
      return t(state.wrongFace === 'g-d2' && chapter === 'counter' ? 'tutorial.practiceWrong.counter' : 'tutorial.practiceWrong');
    }
    if (chapter === 'kill') {
      return state.killPhase === 'done' ? t('tutorial.killPrompt.done') : t('tutorial.practiceHelp.kill');
    }
    return t('tutorial.practiceHelp');
  }
  const doneKey = chapter === 'draw' ? 'tutorial.practiceDone.draw'
    : chapter === 'counter' ? 'tutorial.practiceDone.counter' : 'tutorial.practiceDone.dodge';

  return <section className="tutorial-practice" data-testid="tutorial-practice" data-practice={current.practice}>
    <header className="tutorial-practice-head">
      <b>{t('tutorial.practice')}</b>
      <p>{promptText()}</p>
      {chapter === 'kill' && <span className="tutorial-hand-count">{t('tutorial.cardCount', {count: view.hand.length})}</span>}
    </header>
    <div className="tutorial-practice-body">
      <figure className="tutorial-practice-top">
        <img src={cardUrl(cardImageKey(view.topCard) as CardKey)} alt={localizedCardName(locale, view.topCard)} draggable={false}/>
        <figcaption>{t('tutorial.topCard')}</figcaption>
      </figure>
      <div className="tutorial-practice-meters">
        {view.chain && <div data-testid="tutorial-chain-total"><span>{t('tutorial.chainTotal')}</span><strong>+{view.chain.total}</strong></div>}
        <div><span>{t('tutorial.killLine')}</span><strong>{view.killLine}</strong></div>
      </div>
      <div className="tutorial-practice-hand" aria-label={t('tutorial.hand')}>
        {filtered.map(card => <button type="button" key={card.id} className="tutorial-practice-card"
          data-card={cardImageKey(card)} data-legal={scene?.legal.includes(card.id) ?? false}
          aria-label={localizedCardName(locale, card)}
          disabled={!response}
          onClick={() => act({type: 'practice', cardId: card.id})}>
          <CardFace card={card as Card}/>
        </button>)}
      </div>
      <div className="tutorial-practice-actions">
        {chapter === 'kill' && state.killPhase === 'take' && <button type="button" className="primary" data-action="take" onClick={() => act({type: 'take'})}>
          {t('tutorial.take')}
        </button>}
        {chapter === 'kill' && state.killPhase === 'save' && <button type="button" className="primary" data-action="reveal" onClick={() => act({type: 'reveal'})}>
          {t('tutorial.reveal')}
        </button>}
        <p className="tutorial-practice-status" role="status" data-feedback={state.feedback}>
          {feedbackText()}{state.feedback === 'done' && response ? ' ' + t(doneKey) : ''}
        </p>
      </div>
    </div>
  </section>;
}
