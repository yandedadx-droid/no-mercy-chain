import { memo, useEffect, useMemo, useRef, useState } from 'react';
import type { PlayerView } from '../app';
import { logLines, type LogEntry } from '../app/eventLog';
import { useI18n, type Locale } from '../i18n';
import { Icon, eventIcon } from './icons/Icon';
import { groupedLogRows } from './logRows';
import { tableCopy } from './tableCopy';

const formatted = new WeakMap<LogEntry, {tag: string; line: string}>();
function useLogLines(events: readonly LogEntry[], view: PlayerView, locale: Locale): readonly string[] {
  return useMemo(() => {
    if (events.length && !events[0].personsBySeat) return logLines(events, view, locale);
    const tag = locale + ':' + (view.seat === null ? '' : view.seats[view.seat].person);
    const missing = events.filter(e => formatted.get(e)?.tag !== tag);
    if (missing.length) logLines(missing, view, locale).forEach((line, i) => formatted.set(missing[i], {tag, line}));
    return events.map(e => formatted.get(e)!.line);
  }, [events, view, locale]);
}

const rowHeight = 48;
const overscan = 1;

function LogList({events, lines}: {events:readonly LogEntry[]; lines:readonly string[]}) {
  const [expanded, setExpanded] = useState<ReadonlySet<number>>(() => new Set());
  const rows = useMemo(() => groupedLogRows(events,expanded,lines),[events,expanded,lines]);
  const [offset,setOffset] = useState(0);
  const [height,setHeight] = useState(360);
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!list.current) return;
    const observer = new ResizeObserver(([entry]) => setHeight(entry.contentRect.height));
    observer.observe(list.current);
    return () => observer.disconnect();
  }, []);
  const first = Math.max(0, Math.floor(offset / rowHeight) - overscan);
  const end = Math.ceil((offset + height) / rowHeight) + overscan;
  const toggle = (id:number) => setExpanded(current => {
    const next = new Set(current);
    if (current.has(id)) next.delete(id); else next.add(id);
    return next;
  });
  return <div className="log-viewport" ref={list} onScroll={e => setOffset(e.currentTarget.scrollTop)}>
    <ol style={{height:rows.length * rowHeight}}>{rows.slice(first,end).map((row,i) =>
      <li key={row.kind === 'group' ? 'g'+row.id : row.index} style={{top:(first+i)*rowHeight,height:rowHeight}}
        data-log-index={row.kind === 'entry' ? row.index : undefined} data-nested={row.kind === 'entry' && row.nested}>
        {row.kind === 'group' ? <button type="button" aria-expanded={expanded.has(row.id)} onClick={() => toggle(row.id)}>
          <span aria-hidden="true">{expanded.has(row.id) ? '▾' : '▸'}</span>{row.text}</button>
          : <><Icon name={eventIcon(row.event)}/><span>{row.text}</span></>}
      </li>)}</ol>
  </div>;
}

const RecentEvent = memo(function RecentEvent({entry, text}: {entry:LogEntry; text:string}) {
  const ref = useRef<HTMLLIElement>(null);
  useEffect(() => {
    const timer = window.setTimeout(() => { if (ref.current) ref.current.hidden = true; },2500);
    return () => window.clearTimeout(timer);
  },[entry]);
  return <li ref={ref}><Icon name={eventIcon(entry.event)}/>{text}</li>;
});

export function EventLog({events, view}: {events: readonly LogEntry[]; view: PlayerView}) {
  const [open, setOpen] = useState(false);
  const {locale} = useI18n();
  const lines = useLogLines(events, view, locale);
  const toggle = useRef<HTMLButtonElement>(null);
  const drawer = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!open) return;
    function dismiss(e:KeyboardEvent) {
      if (e.key === 'Escape') {setOpen(false); toggle.current?.focus();}
    }
    function outside(e:PointerEvent) {
      if (e.target instanceof Node && !drawer.current?.contains(e.target)) setOpen(false);
    }
    document.addEventListener('keydown',dismiss);
    document.addEventListener('pointerdown',outside);
    return () => { document.removeEventListener('keydown',dismiss); document.removeEventListener('pointerdown',outside); };
  },[open]);
  return <section className="log" ref={drawer} data-open={open}>
    <button ref={toggle} className="log-tab" aria-expanded={open} aria-controls="table-history"
      onClick={() => setOpen(!open)}>{tableCopy.log}<span aria-hidden="true">{open ? ' ▸' : ' ◂'}</span></button>
    {open && <section id="table-history" className="log-drawer" aria-label={tableCopy.log} data-testid="log-drawer">
      <LogList events={events} lines={lines}/></section>}
    <ol className="log-toasts" data-testid="events" aria-label={tableCopy.recent} aria-live="polite" hidden={open}>
      {events.slice(0,3).map((e,i) => <RecentEvent key={events.length - i} entry={e} text={lines[i]}/>)}
    </ol>
  </section>;
}
