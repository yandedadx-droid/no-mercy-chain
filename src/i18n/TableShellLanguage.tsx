import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { gameShellZh } from './gameShell';
import { translate, useI18n } from './index';

const shell = '.pause-menu:not(.quick-ref), .end-sheet';
const pauseButton = '.table-tools > button[aria-label]';
const labels = new Map(Object.entries(gameShellZh).map(([key, zh]) => [zh as string, key as keyof typeof gameShellZh]));

function translateNames(value: string): string {
  return value.split('、').map(name => {
    if (name === gameShellZh['shell.you']) return translate('en', 'shell.you');
    const cpu = /^电脑\s*(\d+)$/.exec(name);
    return cpu ? translate('en', 'shell.cpu', {number: cpu[1]}) : name;
  }).join(', ');
}

export function translateTableShellText(text: string): string {
  const key = labels.get(text);
  if (key && key !== 'shell.cpu' && key !== 'shell.place') return translate('en', key);
  const place = /^第 (\d+) 位出局$/.exec(text);
  if (place) return translate('en', 'shell.place', {place:place[1]});
  const winner = /^胜者 · (.+)$/.exec(text);
  if (winner) return translate('en', 'shell.winner') + translateNames(winner[1]);
  if (text === gameShellZh['shell.you'] || /^电脑\s*\d+$/.test(text)) return translateNames(text);
  const names = text.split('、');
  if (names.length > 1 && names.every(name => name === gameShellZh['shell.you'] || /^电脑\s*\d+$/.test(name))) {
    return translateNames(text);
  }
  return text;
}

export function TableShellLanguage({children}: {children: ReactNode}) {
  const root = useRef<HTMLDivElement>(null);
  const {locale} = useI18n();
  useLayoutEffect(() => {
    const host = root.current;
    if (!host || locale !== 'en') return;
    const originals = new Map<Text | Element, readonly [string, string]>();
    function replace(node: Text | Element) {
      const source = node instanceof Text ? node.data : node.getAttribute('aria-label');
      if (!source) return;
      const value = translateTableShellText(source);
      if (source === value) return;
      originals.set(node, [source, value]);
      if (node instanceof Text) node.data = value;
      else node.setAttribute('aria-label', value);
    }
    function update() {
      for (const node of originals.keys()) if (!host?.contains(node)) originals.delete(node);
      host?.querySelectorAll(pauseButton).forEach(replace);
      host?.querySelectorAll(shell).forEach(screen => {
        replace(screen);
        const walker = document.createTreeWalker(screen, NodeFilter.SHOW_TEXT);
        while (walker.nextNode()) {
          const node = walker.currentNode as Text;
          if (!node.parentElement?.closest('.audio-controls')) replace(node);
        }
      });
    }
    update();
    const observer = new MutationObserver(records => {
      if (records.some(record => {
        const parent = record.target instanceof Element ? record.target : record.target.parentElement;
        return parent?.closest(shell) || Array.from(record.addedNodes).some(node =>
          node instanceof Element && (node.matches(`${shell}, ${pauseButton}`) || node.querySelector(`${shell}, ${pauseButton}`)));
      })) update();
    });
    observer.observe(host, {childList:true, subtree:true, characterData:true, attributes:true, attributeFilter:['aria-label']});
    return () => {
      observer.disconnect();
      for (const [node, [source, value]] of originals) {
        if (node instanceof Text) { if (node.data === value) node.data = source; }
        else if (node.getAttribute('aria-label') === value) node.setAttribute('aria-label', source);
      }
    };
  }, [locale]);
  return <div ref={root}>{children}</div>;
}
