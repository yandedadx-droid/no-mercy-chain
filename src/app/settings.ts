import { DEFAULT_RULES } from '../engine';
export { DEFAULT_RULES };
export const delays = { slow: 1300, medium: 900, fast: 450, instant: 0 } as const;
export type Speed = keyof typeof delays;

export function isSpeed(value: unknown): value is Speed {
  return typeof value === 'string' && Object.hasOwn(delays, value);
}

export type BackgroundId =
  | 'comic-cosmos' | 'comic-skyline' | 'comic-aurora' | 'comic-desert'
  | 'vintage-bund-paper' | 'vintage-bund-mist' | 'vintage-neon-night' | 'vintage-rooftop-paper'
  | `${'pixel' | 'handdrawn' | 'oil' | 'key'}-${string}`;
export type BackgroundChoice = BackgroundId | 'solid';
export type Skin = 'comic' | 'vintage';
export type BackgroundStyle = 'comic' | 'vintage' | 'pixel' | 'handdrawn' | 'oil';
export type BackgroundMode = 'random' | 'style-random' | 'fixed' | 'solid';
export type AiLevel = 'beginner' | 'standard' | 'expert' | 'master';
export interface BackgroundOption {
  id: BackgroundId;
  label: string;
  url: string;
  style: BackgroundStyle;
  menuOnly?: boolean;

  keyRole?: 'canonical' | 'start' | 'victory';
}

export const backgroundStyles: readonly BackgroundStyle[] = ['comic', 'vintage', 'pixel', 'handdrawn', 'oil'];

export const backgroundOptions: Record<Skin, readonly BackgroundOption[]> = {
  comic: [
    {id:'comic-cosmos', label:'云海行星', url:'backgrounds/comic/cosmos.webp', style:'comic'},
    {id:'comic-skyline', label:'未来天际', url:'backgrounds/comic/skyline.webp', style:'comic'},
    {id:'comic-aurora', label:'极光轨道', url:'backgrounds/comic/aurora.webp', style:'comic'},
    {id:'comic-desert', label:'沙漠轨迹', url:'backgrounds/comic/desert.webp', style:'comic'},
  ],
  vintage: [
    {id:'vintage-bund-paper', label:'外滩纸面', url:'backgrounds/vintage/bund-paper.webp', style:'vintage'},
    {id:'vintage-bund-mist', label:'江雾旧影', url:'backgrounds/vintage/bund-mist.webp', style:'vintage'},
    {id:'vintage-neon-night', label:'霓虹夜色', url:'backgrounds/vintage/neon-night.webp', style:'vintage'},
    {id:'vintage-rooftop-paper', label:'屋顶纸景', url:'backgrounds/vintage/rooftop-paper.webp', style:'vintage'},
  ],
};

export const backgroundOptionsByStyle: Record<BackgroundStyle, BackgroundOption[]> = {
  comic:[...backgroundOptions.comic], vintage:[...backgroundOptions.vintage], pixel:[], handdrawn:[], oil:[],
};
export type Scene = 'menu' | 'table' | 'victory';
const skinStyles: Record<Skin, readonly BackgroundStyle[]> = {
  comic: ['comic', 'pixel'],
  vintage: ['vintage', 'oil', 'handdrawn'],
};
export function availableBackgrounds(scene: Scene, skin: Skin = 'comic', style?: BackgroundStyle): BackgroundOption[] {
  const allowedStyles = skinStyles[skin];
  if (style && !allowedStyles.includes(style)) return [];
  const pool = style ? backgroundOptionsByStyle[style] : allowedStyles.flatMap(current => backgroundOptionsByStyle[current]);
  return pool.filter(option => {
    if (scene === 'victory') return option.keyRole === 'victory' && option.style === skin;
    if (option.keyRole === 'victory') return false;
    return !option.menuOnly || (scene === 'menu' && option.style === skin);
  });
}
export function registerBackgroundOptions(options: readonly BackgroundOption[]) {
  for (const option of options) {
    const pool = backgroundOptionsByStyle[option.style];
    if (!pool.some(item => item.id === option.id)) pool.push(option);
  }
}
export function isBackground(value: unknown): value is BackgroundChoice {
  return value === 'solid' || Object.values(backgroundOptionsByStyle).flat().some(option => option.id === value);
}

export function defaultBackground(skin: Skin): BackgroundId {
  return backgroundOptions[skin][0].id;
}

export function backgroundForSkin(value: BackgroundChoice, skin: Skin): BackgroundChoice {
  if (value === 'solid') return value;
  const option = findBackgroundOption(value);
  if (!option || !skinStyles[skin].includes(option.style)) {
    return defaultBackground(skin);
  }
  return value;
}

export function backgroundUrl(value: BackgroundChoice): string | null {
  if (value === 'solid') return null;
  return findBackgroundOption(value)?.url ?? null;
}

