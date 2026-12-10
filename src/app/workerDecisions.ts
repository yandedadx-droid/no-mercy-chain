import type { Level } from '../ai';
import type { Agent, Card, DecisionResponse, GameEvent, PlayerView } from '../engine';
import type { BotJob, BotReply } from './botWorker';

export class WorkerDecisions {
  private readonly worker = new Worker(new URL('./botWorker.ts',import.meta.url),{type:'module'});
  private failure?: Error;
  private readonly pending = new Map<number,{resolve:(response:DecisionResponse)=>void;reject:(error:Error)=>void}>();
  constructor(setup: {level?: Level; dealSeed: number}) {
    this.worker.postMessage({kind:'setup', ...setup} satisfies BotJob);
    this.worker.onmessage = ({data}:MessageEvent<BotReply>) => {
      const job = this.pending.get(data.id);
      if (!job) return;
      this.pending.delete(data.id);
      if (data.response) job.resolve(data.response);
      else job.reject(new Error(data.error));
    };
    this.worker.onerror = event => this.close(new Error(event.message));
    this.worker.onmessageerror = () => this.close(new Error('Invalid worker message'));
  }
  observe(event: GameEvent, seats: PlayerView['seats'], humanSeat: number | null, top: Card) {
    if (!this.failure) this.worker.postMessage({kind:'observe', event, seats, humanSeat, top} satisfies BotJob);
  }
  agent(person:number,seed:number,local:Agent):Agent {
    return {pollCoin:local.pollCoin,decide:(request,view,signal) => {
      if (this.failure) return Promise.reject(this.failure);
      if (signal?.aborted) return Promise.reject(new DOMException('Aborted','AbortError'));
      return new Promise<DecisionResponse>((resolve,reject) => {
        this.pending.set(request.id,{resolve,reject});
        this.worker.postMessage({kind:'decide',person,seed,request,view} satisfies BotJob);
      });
    }};
  }
  close(reason:Error = new DOMException('Aborted','AbortError')) {
    if (this.failure) return;
    this.failure = reason;
    this.worker.terminate();
    for (const job of this.pending.values()) job.reject(reason);
    this.pending.clear();
  }
}
