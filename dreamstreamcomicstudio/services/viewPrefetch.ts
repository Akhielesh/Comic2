// A view's code, fetched before it is asked for: when a pointer or the focus reaches its link, and one likely next view
// once the page has settled. Static files only, never /api. In the entry chunk: keep it small.

const loaders = new Map<string, () => Promise<unknown>>();

/**
 * App's lazy views register their loader and use the one this returns: the prefetch and the view share one request.
 * A failed one is forgotten, so opening the view asks again and reports it.
 */
export const registerView = <M>(view: string, loader: () => Promise<M>): (() => Promise<M>) => {
  let request: Promise<M> | undefined;
  const shared = () => (request ??= loader().catch((error) => {
    request = undefined;
    throw error;
  }));
  loaders.set(view, shared);
  return shared;
};

export const prefetchView = (view: string): Promise<void> => (loaders.get(view)?.() ?? Promise.resolve()).then(() => undefined, () => undefined);

/** For a link or button that opens `view`. */
export const prefetchProps = (view: string | undefined) => {
  if (!view) return {};
  const fetchIt = () => void prefetchView(view);
  return { onPointerEnter: fetchIt, onFocus: fetchIt, onTouchStart: fetchIt };
};

const NEXT_VIEW: Readonly<Record<string, string>> = { dashboard: 'comicstudio', comicstudio: 'dashboard', images: 'dashboard', settings: 'dashboard' };
export const PREFETCH_SETTLE_MS = 1500;

/** The connection is one to spend on a guess: not metered by choice, not slow. */
const roomForGuess = (): boolean => {
  const net = (navigator as { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
  return !document.hidden && !net?.saveData && !/(^|-)[23]g$/.test(net?.effectiveType ?? '');
};

/** Fetch something once the page has settled and is idle. Returns the way to call it off. */
export const whenSettled = (fetchIt: () => unknown): (() => void) => {
  const timer = setTimeout(() => {
    if (!roomForGuess()) return;
    if (typeof requestIdleCallback === 'function') requestIdleCallback(() => void fetchIt(), { timeout: 3000 });
    else void fetchIt();
  }, PREFETCH_SETTLE_MS);
  return () => clearTimeout(timer);
};

/** The likely next view, once the code of `current` is here and its page has settled. */
export const prefetchIdle = (current: string, signedIn: boolean): (() => void) => {
  const next = current === 'home' ? (signedIn ? 'dashboard' : undefined) : NEXT_VIEW[current];
  if (!next) return () => undefined;
  let callOff: (() => void) | undefined;
  let left = false;
  void prefetchView(current).then(() => {
    if (!left) callOff = whenSettled(() => prefetchView(next));
  });
  return () => {
    left = true;
    callOff?.();
  };
};
