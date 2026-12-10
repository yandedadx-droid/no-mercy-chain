import { parseArgs } from 'node:util';
import { createAgent, createHeuristicAgent, createRandomAgent, isLevel, seatPersonality } from '../src/ai';
import { PublicCardHistory } from '../src/ai/publicCards';
import { assertInvariants, createGame, eventForSeat, runGame, type Agent } from '../src/engine';

const { values } = parseArgs({ options: {
  games: { type: 'string', default: '200' }, players: { type: 'string', default: '4' },
  seed: { type: 'string', default: '1' }, policy: { type: 'string', default: 'heuristic' },
} });
function integer(name: 'games' | 'players' | 'seed', min: number, max: number) {
  const raw = values[name]!;
  const value = Number(raw);
  if (!raw.trim() || !Number.isSafeInteger(value) || value < min || value > max) {
    throw new Error(`--${name} 须为 ${min} 到 ${max} 之间的整数`);
  }
  return value;
}
const games = integer('games', 1, 2 ** 32);
const players = integer('players', 3, 6);
const seed = integer('seed', 0, 0xffffffff);
const policy = values.policy;
if (!isLevel(policy) && !['heuristic', 'random', 'mixed'].includes(policy!)) throw new Error('--policy 需要合法的难度或旧版策略名');

function summary(samples: number[]) {
  samples.sort((a, b) => a - b);
  const n = samples.length;
  return {
    average: samples.reduce((sum, value) => sum + value, 0) / n,
    median: (samples[Math.floor((n - 1) / 2)] + samples[Math.floor(n / 2)]) / 2,
    p90: samples[Math.ceil(0.9 * n) - 1], p95: samples[Math.ceil(0.95 * n) - 1], max: samples[n - 1],
  };
}

