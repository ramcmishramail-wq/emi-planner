import { useCallback, useEffect, useRef, useState } from 'react';
import { decodeState, defaultState, encodeState, sanitize, type PlannerState } from './planner.ts';

const KEY = 'emi-planner/v1';

function initialState(): PlannerState {
  const defaults = defaultState(new Date());
  const shared = decodeState(window.location.hash.slice(1), defaults);
  if (shared && window.location.hash.length > 1) return shared;
  try {
    const saved = window.localStorage.getItem(KEY);
    return saved ? sanitize(JSON.parse(saved), defaults) : defaults;
  } catch {
    return defaults;
  }
}

export type Update = (change: (state: PlannerState) => PlannerState) => void;

/** The planner's inputs, kept in this browser only. */
export function usePlanner(): {
  state: PlannerState;
  update: Update;
  reset: () => void;
  link: () => string;
} {
  const [state, setState] = useState(initialState);
  const edited = useRef(false);

  useEffect(() => {
    // Opening someone's link must not overwrite your own saved plan until you edit it.
    if (!edited.current) return;
    if (window.location.hash) {
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
    }
    try {
      window.localStorage.setItem(KEY, JSON.stringify(state));
    } catch {
      // Storage can be full or blocked. The planner still works for this visit.
    }
  }, [state]);

  const update = useCallback<Update>((change) => {
    edited.current = true;
    setState(change);
  }, []);
  const reset = useCallback(() => {
    update(() => defaultState(new Date()));
  }, [update]);
  const link = useCallback(
    () => `${window.location.href.split('#')[0]}#${encodeState(state)}`,
    [state],
  );
  return { state, update, reset, link };
}
