// What the history entry this page load began on said about itself. App pops the entries a reload left behind (sheets,
// panels: services/appHistory.ts) before a view that is loaded on demand can look at them, so App notes the entry in the
// first load, and the view asks for its own part as it opens.
let state: Record<string, unknown> | null = null;

/** App calls this as it loads. A call and not a side effect of the import: a build may move an import that only has those. */
export const noteBootEntry = (): void => { state = window.history.state; };

/** The part of the first entry's state kept under `key`. Asking changes nothing: React may throw a first render away. */
export const bootStateOf = (key: string): unknown => state?.[key];

/** The view is on screen: from now on it opens as anybody opens it, not as that entry said. */
export const forgetBootEntry = (): void => { state = null; };
