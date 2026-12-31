// The Redraw tray (VIS-2; docs/features/direct.md § The Redraw tray). Pure, so every state is tested without a screen.
//
// redrawTray reads every drawn page that is out of date (staleReasons: what changed since it was drawn) and turns it
// into the smallest paid jobs that bring it up to date:
//   - every change to one panel is ONE job: fix_panel mode 'redraw' with the words and picks VIS-1 compiles from those
//     changes (instruction.ts), priced from panelFixJobs, the list the server prices it from;
//   - a page becomes one page job (render_pages for that page, force) when three or more of its panels changed and the
//     page job is cheaper, when it is out of date beyond its panels (redrawMeta pageWideStale: style, lettering,
//     continuity, a sheet drawn again), when a changed panel has no checked edges (a panel can't be redrawn alone), or
//     when its drawing predates the per-panel record (what changed can't be told);
//   - a drawing made before the page-wide record (every comic drawn before VIS-1: parts per panel, no `page`) still gets
//     its panels' own jobs; each says before the spend that the page keeps reading out of date until it is redrawn
//     whole (pageStays: a panel redraw can't certify what it can't see).
// A panel job that draws the person's picks is a directed redraw: its quote carries the longer page check (owner
// decision 15, panelJobUsd `directed`), as the server's re-quote of the same action does.
// Quotes come only from the shared price book (estimateDocJobs, quoteRenderPages): the server re-quotes the same lists,
// so the price a button shows is the price the gate names.
//
// Spending: one item tapped is the person's direct ask (it starts at once and states its cost; the server's balance
// check, budget and a fresher price still stop it). "Redraw all" asks for ONE Approve in the tray when it is two or more
// jobs, past the big-spend line or under confirm 'always' (trayApproveReason). The comic's budget is the server's to
// pass: the run takes only the jobs that fit under it, and a job past it meets the server's budget gate, its one Approve
// in the chat (trayRunPlan).
//
// The board's own reading (boardTray) also lists the pages redrawTray has no reason for: a new look, another layout or a
// character picture drawn again puts a page out of date without a panel to name. When every page has a picture and only
// whole pages are left (changedPagesOffer), the board sells them as ONE action at the chat's own quote (quoteRenderPages,
// overfull pages held back), never as the sum of the pages' prices: a character picture they share is paid for once.
//
// Keep the old drawing (keepOldDrawingOps) is free: the exact inverses of this visit's picks on that item's panels, from
// the studio's undo stack. Changes made before this visit can't be reverted exactly (parts are fingerprints), so it is
// offered only where the revert makes the item current.

import { confirmPolicyFor, isPageStale, type ComicDoc, type Page } from '../doc.js';
import { applyOps, type DocOp, type SpendAction } from '../ops.js';
import type { PriceBook } from '../modelLock.js';
import { staleReasons, type StaleReason } from '../anchors.js';
import { panelEditBounds } from '../panelEdit.js';
import { panelFixJobs } from '../panelFix.js';
import { estimateDocJobs, quoteRenderPages } from '../plan.js';
import { canServeToOwner } from '../safety.js';
import { REDRAW_CHANGED } from '../chipPolicy.js';
import { compactOps } from '../undo.js';
import { compileChangeInstruction, redrawPicks } from './instruction.js';
import { pageStaysStale, pageWideStale } from './redrawMeta.js';
import { lightLayersOn } from './light.js';
import { everyPageHasPicture, pageChanged } from './pictured.js';
import { pinsRegion, sayingPins, spotInstruction, spotLines } from './pins.js';

const round4 = (n: number) => Math.round(n * 10_000) / 10_000;
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
const listOf = (words: readonly (string | number)[]): string =>
  words.length <= 1 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;

