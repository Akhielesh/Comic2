// Who sees which Panel sheet (VIS-1; docs/features/direct.md). Pure; UI only: it never changes a price, a rating or
// what is sent to a model.
//
// kidsControlsOf is LAY's layoutAudienceOf (shared/comic/composition/audience.ts): an account ceiling of PG or below
// (under 13, or not known), a kids book (isKidsAudience), a young creator, or a comic set to the simple voice where the
// simple voices are on. One rule for big-picture layouts and big-picture controls; a test pins that they agree.

import type { StudioCaps } from '../capabilities.js';
import type { ComicDoc } from '../doc.js';
import { layoutAudienceOf, type LayoutCaps } from '../composition/audience.js';

/** VIS-5 adds Words: the lettering style tried on this page, per-speaker bubbles, text size. */
export type DirectTab = 'camera' | 'mood' | 'people' | 'words' | 'fix';

export interface ControlsProfile {
  /** 'big': three tabs of big pictures (Camera, Faces, Light) and a Magic row; 'full': every control. */
  variant: 'big' | 'full';
  tabs: readonly DirectTab[];
  /** Most tiles in one row (the grid never goes wider). */
  perRow: number;
  /** The smallest tile, in px. */
  target: number;
  /** Lens, mood scope, the 3 × 3 stage, what they hold and "Add someone". */
  lens: boolean;
  scope: boolean;
  stage: boolean;
  /** Keyboard shortcuts (1-9 shots, Shift+1-6 angles, M, [ and ]) on fine pointers. */
  keys: boolean;
}

/** Big-picture controls: the same people LAY gives big-picture layouts to. */
export const kidsControlsOf = (doc: Pick<ComicDoc, 'brief' | 'format'> & { settings?: Pick<ComicDoc['settings'], 'voice'> }, caps?: LayoutCaps): boolean =>
  layoutAudienceOf(doc, caps);

export type FormFactorLike = { widthClass?: 'compact' | 'medium' | 'expanded' | string; coarse?: boolean };

export function controlsProfile(
  caps: Partial<Pick<StudioCaps, 'ratingCeiling' | 'youngCreator' | 'simple'>> | null | undefined,
  doc: Pick<ComicDoc, 'brief' | 'format'> & { settings?: Pick<ComicDoc['settings'], 'voice'> },
  ff: FormFactorLike = {}
): ControlsProfile {
  const compact = ff.widthClass === 'compact';
  if (kidsControlsOf(doc, caps)) {
    return { variant: 'big', tabs: ['camera', 'people', 'mood', 'words'], perRow: compact ? 3 : 4, target: 56, lens: false, scope: false, stage: false, keys: false };
  }
  return { variant: 'full', tabs: ['camera', 'mood', 'people', 'words', 'fix'], perRow: compact ? 4 : 5, target: ff.coarse ? 56 : 44, lens: true, scope: true, stage: true, keys: !ff.coarse };
}
