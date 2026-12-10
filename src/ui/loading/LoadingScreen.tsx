import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useI18n } from '../../i18n';
import { loadSettings } from '../../app/audioSettings';
import { preloadLoadingAssets, type LoadingPreloadProgress } from './preload';
import type { Skin } from '../../app/settings';
import './loading.css';

export interface LoadingScreenProps {
  skin: Skin;
  reduced: boolean;
  backgroundUrl: string | null;
  onStart: () => void;
  leaving?: boolean;
}

const minDurationMs = 2700;
const maxWaitMs = 8000;
const progressDwellMs = 180;
const introFullMs = 1450;
const introReducedMs = 420;
const jingleFadeAfterMs = 2400;
const jingleFadeMs = 600;

const fanCardFiles = [
  'cards/back.jpg',
  'cards/r7.jpg',
  'cards/w-d10.jpg',
  'cards/w-parry8.jpg',
  'cards/w-laststand.jpg',
  'cards/w-deatheye.jpg',
] as const;

const firstTableCardFiles = [
  ...fanCardFiles,
  'cards/y7.jpg',
  'cards/g7.jpg',
  'cards/b7.jpg',
  'cards/r0.jpg',
  'cards/y0.jpg',
  'cards/g0.jpg',
  'cards/b0.jpg',
  'cards/r-ban.jpg',
  'cards/y-d2.jpg',
  'cards/g-d4.jpg',
  'cards/b-discard.jpg',
  'cards/w-discard.jpg',
  'cards/w-d6.jpg',
  'cards/w-verdict.jpg',
] as const;

type LoadingPhase = 'loading' | 'intro' | 'ready';

function baseUrl() {
  return import.meta.env.BASE_URL;
}

const easeOutCubic = (value: number) => 1 - (1 - value) ** 3;