/** "2, 5 and 9", "1 to 6 and 8 to 12": three pages in a row or more are said as one stretch. */
const listNs = (ns: readonly number[]): string => {
  const runs: number[][] = [];
  for (const n of ns) {
    const last = runs[runs.length - 1];
    if (last && n === last[last.length - 1] + 1) last.push(n);
    else runs.push([n]);
  }
  return listOf(runs.flatMap((r): (string | number)[] => (r.length > 2 ? [`${r[0]} to ${r[r.length - 1]}`] : r)));
};

/** Why a page is one page job instead of its panels' own ('pins': pinned spots in more than one panel, one page edit). */
export type TrayPageWhy = 'cheaper' | 'page' | 'unchecked' | 'legacy' | 'pins';

export interface TrayItem {
  /** `${pageId}:${panelId}` for a panel job, `${pageId}:page` for a page job. */
  id: string;
  pageId: string;
  pageN: number;
  kind: 'panel' | 'page';
  /** The panels this job draws (a page job: the changed ones it covers). */
  panelIds: string[];
  panelNs: number[];
  /** What changed, in words: "Panel 2: the shot, the mood". */
  reasons: string[];
  /** How many changes it draws. */
  changes: number;
  /** A light filter stands in for this panel's mood until it is redrawn. */
  light: boolean;
  /** A page job: why. */
  why?: TrayPageWhy;
  /** A panel job on a page drawn before the page-wide record: the page keeps reading out of date after it (said first). */
  pageStays?: boolean;
  /** VIS-3: the page's pins this job draws (numbered spots; cleared when it lands). */
  pinIds?: string[];
  /** VIS-3: the job is only the pinned spots (a fix of the drawing as it is, nothing in the plan changed). */
  pinsOnly?: true;
  /** VIS-3, a page job: the page's pins with words that wait for it (a fix now would be drawn over; after it, each pin
   *  is on an earlier drawing until it is kept or moved). */
  pinsWait?: number;
  /** The one paid action this item sends (its quote bound). */
  action: SpendAction;
  usd: number;
}

export interface RedrawTray {
  items: TrayItem[];
  /** Drawn pages with changes that are drawing right now (their changes wait). */
  busy: { pageId: string; n: number }[];
  /** Changes waiting in all items. */
  changes: number;
  /** Page numbers with something waiting, ascending. */
  pageNs: number[];
  /** "Redraw all": the items' summed quote. */
  usd: number;
}

export interface TrayOptions {
  byok: boolean;
  prices?: PriceBook;
  /** Only these pages (the page editor shows its own page's items). */
  pageIds?: readonly string[];
}

const drawnAndServable = (page: Page): boolean =>
  page.render.status === 'ready' && !!page.render.asset?.path && canServeToOwner(page.render.asset);

const busy = (page: Page): boolean => page.render.status === 'queued' || page.render.status === 'rendering';

/** "Panel 2: the shot, the mood" per panel, then the page-wide reasons as written. */
export const reasonWords = (reasons: readonly StaleReason[]): string[] => {
  const byPanel = new Map<number, string[]>();
  const rest: string[] = [];
  for (const r of reasons) {
    if (typeof r.panel === 'number') {
      const words = r.text.replace(/^Panel \d+:\s*/, '');
      const list = byPanel.get(r.panel) ?? [];
      if (!list.includes(words)) list.push(words);
      byPanel.set(r.panel, list);
    } else if (!rest.includes(r.text)) rest.push(r.text);
  }
  const panels = [...byPanel.entries()]
    .sort(([a], [b]) => a - b)
    .map(([n, words]) => (words.length === 1 && /is new$/.test(words[0]) ? words[0] : `Panel ${n}: ${words.join(', ')}`));
  return [...panels, ...rest];
};

/**
 * One page edit that fixes pinned spots (edit_page with `pins`): a pinned fix is a directed one (owner decision 15), so
 * its quote carries the longer page check, as the server's re-quote of the same action does.
 */
export const pinEditUsd = (doc: ComicDoc, o: Pick<TrayOptions, 'byok' | 'prices'>): number =>
  estimateDocJobs(doc, [{ kind: 'edit', count: 1, label: 'page edit' }], { byok: o.byok, ...(o.prices ? { prices: o.prices } : {}), directedCheck: true }).usd;

