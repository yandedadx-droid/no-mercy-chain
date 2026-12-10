import { version } from '../../package.json';
import {
  createGame, EVENT_DATA_VERSION, eventForSeat, eventLogFields, type EventDataVersion, type Agent, type CoinAction, type DecisionRequest,
  type DecisionResponse, type GameEvent, type RulesConfig, type PlayerView,
} from '../engine';
import { describeEvent, type LogEntry } from './eventLog';

export interface LogConfig {
  seed: number;
  players: number;

  firstSeat: number | null;
  rules: RulesConfig;
  bots: 'standard' | 'random';
  autoplay: boolean;
}

export function createTable(config: {players: number; seed: number; firstSeat?: number | null; rules?: Partial<RulesConfig>}) {
  const {players, seed, firstSeat, rules} = config;
  return createGame({players, seed, rules, firstSeat: firstSeat ?? undefined, humanSeat: 0,
    names: Array.from({length: players}, (_, i) => i ? '电脑 ' + i : '你')});
}

type LogDecision = {seat: number; person: number; afterEvents: number} & (
  | {type: DecisionRequest['type']; id: number; reply: DecisionResponse}
  | {type: 'pollCoin'; poll: number; reply: CoinAction}
);

export interface GameLog {
  version: 'nomercy-log/1';
  gameVersion: string;
  eventDataVersion?: EventDataVersion;
  createdAt: string;
  config: LogConfig;
  decisions: LogDecision[];
  events: LogEntry[];
  status: 'finished' | 'unfinished';
  result: PlayerView['result'];
}

export function publicEntry(event: GameEvent, view: PlayerView, version: EventDataVersion = EVENT_DATA_VERSION): LogEntry {
  const visible = eventForSeat(event, null);
  return {event: visible, text: describeEvent(visible, view),
    ...eventLogFields(visible, view, version)};
}

export class GameRecorder {
  private readonly decisions: LogDecision[] = [];
  private readonly events: LogEntry[] = [];

  constructor(private readonly config: LogConfig) {}

  record(event: GameEvent, view: PlayerView) {
    this.events.push(publicEntry(event, view));
  }

  wrap(agent: Agent, person: number): Agent {
    let poll = 0;
    return {
      decide: async (request, view, signal) => {
        const reply = await agent.decide(request, view, signal);
        const {type, id, seat} = request;
        this.decisions.push({type, id, seat, person, afterEvents: this.events.length, reply});
        return reply;
      },
      pollCoin: view => {
        poll++;
        const reply = agent.pollCoin?.(view) ?? null;
        if (reply) this.decisions.push({type: 'pollCoin', poll, seat: view.seat!, person, afterEvents: this.events.length, reply});
        return reply;
      },
    };
  }

  export(): GameLog {
    const last = this.events.at(-1)?.event;
    const result = last?.type === 'gameOver' ? last.result : null;
    return structuredClone({version: 'nomercy-log/1', gameVersion: version, eventDataVersion: EVENT_DATA_VERSION, createdAt: new Date().toISOString(),
      config: this.config, decisions: this.decisions, events: this.events, status: result ? 'finished' : 'unfinished', result});
  }
}
