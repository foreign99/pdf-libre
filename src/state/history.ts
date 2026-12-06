import { type DocState, createEmptyDocState } from './doc-state';
import { type DocAction, docReducer } from './reducer';

export interface HistoryState {
  past: DocState[];
  present: DocState;
  future: DocState[];
}

export type HistoryAction =
  | DocAction
  | { type: 'UNDO' }
  | { type: 'REDO' };

const MAX_HISTORY = 50;

export function createInitialHistory(): HistoryState {
  return {
    past: [],
    present: createEmptyDocState(),
    future: [],
  };
}

export function historyReducer(state: HistoryState, action: HistoryAction): HistoryState {
  if (action.type === 'UNDO') {
    if (state.past.length === 0) return state;
    const previous = state.past[state.past.length - 1];
    return {
      past: state.past.slice(0, -1),
      present: previous,
      future: [state.present, ...state.future].slice(0, MAX_HISTORY),
    };
  }

  if (action.type === 'REDO') {
    if (state.future.length === 0) return state;
    const next = state.future[0];
    return {
      past: [...state.past, state.present].slice(-MAX_HISTORY),
      present: next,
      future: state.future.slice(1),
    };
  }

  // Scrub deleted/wiped signatures from every snapshot so Undo can never resurrect them
  if (action.type === 'REMOVE_SIGNATURE' || action.type === 'WIPE_SIGNATURES') {
    const scrub = (s: DocState): DocState => docReducer(s, action);
    return {
      past: state.past.map(scrub),
      present: scrub(state.present),
      future: state.future.map(scrub),
    };
  }

  const nextPresent = docReducer(state.present, action);
  if (nextPresent === state.present) return state;

  if (action.type === 'HYDRATE_SIGNATURES') {
    return { ...state, present: nextPresent };
  }
  if (
    action.type === 'CLEAR_DOCUMENT' ||
    (action.type === 'ADD_SOURCE' && state.present.pages.length === 0)
  ) {
    return { past: [], present: nextPresent, future: [] };
  }

  return {
    past: [...state.past, state.present].slice(-MAX_HISTORY),
    present: nextPresent,
    future: [],
  };
}