export function LoadingScreen({skin, reduced, backgroundUrl, onStart, leaving = false}: LoadingScreenProps) {
  const {t} = useI18n();
  const root = useRef<HTMLDivElement>(null);
  const [phase, setPhase] = useState<LoadingPhase>('loading');
  const [displayPercent, setDisplayPercent] = useState(0);
  const [failed, setFailed] = useState(false);
  const completed = useRef(false);
  const cueUrl = useRef('');
  const settingsRef = useRef(loadSettings());
  const realProgress = useRef({percent:0, ready:false});

  useLayoutEffect(() => {
    if (root.current) root.current.inert = leaving;
  }, [leaving]);

  useEffect(() => {
    const started = performance.now();
    let live = true;
    let raf = 0;
    const controller = new AbortController();
    const settings = settingsRef.current;
    void preloadLoadingAssets({
      skin, baseUrl:baseUrl(), signal:controller.signal,
      backgroundUrls:backgroundUrl ? [backgroundUrl] : [], cardUrls:firstTableCardFiles,
      audioPack:settings.pack === 'auto' ? (skin === 'vintage' ? 'glass' : 'alloy') : settings.pack,
      onCue(_cue, url) {
        cueUrl.current = url;
      },
      onProgress(next: LoadingPreloadProgress) {
        realProgress.current.percent = next.percent;
      },
    }).then(result => {
      if (!live) return;
      realProgress.current.ready = true;
      setFailed(result.failures > 0);
    }).catch(() => {
      if (!live) return;
      realProgress.current.ready = true;
      setFailed(true);
    });

    const tick = () => {
      if (!live) return;
      const elapsed = performance.now() - started;
      const timeCap = 100 * easeOutCubic(Math.min(1, elapsed / minDurationMs));
      const target = Math.min(realProgress.current.percent, timeCap);
      setDisplayPercent(previous => Math.max(previous, Math.min(100, Math.round(target))));
      const finished = elapsed >= minDurationMs && (realProgress.current.ready || elapsed >= maxWaitMs);
      if (finished) {
        setDisplayPercent(100);
        window.setTimeout(() => { if (live) setPhase('intro'); }, progressDwellMs);
        return;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      live = false;
      cancelAnimationFrame(raf);
      controller.abort();
    };
  }, [backgroundUrl, skin]);

  useEffect(() => {
    if (phase !== 'intro') return;
    const timer = window.setTimeout(() => setPhase('ready'), reduced ? introReducedMs : introFullMs);
    return () => window.clearTimeout(timer);
  }, [phase, reduced]);

  const finish = useCallback(() => {
    if (completed.current) return;
    completed.current = true;
    const settings = settingsRef.current;
    if (!settings.muted && settings.playing && cueUrl.current) {
      const media = new Audio(cueUrl.current);
      media.volume = Math.max(0, Math.min(1, settings.master * settings.music));
      void media.play().then(() => {

        window.setTimeout(() => {
          const base = media.volume;
          const fadingFrom = performance.now();
          const fade = () => {
            const ratio = Math.min(1, (performance.now() - fadingFrom) / jingleFadeMs);
            media.volume = Math.max(0, Math.min(1, base * (1 - ratio)));
            if (ratio < 1) requestAnimationFrame(fade);
            else {
              media.pause();
              media.removeAttribute('src');
              media.load();
            }
          };
          requestAnimationFrame(fade);
        }, jingleFadeAfterMs);
      }).catch(() => {  });
    }
    onStart();
  }, [onStart]);

  useEffect(() => {
    if (phase !== 'ready' || leaving) return;
    root.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.repeat) return;
      event.preventDefault();
      finish();
    };
    const onPointerDown = (event: PointerEvent) => {
      event.preventDefault();
      finish();
    };
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('pointerdown', onPointerDown, true);
    let raf = 0;
    const pollGamepads = () => {
      const pads = navigator.getGamepads?.() ?? [];
      if ([...pads].some(pad => pad?.buttons.some(button => button.pressed))) {
        finish();
        return;
      }
      raf = requestAnimationFrame(pollGamepads);
    };
    raf = requestAnimationFrame(pollGamepads);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('pointerdown', onPointerDown, true);
      cancelAnimationFrame(raf);
    };
  }, [finish, leaving, phase]);

  return <div ref={root} className="loading-screen" data-skin={skin} data-reduced={reduced}
    data-phase={phase} data-leaving={leaving} data-failed={failed} tabIndex={-1}
    role="dialog" aria-label={t('loading.title')} aria-modal={!leaving} aria-busy={phase === 'loading'}>
    <div className="loading-backdrop" aria-hidden="true" />
    <div className="loading-grain" aria-hidden="true" />
    {phase === 'loading'
      ? <section className="loading-progress-stage" data-testid="loading-progress-stage" aria-label={t('loading.title')}>
        <p className="loading-eyebrow">{t('loading.eyebrow')}</p>
        <p className="loading-stage-title">{t('loading.status.preparing')}</p>
        <div className="loading-bar" role="progressbar" aria-label={t('loading.progressLabel')}
          aria-valuemin={0} aria-valuemax={100} aria-valuenow={displayPercent} data-testid="loading-progress">
          <i style={{width:`${displayPercent}%`}} />
        </div>
        <p className="loading-status" role="status" data-testid="loading-status">
          {failed ? t('loading.status.failed') : t('loading.progress', {percent:displayPercent})}
        </p>
      </section>
      : <section className="loading-hero" data-testid="loading-hero" aria-label={t('loading.title')}>
        <div className="loading-mark" data-testid="loading-logo">
          <span>{t('loading.title')}</span>
          <strong>{t('loading.edition')}</strong>
          <i className="loading-ring" />
          <i className="loading-flash" aria-hidden="true" />
        </div>
        <div className="loading-fan" data-testid="loading-fan" aria-hidden="true">
          {fanCardFiles.map((file, index) =>
            <img key={file} className={`loading-card loading-card-${index}`} src={baseUrl() + file} alt="" />)}
        </div>
      </section>}
    {phase === 'ready' && <button className="loading-continue" type="button" data-testid="loading-continue" onClick={finish}>
      {t('loading.pressAnyKey')}
    </button>}
  </div>;
}
