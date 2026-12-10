import type { GameEvent } from '../app';
import type { LogEntry } from '../app/eventLog';
import { tableCopy } from './tableCopy';

export type LogRow =
  | {kind:'group'; id:number; text:string}
  | {kind:'entry'; index:number; event:GameEvent; text:string; nested:boolean};

export function groupedLogRows(events:readonly LogEntry[], expanded:ReadonlySet<number>, lines:readonly string[] = events.map(e => e.text)): LogRow[] {
  const rows:LogRow[] = [];
  let cursor = 0;
  while (cursor < events.length) {
    const start = cursor;
    const {group} = events[start];
    const entryAt = (i:number, nested:boolean): LogRow => ({
      kind:'entry', index:events.length - 1 - i, text:lines[i], event:events[i].event, nested,
    });
    cursor++;
    if (!group) {
      rows.push(entryAt(start,false));
      continue;
    }
    while (cursor < events.length && events[cursor].group?.id === group.id) cursor++;
    let summary = tableCopy.group(group.kind,group.id,cursor - start);
    let duelLoser: number | undefined;
    for (let i=cursor-1; i>=start; i--) {
      const event = events[i].event;
      if (event.type === 'took') summary += ' · ' + tableCopy.receipt(event.total,event.flipped,event.drawn);
      if (event.type === 'duelResult') duelLoser = event.loser;
      if (group.kind === 'duel' && event.type === 'drew' && event.seat === duelLoser) {
        summary += ' · ' + tableCopy.receipt(event.count,0,event.count);
        duelLoser = undefined;
      }
    }
    rows.push({kind:'group', id:group.id, text:summary});
    if (expanded.has(group.id)) for (let i = cursor - 1; i >= start; i--) rows.push(entryAt(i,true));
  }
  return rows;
}
