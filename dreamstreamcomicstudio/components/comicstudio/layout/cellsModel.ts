// Drawn to the layout, the client's words (LAY-2; docs/features/page-compositions.md § Drawn to the layout). Pure, so the
// states are tested without a screen:
//
//   • the page's notice after a drawing into cells: ok says nothing; loose names the tightest panel ("Panel 2 is cropped
//     tight · Reframe", free, gone once that panel is reframed or the cuts are edited by hand); off says the page didn't
//     follow its layout and offers "Keep it as drawn" (free: the guide's cuts cleared, the page stays one picture) or
//     "Redraw to the layout" (the person's direct ask, priced);
//   • "Make panels editable" (free, for everyone): when it shows, and why it waits;
//   • the re-crop's fit words in the Layout sheet ("Fits the drawing" / "Needs a redraw to fit").
//
// Composed pages are behind COMIC_COMPOSED_PAGES (composedPagesOn): the notice and the re-crop never show without it.
// "Make panels editable" is not a composed-page feature and shows for everyone.

import { artModeOf, type ComicDoc, type Page } from '../../../shared/comic/doc';
import { guideVerdictOf, RECROP_KEEP } from '../../../shared/comic/composition/cells';
import { composedPagesOn } from '../../../shared/comic/composition/family';
import type { DocOp } from '../../../shared/comic/ops';
import { canServeToOwner } from '../../../shared/comic/safety';

const drawingNow = (page: Pick<Page, 'render'>): boolean => page.render.status === 'queued' || page.render.status === 'rendering';

// ── Make panels editable ─────────────────────────────────────────────────────────────────────────────────────────

export const MAKE_EDITABLE = 'Make panels editable';

export interface MakeEditableView {
  /** Shown but waiting (the page is drawing). */
  disabled: boolean;
  /** Why it waits (the item's title and screen-reader description). */
  reason?: string;
  /** What it does, for a tooltip: "Free. The page looks the same; Undo puts it back as one picture." */
  hint: string;
}

const EDITABLE_HINT = 'Free. The page looks the same; Undo puts it back as one picture.';

/**
 * Whether "Make panels editable" shows for a page: a drawn page (a drawing the owner may see) shown as one picture, with
 * panels in its plan, in a book that isn't handmade. While the page draws it shows, waiting. The server's own refusals
 * (server/src/comic/actions/panels.ts) are the same, so a tap here is never refused for a reason the button hid.
 */
export function makeEditableView(doc: Pick<ComicDoc, 'handmade'>, page: Page | undefined): MakeEditableView | null {
  if (!page || doc.handmade || !page.panels.length) return null;
  const asset = page.render.asset;
  if (!asset?.path || !canServeToOwner(asset) || artModeOf(page) === 'panels') return null;
  if (drawingNow(page)) return { disabled: true, reason: `Page ${page.n} is drawing — make its panels editable when it's done.`, hint: EDITABLE_HINT };
  if (page.render.status !== 'ready') return null;
  return { disabled: false, hint: EDITABLE_HINT };
}

// ── The page's notice after a drawing into cells ─────────────────────────────────────────────────────────────────

export type CellsNoticeView =
  | {
      kind: 'loose';
      /** The tightest panel. */
      panelId: string;
      panelN: number;
      text: string;
      action: string;
    }
  | {
      kind: 'off';
      text: string;
      detail: string;
      keep: string;
      redraw: string;
    };

/**
 * The notice a page shows after its drawing into cells (cuts by 'guide'), or null: ok, not composed for this person,
 * drawing now, or already answered (the loose panel reframed, the off page kept as drawn or redrawn).
 */
export function cellsNoticeView(page: Page | undefined, caps: { composedPages?: boolean } | null | undefined): CellsNoticeView | null {
  if (!page || !composedPagesOn(caps) || drawingNow(page)) return null;
  const verdict = guideVerdictOf(page);
  if (!verdict || verdict.status === 'ok') return null;
  if (verdict.status === 'off') {
    // Off leaves the page as drawn; a page in frames again (made editable by hand) has moved on.
    if (artModeOf(page) === 'panels') return null;
    return {
      kind: 'off',
      text: `Page ${page.n} didn't follow its layout.`,
      detail: "It's shown as drawn, and nothing more was spent.",
      keep: 'Keep it as drawn',
      redraw: 'Redraw to the layout'
    };
  }
  if (artModeOf(page) !== 'panels' || !verdict.panel) return null;
  const panel = page.panels[verdict.panel - 1];
  // Reframed already (a crop of its own): the person has answered it.
  if (!panel || panel.frame?.fit) return null;
  return { kind: 'loose', panelId: panel.id, panelN: verdict.panel, text: `Panel ${verdict.panel} is cropped tight.`, action: 'Reframe' };
}

/** "Keep it as drawn": the guide's cuts cleared on this drawing (path-guarded; Undo puts them back). Free. */
export const keepAsDrawnOps = (page: Page): DocOp[] => {
  const path = page.render.asset?.path;
  return path ? [{ op: 'page_cuts', pageId: page.id, path, cuts: null }] : [];
};

// ── Re-crop words ─────────────────────────────────────────────────────────────────────────────────────────────────

export type RecropWord = 'Fits the drawing' | 'Needs a redraw to fit';

/** The words for a re-crop's least kept share of the drawing (composition/cells.ts recropKeep). */
export const recropWord = (keep: number): RecropWord => (keep >= RECROP_KEEP ? 'Fits the drawing' : 'Needs a redraw to fit');
