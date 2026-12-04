// Whether the side panel is open or a slim rail where it docks (SH-C1). One choice for the whole Comic Studio (the
// frame around My comics, New comic and Images, and the studio), remembered per viewer in localStorage. Every read and
// write is guarded: a private window, a full quota or blocked storage keeps the choice for this session in memory, so
// the frame and the studio still agree, and nothing throws.

import { useCallback, useState } from 'react';

export const PANEL_PREFERENCE_KEY = 'dreamstream.comic-panel';
/**
 * "Wide desktop": from this width the studio starts with the panel open until the viewer chooses (below, the rail keeps
 * the conversation and the board their room). The frame around My comics, New comic and Images starts open wherever it
 * docks, as it always has (its own minimum, WORKSPACE_NAV_DRAWER_BELOW).
 */
export const PANEL_OPEN_BY_DEFAULT_MIN = 1280;

/** The studio's open panel where it docks (w-56). */
export const STUDIO_PANEL_OPEN_PX = 224;
/** The studio's split (the conversation and the board) keeps at least this much beside the open panel. */
export const STUDIO_SPLIT_BESIDE_PANEL_MIN = 900;

/**
 * Whether the studio's open panel docks beside the split. Where it would leave the split under 900 px (below 1124 px),
 * or on touch below a wide desktop (an iPad held either way), the slim rail stays docked and opening the panel lays it
 * over the studio instead, so the conversation is never crushed. There, a remembered "open" is not restored either.
 */
export const studioPanelDocksOpen = (ff: { width: number; coarse: boolean }): boolean =>
  ff.width - STUDIO_PANEL_OPEN_PX >= STUDIO_SPLIT_BESIDE_PANEL_MIN && (!ff.coarse || ff.width >= PANEL_OPEN_BY_DEFAULT_MIN);

const keyFor = (accountId?: string | null) => (accountId ? `${PANEL_PREFERENCE_KEY}.${accountId}` : PANEL_PREFERENCE_KEY);
/** This session's choices, by key, kept only when storage could not keep them. */
const session = new Map<string, boolean>();

/** The viewer's own choice (open or closed), or null when there is none yet (or storage cannot be read). */
export function readPanelChoice(accountId: string | null | undefined): boolean | null {
  const key = keyFor(accountId);
  // A choice storage could not keep is the latest one.
  const unsaved = session.get(key);
  if (unsaved !== undefined) return unsaved;
  try {
    const stored = window.localStorage.getItem(key);
    if (stored === 'open') return true;
    if (stored === 'closed') return false;
  } catch {
    /* Storage unavailable: no choice. */
  }
  return null;
}

/** The viewer's choice, or the width's default when there is none. */
export function readPanelOpen(accountId: string | null | undefined, width: number, openFrom = PANEL_OPEN_BY_DEFAULT_MIN): boolean {
  return readPanelChoice(accountId) ?? width >= openFrom;
}

export function writePanelOpen(accountId: string | null | undefined, open: boolean): void {
  const key = keyFor(accountId);
  try {
    window.localStorage.setItem(key, open ? 'open' : 'closed');
    session.delete(key);
  } catch {
    // Kept for this session only.
    session.set(key, open);
  }
}

/**
 * The panel's open state for this viewer. Their choice is read once on mount and only `choose` writes it; with no
 * choice, the default follows the current width, so a window widened (or an iPad turned) to a wide desktop opens it.
 */
export function usePanelOpen(accountId: string | null | undefined, width: number, openFrom = PANEL_OPEN_BY_DEFAULT_MIN): [boolean, (open: boolean) => void] {
  const [choice, setChoice] = useState<boolean | null>(() => readPanelChoice(accountId));
  const choose = useCallback(
    (next: boolean) => {
      writePanelOpen(accountId, next);
      setChoice(next);
    },
    [accountId]
  );
  return [choice ?? width >= openFrom, choose];
}

/** Tests: forget this session's in-memory choices. */
export const resetPanelPreferenceForTests = (): void => session.clear();
