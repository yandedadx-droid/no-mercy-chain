import { expect, it } from 'vitest';
import { decisionMessage } from '../../src/i18n/decisionMessage';
import { buildDeck, cardImageKey } from '../../src/engine';
import { cardKeyName, localizedCardName } from '../../src/i18n/tableCards';

it('T-028 renders nested live previews with conditions, totals and a seat', () => {
  const text = decisionMessage('en', {key:'preview.sequence',params:{parts:[
    {key:'preview.carryFace',params:{card:'b7'}},
    {key:'preview.playTransfer',params:{target:2,min:3,max:7,locked:true,conditions:['numberDeclined']}},
  ]}});
  for (const fragment of ['Blue 7','3–7','Seat 3','locked','number effect']) expect(text).toContain(fragment);
  expect(text).not.toMatch(/[\p{Script=Han}{}]/u);
});

it('T-020b localizes every card image key with the glossary names', () => {
  for (const card of buildDeck()) {
    const name = localizedCardName('en', card);
    expect(cardKeyName('en', cardImageKey(card))).toBe(name);
    expect(name).not.toMatch(/\p{Script=Han}/u);
  }
  expect(cardKeyName('en','w-parry8')).toBe('Wild Parry +8');
  expect(cardKeyName('en','r-d4')).toBe('Red Draw 4');
});

it('T-028 translates live decisions, option previews and ranked advice through seeded games', async () => {
  const {createRandomAgent} = await import('../../src/ai');
  const {createGame, runGame} = await import('../../src/engine');
  const {handAdvice} = await import('../../src/ui/handAdvice');
  const prompts = new Set<string>();
  function english(text: string) {
    expect(text).not.toBe('');
    expect(text).not.toMatch(/[\p{Script=Han}{}]|undefined|NaN/u);
  }

  for (const seed of [1,15,37,100]) {
    const state = createGame({players:4, seed, names:['你','电脑 1','电脑 2','电脑 3']});
    await runGame(state, {agents:state.persons.map((_,i) => {
      const agent = createRandomAgent(seed + i);
      return {async decide(request, view) {
        prompts.add(request.type);
        english(decisionMessage('en', request.promptMessage, view, request.prompt));
        if ('options' in request) {
          for (const option of request.options) {
            english(decisionMessage('en',option.labelMessage,view,option.label));
            if ('preview' in option) english(decisionMessage('en',option.previewMessage,view,option.preview));
          }
        }
        for (const advice of handAdvice(view,request,null,'en').values()) english(advice.reason);
        return agent.decide(request,view);
      }};
    })});
  }
  for (const type of ['play','respond','color','selectCards','orderCards']) expect(prompts.has(type),type).toBe(true);
});
