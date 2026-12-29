// Mail and calendar read the person's own account, so they load here and never reach the shared tile cache.
import { useCallback, useEffect, useState } from 'react';
import { describeReadError, type TileFailure } from '../../../../services/board/tileFailure';

export type Connected<T> =
  | { phase: 'loading'; since: number }
  | { phase: 'disconnected' }
  | { phase: 'failed'; failure: TileFailure }
  | { phase: 'ready'; data: T };

/** `load` returns null when the account is not connected. Reads on mount and when asked, never on a clock. */
export const useConnected = <T,>(load: () => Promise<T | null>, key: string): { state: Connected<T>; reload: () => void } => {
  const [state, setState] = useState<Connected<T>>(() => ({ phase: 'loading', since: Date.now() }));
  const [round, setRound] = useState(0);
  useEffect(() => {
    let wanted = true;
    setState({ phase: 'loading', since: Date.now() });
    load().then(
      (data) => wanted && setState(data === null ? { phase: 'disconnected' } : { phase: 'ready', data }),
      (cause: unknown) => wanted && setState({ phase: 'failed', failure: describeReadError(cause, navigator.onLine !== false) })
    );
    return () => {
      wanted = false;
    };
    // `load` is made new on every render; `key` says when it really asks something else.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, round]);
  return { state, reload: useCallback(() => setRound((r) => r + 1), []) };
};
