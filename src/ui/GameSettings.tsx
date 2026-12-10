import { Icon } from './icons/Icon';
import { availableBackgrounds, backgroundStyles, type BackgroundMode, type BackgroundSetting, type BackgroundStyle, type Preferences, type Scene, type Speed } from '../app/settings';
import { dictionaries, useI18n, type MessageKey } from '../i18n';
import { decisionCopy } from './tableCopy';
import { paceNameKey } from './start/pace';

const styleKeys = {comic:'settings.backgroundComic', vintage:'settings.backgroundVintage', pixel:'settings.backgroundPixel',
  handdrawn:'settings.backgroundHanddrawn', oil:'settings.backgroundOil'} as const;
const modeKeys = {random:'settings.backgroundRandom', 'style-random':'settings.backgroundStyleRandom',
  fixed:'settings.backgroundFixed', solid:'settings.backgroundSolid'} as const;

function BackgroundSettings({scene, skin, setting, update}: {scene:Scene; skin:Preferences['skin']; setting:BackgroundSetting; update:(next:BackgroundSetting)=>void}) {
  const {t} = useI18n();
  const menu = scene === 'menu';
  const options = availableBackgrounds(scene, skin);
  const selected = options.find(item => item.id === setting.id);
  function setMode(mode: BackgroundMode) {
    const option = selected ?? options[0];
    update({...setting, mode, ...(mode === 'fixed' && {id:option.id, style:option.style})});
  }
  return <div className="drawer-row">
    <label>{t(menu ? 'settings.menuField' : 'settings.tableField')}<select value={setting.mode} onChange={e => setMode(e.target.value as BackgroundMode)}>
      {(Object.keys(modeKeys) as BackgroundMode[]).map(mode => <option key={mode} value={mode}>{t(modeKeys[mode])}</option>)}
    </select></label>
    {setting.mode === 'style-random' && <label>{t(menu ? 'settings.menuStyle' : 'settings.tableStyle')}<select value={setting.style}
      onChange={e => update({...setting,style:e.target.value as BackgroundStyle})}>
      {backgroundStyles.filter(style => availableBackgrounds(scene, skin, style).length).map(style => <option key={style} value={style}>{t(styleKeys[style])}</option>)}
    </select></label>}
    {setting.mode === 'fixed' && <label><span className="drawer-image-label">
      {selected && <img alt="" width="48" height="27" src={import.meta.env.BASE_URL + selected.url}/>}
      {t(menu ? 'settings.menuImage' : 'settings.tableImage')}</span><select value={setting.id} onChange={e => {
      const option = options.find(item => item.id === e.target.value);
      if (option) update({...setting, id:option.id, style:option.style});
    }}>
      {options.map((option, index) => {
        const key = `settings.art.${option.id}`;
        const label = option.keyRole === 'start'
          ? `${t(`settings.art.key-${skin}`)} ${option.id.split('-').at(-1)}`
          : Object.hasOwn(dictionaries.zh, key) ? t(key as Extract<MessageKey, `settings.art.${string}`>) : t('settings.otherImage', {number:index+1});
        return <option key={option.id} value={option.id}>{t(styleKeys[option.style])} · {label}</option>;
      })}
    </select></label>}
  </div>;
}

export function GameSettings({value, change, playing, motion, players}: {
  value:Preferences; change:(patch:Partial<Preferences>)=>void; playing:boolean; players:number; motion:{reduced:boolean; toggle:(on:boolean)=>void};
}) {
  const {locale, setLocale, t} = useI18n();

  return <div className="game-settings">
    <label><span><Icon name="speed"/>{t('settings.pace')}</span><select value={value.speed} onChange={e => change({speed:e.target.value as Speed})}>
      {(['slow','medium','fast','instant'] as const).map(speed => <option key={speed} value={speed}>{t(paceNameKey(speed))}</option>)}
    </select></label>
    <label><input type="checkbox" checked={value.showAdvice} onChange={e => change({showAdvice:e.target.checked})}/><Icon name="sparkle"/>{t('settings.showAdvice')}</label>
    <details className="settings-group"><summary><Icon name="eye"/>{t('settings.groupDisplay')}</summary>
      <label>{t('settings.language')}<select value={locale} onChange={e => setLocale(e.target.value as 'zh' | 'en')}>
        <option value="zh" lang={locale}>{t('settings.chineseName')}</option><option value="en" lang="en">{t('settings.english')}</option>
      </select></label>
      <fieldset><legend>{t('settings.skin')}</legend><div className="segments">
        {(['comic','vintage'] as const).map(skin => <button type="button" key={skin} aria-pressed={value.skin === skin} onClick={() => change({skin})}>
          {t(skin === 'comic' ? 'settings.skinComic' : 'settings.skinVintage')}</button>)}
      </div></fieldset>
      <fieldset><legend>{t('settings.tableMaterial')}</legend><div className="segments">
        {(['acrylic','wood'] as const).map(material => <button type="button" key={material} aria-pressed={value.tableMaterial === material}
          onClick={() => change({tableMaterial:material})}>
          {t(material === 'acrylic' ? 'settings.tableAcrylic' : 'settings.tableWood')}</button>)}
      </div></fieldset>
      <BackgroundSettings scene="menu" skin={value.skin} setting={value.menuBackground} update={menuBackground => change({menuBackground})}/>
      <BackgroundSettings scene="table" skin={value.skin} setting={value.tableBackground} update={tableBackground => change({tableBackground})}/>
      <label>{t('settings.backgroundDim')} <input type="range" min="0" max="100" value={value.backgroundDim}
        onChange={e => change({backgroundDim:Number(e.target.value)})}/><output>{value.backgroundDim}%</output></label>
      <label><input type="checkbox" checked={motion.reduced} onChange={e => motion.toggle(e.target.checked)}/>{t('settings.reducedMotion')}</label>
      {playing && <label><input type="checkbox" checked={value.colorAid} onChange={e => change({colorAid:e.target.checked})}/>{decisionCopy.colorAid}</label>}
      <label><input type="checkbox" checked={value.aging} onChange={e => change({aging:e.target.checked})}/>{t('settings.aging')}</label>
    </details>
    <details className="settings-group"><summary><Icon name="rules"/>{t(playing ? 'rules.current' : 'settings.optionalRules')}</summary>
      <fieldset disabled={playing}>
        {([['firstRoundProtection','settings.firstRoundProtection'],['betPlus3','settings.betPlus3'],['capFive','settings.capFive']] as const).map(([key,label]) =>
          <label key={key}><input type="checkbox" checked={value[key]} onChange={e => change({[key]:e.target.checked})}/>{t(label)}</label>)}
        <small>{value.firstRoundProtection ? t('rules.protectionHint', {count:players}) : t('rules.protectionOff')}</small>
      </fieldset>
    </details>
  </div>;
}
