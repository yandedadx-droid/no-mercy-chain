import {
  buildDeck, cardImageKey, createGame, runGame, toPlayerView,
  type Agent, type DecisionRequest, type GameSnapshot, type GameState, type PlayerView,
} from '../../engine';
import { responseOptions } from '../../engine/chain';
import type { CardKey } from '../cardAssets';

export type ResponsePracticeId = 'draw' | 'counter' | 'dodge';
export type CaptureId = ResponsePracticeId | 'killTake' | 'killSave' | 'killDone';

export interface PracticeScene {
  view: PlayerView;

  legal: readonly number[];
}

export interface TutorialScript {
  draw: PracticeScene;
  counter: PracticeScene;
  dodge: PracticeScene;
  kill: { take: PlayerView; save: PlayerView; done: PlayerView };
}

type Move =
  | { type: 'play' | 'respond'; card: CardKey; carry?: CardKey; capture?: CaptureId }
  | { type: 'respond' | 'save' | 'color'; option: string; capture?: CaptureId };

interface Rehearsal {
  opening: CardKey;
  hands: readonly (readonly CardKey[])[];
  queues: readonly (readonly Move[])[];
  required: readonly CaptureId[];
}

interface Capture {
  view: PlayerView;
  state: GameState;
}

function dealOrder(hands: readonly (readonly CardKey[])[], opening: CardKey): number[] {
  const remaining = buildDeck();
  const faces = [...hands[0].flatMap((_, index) => hands.map(hand => hand[index])), opening];
  const dealt = faces.map(face => {
    const index = remaining.findIndex(card => cardImageKey(card) === face);
    if (index < 0) throw Error(`Missing physical tutorial card: ${face}`);
    return remaining.splice(index, 1)[0].id;
  });
  return [...dealt, ...remaining.map(card => card.id)];
}

function resolveMove(move: Move, request: DecisionRequest, view: PlayerView): string {
  if (request.type === move.type && 'options' in request) {
    if ('option' in move && request.options.some(option => option.key === move.option)) return move.option;
    if ('card' in move && (request.type === 'play' || request.type === 'respond')) {
      const card = view.hand.find(item => cardImageKey(item) === move.card);
      const carry = view.hand.find(item => cardImageKey(item) === move.carry);
      const choice = request.options.find(option => option.cardId === card?.id && option.carryId === (carry?.id ?? null));
      if (choice && (!move.carry || carry)) return choice.key;
    }
  }
  throw Error(`Illegal tutorial move for seat ${request.seat}: ${JSON.stringify(move)} (request ${request.type})`);
}

function mutable(snapshot: GameSnapshot): GameState {
  return structuredClone(snapshot) as unknown as GameState;
}

async function rehearse(config: Rehearsal): Promise<Map<CaptureId, Capture>> {
  const captures = new Map<CaptureId, Capture>();
  const queues = config.queues.map(queue => queue.slice());
  const stop = new AbortController();
  let latest: GameSnapshot | null = null;
  const maybeStop = () => {
    if (config.required.every(key => captures.has(key))) stop.abort();
  };
  const capture = (key: CaptureId, view: PlayerView, snapshot: GameSnapshot | null) => {
    if (!snapshot) throw Error(`No snapshot for tutorial capture ${key}`);
    captures.set(key, {view, state: mutable(snapshot)});
    maybeStop();
  };

  const agents: Agent[] = queues.map(queue => ({
    async decide(request, view) {
      const move = queue.shift();
      if (!move) throw Error(`Unexpected tutorial request: ${request.seat} ${request.type}`);
      if (move.capture) capture(move.capture, view, latest);

      return { optionKey: resolveMove(move, request, view) };
    },
  }));

  const game = createGame({
    players: config.hands.length, firstSeat: 0, seed: 20,
    rules: {handSize: config.hands[0].length},
    deckOrder: dealOrder(config.hands, config.opening),
    names: ['You', 'CPU 1', 'CPU 2', 'CPU 3'],
  });
  try {
    await runGame(game, {
      agents, signal: stop.signal,
      onEvent(event, snapshot) {
        latest = snapshot;
        if (event.type === 'turnStarted' && captures.has('killSave') && !captures.has('killDone')) {
          captures.set('killDone', {view: toPlayerView(snapshot, 0), state: mutable(snapshot)});
          maybeStop();
        }
      },
    });
  } catch (error) {
    if (!stop.signal.aborted) throw error;
  }
  for (const key of config.required) {
    if (!captures.has(key)) throw Error(`Tutorial rehearsal ended before ${key}`);
  }
  return captures;
}

