import { playUiSound, uiSoundFor } from './audio/uiSfx';
import { burst, DOPAMINE } from './fx/particles';
import './start/preferences';
import './tableInput.css';
import { warmCardFaces } from './cardAssets';
import { cardImageKey } from '../app';
import { bindTableInput } from './tableInput';
import { RadioPreferences } from './start/RadioPreferences';
import { pickMenuTrack } from './start/radioSelection';
import { I18nProvider, currentLocale } from '../i18n';
import { logLines } from '../app/eventLog';
import { responseText } from './Responses';
import { LoadingScreen } from './loading/LoadingScreen';
import type { TableState } from '../app/store';
import { GameSettings } from './GameSettings';
import { Wallpaper } from './start/Wallpaper';
import { availableBackgrounds, backgroundUrl, chooseBackground, defaultBackground, isSpeed, normalizeBackgroundSetting,
  readPreferences, savePreferences, rulesFor, victoryBackground, type BackgroundChoice, type Preferences } from '../app/settings';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { GameController, type Settings } from '../app/controller';
import { freshSeed, Menu } from './Menu';
import { Table } from './Table';
import { playSfx } from './audio/bus';
import { sampleRefreshRate } from './fx/clock';
import { createScore } from './fx/score';
import { player } from './audio/player';
import { useMotionPreference } from './fx/Motion';
import { AudioHistory, FpsMeter } from './fx/Diagnostics';

declare global {
  interface Window {
    gameResourceCounts?: typeof GameController.resourceCounts;
    readTableForTest?: () => (Pick<TableState, 'view' | 'request' | 'log'> & {
      events: ReturnType<GameController['exportLog']>['events'];

      logLines: string[];
      responseText: Record<string, {label: string; preview?: string}>;
    }) | null;
  }
}

const introExitMs = 440;

function imageUrl(background: BackgroundChoice) {
  const path = backgroundUrl(background);
  return path ? new URL(import.meta.env.BASE_URL + path, document.baseURI).href : null;
}

export default function App() {
  return <I18nProvider><GameApp/></I18nProvider>;
}

