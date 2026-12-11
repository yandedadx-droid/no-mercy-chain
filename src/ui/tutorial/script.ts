import { cardImageKey } from '../../app';
import type { Card } from '../../app';
import { chapterAt, tutorialChapters, type ChapterId, type PracticeId } from './chapters';
import type { PracticeScene, TutorialScript } from './scenario';

export { loadTutorial, type TutorialScript } from './scenario';

export type TutorialFeedback = 'none' | 'wrong' | 'done';
export type KillPhase = 'take' | 'save' | 'done';

export interface TutorialState {
  chapter: ChapterId;
  completed: readonly ChapterId[];
  feedback: TutorialFeedback;
  wrongFace: string | null;
  killPhase: KillPhase;
}

export type TutorialAction =
  | { type: 'go'; chapter: number }
  | { type: 'prev' | 'next' }
  | { type: 'practice'; cardId: number }
  | { type: 'take' | 'reveal' };

export function initialTutorial(): TutorialState {
  return {chapter: 1, completed: [], feedback: 'none', wrongFace: null, killPhase: 'take'};
}

function chapterId(value: number): ChapterId {
  return chapterAt(value).id;
}

function go(state: TutorialState, chapter: ChapterId): TutorialState {
  const done = state.completed.includes(chapter);
  return {
    ...state, chapter, feedback: 'none', wrongFace: null,
    killPhase: chapter === 15 ? (done ? 'done' : 'take') : 'take',
  };
}

export function practiceScene(script: TutorialScript, practice: PracticeId | undefined): PracticeScene | null {
  return practice === 'draw' || practice === 'counter' || practice === 'dodge' ? script[practice] : null;
}

export function tutorialPlayable(state: TutorialState, script: TutorialScript): readonly number[] {
  return practiceScene(script, chapterAt(state.chapter).practice)?.legal ?? [];
}

export function advanceTutorial(script: TutorialScript, state: TutorialState, action: TutorialAction): TutorialState {
  switch (action.type) {
    case 'go':
      return go(state, chapterId(action.chapter));
    case 'prev':
      return go(state, chapterId(state.chapter - 1));
    case 'next':
      return go(state, chapterId(state.chapter + 1));
    case 'practice': {
      const scene = practiceScene(script, chapterAt(state.chapter).practice);
      if (!scene || state.completed.includes(state.chapter)) return state;
      const picked = scene.view.hand.find(card => card.id === action.cardId);
      if (scene.legal.includes(action.cardId)) {
        return {
          ...state, feedback: 'done', wrongFace: null,
          completed: [...state.completed, state.chapter].sort((a, b) => a - b) as ChapterId[],
        };
      }
      return {...state, feedback: 'wrong', wrongFace: picked ? cardImageKey(picked as Card) : null};
    }
    case 'take':
      return state.chapter === 15 && state.killPhase === 'take'
        ? {...state, killPhase: 'save', feedback: 'none', wrongFace: null}
        : state;
    case 'reveal':
      return state.chapter === 15 && state.killPhase === 'save'
        ? {
          ...state, killPhase: 'done', feedback: 'done', wrongFace: null,
          completed: [...state.completed, 15].sort((a, b) => a - b) as ChapterId[],
        }
        : state;
  }
}

export function killView(script: TutorialScript, phase: KillPhase) {
  return phase === 'take' ? script.kill.take : phase === 'save' ? script.kill.save : script.kill.done;
}

export const chapterCount = tutorialChapters.length;