const endings = { emptyHand: 0, lastAlive: 0, turnCap: 0 };
const eliminationSources = { chain: 0, backlash: 0, duel: 0 };
const eliminatedPerGame: number[] = [], turns: number[] = [], durations: number[] = [];
const seatWins = Array<number>(players).fill(0);
type DigitCounts = Record<0 | 7 | 10, number>;
const numberByDigit: DigitCounts = {0: 0, 7: 0, 10: 0};
const funByGame: Array<{
  seed: number;
  chains: number;
  longestChain: number;
  killMoments: number;
  legends: number;
  mercyUses: number;
  betsPlaced: number;
  coinUses: number;
  numberEffects: DigitCounts;
  turns: number;
  leadChanges: number;
}> = [];
let activations = 0, duels = 0, lethalDuels = 0;
let mercyUses = 0, betsPlaced = 0, checkedEvents = 0;
const decisionMs: number[] = [];
const gameLongestChains: number[] = [];
const gameLongestPassRuns: number[] = [];
let tiedGames = 0, chains = 0, killMoments = 0, legends = 0, leadChanges = 0;
for (let index = 0; index < games; index++) {
  const history = policy === 'expert' || policy === 'master' ? new PublicCardHistory() : undefined;
  const gameSeed = (seed + index) >>> 0;
  const start = performance.now();
  const state = createGame({ seed: gameSeed, players, humanSeat: null });
  const agents = Array.from({ length: players }, (_, seat): Agent => {
    const botSeed = ((gameSeed ^ 0xa5a5a5a5) + seat * 0x9e3779b9) >>> 0;
    const bot = isLevel(policy) ? createAgent(policy, botSeed, seatPersonality(gameSeed, seat), history?.current)
      : policy === 'heuristic' || (policy === 'mixed' && seat === 0)
      ? createHeuristicAgent({ seed: botSeed }) : createRandomAgent(botSeed);
    return { pollCoin: bot.pollCoin, async decide(req, view, signal) {
      const before = performance.now();
      const reply = await bot.decide(req, view, signal);
      decisionMs.push(performance.now() - before);
      return reply;
    } };
  });
  let backlashTarget: number | null = null;
  let longestChain = 0, passRun = 0, longestPassRun = 0, previousLeader: number | undefined;
  let gameChains = 0, gameKillMoments = 0, gameLegends = 0;
  let gameMercyUses = 0, gameBetsPlaced = 0, gameLeadChanges = 0;
  const gameNumberEffects: DigitCounts = {0: 0, 7: 0, 10: 0};
  const result = await runGame(state, { agents, onEvent(event, snapshot) {
    if (history) history.observe(eventForSeat(event, null), snapshot.discardPile.at(-1));
    assertInvariants(snapshot);
    const coins = snapshot.persons.reduce((sum, p) => sum + p.coins + Number(p.bet !== null),
      snapshot.publicPool + snapshot.evilPot);
    if (coins !== players) throw Error(`硬币守恒失败：种子 ${gameSeed}，事件 ${event.type}，总数 ${coins}`);
    checkedEvents++;
    if (event.type === 'chainStarted') {
      chains++;
      gameChains++;
    }
    if (event.type === 'passed') longestPassRun = Math.max(longestPassRun, ++passRun);
    if (event.type === 'cardPlayed') passRun = 0;
    if (snapshot.chain) longestChain = Math.max(longestChain, snapshot.chain.steps.length);
    if (event.type === 'killMoment') {
      killMoments++;
      gameKillMoments++;
    }
    if (event.type === 'saveRevealed' || (event.type === 'cardPlayed' &&
        (event.card.kind === 'lastStand' || event.card.kind === 'deathEye'))) {
      legends++;
      gameLegends++;
    }

    if (event.type === 'turnStarted' || event.type === 'gameOver') {
      const alive = snapshot.seats.filter(s => s.alive);
      const least = Math.min(...alive.map(s => s.hand.length));
      const leaders = alive.filter(s => s.hand.length === least);
      if (leaders.length === 1) {
        const person = leaders[0].person;
        if (previousLeader !== undefined && previousLeader !== person) {
          leadChanges++;
          gameLeadChanges++;
        }
        previousLeader = person;
      }
    }
    if (event.type === 'numberActivated') {
      activations++;
      numberByDigit[event.digit]++;
      gameNumberEffects[event.digit]++;
    }
    if (event.type === 'duelStarted') duels++;
    if (event.type === 'mercyUsed') {
      mercyUses++;
      gameMercyUses++;
    }
    if (event.type === 'betPlaced') {
      betsPlaced++;
      gameBetsPlaced++;
    }
    if (event.type === 'backlash') backlashTarget = event.to;
    if (event.type === 'chainStarted' || event.type === 'duelStarted' || event.type === 'chainEnded') backlashTarget = null;
    if (event.type === 'eliminated') {
      const duel = snapshot.coinEvent?.kind === 'duel';
      if (duel) lethalDuels++;
      eliminationSources[event.seat === backlashTarget ? 'backlash' : duel ? 'duel' : 'chain']++;
    }
  } });
  durations.push(performance.now() - start);
  assertInvariants(state);
  turns.push(result.normalTurns);
  gameLongestChains.push(longestChain);
  gameLongestPassRuns.push(longestPassRun);
  funByGame.push({
    seed: gameSeed,
    chains: gameChains,
    longestChain,
    killMoments: gameKillMoments,
    legends: gameLegends,
    mercyUses: gameMercyUses,
    betsPlaced: gameBetsPlaced,
    coinUses: gameMercyUses + gameBetsPlaced,
    numberEffects: {...gameNumberEffects},
    turns: result.normalTurns,
    leadChanges: gameLeadChanges,
  });
  endings[result.reason]++;
  eliminatedPerGame.push(state.eliminationOrder.length);
  if (result.winners.length > 1) tiedGames++;
  for (const winner of result.winners) seatWins[winner]++;
}

const decisionTime = summary(decisionMs);
console.log(JSON.stringify({
  games, players, seed, policy, normalTurns: summary(turns), endings, eliminatedPerGame,
  numbers: { activations, activationsPerGame: activations / games, byDigit: {...numberByDigit}, duels, lethalDuels, lethalRatio: duels ? lethalDuels / duels : 0 },
  coins: { mercyUses, betsPlaced, mercyPerGame: mercyUses / games, betsPerGame: betsPlaced / games, checkedEvents },
  eliminationSources, tiedGames, seatWins, seatWinRates: seatWins.map(count => count / games),
  gameMs: summary(durations), decisionMs: decisionTime, maxDecisionMs: decisionTime.max,
  fun: {chains, longestChain: summary(gameLongestChains), longestPassRun: summary(gameLongestPassRuns),
    killMoments, legends, leadChanges, byGame: funByGame},
}));
