import { expect, it } from 'vitest';
import { createGame, toPlayerView, type Card, type GameEvent, type PlayerView } from '../../src/engine';
import { AtmosphereTracker, nextMood, type Atmosphere } from '../../src/app/atmosphere';

const table = toPlayerView(createGame({seed:17,players:4}), 0);
const tick = {type:'turnStarted',seat:0,normalTurns:1} as const;
const chain = {total:20, target:0, initiator:1, deliverer:1, lastAdder:1, protected:[], steps:[], locked:false, verdictColor:null};
const num: Card = {id:1000,kind:'num',color:'B',value:5};
const eye: Card = {id:1001,kind:'deathEye',color:null,value:null};
const plus: Card = {id:1002,kind:'wild10',color:null,value:null};
const play = (card:Card,seat:number,carry:Card|null=null): GameEvent => ({type:'cardPlayed',card,seat,carry});
const took = (total:number): GameEvent => ({type:'took',seat:0,total,flipped:3,drawn:total-3});

it('G-15 smooths changing public pressure, saturates in range and releases mood through a dead band', () => {
  const tracker = new AtmosphereTracker(8);
  const calm = tracker.advance(tick,table);
  const threat:PlayerView = {...table,chain,killLine:10,normalTurns:90};
  const attack = tracker.advance(took(20),threat);
  let peak = attack;
  for (let i=0;i<10;i++) peak = tracker.advance(tick,threat);
  expect(calm.intensity).toBeLessThan(attack.intensity);
  expect(attack.intensity).toBeLessThan(peak.intensity);
  expect(peak.intensity).toBeLessThanOrEqual(1);
  expect(peak.mood).toBe('dark');
  expect(peak.danger).toBe(1);
  expect(nextMood('neutral', .3)).toBe('neutral');
  expect(nextMood('bright', .3)).toBe('bright');
  expect(nextMood('dark', -.3)).toBe('dark');
  expect(nextMood('dark', -.1)).toBe('neutral');
  const close = {...table, hand:table.hand.slice(0,1)};
  for (let i=0;i<16;i++) peak = tracker.advance(tick,close);
  expect(peak.mood).toBe('bright');
  expect(peak.intensity).toBeLessThan(attack.intensity);
});

it('G-11 / R-29 lights the six power kinds on acquisition, including delayed packets, once and only in the human hand', () => {
  const tracker = new AtmosphereTracker(9);
  const hand = [num];
  const view = {...table,hand};
  const powers: Card[] = (['wild10','wild6','deathEye','lastStand','parry8','verdict'] as const)
    .map((kind,id) => ({id,kind,color:null,value:null}));
  tracker.advance({type:'gameStarted',firstSeat:0},view);
  expect(tracker.advance({type:'drew',seat:1,count:1},view).powerCardIds).toEqual([]);
  expect(tracker.advance({type:'drew',seat:0,count:6,privateTo:{seat:0,cards:powers}},view).powerCardIds).toEqual([]);
  const received = {...view, hand:[num,...powers]};
  expect(tracker.advance({type:'chainEnded',taker:0},received).powerCardIds).toEqual(powers.map(c=>c.id));
  expect(tracker.advance(tick,received).powerCardIds).toEqual([]);
  expect(tracker.advance({type:'swapDone',seat:0,target:1},{...view,seat:1,hand:[eye]}).powerCardIds).toEqual([]);
  expect(tracker.advance({type:'shuffleDone',seats:[0,1]}, {...view,seat:1,hand:[plus]}).powerCardIds).toEqual([]);
});

it('G-11 requires the same visible digit from three consecutive distinct players and caps each egg per game', () => {
  const tracker = new AtmosphereTracker(1);
  function p(seat:number,card=num,carry:Card|null=null) {return tracker.advance(play(card,seat,carry),table);}
  p(0); p(1);
  expect(p(0).eggs).not.toContain('combo');
  p(2,eye); p(1);
  expect(p(2).eggs).not.toContain('combo');
  const combo = p(0,eye,num);
  expect(combo.eggs).toContain('combo');
  expect(combo.comboDigit).toBe(5);
  p(1); expect(p(2).eggs).not.toContain('combo');
  expect(tracker.advance(took(39),table).eggs).not.toContain('overkill');
  expect(tracker.advance(took(40),table).eggs).toContain('overkill');
  expect(tracker.advance(took(50),table).eggs).not.toContain('overkill');
  const bounce = {type:'backlash',from:2,to:1,count:24} as const;
  const out = {type:'eliminated',seat:1,lastAdder:2} as const;
  tracker.advance(bounce,table);
  tracker.advance({type:'mercyUsed',seat:1,backlash:true,count:0},table);
  expect(tracker.advance(out,table).eggs).not.toContain('revenge');
  tracker.advance(bounce,table);
  expect(tracker.advance(out,table).eggs).toContain('revenge');
  expect(tracker.advance(out,table).eggs).not.toContain('revenge');
});