function findBackgroundOption(value: BackgroundId): BackgroundOption | undefined {
  return Object.values(backgroundOptionsByStyle).flat().find(option => option.id === value);
}

function styleIsValid(value: unknown): value is BackgroundStyle {
  return typeof value === 'string' && (backgroundStyles as readonly string[]).includes(value);
}

function randomSeed() {
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    return crypto.getRandomValues(new Uint32Array(1))[0] >>> 0;
  }
  return 0;
}

function pickBackground(pool: readonly BackgroundOption[], previous: BackgroundChoice | undefined, seed: number, fallback: BackgroundChoice): BackgroundChoice {
  const choices = pool.length > 1 && previous !== undefined ? pool.filter(option => option.id !== previous) : pool;
  return choices[(seed >>> 0) % choices.length]?.id ?? fallback;
}

export function normalizeBackgroundSetting(value: Partial<BackgroundSetting> | null | undefined,
  scene: Scene, skin: Skin = 'comic'): BackgroundSetting {
  const fallback: BackgroundSetting = {mode:'random', style:skin, id:defaultBackground(skin)};
  if (!value || typeof value !== 'object') return fallback;
  if (value.mode === 'solid' || (value.mode === 'fixed' && value.id === 'solid')) return {mode:'solid', style:skin, id:'solid'};
  if (value.mode === 'fixed') {
    const fixed = availableBackgrounds(scene, skin).find(option => option.id === value.id);
    if (fixed) return {mode:'fixed', style:fixed.style, id:fixed.id};
    return fallback;
  }
  if (value.mode === 'style-random' && styleIsValid(value.style)) {
    const style = value.style;
    const options = availableBackgrounds(scene, skin, style);
    if (options.length) {
      const selected = options.find(option => option.id === value.id) ?? options[0];
      return {mode:'style-random', style, id:selected.id};
    }
    return fallback;
  }
  return fallback;
}

export function chooseBackground(setting: BackgroundSetting, scene: Scene, skin: Skin,
  previous?: BackgroundChoice, seed = randomSeed()): BackgroundChoice {
  const normalized = normalizeBackgroundSetting(setting, scene, skin);
  if (normalized.mode === 'solid') return 'solid';
  const pool = scene === 'menu' && normalized.mode === 'random'
    ? availableBackgrounds(scene, skin).filter(option => option.keyRole === 'start')
    : availableBackgrounds(scene, skin, normalized.mode === 'style-random' ? normalized.style : undefined);
  const safePool = pool.length ? pool : availableBackgrounds(scene, skin, normalized.mode === 'style-random' ? normalized.style : undefined);
  if (normalized.mode === 'fixed' && safePool.some(option => option.id === normalized.id)) return normalized.id;
  return pickBackground(safePool, previous, seed, normalized.id);
}

export function victoryBackground(skin: Skin): BackgroundId | null {
  return availableBackgrounds('victory', skin)[0]?.id ?? null;
}

function backgroundSetting(value: unknown, scene: Scene, skin: Skin): BackgroundSetting {
  if (!value || typeof value !== 'object') return normalizeBackgroundSetting(undefined, scene, skin);
  return normalizeBackgroundSetting(value as Partial<BackgroundSetting>, scene, skin);
}

export interface BackgroundSetting {
  mode: BackgroundMode;
  style: BackgroundStyle;
  id: BackgroundChoice;
}

export interface RadioPreference {
  mode: 'random' | 'fixed';
  station: string;
}

export const backgroundDefaults: Record<'menu' | 'table', BackgroundSetting> = {
  menu: {mode:'random', style:'comic', id:'comic-cosmos'},
  table: {mode:'random', style:'comic', id:'comic-cosmos'},
};

export const radioDefaults: Record<'menu' | 'table', RadioPreference> = {
  menu: {mode:'random', station:''},
  table: {mode:'random', station:''},
};

function clampPercent(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.min(100, Math.max(0, value)) : fallback;
}

export type TableMaterial = 'acrylic' | 'wood';
export function isTableMaterial(value: unknown): value is TableMaterial {
  return value === 'acrylic' || value === 'wood';
}

export interface Preferences {
  skin: Skin;
  backgrounds: Record<Skin, BackgroundChoice>;

  menuBackground: BackgroundSetting;

  tableBackground: BackgroundSetting;

  radio: Record<'menu' | 'table', RadioPreference>;
  aiLevel: AiLevel;

  tableMaterial: TableMaterial;
  backgroundDim: number;
  speed: Speed;
  aging: boolean;
  showAdvice: boolean;
  colorAid: boolean;
  firstRoundProtection: boolean;
  betPlus3: boolean;
  capFive: boolean;
}

