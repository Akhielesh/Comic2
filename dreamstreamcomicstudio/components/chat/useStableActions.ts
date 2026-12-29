import { useRef, useState } from 'react';

type Actions = Record<string, (...args: never[]) => unknown>;

/**
 * The same functions on every render, each calling the newest version of itself. An answer streaming in re-renders the
 * chat many times a second; rows, the composer and the chat list are memoized, and a fresh closure would undo that.
 * For event handlers only: never call one while rendering.
 */
export const useStableActions = <T extends Actions>(latest: T): T => {
  const ref = useRef(latest);
  ref.current = latest;
  const [stable] = useState(() => {
    const out: Actions = {};
    for (const key of Object.keys(latest)) out[key] = (...args: never[]) => ref.current[key](...args);
    return out as T;
  });
  return stable;
};
