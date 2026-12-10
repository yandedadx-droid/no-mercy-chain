import { useEffect, useRef, type CSSProperties } from 'react';
import type { BackgroundStyle } from '../../app/settings';

const particles = Array.from({length:18}, (_, i) => ({
  '--particle-x':`${(i * 47 + 9) % 100}%`, '--particle-y':`${(i * 31 + 13) % 100}%`,
  '--particle-delay':`${(i % 7) * -.65}s`, '--particle-size':`${1 + i % 3}px`,
} as CSSProperties));

export function Wallpaper({style, reduced, openingImage = null, leaving = false}: {
  style: BackgroundStyle;
  reduced: boolean;
  openingImage?: string | null;
  leaving?: boolean;
}) {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = root.current;
    if (reduced || !element) return;
    const move = (event: PointerEvent) => {
      element.style.setProperty('--wallpaper-x', `${12 * (.5 - event.clientX / innerWidth)}px`);
      element.style.setProperty('--wallpaper-y', `${8 * (.5 - event.clientY / innerHeight)}px`);
    };
    window.addEventListener('pointermove', move, {passive:true});
    return () => {
      window.removeEventListener('pointermove', move);
      element.style.removeProperty('--wallpaper-x');
      element.style.removeProperty('--wallpaper-y');
    };
  }, [reduced]);
  const wallpaperStyle = {'--opening-image': openingImage ? `url("${openingImage}")` : 'none'} as CSSProperties;
  return <div ref={root} className="start-wallpaper" data-wallpaper-style={style} data-reduced={reduced} aria-hidden="true" style={wallpaperStyle}>
    <div className="start-wallpaper__image"><div className="start-wallpaper__opening" data-leaving={leaving}/></div><div className="start-wallpaper__wash"/>
    <div className="start-wallpaper__particles">{particles.map((particle,i) => <i key={i} style={particle}/>)}</div>
  </div>;
}