/** "Pin 1: make the hat red" per pin with words. */
const pinReasons = (page: Page, pinIds: readonly string[]): string[] => spotLines(page, pinIds).map((l) => l.replace(/^Spot (\d+)(?: \(panel \d+\))?: /, 'Pin $1: ').replace(/\.$/, ''));

/** The page's own price for one fresh take (the same quote "Redraw page" sends). */
export const pageJobUsd = (doc: ComicDoc, pageId: string, o: Pick<TrayOptions, 'byok' | 'prices'>): number =>
  quoteRenderPages(doc, {
    pageIds: [pageId],
    force: true,
    byok: o.byok,
    tier: doc.settings.quality,
    ...(doc.settings.imageModelOverride ? { modelOverride: doc.settings.imageModelOverride } : {}),
    ...(o.prices ? { prices: o.prices } : {})
  }).usd;

/**
 * One panel redraw on this comic's model (the Panel sheet's Redraw prices the same list). `directed`: it draws the
 * person's picks (fix_panel mode 'redraw' with picks), so its page check is the longer one (owner decision 15) and the
 * quote carries it, exactly as the server's re-quote of that action does.
 */
export const panelJobUsd = (doc: ComicDoc, o: Pick<TrayOptions, 'byok' | 'prices'>, directed = false): number =>
  estimateDocJobs(doc, panelFixJobs(), { byok: o.byok, ...(o.prices ? { prices: o.prices } : {}), ...(directed ? { directedCheck: true } : {}) }).usd;

const pageItem = (doc: ComicDoc, page: Page, reasons: StaleReason[], why: TrayPageWhy, o: TrayOptions): TrayItem => {
  const usd = pageJobUsd(doc, page.id, o);
  const panelIds = [...new Set(reasons.map((r) => r.panelId).filter((id): id is string => !!id && page.panels.some((p) => p.id === id)))];
  const panelNs = panelIds.map((id) => page.panels.find((p) => p.id === id)!.n).sort((a, b) => a - b);
  const words = reasons.length ? reasonWords(reasons) : [`Page ${page.n} changed since it was drawn`];
  return {
    id: `${page.id}:page`,
    pageId: page.id,
    pageN: page.n,
    kind: 'page',
    panelIds,
    panelNs,
    reasons: words,
    changes: Math.max(1, reasons.length),
    light: panelIds.some((id) => lightLayersOn(page, id).length > 0),
    why,
    action: { type: 'render_pages', pageIds: [page.id], force: true, quotedUsd: usd },
    usd
  };
};

/**
 * The page's pinned spots as one job: all in one checkable panel, that panel's fix (fix_panel 'fix', the area around
 * the pins inside the panel); else one edit of the page (edit_page, the area around them all).
 */
const pinItem = (doc: ComicDoc, page: Page, pinIds: string[], o: TrayOptions, panelUsd: number): TrayItem => {
  const pins = sayingPins(page, pinIds);
  const panelIds = [...new Set(pins.map((p) => p.panelId))];
  const panel = panelIds.length === 1 && panelIds[0] ? page.panels.find((p) => p.id === panelIds[0]) : undefined;
  const bounds = panel ? panelEditBounds(page, panel.n) : undefined;
  const instruction = spotInstruction(page, pinIds);
  const reasons = pinReasons(page, pinIds);
  if (panel && bounds?.ok === true) {
    const region = pinsRegion(page, pinIds, bounds.box);
    return {
      id: `${page.id}:${panel.id}`,
      pageId: page.id,
      pageN: page.n,
      kind: 'panel',
      panelIds: [panel.id],
      panelNs: [panel.n],
      reasons,
      changes: pins.length,
      light: false,
      pinIds,
      pinsOnly: true,
      action: { type: 'fix_panel', pageId: page.id, panelId: panel.id, mode: 'fix', instruction, ...(region ? { region } : {}), pins: pinIds, quotedUsd: panelUsd },
      usd: panelUsd
    };
  }
  const usd = pinEditUsd(doc, o);
  const region = pinsRegion(page, pinIds);
  const inPanels = page.panels.filter((p) => panelIds.includes(p.id));
  return {
    id: `${page.id}:pins`,
    pageId: page.id,
    pageN: page.n,
    kind: 'page',
    panelIds: inPanels.map((p) => p.id),
    panelNs: inPanels.map((p) => p.n).sort((a, b) => a - b),
    reasons,
    changes: pins.length,
    light: false,
    why: 'pins',
    pinIds,
    pinsOnly: true,
    action: { type: 'edit_page', pageId: page.id, instruction, ...(region ? { region } : {}), pins: pinIds, quotedUsd: usd },
    usd
  };
};

