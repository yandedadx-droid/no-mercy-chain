import { expect, it } from 'vitest';
import { createGame, legalPlays, toPlayerView, type DecisionRequest, type PlayerView } from '../../src/engine';
import { advise } from '../../src/app/advice';

const base = {id: 1, person: 0, seat: 0, prompt: '', coinActions: []} as const;

function checkRanking(view: PlayerView, request: DecisionRequest) {
  const ranked = advise(view, request);
  if (!('options' in request)) throw Error('Expected an option request');
  expect(ranked.map(row => row.optionKey).sort()).toEqual(request.options.map(o => o.key).sort());
  expect(ranked.every((row, i) => i === 0 || ranked[i-1].score >= row.score)).toBe(true);
  expect(ranked.every(row => row.reason.length > 0)).toBe(true);
  expect(ranked).toEqual(advise(view,request));
  return ranked;
}

it('G-14 ranks every legal combination once, best first and deterministically, across 120 deals', () => {
  for (let seed = 1; seed <= 120; seed++) {
    const game = createGame({seed, players: 3 + seed % 4});
    const view = toPlayerView(game, 0);
    const options = legalPlays(view.hand, view.currentColor, view.currentSymbol);
    if (options.length) checkRanking(view, {...base, type:'play', options, afterDraw:false});
  }
});

it('R-01 never suggests taking the penalty when it reaches the kill line', () => {
  const view = toPlayerView(createGame({seed:7,players:4}),0);
  const hand = [
    {id:1, kind:'counter', color:'R', value:null},
    {id:2, kind:'plus4', color:'B', value:null},
  ] as const;
  const chain = {total:view.killLine,target:0,deliverer:1,initiator:1,lastAdder:1,
    locked:false,verdictColor:null,protected:[],steps:[]} as const;
  const request = {...base,type:'respond',chain, options:[
    {key:'take',label:'接下',cardId:null,carryId:null,preview:''},
    ...hand.map(c=>({key:'respond:'+c.id,label:c.kind,cardId:c.id,carryId:null,preview:''})),
  ]} as const;
  expect(checkRanking({...view,hand,chain},request)[0].optionKey).not.toBe('take');
});

it('R-22 recommends the higher physical card when committing a duel card', () => {
  const view = toPlayerView(createGame({seed: 3, players:4}), 0);
  const candidates = [{id:8,kind:'num',value:0,color:'R'},{id:9,kind:'num',value:9,color:'B'}] as const;
  expect(advise(view,{...base,type:'duelPick',candidates}).map(x=>x.optionKey)).toEqual(['card:9','card:8']);
});

it('G-14 preserves a higher-ranked pass and shows the physical carry in the carry phase', async () => {
  const {handAdvice} = await import('../../src/ui/handAdvice');
  const view = toPlayerView(createGame({seed:3,players:4}),0);
  const hand = [
    {id:41,kind:'wild6',color:null,value:null},
    {id:42,kind:'counter',color:'G',value:null},
    {id:43,kind:'num',color:'B',value:9},
  ] as const;
  const options = legalPlays(hand, 'G', 'counter');
  const carries = handAdvice({...view,hand}, {...base,type:'play',options,afterDraw:false}, 41);
  expect([...carries.keys()]).toContain(43);
  const react = {...base,type:'react',context:'duelChallenge',
    options:[{key:'pass',label:'不出'},{key:'card:42',label:'出反'}]} as const;

  const order = advise({...view,hand},react).map(row => row.optionKey);
  expect(handAdvice({...view,hand},react,null).get(42)?.rank).toBe(order.indexOf('card:42') + 1);
});

it('G-04 renders the carried-discard exception printed on QUICKREF page 7', async () => {
  const {cardReference} = await import('../../src/ui/cardReference');
  expect(cardReference('discardAll').active).toContain('被黑牌带出时不生效');
  expect(cardReference('wildDiscard').locked).toBe('只能带闪或反');
  expect(cardReference('plus2').active).toBe('下家 +2');
  expect(cardReference('parry8').chain).toBe('加 8 并退回');
});
