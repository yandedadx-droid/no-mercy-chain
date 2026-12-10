import type { SearchGuide } from './search';
import { encodeState, guide, modelGuide, type ModelWeights } from './model/infer';

export function strengthGuide(weights?: ModelWeights): SearchGuide {
  return {
    prior(view, request) {
      const {policy} = modelGuide(request, view, weights);
      return new Map(request.options.map((option, i) => [option.key, policy[i]]));
    },
    value(view) {
      return guide(encodeState(view), [], weights).value;
    },

    rolloutSamples: 24,
  };
}