/** The tray's items for the comic as it stands (pure). */
export function redrawTray(doc: ComicDoc, o: TrayOptions): RedrawTray {
  const items: TrayItem[] = [];
  const busyPages: RedrawTray['busy'] = [];
  const only = o.pageIds ? new Set(o.pageIds) : null;
  let panelUsd: number | null = null;
  let directedUsd: number | null = null;
  const onePanel = (directed = true) => (directed ? (directedUsd ??= panelJobUsd(doc, o, true)) : (panelUsd ??= panelJobUsd(doc, o)));
  for (const page of [...doc.pages].sort((a, b) => a.n - b.n)) {
    if (only && !only.has(page.id)) continue;
    if (!page.render.asset?.path) continue;
    const reasons = page.render.parts ? staleReasons(doc, page) : [];
    const legacy = !page.render.parts && isPageStale(doc, page);
    // VIS-3: the pins with words wait here too (a pin nobody said anything for is never sent).
    const pinned = sayingPins(page);
    if (!reasons.length && !legacy && !pinned.length) continue;
    if (busy(page)) {
      busyPages.push({ pageId: page.id, n: page.n });
      continue;
    }
    // Held back by the safety check, or not ready: the board's own "Redraw safer" speaks for it.
    if (!drawnAndServable(page)) continue;
    // Pins a panel redraw below takes along (the rest become their own fix after the page's changes).
    const folded = new Set<string>();
    const stale = reasons.length > 0 || legacy;
    // A whole-page redraw draws the page afresh: a fix of its pins now would be drawn over, so they wait for it.
    let pageJob: TrayItem | null = null;
    if (legacy) items.push((pageJob = pageItem(doc, page, [], 'legacy', o)));
    else if (stale && pageWideStale(doc, page)) items.push((pageJob = pageItem(doc, page, reasons, 'page', o)));
    else if (stale) {
      const changed = page.panels.filter((p) => reasons.some((r) => r.panelId === p.id)).sort((a, b) => a.n - b.n);
      let whole = false;
      if (changed.some((p) => panelEditBounds(page, p.n).ok === false)) {
        items.push((pageJob = pageItem(doc, page, reasons, 'unchecked', o)));
        whole = true;
      } else if (changed.length >= 3) {
        const pageUsd = pageJobUsd(doc, page.id, o);
        if (pageUsd < changed.length * onePanel()) {
          items.push((pageJob = pageItem(doc, page, reasons, 'cheaper', o)));
          whole = true;
        }
      }
      // Drawn before the page-wide record: each panel's own change is still its job, and the page keeps reading out of date.
      const stays = pageStaysStale(doc, page);
      for (const panel of whole ? [] : changed) {
        const own = reasons.filter((r) => r.panelId === panel.id);
        const picks = redrawPicks(doc, page, panel, own);
        // The panel's pins ride its redraw: one job draws the plan's changes and the spots (numbered on the page).
        const pinIds = pinned.filter((p) => p.panelId === panel.id).map((p) => p.id);
        pinIds.forEach((id) => folded.add(id));
        const usd = onePanel(picks.length > 0 || pinIds.length > 0);
        const instruction = compileChangeInstruction(doc, page, panel, own);
        items.push({
          id: `${page.id}:${panel.id}`,
          pageId: page.id,
          pageN: page.n,
          kind: 'panel',
          panelIds: [panel.id],
          panelNs: [panel.n],
          reasons: [...reasonWords(own), ...pinReasons(page, pinIds)],
          changes: own.length + pinIds.length,
          light: own.some((r) => r.part === 'mood') && lightLayersOn(page, panel.id).length > 0,
          ...(stays ? { pageStays: true } : {}),
          ...(pinIds.length ? { pinIds } : {}),
          action: {
            type: 'fix_panel',
            pageId: page.id,
            panelId: panel.id,
            mode: 'redraw',
            instruction: pinIds.length ? `${instruction} ${spotLines(page, pinIds).join(' ')}`.slice(0, 2000) : instruction,
            ...(picks.length ? { picks } : {}),
            ...(pinIds.length ? { pins: pinIds } : {}),
            quotedUsd: usd
          },
          usd
        });
      }
    }
    const rest = pinned.filter((p) => !folded.has(p.id));
    if (rest.length && pageJob) pageJob.pinsWait = rest.length;
    else if (rest.length) items.push(pinItem(doc, page, rest.map((p) => p.id), o, onePanel(true)));
  }
  const pageNs = [...new Set(items.map((i) => i.pageN))].sort((a, b) => a - b);
  return {
    items,
    busy: busyPages,
    changes: items.reduce((n, i) => n + i.changes, 0),
    pageNs,
    usd: round4(items.reduce((sum, i) => sum + i.usd, 0))
  };
}

