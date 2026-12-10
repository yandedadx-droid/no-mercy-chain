import type { GameEvent } from '../../app';

const paths = {
  settings:'m9 3 1-2h4l1 3 3 1 2-1 2 4-2 2v4l2 2-2 4-3-1-3 2-1 2H9l-1-3-3-1-2 1-2-4 2-2v-4L1 8l2-4 3 1z M16 12a4 4 0 1 0-8 0 4 4 0 0 0 8 0z',
  pause:'M6 4h4v16H6z M15 4h4v16h-4z', resume:'m6 3 14 9-14 9z',
  audio:'M3 9h4l6-5v16l-6-5H3z M16 8q4 4 0 8m3-11q7 7 0 14', mute:'M2 9h4l6-5v16l-6-5H2z M16 9l6 6m0-6-6 6',
  rules:'M2 4q5-2 10 2 5-4 10-2v15q-6-2-10 2-5-4-10-2z M12 6v15',
  mercy:'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0z M7 10q1-4 5-1 4-3 5 1 0 3-5 6-5-3-5-6z',
  malice:'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0z M6 8l4 2m8-2-4 2m-6 4q4 4 8 0',
  pool:'m2 12 5 7h10l5-7z M8 8h8m-6-4h4', pot:'M5 6h14l-2 14H7z M3 6h18m-11 5h4m-2-2v6',
  kill:'m4 20 12-12m-3 0 6-5 2 2-5 6z M3 13l8 8',
  clockwise:'M20 10a8 8 0 1 0 0 6m-5-6h6V4', counterclockwise:'M4 10a8 8 0 1 1 0 6m5-6H3V4',
  lock:'M5 10h14v11H5z M8 10V7a4 4 0 0 1 8 0v3m-4 5v2',
  shield:'m12 2 9 4-2 9-7 7-7-7-2-9z', flash:'m14 2-11 12h8l-1 8 11-13h-8z',
  counter:'m10 3-8 7 8 7v-4q7-1 11 7 1-13-11-13z', plus:'M5 2h14v20H5z M8 12h8m-4-4v8',
  duel:'m3 3 16 16m-4 1 5-5M21 3 5 19m-1-4 5 5', swap:'M2 7h19l-5-5m6 15H3l5 5',
  shuffle:'M2 5h4c6 0 6 14 13 14h3l-4-4m-16 4h4l3-3m6-9 3-2h4l-4-4',
  crown:'m2 6 5 5 5-8 5 8 5-5-3 13H5z M6 22h12',
  skull:'M7 17C-1 13 3 2 12 2s13 11 5 15v4H7z M7 11h2m6 0h2m-5 6v4',
  deck:'M6 3h13v16H6z M3 7v15h12', discard:'m6 2 14 3-3 16-14-3z M9 10l5 2m-2-4-1 6',
  cards:'M4 7h11v14H4z M8 3h11v14', coin:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z M12 7v10 M9 9.5q3-2 6 0 M9 14.5q3 2 6 0',
  robot:'M6 8h12v11H6z M12 8V4 M10 4h4 M9.5 13h.01 M14.5 13h.01 M9 16h6 M3 12v4 M21 12v4', you:'M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0z M4 21q8-9 16 0',
  eye:'M2 12q10-12 20 0-10 12-20 0z M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0z', timer:'M20 13a8 8 0 1 1-16 0 8 8 0 0 1 16 0z M12 9v4l3 2 M9 2h6',
  music:'M9 18V5l11-2v13 M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0z M20 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0z', target:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0z',
  players:'M14 8a3 3 0 1 1-6 0 3 3 0 0 1 6 0z M3 20q8-9 16 0 M17 5a3 3 0 0 1 0 6 M19 14q3 2 3 6', speed:'M3 17a9 9 0 1 1 18 0 M12 17l5-6 M7 17h.01',
  sparkle:'M12 2l2 7 7 3-7 3-2 7-2-7-7-3 7-3z', palette:'M12 3a9 9 0 1 0 0 18c2 0 2-2 1-3s0-3 2-3h3a3 3 0 0 0 3-3c0-5-4-9-9-9z M8 10h.01 M12 7h.01 M16 10h.01',
  image:'M3 5h18v14H3z M3 16l5-5 4 4 3-3 6 6 M16 9h.01', globe:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z M3 12h18 M12 3q-5 9 0 18 M12 3q5 9 0 18',
} as const;
export type IconName = keyof typeof paths;
export function Icon({name}: {name: IconName}) {
  return <svg className="game-icon" aria-hidden="true" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round" strokeLinecap="round"><path d={paths[name]}/></svg>;
}
const lookup: Partial<Record<GameEvent['type'], IconName>> = {
    gameOver:'crown', eliminated:'skull', duelStarted:'duel', duelRevealed:'duel', shuffleDone:'shuffle',
    reshuffled:'shuffle', swapDone:'swap', protectedSet:'shield', chainBounced:'counter', chainLocked:'lock',
    killMoment:'kill', killLineChanged:'kill', mercyUsed:'mercy', betPlaced:'malice', coinMoved:'pot',
    chainPassed:'plus', chainStarted:'flash', drew:'deck', cardPlayed:'discard', uno:'flash',
  };
export function eventIcon(event: GameEvent): IconName {
  return lookup[event.type] ?? 'rules';
}