it('G-11 / R-19 stamps a direct last legend play or save, across settlement, only for its actual winner', () => {
  const tracker = new AtmosphereTracker(2);
  const empty = {...table,seats:table.seats.map((s,i)=>i===0 ? {...s,handCount:0} : s)};
  const finish = (id:number) => ({type:'gameOver',result:{winners:[id],reason:'emptyHand',normalTurns:7}} as const);
  tracker.advance(play(eye,0,num),empty);
  expect(tracker.advance(finish(0),empty).eggs).not.toContain('photofinish');
  tracker.advance(play(eye,0),empty);
  expect(tracker.advance(finish(1),empty).eggs).not.toContain('photofinish');
  tracker.advance({type:'saveRevealed',seat:0,card:{...eye,kind:'lastStand'}},empty);
  tracker.advance({type:'chainEnded',taker:0},empty);
  expect(tracker.advance(finish(0),empty).eggs).toContain('photofinish');
  expect(new AtmosphereTracker(2).advance(finish(0),empty).eggHistory).toEqual([]);
});

it('G-11 alternate sound draws have 1/40 and 1/30 first-opportunity rates and a per-game ceiling', () => {
  let plays=0, additions=0;
  const c = {...chain, steps:[{seat:1,card:plus,carry:null}]};
  for (let seed=1;seed<=12000;seed++) {
    const t = new AtmosphereTracker(seed);
    if (t.advance(play(num,1),table).eggs.includes('playAlt')) plays++;
    if (t.advance({type:'chainStarted',chain:c},{...table,chain:c}).eggs.includes('plusAlt')) additions++;
  }
  expect(plays/12000).toBeCloseTo(1/40,2);
  expect(additions/12000).toBeCloseTo(1/30,2);
  const t = new AtmosphereTracker(4);
  let playHits=0,plusHits=0;
  for (let i=0;i<500;i++) {
    playHits += Number(t.advance(play(num,1),table).eggs.includes('playAlt'));
    plusHits += Number(t.advance({type:'chainStarted',chain:c},{...table,chain:c}).eggs.includes('plusAlt'));
  }
  expect([playHits,plusHits]).toEqual([1,1]);
});

it('G-15 accounts for the line, UNO, elimination, human hand size and match phase independently', () => {
  const at = (patch:Partial<PlayerView>) => new AtmosphereTracker(42).advance(tick,{...table,...patch}).intensity;
  const baseline = at({});
  expect(at({killLine:10})).toBeGreaterThan(baseline);
  expect(at({seats:table.seats.map((s,i)=>i===2 ? {...s,handCount:1} : s)})).toBeGreaterThan(baseline);
  expect(at({eliminationOrder:[3]})).toBeGreaterThan(baseline);
  expect(at({hand:table.hand.slice(0,2)})).toBeGreaterThan(baseline);
  expect(at({normalTurns:table.turnCap})).toBeGreaterThan(baseline);
});

it('G-15 feeds the same event signal to presentation and the live table throughout a seeded match', async () => {
  const { GameController } = await import('../../src/app/controller');
  let presented: Atmosphere | undefined;
  let powerDraws = 0;
  const game = new GameController({seed:65,players:4,speed:'instant',autoplay:true}, (e,view,_speed,_base,a) => {
    presented = a;
    if (a.powerCardIds.length) {
      expect(a.powerCardIds.every(id=>view.hand.some(card=>card.id===id))).toBe(true);
      if (e.type === 'drew' && view.normalTurns === 2 && a.powerCardIds.includes(86)) powerDraws++;
    }
    return 0;
  });
  let same = true;
  game.store.subscribe(()=>{ same &&= presented === game.store.getSnapshot().atmosphere; });
  try {
    await game.start();
    const {view,atmosphere,error} = game.store.getSnapshot();
    expect(error).toBeNull();
    expect(view?.result).toBeTruthy();
    expect(same).toBe(true);
    expect(powerDraws).toBe(1);
    expect(atmosphere.curve.length).toBeLessThanOrEqual(48);
    expect(new Set(atmosphere.eggHistory.map(e=>e.kind)).size).toBe(atmosphere.eggHistory.length);
  } finally { game.dispose(); }
});

it('G-11 / R-20 carries the eye through two successive peeks and separates a rescue reveal', () => {
  const tracker = new AtmosphereTracker(12);
  for (const seat of [0,2]) {
    expect(tracker.advance(play(eye,seat),table).eyePhase).toBe('opening');
    expect(tracker.advance({type:'colorChosen',seat,color:'G'},table).eyePhase).toBe('scan');
    expect(tracker.advance({type:'drew',seat,count:5},table).eyePhase).toBe('scan');
    expect(tracker.advance({type:'deathEyeUsed',seat,count:5},table).eyePhase).toBe('closing');
    expect(tracker.advance(tick,table).eyePhase).toBeNull();
  }
  expect(tracker.advance({type:'saveRevealed',seat:0,card:eye},table).eyePhase).toBeNull();
});

it('G-11 directs seat reactions through the same snapshot, including a returned chain and final victory', () => {
  const tracker = new AtmosphereTracker(22);
  expect(tracker.advance({type:'chainStarted',chain},{...table,chain})).toMatchObject({hitSeat:0,handReaction:'hit'});
  expect(tracker.advance({type:'chainBounced',from:0,to:1,total:28},{...table,chain:{...chain,target:1,total:28}}))
    .toMatchObject({hitSeat:1,handReaction:'relief'});
  expect(tracker.advance({type:'uno',seat:2},table)).toMatchObject({unoSeat:2,hitSeat:null});
  const result = {winners:[0],reason:'turnCap',normalTurns:120} as const;
  expect(tracker.advance({type:'gameOver',result},{...table,result}).handReaction).toBe('victory');
});