function practice(captures: Map<CaptureId, Capture>, id: ResponsePracticeId): PracticeScene {
  const scene = captures.get(id);
  const chain = scene?.state.chain;
  if (!scene || !chain) throw Error(`Tutorial practice ${id} did not reach a chain response`);
  const legal = responseOptions(scene.state, chain)
    .flatMap(option => option.cardId === null ? [] : [option.cardId]);
  return {view: scene.view, legal};
}

const drawRoute: Rehearsal = {
  opening: 'g5',
  hands: [
    ['g2', 'y-d2', 'r5', 'b-ban', 'w-deatheye'],
    ['g9', 'r1', 'y2', 'b3', 'g4'],
    ['g6', 'r3', 'y4', 'b7', 'g8'],
    ['g-d4', 'r6', 'y8', 'b9', 'g10'],
  ],
  queues: [
    [{type: 'play', card: 'g2'}, {type: 'respond', card: 'y-d2', capture: 'draw'}],
    [{type: 'play', card: 'g9'}],
    [{type: 'play', card: 'g6'}],
    [{type: 'play', card: 'g-d4'}],
  ],
  required: ['draw'],
};

const counterRoute: Rehearsal = {
  opening: 'r5',
  hands: [
    ['r-d4', 'r-d2', 'g-d2', 'y5', 'b-dodge'],
    ['r-counter', 'g1', 'y3', 'b6', 'g7'],
    ['g9', 'y1', 'b2', 'g3', 'r4'],
    ['b9', 'y2', 'g6', 'b7', 'r8'],
  ],
  queues: [
    [{type: 'play', card: 'r-d4'}, {type: 'respond', card: 'r-d2', capture: 'counter'}],
    [{type: 'respond', card: 'r-counter'}],
    [],
    [],
  ],
  required: ['counter'],
};

const dodgeRoute: Rehearsal = {
  opening: 'g5',
  hands: [
    ['g-d2', 'g-dodge', 'r5', 'y-ban', 'b5'],
    ['g-counter', 'r1', 'y2', 'b3', 'g4'],
    ['g9', 'r6', 'y7', 'b8', 'g10'],
    ['b9', 'r7', 'y8', 'g6', 'b10'],
  ],
  queues: [
    [{type: 'play', card: 'g-d2'}, {type: 'respond', card: 'g-dodge', capture: 'dodge'}],
    [{type: 'respond', card: 'g-counter'}],
    [],
    [],
  ],
  required: ['dodge'],
};

const killRoute: Rehearsal = {
  opening: 'r5',
  hands: [
    ['r2', 'b5', 'g3', 'y7', 'w-deatheye'],
    ['w-d10', 'r1', 'y2', 'b3', 'g4'],
    ['w-d10', 'r6', 'y8', 'b9', 'g9'],
    ['w-d6', 'r7', 'y5', 'b8', 'g6'],
  ],
  queues: [
    [{type: 'play', card: 'r2'}, {type: 'respond', option: 'take', capture: 'killTake'}, {type: 'save', option: 'deathEye', capture: 'killSave'}],
    [{type: 'play', card: 'w-d10'}, {type: 'color', option: 'G'}],
    [{type: 'respond', card: 'w-d10'}, {type: 'color', option: 'R'}],
    [{type: 'respond', card: 'w-d6'}, {type: 'color', option: 'B'}],
  ],
  required: ['killTake', 'killSave', 'killDone'],
};

let cached: Promise<TutorialScript> | undefined;
export function loadTutorial(): Promise<TutorialScript> {
  return cached ??= Promise.all([
    rehearse(drawRoute), rehearse(counterRoute), rehearse(dodgeRoute), rehearse(killRoute),
  ]).then(([draw, counter, dodge, kill]) => ({
    draw: practice(draw, 'draw'),
    counter: practice(counter, 'counter'),
    dodge: practice(dodge, 'dodge'),
    kill: {
      take: kill.get('killTake')!.view,
      save: kill.get('killSave')!.view,
      done: kill.get('killDone')!.view,
    },
  }));
}