function GameApp() {
  const [intro, setIntro] = useState<'loading' | 'leaving' | 'done'>('loading');
  const [game, setGame] = useState<GameController | null>(null);
  const [settings, setSettings] = useState<Settings>();
  const [prefs, setPrefs] = useState(() => {
    const saved = readPreferences();
    const speed = new URLSearchParams(location.search).get('speed');
    if (isSpeed(speed)) saved.speed = speed;
    return saved;
  });
  const pageRoot = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!game || !pageRoot.current) return;
    const release = bindTableInput(pageRoot.current);
    const hand = game.store.getSnapshot().view?.hand ?? [];
    const stopDecode = warmCardFaces(['back',...hand.map(cardImageKey)]);
    return () => {release(); stopDecode();};
  }, [game]);
  const keyArt = `key-${prefs.skin}` as const;
  const hasKeyArt = !!backgroundUrl(keyArt);
  const lastMenuBackground = useRef<BackgroundChoice | undefined>(undefined);
  const [background, setBackground] = useState(() => chooseBackground(prefs.menuBackground, 'menu', prefs.skin));
  const victoryImage = imageUrl(victoryBackground(prefs.skin) ?? 'solid');
  const lastStation = useRef({menu:'', table:''});
  const lastMenuTrack = useRef<number | undefined>(undefined);
  const pendingRadio = useRef<(() => void) | undefined>(undefined);
  const resumeMenuPlay = useRef(false);
  useEffect(() => {
    try { lastStation.current.table = sessionStorage.getItem('nomercy.lastGameStation') ?? ''; }
    catch {}
    return () => pendingRadio.current?.();
  }, []);

  function selectRadio(scene: 'menu' | 'table', value: Preferences) {
    pendingRadio.current?.();
    pendingRadio.current = undefined;
    const selection = value.radio[scene];
    const previous = lastStation.current[scene] || player.settings.station;
    function apply() {
      const stations = player.catalog?.stations;
      const ids = stations?.map(station => station.id);
      if (!stations?.length || !ids) return;
      const initialDraw = pendingRadio.current && player.settings.station;
      pendingRadio.current?.();
      pendingRadio.current = undefined;
      let station = selection.station;
      let trackIndex = 0;
      if (scene === 'menu' && selection.mode === 'random') {

        const pick = pickMenuTrack(stations, {
          previousStation: previous,
          previousTrack: lastMenuTrack.current,
          random: () => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32,
        });
        if (pick) {
          station = pick.stationId;
          trackIndex = pick.trackIndex;
        }
      } else if (selection.mode === 'random' || !ids.includes(station)) {

        const candidates = ids.length > 1 ? ids.filter(id => id !== previous) : ids;
        if (initialDraw && candidates.includes(initialDraw)) station = initialDraw;
        else station = candidates[crypto.getRandomValues(new Uint32Array(1))[0] % candidates.length];
      }
      lastStation.current[scene] = station;
      if (scene === 'menu') lastMenuTrack.current = trackIndex;
      if (scene === 'table') {
        try { sessionStorage.setItem('nomercy.lastGameStation', station); } catch {}
      }
      if (scene === 'menu' && selection.mode === 'random') {

        const playing = player.settings.playing || resumeMenuPlay.current;
        resumeMenuPlay.current = false;
        player.update({station, playing:false});
        if (trackIndex > 0) player.radio?.step(trackIndex);
        player.update({playing});
      } else if (station !== player.settings.station) player.update({station});
    }
    if (player.catalog) apply();
    else {

      if (scene === 'menu' && selection.mode === 'random' && player.settings.playing) {
        resumeMenuPlay.current = true;
        player.update({playing:false});
      }
      player.update({station: selection.mode === 'fixed' ? selection.station : ''});
      pendingRadio.current = player.subscribe(apply);
    }
  }

  function enter() {
    selectRadio('menu', prefs);
    player.unlock();
    setIntro(motion.reduced ? 'done' : 'leaving');
  }

  function change(patch: Partial<Preferences>) {
    const next = {...prefs, ...patch};
    const skinChanged = next.skin !== prefs.skin;
    if (skinChanged || patch.menuBackground) {
      next.menuBackground = normalizeBackgroundSetting(next.menuBackground, 'menu', next.skin);
    }
    if (skinChanged || patch.tableBackground) {
      next.tableBackground = normalizeBackgroundSetting(next.tableBackground, 'table', next.skin);
    }
    if (skinChanged) setIntro('done');
    document.documentElement.dataset.skin = next.skin;
    document.documentElement.dataset.aging = String(next.aging);
    if (patch.speed) {
      game?.setSpeed(patch.speed);
      const url = new URL(location.href);
      if (url.searchParams.has('speed')) {
        url.searchParams.set('speed', patch.speed);
        history.replaceState(history.state, '', url);
      }
    }
    const scene = game ? 'table' : 'menu';
    const field = game ? 'tableBackground' : 'menuBackground';
    if (patch[field] || skinChanged) setBackground(previous => chooseBackground(next[field], scene, next.skin, previous));
    if (patch.radio && patch.radio[scene] !== prefs.radio[scene]) selectRadio(scene, next);
    setPrefs(next);
    savePreferences(next);
  }
  const motion = useMotionPreference();
  useEffect(() => {
    if (intro !== 'leaving') return;
    const timer = window.setTimeout(() => setIntro('done'), introExitMs);
    return () => window.clearTimeout(timer);
  }, [intro]);
  const score = useRef<ReturnType<typeof createScore> | null>(null);
  const active = useRef<GameController | null>(null);
  useEffect(sampleRefreshRate, []);
  useEffect(() => {
    if (new URLSearchParams(location.search).get('debug') !== '1') return;
    window.gameResourceCounts = GameController.resourceCounts;
    window.readTableForTest = () => {
      const current = active.current;
      if (!current) return null;

      const {view, request, log} = current.store.getSnapshot();
      const locale = currentLocale();
      const responseText_ = request && view && (request.type === 'respond' || request.type === 'react')
        ? Object.fromEntries(request.options.map(o => [o.key, responseText(locale, request, view, o.key)])) : {};
      return {...structuredClone({view, request, log}), events:current.exportLog().events,
        logLines: view ? logLines(log, view, locale) : [], responseText: responseText_};
    };
    return () => { delete window.gameResourceCounts; delete window.readTableForTest; };
  }, []);
  useEffect(() => () => { active.current?.dispose(); score.current?.cancel(); }, []);

  function start(next: Settings) {
    active.current?.dispose();
    score.current?.cancel();
    score.current = createScore();
    if (!active.current) {
      lastStation.current.menu = player.settings.station;
      lastMenuBackground.current = background;
    }
    selectRadio('table', prefs);
    setIntro('done');
    setBackground(previous => chooseBackground(prefs.tableBackground, 'table', prefs.skin, previous));
    void player.game(true);
    const controller = new GameController({...next,offloadDecisions:prefs.aiLevel === 'expert' || prefs.aiLevel === 'master'},
      score.current.present, score.current.cancel, () => player.promptSave());
    active.current = controller;
    setSettings(next);
    setGame(controller);
    void controller.start();
  }
  function menu() {
    active.current?.dispose();
    score.current?.cancel();
    active.current = null;
    lastStation.current.table = player.settings.station;
    selectRadio('menu', prefs);
    const selected = chooseBackground(prefs.menuBackground, 'menu', prefs.skin, lastMenuBackground.current);
    setBackground(selected);
    setGame(null);
  }
  const panel = (players: number) => <GameSettings players={players} value={prefs} change={change} playing={!!game} motion={motion}/>;
  const params = new URLSearchParams(location.search);
  const image = imageUrl(background);
  const cover = hasKeyArt ? keyArt : background === 'solid' ? defaultBackground(prefs.skin) : background;
  const coverImage = intro !== 'done' ? imageUrl(cover) : null;
  const wallpaperStyle = !game && availableBackgrounds('menu', prefs.skin).find(option => option.id === background)?.style;
  const tableStyle = {'--background-image': image ? `url("${image}")` : 'none',
    '--victory-image': victoryImage ? `url("${victoryImage}")` : 'none',
    '--background-dim':prefs.backgroundDim / 100, '--intro-exit-duration':`${introExitMs}ms`} as CSSProperties;
  const scene = game ? 'table' : 'menu';
  const radioPreference = {value:prefs.radio[scene], change:(next: Preferences['radio']['menu']) =>
    change({radio:{...prefs.radio, [scene]:next}})};
  return <RadioPreferences.Provider value={radioPreference}><div ref={pageRoot} data-color-aid={prefs.colorAid} data-reduced={motion.reduced} data-background={background} style={tableStyle} onPointerDownCapture={e => {
    const target = e.target as Element;

    const other = target.closest<HTMLElement>('summary, input[type="checkbox"], select');
    if (other && !target.closest('button')) {
      if (other.matches('summary')) playUiSound('fold');
      else if (other.matches('select')) playUiSound('select');
      else playUiSound((other as HTMLInputElement).checked ? 'toggleOff' : 'toggleOn');
      return;
    }
    const button = target.closest('button');
    if (!button) return;
    if (!button.disabled) {
      playSfx('ui.click');
      const {kind, step} = uiSoundFor(button);
      playUiSound(kind, step);
      burst({x:e.clientX, y:e.clientY, colors:[DOPAMINE.Y, DOPAMINE.R, '#ffffff'], shape:'spark', count:9, speed:200, size:5, life:360});
    }
    else if (!motion.reduced) button.animate([{transform:'translateX(-3px)'},{transform:'translateX(3px)'},{transform:'none'}],140);
  }} onPointerUpCapture={e => {
    const button = (e.target as Element).closest('button:enabled');
    if (button && !button.matches('.hand-card') && !motion.reduced) button.animate([{transform:'translateY(2px)'},{transform:'translateY(-2px)'},{transform:'none'}],180);
  }} onPointerOverCapture={e => {
    const button = (e.target as Element).closest<HTMLButtonElement>('button:enabled');
    if (!game && button && !(e.relatedTarget instanceof Node && button.contains(e.relatedTarget))) playSfx('ui.hover');
  }} onClickCapture={e => {
    const button = (e.target as Element).closest<HTMLButtonElement>('button:enabled');
    if (button?.dataset.cancel !== undefined) playSfx('ui.cancel');
    else if (button?.matches('.primary,[data-confirm]')) playSfx('ui.confirm');
    else if (button && !e.detail) playSfx('ui.click');
  }}>
    {game ? <Table key={game.settings.seed} game={game} menu={menu} panel={panel(game.settings.players)} showAdvice={prefs.showAdvice}
      replay={() => start(game.replaySettings(freshSeed(game.settings.seed)))} /> :
      <div className="start-scene" data-intro={intro}>
        <Wallpaper style={wallpaperStyle || prefs.skin} reduced={motion.reduced}
          openingImage={coverImage !== image ? coverImage : null} leaving={intro === 'leaving'}/>
        {intro !== 'loading' && <Menu previous={settings} panel={panel} prefs={prefs} change={change}
          start={next => start({...next, rules:rulesFor(prefs)})}/>}
        {intro !== 'done' && <LoadingScreen skin={prefs.skin} reduced={motion.reduced} backgroundUrl={coverImage}
          leaving={intro === 'leaving'} onStart={enter}/>}
      </div>}
    {params.get('debug') === '1' && <AudioHistory game={game}/>}
    {params.get('fps') === '1' && <FpsMeter/>}
  </div></RadioPreferences.Provider>;
}
