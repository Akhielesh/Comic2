import React from 'react';
import { loadPageAgain } from './newVersion';

const LAZY_IMPORT_RETRY_KEY = 'dreamstream_lazy_import_retry';
const RETRY_AFTER_MS = 600;

/** The browser could not fetch the code (offline, or a newer version replaced the files), as each browser words it. */
export const isChunkLoadFailure = (error: unknown): boolean =>
  error instanceof Error &&
  /dynamically imported module|importing a module script failed|chunkloaderror|loading chunk|unable to preload css/i.test(error.message);

const retryFlag = (action: 'get' | 'set' | 'clear'): boolean => {
  try {
    if (action === 'set') sessionStorage.setItem(LAZY_IMPORT_RETRY_KEY, '1');
    else if (action === 'clear') sessionStorage.removeItem(LAZY_IMPORT_RETRY_KEY);
    else return sessionStorage.getItem(LAZY_IMPORT_RETRY_KEY) === '1';
  } catch {
    // Storage can be off; then there is no reload on its own either.
    return true;
  }
  return false;
};

let viewShown = false;
/** A view is on screen: from here the page never reloads by itself, since that could drop work in progress. */
export const noteViewShown = (): void => void (viewShown = true);

const load = async <M>(importer: () => Promise<M>, again: boolean): Promise<M> => {
  try {
    const module = await importer();
    retryFlag('clear');
    return module;
  } catch (error) {
    if (!isChunkLoadFailure(error)) throw error;
    // Still opening the page: an old copy of it asks for files that are gone. One reload brings the current one.
    if (!viewShown && !retryFlag('get')) {
      retryFlag('set');
      loadPageAgain();
      return new Promise<M>(() => undefined);
    }
    if (!again) throw error;
    await new Promise((resolve) => setTimeout(resolve, RETRY_AFTER_MS));
    return load(importer, false);
  }
};

export const lazyImportWithRetry = <T extends React.ComponentType<any>>(importer: () => Promise<{ default: T }>): React.LazyExoticComponent<T> =>
  React.lazy(() => load(importer, true));

/**
 * Code fetched before its button is pressed. `read` draws it in the same frame once it is here; until then the nearest
 * Suspense waits. A fetch that failed ahead of time is forgotten, so the press asks again.
 */
export const codeAhead = <M>(importer: () => Promise<M>) => {
  let here: M | undefined;
  let request: Promise<M> | undefined;
  let wanted = false;
  const ask = () => (request ??= load(importer, true).then((module) => (here = module), (error: unknown) => {
    if (!wanted) request = undefined;
    throw error;
  }));
  return {
    fetch: (): Promise<void> => ask().then(() => undefined, () => undefined),
    read: (): M => {
      if (here) return here;
      wanted = true;
      return React.use(ask());
    }
  };
};
