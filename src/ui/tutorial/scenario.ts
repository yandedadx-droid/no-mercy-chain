import {
  buildDeck, cardImageKey, createGame, runGame, toPlayerView,
  type Agent, type DecisionRequest, type PlayerView,
} from '../../engine';
import type { CardKey } from '../cardAssets';

export type Opening = 'r2' | 'b5';
type Point = 'opening' | 'wild' | 'raise' | 'lock' | 'take' | 'save' | 'settled';
type Route = Readonly<Record<Point, PlayerView>>;
export type TutorialScript = Readonly<Record<Opening, Route>>;

const hands: readonly (readonly CardKey[])[] = [
  ['r2', 'b5', 'w-d6', 'g3', 'y-d2', 'b-dodge', 'w-deatheye'],
  ['r9', 'b9', 'w-d10', 'y0', 'y1', 'y2', 'y3'],
  ['g9', 'g6', 'b-dodge', 'w-d10', 'b1', 'w-parry4', 'y4'],
  ['g1', 'g-d4', 'b-ban', 'w-parry8', 'r-dodge', 'y5', 'y6'],
];

function dealOrder(): number[] {
  const remaining = buildDeck();
  const faces = [...hands[0].flatMap((_, index) => hands.map(hand => hand[index])), 'r5'];
  const dealt = faces.map(face => {
    const index = remaining.findIndex(card => cardImageKey(card) === face);
    if (index < 0) throw Error(`Missing physical tutorial card: ${face}`);
    return remaining.splice(index, 1)[0].id;
  });
  return [...dealt, ...remaining.map(card => card.id)];
}

type Move = {
  type: 'play' | 'respond'; card: CardKey; carry?: CardKey; point?: Point;
} | {
  type: 'respond' | 'save' | 'color'; option: string; point?: Point;
};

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

async function rehearse(opening: Opening): Promise<Route> {
  const queues: Move[][] = [
    [
      { type: 'play', card: opening, point: 'opening' },
      { type: 'play', card: 'w-d6', carry: 'g3', point: 'wild' },
      { type: 'respond', card: 'y-d2', point: 'raise' },
      { type: 'respond', card: 'b-dodge', point: 'lock' },
      { type: 'respond', option: 'take', point: 'take' },
      { type: 'save', option: 'deathEye', point: 'save' },
    ],
    [
      { type: 'play', card: opening === 'r2' ? 'r9' : 'b9' },
      { type: 'respond', option: 'take' }, { type: 'respond', card: 'w-d10' }, { type: 'color', option: 'B' }, { type: 'respond', option: 'take' },
    ],
    [
      { type: 'play', card: 'g9' }, { type: 'play', card: 'g6' }, { type: 'respond', card: 'b-dodge' },
      { type: 'play', card: 'w-d10', carry: 'b1' }, { type: 'respond', card: 'w-parry4' }, { type: 'color', option: 'R' },
    ],
    [
      { type: 'play', card: 'g1' }, { type: 'play', card: 'g-d4' }, { type: 'respond', card: 'b-ban' },
      { type: 'respond', card: 'w-parry8' }, { type: 'color', option: 'R' }, { type: 'respond', card: 'r-dodge' },
    ],
  ];
  const points = new Map<Point, PlayerView>();
  const agents: Agent[] = queues.map(queue => ({
    async decide(request, view) {
      const move = queue.shift();
      if (!move) throw Error(`Unexpected tutorial request: ${request.seat} ${request.type}`);
      if (move.point) points.set(move.point, view);
      return { optionKey: resolveMove(move, request, view) };
    },
  }));

  const game = createGame({
    players: hands.length, firstSeat: 0, seed: 20, rules: { handSize: hands[0].length }, deckOrder: dealOrder(),
    names: ['You', 'CPU 1', 'CPU 2', 'CPU 3'],
  });
  const stop = new AbortController();
  try {
    await runGame(game, { agents, signal: stop.signal, onEvent(event, snapshot) {
      if (event.type === 'turnStarted' && points.has('save')) {
        points.set('settled', toPlayerView(snapshot, 0));
        stop.abort();
      }
    } });
  } catch (error) {
    if (!stop.signal.aborted) throw error;
  }
  const at = (point: Point) => {
    const view = points.get(point);
    if (!view) throw Error(`Tutorial ended before ${point}`);
    return view;
  };
  return {
    opening: at('opening'), wild: at('wild'), raise: at('raise'), lock: at('lock'),
    take: at('take'), save: at('save'), settled: at('settled'),
  };
}

let cached: Promise<TutorialScript> | undefined;
export function loadTutorial(): Promise<TutorialScript> {
  return cached ??= Promise.all([rehearse('r2'), rehearse('b5')]).then(([r2, b5]) => ({ r2, b5 }));
}
