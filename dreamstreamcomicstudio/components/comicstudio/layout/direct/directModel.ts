// What the Panel sheet says about one panel (VIS-1; docs/features/direct.md). Pure, so a test reads every state.
//
//   free      a page not drawn yet: every pick is the plan, free, nothing to redraw
//   current   drawn, and this panel matches its plan
//   changed   drawn, and this panel's plan changed since (its staleReasons): "N changes · needs a redraw" and Redraw
//             panel N
//   page      drawn, and the page is out of date for a change no panel's record explains (a page drawn before panels
//             were recorded, or its style, lettering or a cast sheet changed): no panel redraw can bring it up to
//             date, so the line points at the page and nothing here spends
//   busy      the page is drawing: the tiles wait
//   held      the page's art is held back by the safety check: picks are free, a panel redraw can't run
// A changed panel whose edges are not checked (panelEditBounds) cannot be redrawn on its own: the line says why and
// "Open the page" leads to marking the area there.

import { isPageStale, type ComicDoc, type Page, type Panel } from '../../../../shared/comic/doc';
import { staleReasons } from '../../../../shared/comic/anchors';
import { panelEditBounds } from '../../../../shared/comic/panelEdit';
import { canServeToOwner } from '../../../../shared/comic/safety';
import { panelReasons } from '../../../../shared/comic/direct/instruction';
import type { StaleReason } from '../../../../shared/comic/anchors';
import type { DirectTab } from '../../../../shared/comic/direct/profile';

export type DirectBarKind = 'free' | 'current' | 'changed' | 'page' | 'busy' | 'held';

export interface DirectBar {
  kind: DirectBarKind;
  /** The state in words (the bar's middle). */
  line: string;
  /** What changed in this panel since it was drawn (changed only). */
  reasons: StaleReason[];
  /** How many changes of this panel the line counts. */
  changes: number;
  /** Redraw panel N can run now. */
  canRedraw: boolean;
  /** Why it can't, when changed (unchecked edges): the editor's own reason. */
  blocked?: string;
  /** Picks are read-only now (the page is drawing). */
  readOnly: boolean;
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

export const isDrawing = (page: Pick<Page, 'render'>): boolean => page.render.status === 'queued' || page.render.status === 'rendering';

export function directBarOf(doc: ComicDoc, page: Page, panel: Panel, opts: { kid?: boolean } = {}): DirectBar {
  const base = { reasons: [] as StaleReason[], changes: 0, canRedraw: false, readOnly: false };
  if (isDrawing(page)) {
    return { ...base, kind: 'busy', readOnly: true, line: opts.kid ? `Page ${page.n} is being drawn. Wait a moment.` : `Page ${page.n} is being drawn. Changes wait until it finishes.` };
  }
  const asset = page.render.asset;
  if (page.render.status !== 'ready' || !asset?.path) {
    return { ...base, kind: 'free', line: opts.kid ? 'Saved. Free.' : 'Saved to the plan · free' };
  }
  if (!canServeToOwner(asset)) {
    return { ...base, kind: 'held', line: `Saved to the plan · free. Page ${page.n}'s drawing is held back by the safety check, so this panel can't be redrawn on its own; redraw the page safer from the board.` };
  }
  const reasons = page.render.parts ? panelReasons(doc, page, panel) : [];
  const changes = reasons.length;
  if (!changes) {
    // Out of date with nothing a panel on the page records to name (drawn before panels were recorded, or a change to
    // the page's style, lettering, continuity or a cast sheet): only drawing the page again shows it. Another panel's
    // own change is that panel's (its sheet offers its redraw), so this panel still matches.
    const onPage = (id?: string) => !!id && page.panels.some((p) => p.id === id);
    const pageWide = isPageStale(doc, page) && (!page.render.parts || !staleReasons(doc, page).some((r) => onPage(r.panelId)));
    if (pageWide) {
      return { ...base, kind: 'page', line: opts.kid ? `Page ${page.n} changed. Draw the page again to see it.` : `Page ${page.n} changed since it was drawn · redraw the page to show it` };
    }
    return { ...base, kind: 'current', line: opts.kid ? 'Drawn.' : 'Drawn · matches the plan' };
  }
  const bounds = panelEditBounds(page, panel.n);
  const line = opts.kid ? 'Changed. Draw it again to see it.' : `Changed since drawn · ${plural(changes, 'change')} · needs a redraw`;
  if (bounds.ok === false) return { ...base, kind: 'changed', line, reasons, changes, canRedraw: false, blocked: bounds.reason };
  return { ...base, kind: 'changed', line, reasons, changes, canRedraw: true };
}

// ── The tab the sheet reopens on (this visit to the studio) ──────────────────

let lastTab: DirectTab = 'camera';
export const lastDirectTab = (): DirectTab => lastTab;
export const rememberDirectTab = (tab: DirectTab): void => {
  lastTab = tab;
};
/** Tests only. */
export const __resetDirectTab = (): void => {
  lastTab = 'camera';
};
