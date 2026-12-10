import { matchEn, matchZh } from './match';
import { eventsEn, eventsZh } from './events';
import { tutorialEn, tutorialZh } from './tutorial';
import { effectsEn, effectsZh } from './effects';
import { tableEn, tableZh } from './tableText';
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { loadingEn, loadingZh } from './loading';
import { menuEn, menuZh } from './menu';
import { rulesEn, rulesZh } from './rules';
import { settingsEn, settingsZh } from './settings';

import { gameShellZh, gameShellEn } from './gameShell';

export const dictionaries = {
  zh: {...loadingZh, ...menuZh, ...settingsZh, ...gameShellZh, ...tableZh, ...effectsZh, ...tutorialZh, ...eventsZh, ...matchZh, ...rulesZh},
  en: {...loadingEn, ...menuEn, ...settingsEn, ...gameShellEn, ...tableEn, ...effectsEn, ...tutorialEn, ...eventsEn, ...matchEn, ...rulesEn},
} as const;
export type Locale = keyof typeof dictionaries;
export type MessageKey = keyof typeof dictionaries.zh;
type Slots<S extends string> = S extends `${string}{${infer Field}}${infer Tail}` ? Field | Slots<Tail> : never;
type Values<Key extends MessageKey> = Record<Slots<(typeof dictionaries.zh)[Key]>, number | string>;
type Arguments<Key extends MessageKey> = [Slots<(typeof dictionaries.zh)[Key]>] extends [never] ? [] : [values: Values<Key>];
export function translate<Key extends MessageKey>(locale: Locale, key: Key, ...args: Arguments<Key>): string {
  const values: Record<string, number | string> = args[0] ?? {};
  return dictionaries[locale][key].replace(/\{(\w+)\}/g, (placeholder, field: string) =>
    Object.hasOwn(values, field) ? String(values[field]) : placeholder);
}

export type Translate = <Key extends MessageKey>(key: Key, ...args: Arguments<Key>) => string;
type Language = {locale: Locale; setLocale: (locale: Locale) => void; t: Translate};
const context = createContext<Language>({locale:'zh', setLocale:() => {}, t:(key, ...args) => translate('zh', key, ...args)});
const storageKey = 'nomercy.locale';
export function detectLocale(saved: string | null, browser: string): Locale {
  return saved === 'zh' || saved === 'en' ? saved : /^zh/i.test(browser) ? 'zh' : 'en';
}
function initialLocale(): Locale {
  const browser = typeof navigator === 'undefined' ? 'zh' : navigator.language;
  try { return detectLocale(localStorage.getItem(storageKey), browser); }
  catch { return detectLocale(null, browser); }
}

let chosenLocale: Locale | undefined;
export function currentLocale(): Locale {
  if (typeof window === 'undefined') return 'zh';
  return chosenLocale ??= initialLocale();
}

export function I18nProvider({children}: {children: ReactNode}) {
  const [locale, update] = useState(currentLocale);
  const value = useMemo<Language>(() => ({locale,
    setLocale(next) {
      chosenLocale = next;
      update(next);
      try { localStorage.setItem(storageKey, next); } catch {}
    },
    t: (key, ...args) => translate(locale, key, ...args),
  }), [locale]);
  useEffect(() => {
    document.documentElement.lang = locale === 'zh' ? 'zh-CN' : 'en';
    document.title = translate(locale, 'shell.gameName');
  }, [locale]);
  return <context.Provider value={value}>{children}</context.Provider>;
}
export function useI18n() { return useContext(context); }
