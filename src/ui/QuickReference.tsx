import { useEffect, useRef, useState, type ReactNode } from 'react';
import sourceZh from '../../docs/rules/QUICKREF.md?raw';
import sourceEn from '../../docs/rules/QUICKREF.en.md?raw';
import type { DecisionRequest } from '../app';
import { defaults, rulesFor } from '../app/settings';
import type { Settings } from '../app/controller';
import { useI18n, type Locale } from '../i18n';
import { cardUrl, type CardKey } from './cardAssets';

function parsePages(source: string) {
  return source.split(/^## /m).slice(1).map(section => {
    const [title, ...body] = section.trim().split('\n');
    return {title, lines:body.filter(line => !/^> (?:依据：|Basis:)/.test(line))};
  });
}

const pages = {zh:parsePages(sourceZh), en:parsePages(sourceEn)};
const topicPages = {turn:0, chain:1, lock:1, kill:2, legend:3, coins:4, numbers:5, cards:6} as const;
type Topic = keyof typeof topicPages;

export function referenceTopic(request: DecisionRequest | null): Topic | undefined {
  switch (request?.type) {
    case 'save': return 'kill';
    case 'respond': return request.chain.locked ? 'lock' : 'chain';
    case 'react': case 'confirm': case 'duelPick': case 'target': return 'numbers';
    case 'selectCards': return request.promptMessage?.key === 'prompt.discardExtras' ? 'cards' : 'legend';
    case 'orderCards': return 'legend';
    case 'play': case 'color': return 'turn';
  }
}

const cardRows: readonly (readonly CardKey[])[] = [
  ['r7'], ['g-counter'], ['y-ban'], ['b-dodge'], ['r-d2','b-d4'], ['g-discard'],
  ['w-d6','w-d10'], ['w-parry4','w-parry8'], ['w-verdict'], ['w-discard'], ['w-laststand'], ['w-deatheye'],
];

function bold(line: string) {
  return line.split('**').map((part,i) => i % 2 ? <strong key={i}>{part}</strong> : part);
}

function content(lines: string[], cards: boolean, active: readonly boolean[]) {
  const blocks: ReactNode[] = [];
  for (let i = 0; i < lines.length;) {
    const line = lines[i++];
    if (!line.trim()) continue;
    if (line.startsWith('|')) {
      const cells = (row: string) => row.slice(1,-1).split('|').map(s => s.trim());
      const header = cells(line);
      i++;
      const rows = [];
      while (lines[i]?.startsWith('|')) rows.push(cells(lines[i++]));
      blocks.push(<table key={i}><thead><tr>{header.map(h => <th scope="col" key={h}>{h}</th>)}</tr></thead>
        <tbody>{rows.map(([name,...values],row) => <tr key={name} data-enabled={active[row] || undefined}>
          <th scope="row">{cards && <span className="ref-faces">{cardRows[row]?.map(key =>
            <img key={key} src={cardUrl(key)} alt=""/>)}</span>}{bold(name)}</th>
          {values.map((cell,j) => <td key={j}>{bold(cell)}</td>)}</tr>)}</tbody></table>);
    } else if (/^(- |\d+\. )/.test(line)) {
      const marker = line.startsWith('- ') ? /^- / : /^\d+\. /;
      const List = line.startsWith('- ') ? 'ul' : 'ol';
      const items = [line];
      while (lines[i] && marker.test(lines[i])) items.push(lines[i++]);
      blocks.push(<List key={i}>{items.map(item => <li key={item}
        data-topic={/^- \*\*(?:上锁后只能出|While locked you may only play)/.test(item) ? 'lock' : undefined}>
        {bold(item.replace(marker,''))}</li>)}</List>);
    } else {
      blocks.push(<p key={i}>{bold(line)}</p>);
    }
  }
  return blocks;
}

export function ReferencePage({index, locale, rules = rulesFor(defaults), anchor}: {
  index:number; locale?:Locale; rules?:Settings['rules']; anchor?:Topic;
}) {
  const language = useI18n();
  const page = pages[locale ?? language.locale][index];
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    if (anchor !== 'lock' || index !== topicPages.lock) return;

    const frame = requestAnimationFrame(() => {
      ref.current?.querySelector('[data-topic="lock"]')?.scrollIntoView({block:'center'});
    });
    return () => cancelAnimationFrame(frame);
  }, [anchor,index,page]);
  const active = index === 8 ? [rules.firstRoundProtection, rules.betPlus3, rules.lastStandCap === 5] : [];
  return <article ref={ref} className="ref-page" aria-label={page.title} tabIndex={0}><h3>{page.title}</h3>
    {content(page.lines,index === 6,active)}</article>;
}

export function QuickReference({rules, close, initialTopic}: {rules?:Settings['rules']; close:()=>void; initialTopic?:Topic}) {
  const {t, locale} = useI18n();
  const [index, setIndex] = useState<number>(initialTopic ? topicPages[initialTopic] : 0);
  return <>
    <div className="ref-heading"><h2>{t('shell.rules')}</h2><button autoFocus onClick={close}>{t('rules.close')}</button></div>
    <nav className="ref-nav" aria-label={t('rules.contents')}>{pages[locale].map(({title},i) => <button key={title}
      aria-current={i === index ? 'page' : undefined} onClick={() => setIndex(i)}>{title.split(' · ').at(-1)?.split(/[（(]/)[0].trim()}</button>)}</nav>
    <ReferencePage key={index} index={index} rules={rules} anchor={initialTopic}/>
  </>;
}
