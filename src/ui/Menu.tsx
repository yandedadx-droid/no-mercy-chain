import { Icon } from './icons/Icon';
import { useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { botsFromQuery, type Settings } from '../app/controller';
import { DEFAULT_RULES, availableBackgrounds, backgroundStyles, type BackgroundStyle, type Preferences } from '../app/settings';
import { useI18n } from '../i18n';
import { AudioControls } from './AudioControls';
import { RadioStatus } from './start/RadioStatus';
import { Tutorial } from './tutorial/Tutorial';
import { estimateMatchMinutes, paceNameKey } from './start/pace';
import './start/start.css';

export function freshSeed(previous?: number) {
  const seed = crypto.getRandomValues(new Uint32Array(1))[0];
  return seed === previous ? (seed + 1) >>> 0 : seed;
}

interface MenuProps {
  start: (settings: Settings) => void;
  previous?: Settings;
  panel: ReactNode | ((players: number) => ReactNode);
  prefs: Preferences;
  change: (patch: Partial<Preferences>) => void;
}

const aiKeys = {beginner:'menu.aiRookie', standard:'menu.aiStandard', expert:'menu.aiExpert', master:'menu.aiMaster'} as const;
const styleKeys = {comic:'settings.backgroundComic', vintage:'settings.backgroundVintage', pixel:'settings.backgroundPixel',
  handdrawn:'settings.backgroundHanddrawn', oil:'settings.backgroundOil'} as const;

export function Menu({start, previous, panel, prefs, change}: MenuProps) {
  const {locale, setLocale, t} = useI18n();
  const menu = useRef<HTMLElement>(null);
  const [tutorial, setTutorial] = useState(false);
  const [seenTutorial, setSeenTutorial] = useState(false);
  useLayoutEffect(() => { if (!tutorial) menu.current?.focus({preventScroll:true}); }, [tutorial]);
  const params = new URLSearchParams(location.search);
  const [players, setPlayers] = useState(previous?.players ?? 4);
  const query = params.get('seed') ?? '';
  const [seed, setSeed] = useState(previous?.seed.toString() ?? (Number.isSafeInteger(Number(query)) ? query : ''));
  const setting = prefs.menuBackground;
  const activeStyle = setting.mode === 'style-random' || setting.mode === 'fixed' ? setting.style : setting.mode;
  const selectableStyles = backgroundStyles.filter(style => availableBackgrounds('menu', prefs.skin, style).length > 0);
  const estimate = t('menu.paceEstimate', {
    minutes: estimateMatchMinutes(prefs.speed, players),
    killLine: DEFAULT_RULES.killLineStart,
    handSize: DEFAULT_RULES.handSize,
  });

  function launch() {
    start({players, speed:prefs.speed, difficulty:prefs.aiLevel, bots:botsFromQuery(params), seed:seed.trim() ? Number(seed) : freshSeed(previous?.seed),
      autoplay:params.get('autoplay') === '1', debug:params.get('debug') === '1'});
  }

  function rememberTutorial() {
    setSeenTutorial(true);
    try { localStorage.setItem('nomercy.tutorial.invited', 'yes'); } catch {}
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    launch();
  }

  if (tutorial) return <Tutorial skip={() => { rememberTutorial(); setTutorial(false); }}
    complete={rememberTutorial} start={launch}/>;

  return <main className="start-menu" data-testid="start-menu" ref={menu} tabIndex={-1} aria-label={t('shell.gameName')}>
    <nav className="start-menu__topbar" aria-label={t('settings.title')}>
      <RadioStatus />
      <div className="start-menu__language" role="group" aria-label={t('settings.language')}>
        {(['zh','en'] as const).map(lang => <button key={lang} type="button" lang={lang}
          aria-pressed={locale === lang} onClick={() => setLocale(lang)}>{t(lang === 'zh' ? 'settings.chinese' : 'settings.english')}</button>)}
      </div>
      <TutorialEntry open={() => setTutorial(true)} seen={seenTutorial} dismiss={rememberTutorial}/>
      <AudioControls menu>{typeof panel === 'function' ? panel(players) : panel}</AudioControls>
    </nav>
    <header className="start-menu__brand">
      <h1 aria-label={t('shell.gameName')}><i>{t('menu.title')}</i><strong>{t('menu.titleEdition')}</strong></h1>
      <p className="start-menu__tagline">{t('menu.tagline')}</p>
    </header>
    <form className="start-menu__setup" onSubmit={submit}>
      <div className="start-menu__match">
        <fieldset><legend><Icon name="players"/>{t('menu.playersLabel')}</legend><div className="start-menu__segments start-menu__counts">
          {[3,4,5,6].map(n => <button type="button" key={n} aria-pressed={players === n} onClick={() => setPlayers(n)}
            aria-label={`${n} ${t('menu.playersUnit')}`}>{n}</button>)}
        </div></fieldset>
        <fieldset><legend><Icon name="speed"/>{t('menu.paceLabel')}</legend><div className="start-menu__segments">
          {(['slow','medium','fast','instant'] as const).map(speed => <button type="button" key={speed}
            aria-pressed={prefs.speed === speed} onClick={() => change({speed})}>{t(paceNameKey(speed))}</button>)}
        </div></fieldset>
      </div>
      <p className="start-menu__hint" data-testid="pace-estimate">
        {estimate.split(/(\d+)/).map((part, i) => i % 2 ? <span key={i}>{part}</span> : part)}
      </p>
      <div className="start-menu__options">
        <label><span><Icon name="robot"/>{t('menu.aiLevel')}</span><select value={prefs.aiLevel} onChange={e => change({aiLevel:e.target.value as keyof typeof aiKeys})}>
          {(Object.keys(aiKeys) as (keyof typeof aiKeys)[]).map(level => <option key={level} value={level}>{t(aiKeys[level])}</option>)}
        </select></label>
      </div>
      <div className="start-menu__footer"><details className="start-menu__advanced"><summary>{t('menu.more')}</summary>
        <label>{t('settings.skin')}<select value={prefs.skin} onChange={e => change({skin:e.target.value as Preferences['skin']})}>
          <option value="comic">{t('settings.skinComic')}</option><option value="vintage">{t('settings.skinVintage')}</option>
        </select></label>
        <label>{t('settings.backgroundStyle')}<select value={activeStyle} onChange={e => {
          const next = e.target.value;
          change({menuBackground:next === 'random' ? {...setting,mode:'random'} : {...setting,mode:'style-random',style:next as BackgroundStyle}});
        }}>
          <option value="random">{t('settings.backgroundRandom')}</option>
          {selectableStyles.map(s => <option key={s} value={s}>{t(styleKeys[s])}</option>)}
          {activeStyle === 'solid' && <option value="solid">{t('settings.backgroundSolid')}</option>}
        </select></label>
        <label>{t('menu.seedLabel')}<input type="number" step="1" placeholder={t('menu.seedRandom')} value={seed} onChange={e => setSeed(e.target.value)}/></label>
      </details><button type="submit" className="primary start-menu__launch">{t('menu.start')} <span aria-hidden="true">↗</span></button></div>
    </form>
  </main>;
}

export function TutorialEntry({open, seen = false, dismiss}: {open: () => void; seen?: boolean; dismiss?: () => void}) {
  const {t} = useI18n();
  const [invite, setInvite] = useState(() => {
    try { return localStorage.getItem('nomercy.tutorial.invited') !== 'yes'; } catch { return true; }
  });
  return <div className="start-menu__tutorial"><button type="button" onClick={open}>{t('menu.tutorial')}</button>
    {invite && !seen && <section aria-label={t('menu.tutorial')}><p>{t('menu.invite')}</p>
      <button type="button" onClick={open}>{t('menu.beginTutorial')}</button>
      <button type="button" onClick={() => { setInvite(false); dismiss?.(); }}>{t('menu.skipTutorial')}</button>
    </section>}
  </div>;
}
