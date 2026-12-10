import { useEffect, useState } from 'react';

export function useMotionPreference() {
  const media = () => window.matchMedia('(prefers-reduced-motion: reduce)');
  const [override, setOverride] = useState<boolean | null>(() => {
    try {
      const saved = localStorage.getItem('nomercy.reduce-motion');
      return saved === null ? null : saved === 'true';
    } catch { return null; }
  });
  const [system, setSystem] = useState(() => media().matches);
  useEffect(() => {
    const query = media(), change = () => setSystem(query.matches);
    query.addEventListener('change',change);
    return () => query.removeEventListener('change',change);
  }, []);
  return {reduced:override ?? system, toggle:(on: boolean) => {
    setOverride(on);
    try { localStorage.setItem('nomercy.reduce-motion',String(on)); } catch {}
  }};
}

export function Digits({value}: {value: number}) {
  const [roll, setRoll] = useState({from:value,to:value});
  if (value !== roll.to) setRoll({from:roll.to,to:value});
  const old = String(roll.from).padStart(String(value).length,'0');
  return <span className="meter-digits">{String(value).split('').map((digit,i,digits) => {
    const before = old[old.length-digits.length+i];
    return <span className="digit-window" key={digits.length-i}>
      <span key={digit} className="digit-strip" data-before={before !== digit ? before : undefined}>{digit}</span>
    </span>;
  })}</span>;
}

export function Lights({mode, color}: {mode: string; color?: string}) {
  return <div className="rim" data-light={mode} data-color={color} aria-hidden="true">
    {['top','right','bottom','left'].map(side => <div className={'rim-side '+side} key={side}/>)}
  </div>;
}