/**
 * The tray as the board reads it: redrawTray, and one page job for each page that is out of date with no reason of its
 * own (the look, the layout, a character picture drawn again). Pins on such a page wait for its new drawing.
 */
export function boardTray(doc: ComicDoc, o: TrayOptions): RedrawTray {
  const tray = redrawTray(doc, o);
  const told = new Set(tray.items.filter((i) => !i.pinsOnly).map((i) => i.pageId));
  const only = o.pageIds ? new Set(o.pageIds) : null;
  const untold = doc.pages.filter((p) => !told.has(p.id) && (!only || only.has(p.id)) && pageChanged(doc, p));
  if (!untold.length) return tray;
  const redrawn = new Set(untold.map((p) => p.id));
  const items = [
    ...tray.items.filter((i) => !redrawn.has(i.pageId)),
    ...untold.map((p) => {
      const pins = sayingPins(p).length;
      return { ...pageItem(doc, p, [], 'page', o), ...(pins ? { pinsWait: pins } : {}) };
    })
  ].sort((a, b) => a.pageN - b.pageN);
  return {
    items,
    busy: tray.busy,
    changes: items.reduce((n, i) => n + i.changes, 0),
    pageNs: [...new Set(items.map((i) => i.pageN))],
    usd: round4(items.reduce((sum, i) => sum + i.usd, 0))
  };
}

/** The board's one button for a book whose pages are all drawn and changed since. */
export interface ChangedPagesOffer {
  /** The one action it sends: the chat's own, with the price it shows. */
  action: Extract<SpendAction, { type: 'render_pages' }>;
  usd: number;
  /** The pages it draws (page.n), ascending, and their ids. */
  pageNs: number[];
  pageIds: string[];
  /** The pages that changed (page.n), ascending: with the ones left out because their words do not fit. */
  changedNs: number[];
  /** The other pages it draws (page.n), ascending: their last drawing failed, or the safety check holds it back. */
  againNs: number[];
  /** Character pictures it draws first (they are in the price). */
  sheets: number;
}

