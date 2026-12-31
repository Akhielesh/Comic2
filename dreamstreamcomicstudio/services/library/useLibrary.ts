import { useEffect, useSyncExternalStore } from 'react';
import { library, type LibraryState } from './store';

/** The shelf, live. Reads it once it is needed and not known yet; coming back to a page is `useRefreshWhenStale`'s job. */
export const useLibrary = (): LibraryState => {
  const state = useSyncExternalStore(library.subscribe, library.state, library.state);
  useEffect(() => {
    void library.ensure();
  }, [state.owner]);
  return state;
};
