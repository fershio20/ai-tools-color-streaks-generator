import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * State with undo/redo. Rapid changes (dragging a slider) are grouped:
 * a history step is committed after the value has been still for `idleMs`.
 */
export function useHistory<T>(initial: () => T, idleMs = 350) {
  const [state, setState] = useState(initial);
  const past = useRef<T[]>([]);
  const future = useRef<T[]>([]);
  const committed = useRef(state);
  const fromHistory = useRef(false);
  const [, bump] = useState(0);

  useEffect(() => {
    if (fromHistory.current) {
      fromHistory.current = false;
      committed.current = state;
      bump((n) => n + 1);
      return;
    }
    if (state === committed.current) return;
    const id = window.setTimeout(() => {
      past.current.push(committed.current);
      if (past.current.length > 100) past.current.shift();
      future.current = [];
      committed.current = state;
      bump((n) => n + 1);
    }, idleMs);
    return () => window.clearTimeout(id);
  }, [state, idleMs]);

  const undo = useCallback(() => {
    if (state !== committed.current) {
      // uncommitted edit in flight: step back to the last committed value
      future.current.push(state);
      fromHistory.current = true;
      setState(committed.current);
      return;
    }
    const prev = past.current.pop();
    if (prev === undefined) return;
    future.current.push(committed.current);
    fromHistory.current = true;
    setState(prev);
  }, [state]);

  const redo = useCallback(() => {
    const next = future.current.pop();
    if (next === undefined) return;
    past.current.push(committed.current);
    fromHistory.current = true;
    setState(next);
  }, []);

  return {
    state,
    setState,
    undo,
    redo,
    canUndo: past.current.length > 0 || state !== committed.current,
    canRedo: future.current.length > 0,
  };
}
