// The open file as its adapter gives it: loading, ready, or one plain reason why not. Another file, a password or "Try
// again" starts over; what was loaded before is let go of.
import { useCallback, useEffect, useState } from 'react';
import { ReaderError, type OpenFile, type ReaderAdapter } from '../../services/reader/types';
import { loadAdapter } from './registry';

export type DocumentState = { at: 'loading'; done: number | null } | { at: 'ready'; adapter: ReaderAdapter<unknown>; doc: unknown } | { at: 'trouble'; error: ReaderError };

const asTrouble = (error: unknown): ReaderError => {
  if (error instanceof ReaderError) return error;
  const known = error as { trouble?: ReaderError['trouble']; say?: string } | null;
  return known?.trouble ? new ReaderError(known.trouble, known.say) : new ReaderError('failed');
};

export const useDocument = (file: OpenFile): { state: DocumentState; again: (password?: string) => void; fail: () => void } => {
  const [turn, setTurn] = useState<{ n: number; password?: string }>({ n: 0 });
  const [state, setState] = useState<DocumentState>({ at: 'loading', done: null });
  useEffect(() => {
    const stop = new AbortController();
    const { signal } = stop;
    let letGo: (() => void) | null = null;
    setState({ at: 'loading', done: null });
    void (async () => {
      try {
        const adapter = await loadAdapter(file.kind);
        if (signal.aborted) return;
        const doc = await adapter.load(file, {
          signal,
          progress: (done) => !signal.aborted && setState((was) => (was.at === 'loading' ? { at: 'loading', done } : was)),
          ...(turn.password === undefined ? {} : { password: turn.password })
        });
        letGo = () => adapter.dispose(doc);
        if (signal.aborted) return letGo();
        setState({ at: 'ready', adapter, doc });
      } catch (error) {
        if (signal.aborted) return;
        // What is known about a file nobody can draw is said by whoever looked into it.
        const trouble = asTrouble(error);
        setState({ at: 'trouble', error: trouble.trouble === 'unsupported' && !trouble.say && file.say ? new ReaderError('unsupported', file.say) : trouble });
      }
    })();
    return () => {
      stop.abort();
      // After the page itself is gone: it may still take its own things down.
      if (letGo) setTimeout(letGo, 0);
    };
  }, [file, turn]);
  return {
    state,
    again: useCallback((password?: string) => setTurn((t) => ({ n: t.n + 1, ...(password === undefined ? {} : { password }) })), []),
    fail: useCallback(() => setState({ at: 'trouble', error: new ReaderError('failed') }), [])
  };
};
