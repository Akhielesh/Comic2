// Looks whose own sample drawing is bundled with the app. THE list to extend: a look named here shows its real drawing
// on every surface at once (the gallery, the composer's Style panel, the chat cards); a look that is not shows its
// colours and its words, never a stand-in picture.
//
// To add one:
//   1. put two copies of the same drawing in public/assets/looks/: `<look id>-480.webp` and `<look id>-960.webp`
//      (480 and 960 pixels wide, quality about 78);
//   2. add a line below with the 960 copy's own size in pixels: 'cozy-anime': { width: 960, height: 800 }.
// The gallery shows every sample at 6:5, so a drawing near that shape is shown whole; `focus` says which part to keep of
// one that is not. lookFiles.test.ts checks that the files exist, are the size given, and that none is left out.
//
// The six looks of shared/comic/sampleLooks.ts are not listed: their two sample pages are in public/assets/comic-sample/.

import type { LookSize } from './lookSources';

export interface LookFileEntry extends LookSize {
  /** The part a crop keeps, as CSS object-position ("50% 20%"). The middle when absent. */
  focus?: string;
}

export const LOOK_ROOT = '/assets/looks';
export const LOOK_WIDTHS = [480, 960] as const;

export const LOOK_FILES: Readonly<Record<string, LookFileEntry>> = {};

export const lookFileUrl = (presetId: string, width: (typeof LOOK_WIDTHS)[number]): string => `${LOOK_ROOT}/${presetId}-${width}.webp`;
