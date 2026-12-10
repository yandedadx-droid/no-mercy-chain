import { expect, it } from 'vitest';
import { describeLogEntry, projectLegacyLog } from '../../src/app/eventLog';
import { createHeuristicAgent } from '../../src/ai';
import { createTable } from '../../src/app/gameLog';
import { buildDeck, createGame, eventForSeat, eventLogFields, runGame, toPlayerView, type GameEvent } from '../../src/engine';

const state = createGame({seed:4, players:3, humanSeat:0, names:['你','电脑 1','电脑 2']});
const view = toPlayerView(state, 0);
const red = buildDeck().find(card => card.color === 'R' && card.value === 5)!;

it('R-23 localizes an earlier play by stable person after a Swap', () => {
  const event: GameEvent = {type:'cardPlayed', seat:0, card:red, carry:null};
  const entry = {event, text:'旧日志', ...eventLogFields(event, view)};
  const after = {...view, seat:1, seats:[view.seats[1],view.seats[0],view.seats[2]]};
  expect(describeLogEntry(entry, after, 'en')).toBe('You played Red 5');
  expect(describeLogEntry(entry, after, 'zh')).toBe('你 打出 红 5');
});

it('R-29 localizes a private draw only for the observer who received it', () => {
  const event: GameEvent = {type:'drew', seat:0, count:1, privateTo:{seat:0,cards:[red]}};
  const entry = {event,text:'旧日志',...eventLogFields(event, view)};
  expect(describeLogEntry(entry, view, 'en')).toContain('Red 5');
  expect(describeLogEntry(entry, {...view,seat:null}, 'en')).not.toContain('Red 5');
  expect(describeLogEntry({...entry, ...eventLogFields(event, {...view,seat:null})}, view, 'en')).not.toContain('Red 5');
});

it('R-26 displays voided principal and all proceeds of a settled bet', () => {
  const base = {person:0, eventId:12, principalReturned:1, potShare:2, estateShare:1};
  const settled: GameEvent = {type:'betResolved', seat:0, eventId:12, outcome:'hit',
    settlement:{...base, status:'settled', outcome:'hit'}};
  const voided: GameEvent = {type:'coinMoved', from:'stake', to:0, amount:1, reason:'refund',
    settlement:{...base, potShare:0, estateShare:0, status:'void', outcome:'void'}};
  const render = (event:GameEvent) => describeLogEntry({event, text:'旧日志', ...eventLogFields(event,view)}, view, 'en');
  expect(render(settled)).toMatch(/event 12.*principal 1.*Malice Pot 2.*estate 1/i);
  expect(render(voided)).toMatch(/void.*event 12.*principal 1/i);
});

it('R-29 renders a v1 draw in English without stored translation metadata', () => {
  expect(describeLogEntry({event:{type:'drew',seat:1,count:2},text:'电脑 1 摸了 2 张牌'}, view, 'en')).toBe('Robot 1 drew 2 cards');
});

it('G-13 renders every event from complete matches in English, including v2 settlements', async () => {
  const seen = new Set<string>();
  for (const seed of [14,836]) {
    const match = createTable({seed,players:4});
    const agents = match.persons.map((_,person) => createHeuristicAgent({seed:((seed ^ 0xa5a5a5a5) + person * 0x9e3779b9) >>> 0}));
    await runGame(match, {agents, onEvent(raw,snapshot) {
      const observer = snapshot.seats.findIndex(s => s.person === 0);
      const current = toPlayerView(snapshot,observer);
      const event = eventForSeat(raw,observer);
      const entry = {event,text:'旧版中文', ...eventLogFields(event,current)};
      const label = describeLogEntry(entry,current,'en');
      seen.add(entry.message!.key);
      expect(label.length).toBeGreaterThan(0);
      expect(label).not.toMatch(/[\p{Script=Han}{}]|undefined|NaN|\[object Object\]/u);
    }});
  }
  for (const key of ['event.gameOver','event.eliminated','event.betVoided']) expect(seen.has(key)).toBe(true);
});

it('R-23/R-29 restores event-time identities in v1 history and keeps unverified draws public', () => {
  const latest = {...view, seat:1, current:2, killLine:15, eliminationOrder:[2],
    seats:[view.seats[1],view.seats[0],view.seats[2]]};
  const history: GameEvent[] = [
    {type:'gameStarted',firstSeat:0},
    {type:'turnStarted',seat:0,normalTurns:1},
    {type:'directionChanged',direction:-1},
    {type:'killMoment',seat:2,initiator:0,count:20},
    {type:'eliminated',seat:2,lastAdder:null},
    {type:'killLineChanged',previous:20,current:15},
    {type:'cardPlayed',seat:0,card:red,carry:null},
    {type:'swapDone',seat:0,target:1},
    {type:'drew',seat:1,count:1,privateTo:{seat:1,cards:[red]}},
    {type:'turnStarted',seat:1,normalTurns:2},
  ];
  const old = history.map(event => ({event,text:'untrusted Red 5'})).reverse();
  const restored = projectLegacyLog(old,latest);
  const labels = restored.map(entry => describeLogEntry(entry,latest,'en')).reverse();
  expect(labels[2]).toBe('You changed the direction to counterclockwise');
  expect(labels[3]).toContain('Kill Line 20');
  expect(labels[5]).toContain('Robot 2');
  expect(labels[6]).toBe('You played Red 5');
  expect(labels[7]).toContain('Robot 1 swapped seats');
  expect(labels[8]).toBe('You drew 1 card');
  expect(labels[9]).toBe('You started turn 2');
  expect(describeLogEntry(old[1], latest, 'en')).toBe('You drew 1 card');
  expect(projectLegacyLog(restored,latest)).toBe(restored);
});
