import type { AbortSignal, Agent, CoinAction, DecisionRequest, DecisionResponse, PlayerView } from '../engine';

export class HumanAgent implements Agent {
  private pending?: { id: number; resolve: (response: DecisionResponse) => void };
  constructor(
    private publish: (request: DecisionRequest | null, view?: PlayerView) => void,
    readonly pollCoin: (view: PlayerView) => CoinAction | null = () => null,
  ) {}

  decide(request: DecisionRequest, view: PlayerView, signal?: AbortSignal): Promise<DecisionResponse> {
    return new Promise((resolve, reject) => {
      const aborted = () => new DOMException('对局已中止', 'AbortError');
      if (signal?.aborted) return reject(aborted());
      if (this.pending) return reject(new Error('已有待处理的决策'));
      const coin = this.pollCoin(view);
      if (coin) return resolve({coin});
      const clear = () => {
        this.pending = undefined;
        signal?.removeEventListener('abort', onAbort);
        this.publish(null);
      };
      const onAbort = () => { clear(); reject(aborted()); };
      signal?.addEventListener('abort', onAbort);
      this.pending = { id: request.id, resolve: reply => { clear(); resolve(reply); } };
      this.publish(request, view);
    });
  }

  answer(id: number, reply: DecisionResponse) {
    if (!this.pending || this.pending.id !== id) return false;
    this.pending.resolve(reply);
    return true;
  }
}
