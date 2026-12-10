import { cardImageKey, type PlayerView } from '../../app';
import { type Opening, type TutorialScript } from './scenario';

export { loadTutorial, type TutorialScript } from './scenario';
export type TutorialStep = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10;
export interface TutorialState {
  step: TutorialStep;
  view: PlayerView;
  selectedId: number | null;
  choosingCarry: boolean;
  saving: boolean;
  opening: Opening;
}
export type TutorialAction =
  | { type: 'inspect' | 'play' | 'carry'; cardId: number }
  | { type: 'next' | 'take' | 'reveal' | 'replay' };

export function initialTutorial(script: TutorialScript): TutorialState {
  return { step: 1, view: script.r2.opening, opening: 'r2', selectedId: null, choosingCarry: false, saving: false };
}

export function tutorialPlayable(state: TutorialState): readonly number[] {
  let faces: readonly string[] = [];
  switch (state.step) {
    case 3: faces = ['r2', 'b5']; break;
    case 4: faces = state.choosingCarry ? ['g3'] : ['w-d6']; break;
    case 5: faces = ['y-d2']; break;
    case 6: faces = ['b-dodge']; break;
    case 7: if (state.saving) faces = ['w-deatheye']; break;
  }
  return state.view.hand.filter(card => faces.includes(cardImageKey(card))).map(card => card.id);
}

export function advanceTutorial(script: TutorialScript, state: TutorialState, action: TutorialAction): TutorialState {
  const route = script[state.opening];
  const next = (step: TutorialStep, view = state.view): TutorialState =>
    ({ ...state, step, view, selectedId: null, choosingCarry: false, saving: false });

  switch (action.type) {
    case 'next':
      switch (state.step) {
        case 1: return next(2);
        case 8: return next(9);
        case 9: return next(10);
        default: return state;
      }
    case 'inspect':
      if (state.step < 2 || state.step > 7 || state.choosingCarry || state.saving ||
        !state.view.hand.some(card => card.id === action.cardId)) return state;
      return { ...state, step: state.step === 2 ? 3 : state.step, selectedId: action.cardId };
    case 'play': {
      if (state.choosingCarry || !tutorialPlayable(state).includes(action.cardId)) return state;
      switch (state.step) {
        case 3: {
          const card = state.view.hand.find(item => item.id === action.cardId)!;
          const opening = cardImageKey(card) === 'r2' ? 'r2' : 'b5';
          return { ...next(4, script[opening].wild), opening };
        }
        case 4: return { ...state, choosingCarry: true, selectedId: action.cardId };
        case 5: return next(6, route.lock);
        case 6: return next(7, route.take);
        default: return state;
      }
    }
    case 'carry':
      return state.choosingCarry && tutorialPlayable(state).includes(action.cardId) ? next(5, route.raise) : state;
    case 'take':
      return state.step === 7 && !state.saving ? { ...next(7, route.save), saving: true } : state;
    case 'reveal':
      return state.saving ? next(8, route.settled) : state;
    case 'replay':
      return state.step === 10 ? initialTutorial(script) : state;
  }
}
