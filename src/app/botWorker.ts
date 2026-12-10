import { configureOpponents, createHeuristicAgent, type Level } from '../ai';
import type { Agent, Card, DecisionRequest, DecisionResponse, GameEvent, PlayerView } from '../engine';

export type BotJob =
  | {kind:'setup'; level?: Level; dealSeed: number}
  | {kind:'observe'; event: GameEvent; seats: PlayerView['seats']; humanSeat: number | null; top: Card}
  | {kind:'decide'; person: number; seed: number; request: DecisionRequest; view: PlayerView};
export interface BotReply {id:number; response?:DecisionResponse; error?:string}

let opponents: ReturnType<typeof configureOpponents> | undefined;
const agents = new Map<number,Agent>();
self.onmessage = async ({data}:MessageEvent<BotJob>) => {
  if (data.kind === 'setup') { opponents = data.level ? configureOpponents(data.level, data.dealSeed) : undefined; return; }
  if (data.kind === 'observe') { opponents?.observe(data.event, data.seats, data.humanSeat, data.top); return; }
  const {person, seed, request, view} = data;
  let agent = agents.get(person);
  if (!agent) {
    agent = opponents ? opponents.agent(person) : createHeuristicAgent({seed});
    agents.set(person, agent);
  }
  let reply:BotReply;
  try { reply = {id:request.id,response:await agent.decide(request,view)}; }
  catch (error) { reply = {id:request.id,error:String(error)}; }
  self.postMessage(reply);
};