/**
 * The changed pages as one job, or null while something else is the way: a page has no picture yet, one page alone is
 * left to draw, or a panel can be drawn again on its own (cheaper than its page). The price is the chat's
 * (quoteRenderPages, as "Draw all pages" is quoted): pages whose words do not fit are left out, a page whose last drawing
 * failed or is held back by the safety check comes along, and a picture the pages share is counted once. The cover is
 * never in it. `tray`: the board's own reading, when the caller has it.
 */
export function changedPagesOffer(doc: ComicDoc, o: Pick<TrayOptions, 'byok' | 'prices'>, tray: RedrawTray = boardTray(doc, o)): ChangedPagesOffer | null {
  if (!everyPageHasPicture(doc)) return null;
  const jobs = tray.items.filter((i) => !i.pinsOnly);
  if (!jobs.length || jobs.some((i) => i.kind === 'panel')) return null;
  const quote = quoteRenderPages(doc, {
    byok: o.byok,
    tier: doc.settings.quality,
    modelOverride: doc.settings.imageModelOverride,
    holdBack: {},
    ...(o.prices ? { prices: o.prices } : {})
  });
  if (!quote.pageIds.length) return null;
  // Never a page that changed and would silently be left behind.
  const covered = new Set([...quote.pageIds, ...(quote.heldBackIds ?? [])]);
  if (covered.size < 2 || jobs.some((i) => !covered.has(i.pageId))) return null;
  const drawn = doc.pages.filter((p) => quote.pageIds.includes(p.id)).sort((a, b) => a.n - b.n);
  const pageNs = drawn.map((p) => p.n);
  const changedNs = [...new Set(jobs.map((i) => i.pageN))].sort((a, b) => a - b);
  return {
    action: { type: 'render_pages', quotedUsd: quote.usd },
    usd: quote.usd,
    pageNs,
    pageIds: drawn.map((p) => p.id),
    changedNs,
    againNs: pageNs.filter((n) => !changedNs.includes(n)),
    sheets: quote.sheetIds.length
  };
}

/**
 * Its button: the chat's words, "Redraw the changed pages". When it draws other pages than the ones that changed (one is
 * held back, or one whose last drawing failed comes along) it says how many it draws, as the chat does.
 */
export const changedPagesLabel = (offer: Pick<ChangedPagesOffer, 'pageNs' | 'changedNs'>): string =>
  offer.pageNs.join() === offer.changedNs.join() ? REDRAW_CHANGED : `Redraw ${plural(offer.pageNs.length, 'page')}`;

/** "12 pages changed" (all of them), "Pages 3 and 5 changed", "Page 4 changed". `pages`: how many the book has. */
export const changedLine = (ns: readonly number[], pages?: number): string => {
  if (ns.length === 1) return `Page ${ns[0]} changed`;
  return ns.length === pages ? `${ns.length} pages changed` : `Pages ${listNs(ns)} changed`;
};

/**
 * What waits, by page: the pages that changed, then the pages the one job tries again (`againNs`), then the pinned spots
 * ("Page 4 changed · page 7 to try again · 2 spots to fix on page 3").
 */
export const trayLine = (tray: Pick<RedrawTray, 'items'>, pages?: number, againNs: readonly number[] = []): string => {
  const nsOf = (items: readonly TrayItem[]) => [...new Set(items.map((i) => i.pageN))].sort((a, b) => a - b);
  const changed = nsOf(tray.items.filter((i) => !i.pinsOnly));
  const pinned = tray.items.filter((i) => i.pinsOnly);
  const spots = pinned.reduce((n, i) => n + (i.pinIds?.length ?? i.changes), 0);
  const on = nsOf(pinned);
  return [
    changed.length ? changedLine(changed, pages) : '',
    againNs.length ? `${againNs.length === 1 ? 'page' : 'pages'} ${listNs(againNs)} to try again` : '',
    spots ? `${plural(spots, 'spot')} to fix on ${on.length === 1 ? 'page' : 'pages'} ${listNs(on)}` : ''
  ].filter(Boolean).join(' · ');
};