export const defaults: Preferences = {
  skin:'comic', backgrounds:{comic:'comic-cosmos', vintage:'vintage-bund-paper'}, backgroundDim:34,
  menuBackground: {...backgroundDefaults.menu},
  tableBackground: {...backgroundDefaults.table},
  radio: {menu:{...radioDefaults.menu}, table:{...radioDefaults.table}},
  aiLevel:'standard',
  tableMaterial:'acrylic',
  speed:'medium', aging:true, showAdvice:true, colorAid:false, firstRoundProtection:DEFAULT_RULES.firstRoundProtection,
  betPlus3:DEFAULT_RULES.betPlus3, capFive:false,
};

const key = 'nomercy.preferences';
export function readPreferences(): Preferences {
  try {
    const data: unknown = JSON.parse(localStorage.getItem(key) ?? '{}');
    if (data === null || typeof data !== 'object') return {...defaults};
    const saved = data as Record<string,unknown>;
    const result: Preferences = {
      ...defaults,
      backgrounds:{...defaults.backgrounds},
      menuBackground:{...defaults.menuBackground},
      tableBackground:{...defaults.tableBackground},
      radio:{menu:{...defaults.radio.menu}, table:{...defaults.radio.table}},
    };
    if (saved.skin === 'vintage') result.skin = saved.skin;
    let legacyTableId: BackgroundChoice | undefined;
    const savedBackgrounds = saved.backgrounds;
    if (savedBackgrounds !== null && typeof savedBackgrounds === 'object') {
      const values = savedBackgrounds as Record<string, unknown>;
      for (const skin of ['comic','vintage'] as const) {
        const raw = values[skin];
        if (isBackground(raw)) {
          if (skin === result.skin) legacyTableId = raw;
          result.backgrounds[skin] = backgroundForSkin(raw, skin);
        }
      }
    } else if (isBackground(saved.background)) {

      legacyTableId = saved.background;
      result.backgrounds[result.skin] = backgroundForSkin(saved.background, result.skin);
    }
    result.menuBackground = backgroundSetting(saved.menuBackground, 'menu', result.skin);
    result.tableBackground = backgroundSetting(saved.tableBackground, 'table', result.skin);
    if (!saved.tableBackground && legacyTableId !== undefined) {
      result.tableBackground = normalizeBackgroundSetting({mode:'fixed', style:result.skin, id:legacyTableId}, 'table', result.skin);
    }
    const savedRadio = saved.radio;
    if (savedRadio !== null && typeof savedRadio === 'object') {
      const radio = savedRadio as Record<string, unknown>;

      const readRadio = (value: unknown, fallback: RadioPreference): RadioPreference => {
        if (value === null || typeof value !== 'object') return {...fallback};
        const item = value as Record<string, unknown>;
        return {
          mode: item.mode === 'fixed' ? 'fixed' : 'random',
          station: typeof item.station === 'string' ? item.station : '',
        };
      };
      if ('menu' in radio || 'table' in radio) {
        result.radio = {
          menu: readRadio(radio.menu, defaults.radio.menu),
          table: readRadio(radio.table, defaults.radio.table),
        };
      } else {
        const shared = readRadio(savedRadio, defaults.radio.menu);
        result.radio = {menu:{...shared}, table:{...shared}};
      }
    }
    result.backgroundDim = clampPercent(saved.backgroundDim, defaults.backgroundDim);
    if (saved.aiLevel === 'beginner' || saved.aiLevel === 'standard' || saved.aiLevel === 'expert' || saved.aiLevel === 'master') result.aiLevel = saved.aiLevel;
    if (isTableMaterial(saved.tableMaterial)) result.tableMaterial = saved.tableMaterial;
    if (isSpeed(saved.speed)) result.speed = saved.speed;
    for (const name of ['aging','showAdvice','colorAid','firstRoundProtection','betPlus3','capFive'] as const) {
      if (typeof saved[name] === 'boolean') result[name] = saved[name];
    }
    return result;
  } catch { return {...defaults}; }
}

export function savePreferences(value: Preferences) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch {}
}

let materialCache: {raw:string | null; value:TableMaterial} | undefined;
export function savedTableMaterial(): TableMaterial {
  let raw: string | null;
  try { raw = localStorage.getItem(key); }
  catch { return defaults.tableMaterial; }
  if (materialCache?.raw === raw) return materialCache.value;
  let value = defaults.tableMaterial;
  try {
    const data: unknown = raw ? JSON.parse(raw) : null;
    if (data !== null && typeof data === 'object' && isTableMaterial((data as Record<string, unknown>).tableMaterial)) {
      value = (data as {tableMaterial:TableMaterial}).tableMaterial;
    }
  } catch { value = defaults.tableMaterial; }
  materialCache = {raw, value};
  return value;
}

export function rulesFor(value: Preferences) {
  return {
    firstRoundProtection:value.firstRoundProtection, betPlus3:value.betPlus3,
    lastStandCap:value.capFive ? 5 : DEFAULT_RULES.lastStandCap,
  };
}
