// The person's other Comic Studio comics as a sheet lists them, and the sheets' arrow keys (STY-4's "Use a look from…" and STY-5's "Use this look"):
// newest first, from the comic list App already holds (never fetched again). Kept apart from sourceModel.ts so the
// Library's "Use this look" sheet carries no adoption rules with it.

import type { Project } from '../../../types';
import { isStudioV4Project } from '../../../services/studioDeepLink';
import { coverCandidates } from '../home/homeModel';

/** One of the person's other comics, as the grid shows it. */
export interface SheetComic {
  id: string;
  title: string;
  /** The listing's own cover URL (already signed), when it has one. */
  cover?: string;
  updatedAt: number;
}

/** The person's other Comic Studio comics, newest first (this one left out). Reads only the list App already holds. */
export const comicsForSheet = (projects: readonly Project[] | null | undefined, currentId: string | undefined, max = 60): SheetComic[] =>
  (projects ?? [])
    .filter((p) => p && typeof p.id === 'string' && p.id && p.id !== currentId && isStudioV4Project(p))
    .map((p) => ({ id: p.id, title: (p.name || '').trim() || 'Untitled comic', cover: coverCandidates(p)[0], updatedAt: Number(p.updatedAt) || 0 }))
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, max);

/** Move in a grid of `cols` columns with the arrow keys (mirrored right to left); Home/End go to the ends. */
export const gridStep = (key: string, at: number, count: number, cols: number, rtl: boolean): number | null => {
  if (!count) return null;
  const right = rtl ? -1 : 1;
  switch (key) {
    case 'ArrowRight':
      return Math.min(count - 1, Math.max(0, at + right));
    case 'ArrowLeft':
      return Math.min(count - 1, Math.max(0, at - right));
    case 'ArrowDown':
      return Math.min(count - 1, at + cols);
    case 'ArrowUp':
      return Math.max(0, at - cols);
    case 'Home':
      return 0;
    case 'End':
      return count - 1;
    default:
      return null;
  }
};