/** The item's button words: "Redraw panel 2", "Redraw page 3", "Redraw in this light for real". */
export const itemAction = (item: TrayItem, kid = false): string => {
  if (item.pinsOnly) {
    const spots = plural(item.pinIds?.length ?? item.changes, 'spot');
    return item.kind === 'page' ? `Fix ${spots} on page ${item.pageN}` : `Fix ${spots}`;
  }
  if (kid) return item.kind === 'page' ? `Draw page ${item.pageN} again` : `Draw panel ${item.panelNs[0]} again`;
  if (item.light && item.kind === 'panel') return 'Redraw in this light for real';
  return item.kind === 'page' ? `Redraw page ${item.pageN}` : `Redraw panel ${item.panelNs[0]}`;
};

/** Why a page item is the whole page, or what a panel job leaves out of date, in words (null when nothing needs saying). */
export const itemWhy = (item: TrayItem): string | null => {
  if (item.kind === 'panel') return item.pageStays ? `Drawn before changes were recorded panel by panel, so page ${item.pageN} stays out of date until it’s redrawn whole.` : null;
  const why = pageWhy(item);
  if (!item.pinsWait) return why;
  const pins = item.pinsWait === 1 ? 'Its pin waits' : `Its ${item.pinsWait} pins wait`;
  return `${why ? `${why} ` : ''}${pins} for the new drawing: then check ${item.pinsWait === 1 ? 'it points' : 'they point'} at the right ${item.pinsWait === 1 ? 'spot' : 'spots'}.`;
};

const pageWhy = (item: TrayItem): string | null => {
  switch (item.why) {
    case 'cheaper':
      return `One page redraw is cheaper than ${item.panelIds.length} panel redraws.`;
    case 'page':
      return `Something beyond its panels changed, so the whole page is drawn again.`;
    case 'unchecked':
      return `A changed panel's edges aren't checked, so the whole page is drawn again.`;
    case 'legacy':
      return `Drawn before changes were recorded panel by panel, so the whole page is drawn again.`;
    case 'pins':
      return item.panelIds.length > 1
        ? `The pins are in ${item.panelIds.length} panels, so one edit of the page fixes them together.`
        : `One edit of the page fixes the pinned spots.`;
    default:
      return null;
  }
};

/**
 * Why "Redraw all" waits for one Approve in the tray, or null (it may start at once). A comic's budget is never one of
 * them: only the server's budget gate (gateDecision) can let a spend past it, and it asks in the chat (trayRunPlan keeps
 * the tray's Approve to the jobs that fit under the budget, so no job is ever asked about twice).
 */
export type TrayApproveReason = 'several' | 'big' | 'always';

export function trayApproveReason(doc: Pick<ComicDoc, 'settings'>, items: readonly Pick<TrayItem, 'usd'>[], governed: boolean): TrayApproveReason | null {
  const usd = round4(items.reduce((sum, i) => sum + i.usd, 0));
  if (items.length >= 2) return 'several';
  const policy = confirmPolicyFor(doc.settings, governed);
  if (policy === 'always') return 'always';
  const line = Number.isFinite(doc.settings.bigSpendUsd) ? doc.settings.bigSpendUsd : 0.5;
  if (policy !== 'never' && usd > line) return 'big';
  return null;
}

/** What "Redraw all" sends, and what it asks first. */
export interface TrayRunPlan {
  /** The jobs it sends, in order (each waits for the one before). */
  ids: string[];
  /** Their summed quote. */
  usd: number;
  /** The one Approve in the tray first (null: it starts at once). */
  reason: TrayApproveReason | null;
  /** Jobs left out because they would take the comic past its budget (each is redrawn on its own later). */
  overBudget: number;
  /** Even the first job goes past the budget: it is sent alone, and the server's budget gate is its one Approve. */
  budgetGate: boolean;
}

