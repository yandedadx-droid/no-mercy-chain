import { useContext, useSyncExternalStore } from 'react';
import { useI18n } from '../../i18n';
import { player } from '../audio/player';
import { RadioPreferences } from './RadioPreferences';

export function RadioStatus() {
  const {t} = useI18n();
  const preference = useContext(RadioPreferences);
  useSyncExternalStore(player.subscribe, player.snapshot, player.snapshot);
  const station = player.station;
  const track = station?.tracks[player.radio?.index ?? 0];
  const mode = preference?.value.mode ?? 'random';
  const sfxEnabled = player.settings.sfxEnabled;
  return <div className="start-status" data-testid="radio-status">
    <span className="start-status__mode" data-testid="radio-mode">
      {mode === 'fixed' ? t('menu.radioModeFixed') : t('menu.radioModeRandom')}
    </span>
    <span className="start-status__station" data-testid="radio-station" title={track?.title ?? ''}>
      {station?.name ?? t('menu.radioTuning')}
    </span>
    <button type="button" className="start-status__sfx" data-testid="sfx-switch" aria-pressed={sfxEnabled}
      onClick={() => player.update({sfxEnabled: !player.settings.sfxEnabled})}>
      {sfxEnabled ? t('menu.sfxOn') : t('menu.sfxOff')}
    </button>
  </div>;
}
