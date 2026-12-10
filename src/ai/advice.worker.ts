import { rankSearchAdvice } from './searchAdvice';
import type {
  AdviceWorkerError, AdviceWorkerRequest, AdviceWorkerResponse,
} from './adviceWorkerProtocol';

interface AdviceWorkerScope {
  onmessage: ((event: {readonly data: AdviceWorkerRequest}) => void) | null;
  postMessage(message: AdviceWorkerResponse | AdviceWorkerError): void;
}

const scope = globalThis as unknown as AdviceWorkerScope;

scope.onmessage = event => {
  const {id, view, request, options} = event.data;
  try {

    const remaining = options.deadlineAt - Date.now();
    if (remaining <= 0) {
      scope.postMessage({id, error: 'advice worker deadline expired'});
      return;
    }
    scope.postMessage({
      id,
      scores: rankSearchAdvice(view, request, {
        seed: options.seed,
        samples: options.samples,
        timeBudgetMs: Math.min(options.budgetMs, remaining),
        publicCards: options.publicCards,
      }),
    });
  } catch (error) {
    scope.postMessage({id, error: error instanceof Error ? error.message : String(error)});
  }
};
