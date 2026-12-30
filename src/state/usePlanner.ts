import { useCallback, useEffect, useRef, useState } from 'react';
import { decodeState, defaultState, encodeState, sanitize, type PlannerState } from './planner.ts';

export const STORAGE_KEY = 'emi-planner/v1';

/** The plan carried by the page's address, if there is one. */
function linkedPlan(): PlannerState | null {
  const text = window.location.hash.slice(1);
  return text ? decodeState(text, defaultState(new Date())) : null;
}

function savedPlan(): PlannerState {
  const defaults = defaultState(new Date());
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    return saved ? sanitize(JSON.parse(saved), defaults) : defaults;
  } catch {
    return defaults;
  }
}

function clearLink(): void {
  if (!window.location.hash) return;
  window.history.replaceState(null, '', window.location.pathname + window.location.search);
}

export type Update = (change: (state: PlannerState) => PlannerState) => void;

/**
 * The planner's inputs, kept in this browser only.
 *
 * A plan opened from a link is a visitor: it can be edited freely, but it never replaces the
 * plan saved on this device unless the user chooses to keep it.
 */
export function usePlanner() {
  const [visiting, setVisiting] = useState(() => linkedPlan() !== null);
  const [state, setState] = useState(() => linkedPlan() ?? savedPlan());
  /** What a reset replaced, until the next edit. */
  const [replaced, setReplaced] = useState<PlannerState | null>(null);
  const edited = useRef(false);

  useEffect(() => {
    // Pasting a link into a tab where the planner is already open does not reload the page.
    const open = (): void => {
      const plan = linkedPlan();
      if (!plan) return;
      setVisiting(true);
      setReplaced(null);
      setState(plan);
    };
    window.addEventListener('hashchange', open);
    return () => window.removeEventListener('hashchange', open);
  }, []);

  useEffect(() => {
    if (visiting || !edited.current) return;
    clearLink();
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Storage can be full or blocked. The planner still works for this visit.
    }
  }, [state, visiting]);

  const update = useCallback<Update>((change) => {
    edited.current = true;
    setReplaced(null);
    setState(change);
  }, []);
  const reset = useCallback(() => {
    edited.current = true;
    setReplaced(state);
    setState(defaultState(new Date()));
  }, [state]);

  const keep = (): void => {
    edited.current = true;
    setVisiting(false);
  };
  const leave = (): void => {
    edited.current = false;
    clearLink();
    setReplaced(null);
    setState(savedPlan());
    setVisiting(false);
  };

  return {
    state,
    update,
    reset,
    undoReset: replaced && (() => update(() => replaced)),
    /** Set while the plan on screen came from a link. */
    visit: visiting ? { keep, leave } : null,
    link: () => `${window.location.href.split('#')[0]}#${encodeState(state)}`,
  };
}
