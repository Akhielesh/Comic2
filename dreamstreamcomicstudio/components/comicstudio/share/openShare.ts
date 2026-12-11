// Open the studio's Share sheet from anywhere (a card, a chip, a board clip): a window event the mounted Share button
// listens for (share/ShareButton.tsx). Tiny on purpose, so a caller never pulls the sheet's code into its own chunk.

export const OPEN_SHARE_EVENT = 'ds:open-share';

/** Where the sheet opens: 'extras' unfolds the Extras row (PUB-4), from a board's Extras clip. */
export type ShareSheetSection = 'extras';

export const openShareSheet = (section?: ShareSheetSection): void => {
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(OPEN_SHARE_EVENT, { detail: section ? { section } : undefined }));
};

/** The section an open request asked for, if any. */
export const shareSectionOf = (event: Event): ShareSheetSection | undefined => {
  const section = (event as CustomEvent<{ section?: unknown } | undefined>).detail?.section;
  return section === 'extras' ? section : undefined;
};
