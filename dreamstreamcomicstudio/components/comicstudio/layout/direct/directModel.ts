// What the Panel sheet says about one panel (VIS-1; docs/features/direct.md). Pure, so a test reads every state.
//
//   free      a page not drawn yet: every pick is the plan, free, nothing to redraw
//   current   drawn, and this panel matches its plan
//   changed   drawn, and this panel's plan changed since (its staleReasons): "N changes · needs a redraw" and Redraw
//             panel N; when the page is also out of date beyond its panels (redrawMeta pageWideStale), the line says
//             before the spend that the page stays out of date until it is redrawn whole
//   page      drawn, this panel matches its plan, and the page is out of date for a change no panel redraw can draw
//             (its style, lettering, continuity or a cast sheet changed, or a drawing made before the page-wide record
//             with no panel change left to name): the line points at the page and nothing here spends. While another
//             panel of an older drawing has its own change, that change is that panel's and this panel reads current.
//   busy      the page is drawing: the tiles wait
//   held      the page's art is held back by the safety check: picks are free, a panel redraw can't run
// A changed panel whose edges are not checked (panelEditBounds) cannot be redrawn on its own: the line says why and
// "Open the page" leads to marking the area there.

import type { ComicDoc, Page, Panel } from '../../../../shared/comic/doc';
import { panelEditBounds } from '../../../../shared/comic/panelEdit';
import { canServeToOwner } from '../../../../shared/comic/safety';
import { panelReasons } from '../../../../shared/comic/direct/instruction';
import { drawnBeforePageRecord, pageStaysStale, pageWideStale } from '../../../../shared/comic/direct/redrawMeta';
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
  /** The page stays out of date after this panel's redraw: something beyond its panels changed (changed only). */
  pageToo: boolean;
  /** Why it can't, when changed (unchecked edges): the editor's own reason. */
  blocked?: string;
  /** Picks are read-only now (the page is drawing). */
  readOnly: boolean;
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

export const isDrawing = (page: Pick<Page, 'render'>): boolean => page.render.status === 'queued' || page.render.status === 'rendering';

export function directBarOf(doc: ComicDoc, page: Page, panel: Panel, opts: { kid?: boolean } = {}): DirectBar {
  const base = { reasons: [] as StaleReason[], changes: 0, canRedraw: false, pageToo: false, readOnly: false };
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
  // Out of date for something no panel redraw draws (drawn before the page-wide record, or a change to the page's
  // style, lettering, continuity or a cast sheet): only drawing the page again brings it up to date. Another panel's
  // own change is that panel's (its sheet offers its redraw), so this panel still matches.
  const pageToo = pageStaysStale(doc, page);
  if (!changes) {
    if (pageWideStale(doc, page)) {
      // A drawing made before the page-wide record with nothing left to name per panel (its panels were redrawn, or
      // something beyond them moved): only a redraw of the whole page brings it up to date.
      if (drawnBeforePageRecord(page)) {
        return { ...base, kind: 'page', line: opts.kid ? `Draw page ${page.n} again to bring it all up to date.` : `Page ${page.n} stays out of date until it’s redrawn whole · drawn before changes were recorded panel by panel` };
      }
      return { ...base, kind: 'page', line: opts.kid ? `Page ${page.n} changed. Draw the page again to see it.` : `Page ${page.n} changed since it was drawn · redraw the page to show it` };
    }
    return { ...base, kind: 'current', line: opts.kid ? 'Drawn.' : 'Drawn · matches the plan' };
  }
  const bounds = panelEditBounds(page, panel.n);
  // Said before the spend: this panel's redraw draws its change, and the page still reads out of date after it.
  const line = opts.kid
    ? 'Changed. Draw it again to see it.'
    : `Changed since drawn · ${plural(changes, 'change')} · needs a redraw${pageToo ? ` · page ${page.n} stays out of date until it’s redrawn whole` : ''}`;
  if (bounds.ok === false) return { ...base, kind: 'changed', line, reasons, changes, canRedraw: false, pageToo, blocked: bounds.reason };
  return { ...base, kind: 'changed', line, reasons, changes, canRedraw: true, pageToo };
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
