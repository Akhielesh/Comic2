// The back stack's hand-off to App (docs/features/comic-studio.md § Back and the address bar), kept out of the
// back stack itself so the app's first load does not carry it: backStack.ts is in the chunks of the sheets, dialogs and
// readers that use it, and installs itself here when it opens its first layer. Until then no layer of this page load
// exists, so every layer id on the current history entry was left by a reload and is App's to pop.

/** The history-state key the back stack records its layer ids under (backStack.ts). */
export const HISTORY_LAYERS_KEY = 'csLayers';
/** How long a traversal is waited for (popstate) before the waiting side acts anyway. */
export const LEAVE_SETTLE_MS = 800;

export interface LayerHandoff {
  runAbove(opts: { before?: number; force?: boolean }): number | null;
  release(n: number): void;
  mark(): number;
}

let handoff: LayerHandoff | null = null;

/** backStack.ts installs itself as it opens its first layer. */
export const provideLayerHandoff = (h: LayerHandoff): void => {
  handoff = h;
};

/** How many layer entries sit on top of the entry App wrote (the layer ids the current entry records). */
export const layersOnEntry = (): number => {
  try {
    const ids = (window.history.state as Record<string, unknown> | null)?.[HISTORY_LAYERS_KEY];
    return Array.isArray(ids) ? ids.length : 0;
  } catch {
    return 0;
  }
};

/** backStack.ts layerRunAbove: the layer entries on top that App may pop in its traversal (null: wait). */
export const layerRunAbove = (opts: { before?: number; force?: boolean } = {}): number | null =>
  handoff ? handoff.runAbove(opts) : typeof window === 'undefined' ? 0 : layersOnEntry();

/** backStack.ts releaseLayerRun: hand those entries over before App pops them. */
export const releaseLayerRun = (n: number): void => handoff?.release(n);

/** backStack.ts layerMark: how many layers this page load has opened. */
export const layerMark = (): number => (handoff ? handoff.mark() : 0);
