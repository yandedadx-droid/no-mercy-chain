import { useI18n } from '../../i18n';
import type { CSSProperties } from 'react';
import type { Atmosphere } from '../../app/atmosphere';

export function EggBanner({atmosphere}:{atmosphere:Atmosphere}) {
  const {t} = useI18n();
  if (atmosphere.comboDigit === null || !atmosphere.eggs.includes('combo')) return null;
  const digit = atmosphere.comboDigit;
  return <div className="egg-banner" data-egg="combo" aria-live="polite">
    <span data-egg-kind="combo">{t('fx.combo')} · <b>{digit}</b></span>
    <i aria-hidden="true">{digit}</i><i aria-hidden="true">{digit}</i>
  </div>;
}

export function atmosphereStyle(atmosphere:Atmosphere): CSSProperties {
  return {'--intensity':atmosphere.intensity} as CSSProperties;
}
