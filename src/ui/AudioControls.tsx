import { Icon } from './icons/Icon';
import { useContext, useEffect, useId, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import type { AudioSettings } from '../app/audioSettings';
import { AudioCalibration } from './audio/Calibration';
import { player } from './audio/player';
import './audio/controls.css';
import { RadioPreferences } from './start/RadioPreferences';
import './start/drawer.css';
import { useI18n } from '../i18n';

const levels = {master:'settings.masterVolume', music:'settings.musicVolume', sfx:'settings.sfxVolume', voice:'settings.voiceVolume'} as const;
export function AudioControls({table = false, menu = false, duck = false, children}: {
  table?: boolean; menu?: boolean; duck?: boolean; children?: ReactNode;
}) {
  const preference = useContext(RadioPreferences);
  useSyncExternalStore(player.subscribe, player.snapshot, player.snapshot);
  const {locale, t} = useI18n();
  const [section, setSection] = useState<'settings' | 'audio' | null>(null);
  const open = section !== null;
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  function toggle(next: 'settings' | 'audio', button: HTMLButtonElement) {
    trigger.current = button;
    setSection(section === next ? null : next);
  }
  const {settings, station, radio} = player;
  useEffect(() => {
    if (menu) player.game(false);
    for (const name of ['click','pointerdown','keydown']) window.addEventListener(name, player.unlock, true);
    return () => {
      for (const name of ['click','pointerdown','keydown']) window.removeEventListener(name, player.unlock, true);
    };
  }, [menu]);
  useEffect(() => { if (duck) player.duck(true); return () => { if (duck) player.duck(false); }; }, [duck]);
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setSection(null);
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { setSection(null); trigger.current?.focus(); }
    };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);

  return <div className="audio-controls" ref={root}>
    {menu && <button type="button" aria-label={t('settings.title')} aria-expanded={section === 'settings'} aria-controls={id}
      onClick={e => toggle('settings', e.currentTarget)}><Icon name="settings"/>{t('settings.title')}</button>}
    <button type="button" aria-label={table ? t('settings.title') : t('settings.audio')} aria-expanded={section === (table ? 'settings' : 'audio')} aria-controls={id}
      onClick={e => toggle(table ? 'settings' : 'audio', e.currentTarget)}>{table ? <Icon name="settings"/> : t('settings.audio')}</button>
    {open && <section className="audio-panel" id={id} aria-label={section === 'settings' ? t('settings.title') : t('settings.audio')}>
      <div className="audio-title"><small><Icon name={settings.muted ? 'mute' : 'audio'}/>{settings.playing ? t('settings.playing') : t('settings.paused')}</small>
        <b data-testid="radio-track">{station?.tracks[radio?.index ?? 0].title}</b></div>
      {player.error && <p role="status">{player.error === '音乐播放失败，可再次播放。' ? t('settings.errorMusic') : player.error === '音频清单加载失败，点击重试。' ? t('settings.errorManifest') : player.error}</p>}
      <div className="audio-transport">
        <button type="button" disabled={!station} onClick={() => radio?.step(-1)}>{t('settings.previousTrack')}</button>
        <button type="button" disabled={!station} onClick={() => player.update({playing:!settings.playing})}>{settings.playing ? t('settings.pauseMusic') : t('settings.playMusic')}</button>
        <button type="button" disabled={!station} onClick={() => radio?.step(1)}>{t('settings.nextTrack')}</button>
      </div>
      <label><span><Icon name="audio"/>{t(levels.master)}</span><input type="range" min="0" max="100" value={Math.round(settings.master*100)}
        onChange={e => player.update({master:Number(e.target.value)/100})}/></label>
      <label className="audio-mute"><input type="checkbox" checked={settings.muted} onChange={e => player.update({muted:e.target.checked})}/>{t('settings.muted')}</label>
      {section === 'settings' && children}
      <details className="settings-group" open={section === 'audio' || undefined}><summary><Icon name="music"/>{t('settings.groupSound')}</summary>
        {preference && <label>{t('settings.radioMode')}<select value={preference.value.mode} onChange={e =>
          preference.change({mode:e.target.value as 'random' | 'fixed', station:settings.station})}>
          <option value="random">{t('settings.radioRandom')}</option><option value="fixed">{t('settings.radioFixed')}</option>
        </select></label>}
        <label>{t('settings.radioStation')}<select aria-label={t('settings.radioStation')} value={settings.station} onChange={e => {
          if (preference) preference.change({mode:'fixed', station:e.target.value});
          else player.update({station:e.target.value});
        }}>
          {player.catalog?.stations.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select></label>
        <p>{locale === 'en' ? (station as (typeof station & {descriptionEn?: string}) | undefined)?.descriptionEn ?? station?.description : station?.description}</p>
        {(['music','sfx','voice'] as const).map(key => <label key={key}>{t(levels[key])}
          <input type="range" min="0" max="100" value={Math.round(settings[key]*100)}
            onChange={e => player.update({[key]:Number(e.target.value)/100})}/></label>)}
        <label>{t('settings.pack')}<select value={settings.pack} onChange={e => player.update({pack:e.target.value as AudioSettings['pack']})}>
          <option value="auto">{t('settings.packAuto')}</option><option value="alloy">{t('settings.packAlloy')}</option><option value="glass">{t('settings.packGlass')}</option>
        </select></label>
        <label><input type="checkbox" checked={settings.voiceEnabled} onChange={e => player.update({voiceEnabled:e.target.checked})}/>{t('settings.voiceEnabled')}</label>
        <label><input type="checkbox" checked={settings.sfxEnabled} onChange={e => player.update({sfxEnabled:e.target.checked})}/>{t('settings.sfxEnabled')}</label>
        <label>{t('settings.musicAdaptive')}<select value={settings.musicAdaptive} onChange={e => player.update({musicAdaptive:e.target.value as AudioSettings['musicAdaptive']})}>
          <option value="full">{t('settings.musicAdaptiveFull')}</option><option value="subtle">{t('settings.musicAdaptiveSubtle')}</option><option value="off">{t('settings.musicAdaptiveOff')}</option>
        </select></label>
      </details>
      {table && section === 'settings' && <details className="settings-group"><summary><Icon name="timer"/>{t('settings.groupTiming')}</summary><AudioCalibration/></details>}
    </section>}
  </div>;
}
