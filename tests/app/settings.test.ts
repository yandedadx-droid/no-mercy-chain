import { afterEach, expect, it, vi } from 'vitest';
import { GameController } from '../../src/app/controller';
import { defaults, readPreferences, savePreferences, rulesFor, savedTableMaterial } from '../../src/app/settings';

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

it('G-15 restores preferences independently and tolerates corrupt storage', () => {
  let value: string | null = null;
  vi.stubGlobal('localStorage', {getItem: () => value, setItem: (_key: string, next: string) => {value = next;}});
  const custom = {...defaults, speed:'instant', skin:'vintage', aging:false, showAdvice:false, firstRoundProtection:false, betPlus3:true, capFive:true,
    menuBackground:{...defaults.menuBackground, style:'vintage' as const, id:'vintage-bund-paper' as const},
    tableBackground:{...defaults.tableBackground, style:'vintage' as const, id:'vintage-bund-paper' as const},
  } as const;
  savePreferences(custom);
  expect(readPreferences()).toEqual(custom);
  value = JSON.stringify({...custom, speed:'unknown', capFive:1});
  expect(readPreferences()).toEqual({...custom, speed:defaults.speed, capFive:defaults.capFive});
  value = JSON.stringify({skin:'vintage', showAdvice:'false'});
  expect(readPreferences().showAdvice).toBe(true);
  value = '{';
  expect(readPreferences()).toEqual(defaults);
});

it('R-03 / G-15 disabling protection lets the human activate 7 on turn one', async () => {
  vi.useFakeTimers();
  const rules = rulesFor({...defaults, firstRoundProtection:false, capFive:true, betPlus3:true});
  const game = new GameController({players:4, seed:5, speed:'instant', rules, debug:true});
  const done = game.start();
  try {
    await vi.runAllTimersAsync();
    const {request, view, debugSnapshot} = game.store.getSnapshot();
    expect(debugSnapshot?.rules).toMatchObject({firstRoundProtection:false, lastStandCap:5, betPlus3:true});
    if (request?.type !== 'play' || !view) throw Error('Expected first play');
    expect(view.normalTurns).toBe(1);
    const seven = view.hand.find(card => card.value === 7)!;
    const play = request.options.find(option => option.carryId === seven.id)!;
    expect(game.answer(request.id, {optionKey:play.key})).toBe(true);
    await vi.runAllTimersAsync();
    const confirm = game.store.getSnapshot().request!;
    expect(confirm).toMatchObject({type:'confirm', digit:7});
    game.answer(confirm.id, {optionKey:'yes'});
    await vi.runAllTimersAsync();
    expect(game.store.getSnapshot().request?.type).toBe('target');
  } finally { game.dispose(); await done; }
});

it('G-12 applies the saved skin in the document head before the app mounts', async () => {
  const {readFileSync} = await import('node:fs');
  const {runInNewContext} = await import('node:vm');
  const head = readFileSync('index.html','utf8').split('</head>')[0];
  const bootstrap = head.match(/<script>([\s\S]*?)<\/script>/)![1];
  let saved = '';
  const storage = {getItem: (key:string) => key === 'nomercy.preferences' ? saved : null,
    setItem: (_key:string, value:string) => {saved = value;}};
  vi.stubGlobal('localStorage',storage);
  savePreferences({...defaults,skin:'vintage', aging:false});
  const dataset = {skin:'comic', aging:'true'};
  runInNewContext(bootstrap, {localStorage:storage, document:{documentElement:{dataset}}});
  expect(dataset).toEqual({skin:'vintage', aging:'false'});
});

it('G-15 changes pacing at the next event in the same game', async () => {
  vi.useFakeTimers();
  const game = new GameController({players:4, seed:5, speed:'slow'});
  const done = game.start();
  try {
    await vi.advanceTimersByTimeAsync(0);
    expect(game.presentation).toMatchObject({duration:1300});
    game.setSpeed('instant');
    await vi.runAllTimersAsync();
    expect(game.presentation).toMatchObject({duration:0});
    expect(game.store.getSnapshot().request?.type).toBe('play');
  } finally { game.dispose(); await done; }
});

it('T-036 validates the saved table material and defaults to frosted acrylic', () => {
  let value: string | null = null;
  vi.stubGlobal('localStorage', {getItem: () => value, setItem: (_key: string, next: string) => {value = next;}});
  expect(defaults.tableMaterial).toBe('acrylic');
  expect(readPreferences().tableMaterial).toBe('acrylic');
  savePreferences({...defaults, tableMaterial:'wood'});
  expect(readPreferences().tableMaterial).toBe('wood');
  expect(savedTableMaterial()).toBe('wood');
  value = JSON.stringify({tableMaterial:'stone'});
  expect(readPreferences().tableMaterial).toBe('acrylic');
  expect(savedTableMaterial()).toBe('acrylic');
  value = JSON.stringify({tableMaterial:42, speed:'instant'});
  expect(readPreferences().tableMaterial).toBe('acrylic');
});
