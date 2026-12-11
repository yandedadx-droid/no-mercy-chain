import { expect, test } from 'vitest';
import {
  buildDeck, cardImageKey, createGame, legalPlays, type Card, type GameState,
} from '../../src/engine';
import { responseOptions } from '../../src/engine/chain';
import { tutorialChapters } from '../../src/ui/tutorial/chapters';
import {
  advanceTutorial, chapterCount, initialTutorial, loadTutorial, practiceScene,
  tutorialPlayable, type TutorialScript,
} from '../../src/ui/tutorial/script';

function faceId(script: TutorialScript, practice: 'draw' | 'counter' | 'dodge', face: string) {
  return practiceScene(script, practice)!.view.hand.find(card => cardImageKey(card) === face)!.id;
}

function engineState(scene: NonNullable<ReturnType<typeof practiceScene>>): GameState {
  const game = createGame({seed: 1, players: 4, firstSeat: 0, rules: {handSize: scene.view.hand.length}});
  game.seats[0].hand = scene.view.hand.map(card => card as Card);
  game.currentColor = scene.view.currentColor;
  game.currentSymbol = scene.view.currentSymbol;
  const chain = scene.view.chain!;
  game.chain = {
    total: chain.total, target: chain.target, deliverer: chain.deliverer, initiator: chain.initiator,
    lastAdder: chain.lastAdder, locked: chain.locked, verdictColor: chain.verdictColor,
    protected: [...chain.protected],
    steps: chain.steps.map(step => ({seat: step.seat, card: step.card as Card, carry: step.carry as Card | null})),
  };
  return game;
}

test('T-034 has fifteen chapters and navigates forward, back and by chapter jump', async () => {
  const script = await loadTutorial();
  expect(chapterCount).toBe(15);
  expect(tutorialChapters.map(chapter => chapter.badge)).toEqual(
    ['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12', '13', '14', '15']);
  let state = initialTutorial();
  expect(state.chapter).toBe(1);
  state = advanceTutorial(script, state, {type: 'next'});
  expect(state.chapter).toBe(2);
  state = advanceTutorial(script, state, {type: 'prev'});
  expect(state.chapter).toBe(1);
  state = advanceTutorial(script, state, {type: 'prev'});
  expect(state.chapter).toBe(1);
  state = advanceTutorial(script, state, {type: 'go', chapter: 4});
  expect(state.chapter).toBe(4);
  state = advanceTutorial(script, state, {type: 'go', chapter: 99});
  expect(state.chapter).toBe(15);
  state = advanceTutorial(script, state, {type: 'next'});
  expect(state.chapter).toBe(15);
});

test('T-034 interactive hands replay through the engine and only the engine response options are accepted', async () => {
  const script = await loadTutorial();
  const expected = {draw: 'y-d2', counter: 'r-d2', dodge: 'g-dodge'} as const;
  for (const practice of ['draw', 'counter', 'dodge'] as const) {
    const scene = practiceScene(script, practice)!;
    expect(scene.legal.length, practice).toBeGreaterThan(0);
    const legalFaces = scene.legal.map(id => cardImageKey(scene.view.hand.find(card => card.id === id)!));
    expect(legalFaces, practice).toContain(expected[practice]);
    const game = engineState(scene);
    const engineLegal = responseOptions(game, game.chain!)
      .flatMap(option => option.cardId === null ? [] : [option.cardId]);
    expect(new Set(engineLegal), practice).toEqual(new Set(scene.legal));
  }
  const counter = practiceScene(script, 'counter')!;
  expect(counter.view.chain).toMatchObject({target: 0, locked: false});
  expect(counter.legal).not.toContain(faceId(script, 'counter', 'g-d2'));
  expect(counter.legal).toContain(faceId(script, 'counter', 'r-d2'));

  let state = initialTutorial();
  const draw = practiceScene(script, 'draw')!;
  state = advanceTutorial(script, state, {type: 'go', chapter: 3});
  expect(tutorialPlayable(state, script)).toEqual(draw.legal);
  state = advanceTutorial(script, state, {type: 'practice', cardId: draw.legal[0]});
  expect(state.feedback).toBe('done');
  expect(state.completed).toContain(3);

  state = advanceTutorial(script, state, {type: 'go', chapter: 4});
  state = advanceTutorial(script, state, {type: 'practice', cardId: faceId(script, 'counter', 'g-d2')});
  expect(state.feedback).toBe('wrong');
  expect(state.wrongFace).toBe('g-d2');
  expect(state.completed).not.toContain(4);
  state = advanceTutorial(script, state, {type: 'practice', cardId: faceId(script, 'counter', 'r-d2')});
  expect(state.feedback).toBe('done');
  expect(state.completed).toContain(4);

  const dodge = practiceScene(script, 'dodge')!;
  state = advanceTutorial(script, state, {type: 'go', chapter: 6});
  state = advanceTutorial(script, state, {type: 'practice', cardId: dodge.legal[0]});
  expect(state.feedback).toBe('done');
  expect(state.completed).toContain(6);
});

test('T-034 chapter 15 walks take, Kill Moment and Death Eye through the engine script', async () => {
  const script = await loadTutorial();
  expect(script.kill.take.chain?.total).toBe(26);
  expect(script.kill.take.takePreview?.verdict).toBe('certain');
  expect(script.kill.save.hand.some(card => card.kind === 'deathEye')).toBe(true);
  expect(script.kill.done.chain).toBeNull();
  expect(script.kill.done.seats[0].alive).toBe(true);
  expect(script.kill.done.hand.length).toBeGreaterThan(script.kill.take.hand.length);

  let state = advanceTutorial(script, initialTutorial(), {type: 'go', chapter: 15});
  expect(state.killPhase).toBe('take');
  state = advanceTutorial(script, state, {type: 'reveal'});
  expect(state.killPhase).toBe('take');
  state = advanceTutorial(script, state, {type: 'take'});
  expect(state.killPhase).toBe('save');
  state = advanceTutorial(script, state, {type: 'reveal'});
  expect(state.killPhase).toBe('done');
  expect(state.feedback).toBe('done');
  expect(state.completed).toContain(15);
  state = advanceTutorial(script, state, {type: 'go', chapter: 1});
  state = advanceTutorial(script, state, {type: 'go', chapter: 15});
  expect(state.killPhase).toBe('done');
});

test('T-034 engine R-32 refuses Death Eye and Last Stand carries while other black cards still carry', () => {
  const deck = buildDeck();
  const red = deck.find(card => card.kind === 'num' && card.color === 'R' && card.value === 5)!;
  for (const kind of ['deathEye', 'lastStand'] as const) {
    const card = deck.find(item => item.kind === kind)!;
    const options = legalPlays([card, red], 'R', 5);
    expect(options.filter(option => option.cardId === card.id), kind).toHaveLength(1);
    expect(options.some(option => option.cardId === card.id && option.carryId !== null), kind).toBe(false);
  }
  const wild6 = deck.find(card => card.kind === 'wild6')!;
  expect(legalPlays([wild6, red], 'R', 5).some(option => option.cardId === wild6.id && option.carryId === red.id)).toBe(true);
});