const budgetOfDoc = (doc: Pick<ComicDoc, 'settings'>): number | undefined =>
  typeof doc.settings.budgetUsd === 'number' && Number.isFinite(doc.settings.budgetUsd) && doc.settings.budgetUsd > 0 ? doc.settings.budgetUsd : undefined;

/**
 * "Redraw all" as one honest run. Under the comic's budget: every job, with the tray's one Approve when it is two or
 * more jobs, big or under confirm 'always'. Past the budget: only the jobs that still fit run (their own Approve as
 * above), and the rest wait; when not even the first fits, that one is sent alone and the server's budget gate asks for
 * it in the chat (the tray asks nothing, so it is asked once).
 */
export function trayRunPlan(doc: Pick<ComicDoc, 'settings' | 'spend'>, items: readonly Pick<TrayItem, 'id' | 'usd'>[], governed: boolean): TrayRunPlan {
  const budget = budgetOfDoc(doc);
  let fit = items;
  if (budget !== undefined) {
    let total = doc.spend.totalUsd;
    const under: Pick<TrayItem, 'id' | 'usd'>[] = [];
    for (const item of items) {
      if (round4(total + item.usd) > budget + 1e-9) break;
      total += item.usd;
      under.push(item);
    }
    fit = under;
  }
  if (!fit.length && items.length) {
    return { ids: [items[0].id], usd: items[0].usd, reason: null, overBudget: items.length - 1, budgetGate: true };
  }
  return {
    ids: fit.map((i) => i.id),
    usd: round4(fit.reduce((sum, i) => sum + i.usd, 0)),
    reason: trayApproveReason(doc, fit, governed),
    overBudget: items.length - fit.length,
    budgetGate: false
  };
}

/** One undo-stack entry as the tray reads it (useUndo's UndoEntry has these). */
export interface RevertEntry {
  forward: readonly DocOp[];
  inverse: readonly DocOp[];
}

/** The entry only changes these panels of this page (their plan, or their light filter). */
const touchesOnly = (entry: RevertEntry, pageId: string, panelIds: ReadonlySet<string>, page: Page): boolean =>
  entry.forward.length > 0 &&
  entry.forward.every((op) => {
    if (op.op === 'panel') return op.pageId === pageId && panelIds.has(op.id);
    if (op.op === 'layer') {
      if (op.pageId !== pageId) return false;
      const layer = (page.layers ?? []).find((l) => l.id === op.id);
      const clip = layer?.clip ?? (op.patch && typeof op.patch === 'object' ? (op.patch as { clip?: string }).clip : undefined);
      return !!clip && panelIds.has(clip);
    }
    return false;
  });

/**
 * Keep the old drawing: the exact inverse ops (newest first) of this visit's edits that touch only this item's panels,
 * taken until the item's panels match the drawing again. Null when no such revert makes them current (changes made
 * before this visit, or an edit that also changed other panels).
 */
export function keepOldDrawingOps(doc: ComicDoc, item: Pick<TrayItem, 'pageId' | 'panelIds'>, entries: readonly RevertEntry[]): DocOp[] | null {
  const pageOf = (d: ComicDoc) => d.pages.find((p) => p.id === item.pageId);
  const page0 = pageOf(doc);
  if (!page0?.render.parts || !item.panelIds.length) return null;
  const ids = new Set(item.panelIds);
  const open = (d: ComicDoc): number => {
    const p = pageOf(d);
    return p ? staleReasons(d, p).filter((r) => r.panelId && ids.has(r.panelId)).length : 0;
  };
  if (!open(doc)) return null;
  let cur = doc;
  const collected: DocOp[] = [];
  for (let i = entries.length - 1; i >= 0; i -= 1) {
    const entry = entries[i];
    const page = pageOf(cur);
    if (!page || !touchesOnly(entry, item.pageId, ids, page)) continue;
    cur = applyOps(cur, [...entry.inverse]);
    collected.push(...entry.inverse);
    if (!open(cur)) return compactOps(collected);
  }
  return null;
}
