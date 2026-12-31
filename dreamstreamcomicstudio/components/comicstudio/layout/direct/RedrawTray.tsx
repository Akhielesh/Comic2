// The Redraw tray (VIS-2; docs/features/direct.md § The Redraw tray): one slim ink bar above the page list and in the
// page editor whenever drawn art is out of date — "Pages 3 and 5 changed" — that opens into the jobs that
// bring it up to date (shared/comic/direct/tray.ts redrawTray: every change to one panel is one panel redraw; a page is
// one page redraw when that is cheaper or a panel can't be redrawn alone), each with its reasons in words, its own
// price, and Keep the old drawing (free) where this visit's picks can be reverted exactly.
//
// On the board (no `pageIds`), when every page has a picture and whole pages changed, the bar is the board's one offer
// (changedPagesOffer): "12 pages changed", one button with the chat's words and the chat's price, sent as one action the
// server approves like "Draw all pages" (a young creator approves it here first); "One at a time" opens the rows. While
// the Book card or an open approval holds the drawing (`held`), nothing here has a price.
//
//   one item tapped   the person's direct ask: it starts at once and states its cost (the server's balance check, the
//                     budget and a fresher price still stop it)
//   Redraw all        two or more jobs, past the big-spend line or under confirm 'always': ONE Approve here first;
//                     then the jobs run one after another (each waits for the one before to finish: no timers), and
//                     the run stops at the first refusal, gate or failure and says so. A dropped connection (the phone
//                     locked, the network went: decision 25) is no stop: the run holds the approved rest and carries on
//                     by itself once the doc shows the job in flight landed, or offers Carry on (no second Approve)
//                     when nothing says whether it started. The comic's
//                     budget is the server's gate, never the tray's: the run takes only the jobs that fit under it, and
//                     a job past it is sent alone so its one Approve is the chat's (trayRunPlan)
//
// Above the list, the Change card for the newest directed take (ChangeCard). Phones: a 44 px bar that opens a bottom
// sheet; tablets and desktops expand inline. Prices in muted ink beside ink buttons (no colour on or beside a price);
// governed people read a share of their usage, never dollars. Progress is said in one polite live region, and focus
// moves to the Approve when it appears and back to Redraw all (or the status line) when it goes. Thumbnails follow the
// studio's safety rule: a drawing over the comic's rating, or still being checked, shows the veil's words, not the art.

import React, { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, RotateCcw } from 'lucide-react';
import { cn } from '../../../../lib/utils';
import type { AssetRef, ComicDoc } from '../../../../shared/comic/doc';
import type { DocOp } from '../../../../shared/comic/ops';
import type { PriceBook } from '../../../../shared/comic/modelLock';
import { panelBoxOf } from '../../../../shared/comic/assets/effects';
import { priceMoved } from '../../../../shared/comic/workPlan';
import {
  boardTray, changedPagesLabel, changedPagesOffer, itemAction, itemWhy, keepOldDrawingOps, redrawTray, trayLine, trayRunPlan,
  type ChangedPagesOffer, type TrayApproveReason, type TrayItem
} from '../../../../shared/comic/direct/tray';
import { everyPageHasPicture } from '../../../../shared/comic/direct/pictured';
import { removePinOps } from '../../../../shared/comic/direct/pins';
import { effectiveRating, safetyStatusOf, type ContentRating } from '../../../../shared/comic/safety';
import { kidsControlsOf } from '../../../../shared/comic/direct/profile';
import { MUTED, OVERLINE, RADIUS_CONTROL, RADIUS_PANEL } from '../../../chat/studioDesign';
import type { StudioActOutcome, StudioController } from '../../types';
import { actOutcomeOf } from '../../actOutcome';
import { drawWhat } from '../../board/boardModel';
import { useCostFormat } from '../../board/costFormat';
import { handFocusToMain } from '../../handFocus';
import { drawButtonFor, GhostButton, useClickGuard } from '../../board/ui';
import { useFormFactor } from '../../mobile/useFormFactor';
import { BottomSheet } from '../../mobile/sheets/BottomSheet';
import { panelFixKey, rememberPanelFixRun, settlePanelFixRun, type PanelFixRun } from '../panelFixModel';
import { cropAspect, PanelCrop } from './BeforeAfter';
import { ChangeCard, changedTakeOf } from './ChangeCard';

export interface RedrawTrayProps {
  studio: StudioController;
  doc: ComicDoc;
  byok: boolean;
  prices?: PriceBook;
  /** Only these pages (the page editor: its own page). Without it, the tray is the board's. */
  pageIds?: readonly string[];
  /** The board: something else holds the drawing (the Book card, the book it started, an open approval). Nothing here
   *  is for sale then; only a run that is on its way still says how it goes. */
  held?: boolean;
  /** Open the list at once (the QA scene and the Gallery). */
  defaultOpen?: boolean;
  className?: string;
}

/** What the run of "Redraw all" says. */
interface RunState {
  total: number;
  done: number;
  /** The run is over: its closing words. */
  ended?: string;
}

/** The job whose stream dropped mid-run, and what its page showed when it was sent. */
export interface InFlightJob {
  id: string;
  pageId: string;
  from?: string;
  errorBefore?: string;
  updatedBefore?: number;
  /** The doc showed its page drawing since. */
  sawBusy?: boolean;
}

/** A "Redraw all" whose stream dropped (decision 25): the approved rest, kept until the job in flight settles. */
interface PausedRun {
  inFlight: InFlightJob;
  rest: string[];
  approved: Record<string, number>;
  overBudget: number;
  total: number;
  done: number;
}

/**
 * What the doc says of a job whose stream dropped (pure): its page is drawing, it landed (the page shows a new drawing),
 * it ended without one (a new error, or drawn-then-back with the same drawing), or nothing says yet (the request may
 * never have reached the server, or the catch-up hasn't read it).
 */
export const lostJobState = (doc: Pick<ComicDoc, 'pages'>, job: InFlightJob): 'drawing' | 'landed' | 'ended' | 'unknown' => {
  const page = doc.pages.find((p) => p.id === job.pageId);
  if (!page) return 'ended';
  const r = page.render;
  if (r.status === 'queued' || r.status === 'rendering') return 'drawing';
  if (r.asset?.path && r.asset.path !== job.from) return 'landed';
  if (r.error && (r.error !== job.errorBefore || r.updatedAt !== job.updatedBefore)) return 'ended';
  return job.sawBusy ? 'ended' : 'unknown';
};

const NOT_ENOUGH = 'BILLING_DENIED';

/**
 * The closing words of an outcome that stopped a job (null: it started or finished, or its stream only dropped: a
 * dropped connection is never a problem to the person, decision 25, and the doc shows what became of it). `young`: the
 * account is a young creator's (caps.youngCreator, owner decision 3), the only one told to ask a grown-up.
 */
export const stopWords = (outcome: StudioActOutcome | null, young = false): string | null => {
  if (!outcome || outcome.aborted || outcome.lost) return null;
  if (outcome.gated) return 'Waiting for your Approve in the chat.';
  if (outcome.ok) return null;
  if (outcome.code === NOT_ENOUGH) return young ? 'Not enough drawing time left. Ask a grown-up for more.' : 'Not enough left for this redraw. The chat says how to go on.';
  return `${outcome.error?.trim() || 'That redraw didn’t start.'}${outcome.retryable ? ' Try again when you’re ready.' : ''}`;
};

/** The run's closing words for the jobs the comic's budget left out (each is redrawn on its own, approved in the chat). */
const budgetRest = (n: number): string =>
  n ? ` ${n === 1 ? 'One more goes' : `${n} more go`} over the budget set for this comic: redraw ${n === 1 ? 'it' : 'each'} on its own and approve it in the chat.` : '';

/**
 * A run's stream ended without an answer (the phone locked, the connection went, or it was stopped): a job may still be
 * drawing at the server, so the run stops here rather than start the next beside it, and claims nothing it can't see.
 */
export const STILL_DRAWING = 'The run stopped here. A redraw that was still drawing lands on its own.';

/** An item's buttons: on a narrow screen their words wrap rather than cut, so the whole name and its price stay readable. */
const ITEM_BUTTON = '!h-auto min-h-8 max-w-full min-w-0 whitespace-normal py-1 text-left leading-snug coarse:min-h-11';

const approveWords = (reason: TrayApproveReason, count: number, where: string, kid: boolean, overBudget: number): string => {
  const what = kid ? `Draw ${count === 1 ? 'this' : `these ${count}`} again on ${where}?` : `Redraw ${count === 1 ? 'this change' : `${count} changes`} on ${where}?`;
  const rest = overBudget ? ` ${overBudget === 1 ? 'One more waits' : `${overBudget} more wait`}: ${overBudget === 1 ? 'it goes' : 'they go'} over the budget set for this comic.` : '';
  if (reason === 'big') return `${what} It’s past the amount you asked to approve first.${rest}`;
  if (reason === 'always') return `${what} You asked to approve every spend first.${rest}`;
  return `${what}${rest}`;
};

/** A thumbnail's own words when the drawing can't show unveiled at the comic's rating (the board's SafetyVeil rule). */
const veiledWords = (asset: AssetRef | undefined, rating: ContentRating): string | null => {
  if (!asset) return null;
  const status = safetyStatusOf(asset.safety, rating);
  if (status === 'over_rating') return `Rated ${asset.safety?.assessed ?? 'higher'}`;
  if (status === 'pending') return 'Checking…';
  if (status === 'blocked') return 'Withheld';
  return null;
};

export const RedrawTray: React.FC<RedrawTrayProps> = ({ studio, doc, byok, prices, pageIds, held = false, defaultOpen, className }) => {
  const cost = useCostFormat(studio.caps);
  // The big-picture words follow the Panel sheet's one rule (kidsControlsOf = LAY's layoutAudienceOf).
  const kid = kidsControlsOf(doc, studio.caps ?? undefined);
  // Out of credit: only a young creator is told to ask a grown-up (owner decision 3); the big-picture words are not it.
  const young = studio.caps?.youngCreator === true;
  const ff = useFormFactor();
  const phone = ff.widthClass === 'compact';
  const listId = useId();
  const barRef = useRef<HTMLButtonElement>(null);
  const { busyKey, fire } = useClickGuard(2500);
  const [open, setOpen] = useState(!!defaultOpen);
  const [approving, setApproving] = useState<{ reason: TrayApproveReason; ids: string[]; usd: Record<string, number>; total: number; overBudget: number } | null>(null);
  const [run, setRun] = useState<RunState | null>(null);
  const [paused, setPaused] = useState<PausedRun | null>(null);
  const runAllRef = useRef<((ids: string[], approved: Record<string, number>, overBudget: number, budgetGate: boolean, from?: { done: number; total: number }) => Promise<void>) | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  // Why the one job for the changed pages did not start (null: it did, or it waits for the approval).
  const [offerNote, setOfferNote] = useState<string | null>(null);
  // A young creator's Approve for that job, for exactly the pages and the price it asked about.
  const [asked, setAsked] = useState<string | null>(null);
  // Bumped by Keep (the kept takes live outside React) and Keep the old drawing.
  const [, bump] = useState(0);
  const [online, setOnline] = useState(() => typeof navigator === 'undefined' || navigator.onLine !== false);
  const docRef = useRef(doc);
  docRef.current = doc;
  const studioRef = useRef(studio);
  studioRef.current = studio;
  const approveRef = useRef<HTMLButtonElement>(null);
  const allRef = useRef<HTMLButtonElement>(null);
  const statusRef = useRef<HTMLParagraphElement>(null);
  const wasApproving = useRef(false);
  const offerRef = useRef<HTMLButtonElement>(null);
  const askRef = useRef<HTMLButtonElement>(null);
  const wasAsking = useRef(false);
  const trayRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);

  // Focus follows the question: onto Approve when it appears (the Redraw all button it replaced is gone), and back to
  // Redraw all, or the status line that says what happened, when it goes. No timers: after the commit that changed it.
  useEffect(() => {
    if (approving) {
      wasApproving.current = true;
      approveRef.current?.focus();
      return;
    }
    if (!wasApproving.current) return;
    wasApproving.current = false;
    const all = allRef.current;
    if (all && !all.disabled) all.focus();
    else statusRef.current?.focus();
  }, [approving]);

  const opts = useMemo(() => ({ byok, ...(prices ? { prices } : {}), ...(pageIds ? { pageIds } : {}) }), [byok, prices, pageIds]);

  // A run whose stream dropped carries on by itself once the doc shows the job in flight landed (no second Approve: the
  // prices it approved still bind), and ends in plain words when the doc shows it ended without a drawing. No timers:
  // the catch-up's doc is what moves it.
  useEffect(() => {
    if (!paused) return;
    const state = lostJobState(doc, paused.inFlight);
    if (state === 'drawing') {
      if (!paused.inFlight.sawBusy) setPaused({ ...paused, inFlight: { ...paused.inFlight, sawBusy: true } });
      return;
    }
    if (state === 'landed') {
      setPaused(null);
      void runAllRef.current?.(paused.rest, paused.approved, paused.overBudget, false, { done: paused.done + 1, total: paused.total });
      return;
    }
    if (state === 'ended') {
      setPaused(null);
      const left = paused.rest.length;
      setRun({
        total: paused.total,
        done: paused.done,
        ended: `${paused.done ? `${paused.done} of ${paused.total} redrawn. ` : ''}Redraw ${paused.done + 1} didn’t finish${left ? `, so ${plural(left, 'redraw')} after it didn’t start` : ''}. Nothing more was used.`
      });
    }
  }, [doc, paused]);
  const board = !pageIds;
  const tray = useMemo(() => (board ? boardTray(doc, opts) : redrawTray(doc, opts)), [doc, opts, board]);
  const rating = effectiveRating(doc, studio.caps?.ratingCeiling).rating;
  // Cheap (one pass over the pages), and read every render: Keep changes what it returns without changing the doc.
  const take = changedTakeOf(doc, { ...(pageIds ? { pageIds } : {}), ...(studio.takeLanded ? { landed: studio.takeLanded } : {}), rating });
  const running = !!run && run.ended === undefined;
  // The board's one job for the changed pages. Never beside a run that is on its way, or its Approve.
  const offer = useMemo(() => (board && !held && !running && !approving ? changedPagesOffer(doc, opts, tray) : null), [doc, opts, tray, board, held, running, approving]);
  // An offer that changed (a page more, another price) asks again.
  const offerKey = offer ? `${offer.pageIds.join()}:${offer.usd}` : null;
  const asking = !!asked && asked === offerKey;
  useEffect(() => {
    if (asked && asked !== offerKey) setAsked(null);
  }, [asked, offerKey]);
  useEffect(() => {
    if (asking) askRef.current?.focus();
    else if (wasAsking.current) offerRef.current?.focus();
    wasAsking.current = asking;
  }, [asking]);
  const entries = studio.undoEntries ? studio.undoEntries() : null;
  // Keep the old drawing per item: worked out once per doc and undo stack (it replays inverses and reads staleReasons).
  const reverts = useMemo(() => {
    const out = new Map<string, DocOp[] | null>();
    for (const item of tray.items) out.set(item.id, entries ? keepOldDrawingOps(doc, item, entries) : null);
    return out;
  }, [doc, tray.items, entries]);
  const neverOff = cost.governed || studio.caps?.youngCreator === true;

  // Several pages of the board drawing at once is a run: the chat's line counts it, and the cards show it.
  const manyDraw = useRef(false);
  manyDraw.current = board && tray.busy.length > 0 && (manyDraw.current || tray.busy.length > 1);

  // Held: nothing to buy here. A take that just landed keeps its comparison and its free way back (a phone's list is a
  // sheet behind the bar, so there it waits with the bar).
  if (held && !run) {
    return take && !phone ? (
      <section aria-label="Redraw tray" className={cn('min-w-0', className)} data-testid="redraw-tray" data-state="held">
        <ChangeCard studio={studio} doc={doc} page={take} byok={byok} phone={false} kid={kid} rating={rating} held onKeep={() => bump((n) => n + 1)} />
      </section>
    ) : null;
  }
  if (!tray.items.length && (!tray.busy.length || manyDraw.current) && !take && !run) return null;

  const pageOf = (id: string) => doc.pages.find((p) => p.id === id);

  /** Send one job (the panel's run is remembered so its Panel sheet shows it too). */
  const send = async (item: TrayItem): Promise<StudioActOutcome | null> => {
    const page = docRef.current.pages.find((p) => p.id === item.pageId);
    const from = page?.render.asset?.path;
    const panelRun: PanelFixRun | null =
      item.kind === 'panel' && from ? { fixId: 'direct', from, usd: item.usd, errorBefore: page?.render.error, updatedBefore: page?.render.updatedAt } : null;
    const key = item.kind === 'panel' ? panelFixKey(docRef.current.id, item.pageId, item.panelIds[0]) : '';
    if (panelRun) rememberPanelFixRun(key, panelRun);
    let outcome: StudioActOutcome | null = null;
    try {
      outcome = actOutcomeOf(await studioRef.current.act(item.action));
    } catch {
      outcome = { ok: false, aborted: false, retryable: true, gated: false };
    }
    if (panelRun) rememberPanelFixRun(key, settlePanelFixRun(panelRun, outcome));
    return outcome;
  };

  const redrawOne = (item: TrayItem) => {
    if (!online || running) return;
    setNotes((n) => {
      const next = { ...n };
      delete next[item.id];
      return next;
    });
    fire(item.id, async () => {
      const words = stopWords(await send(item), young);
      if (words) setNotes((n) => ({ ...n, [item.id]: words }));
    });
  };

  /**
   * The approved jobs, one after another: each is read fresh (the doc moved), and a price past the approved one stops
   * it. A job whose stream ended without an answer (aborted: the phone locked, the connection went, or it was stopped)
   * may still be drawing at the server, so the run stops there rather than start the next beside it. `overBudget`: the
   * jobs the budget left out, said at the end; `budgetGate`: the one job sent meets the server's budget gate.
   */
  const runAll = async (ids: string[], approved: Record<string, number>, overBudget: number, budgetGate: boolean, from?: { done: number; total: number }) => {
    // `from`: a run carrying on after a dropped connection (its count so far and its whole length).
    const total = from?.total ?? ids.length;
    let done = from?.done ?? 0;
    setRun({ total, done });
    for (const [index, id] of ids.entries()) {
      const fresh = (board ? boardTray(docRef.current, opts) : redrawTray(docRef.current, opts)).items.find((i) => i.id === id);
      if (!fresh) continue; // already up to date (drawn by an earlier job, or kept as it was)
      if (priceMoved(approved[id] ?? fresh.usd, fresh.usd)) {
        setRun({ total, done, ended: `The price moved since you approved, so ${plural(total - done, 'redraw')} didn’t start. Nothing more was used.` });
        return;
      }
      const page = docRef.current.pages.find((p) => p.id === fresh.pageId);
      const inFlight: InFlightJob = { id, pageId: fresh.pageId, from: page?.render.asset?.path, errorBefore: page?.render.error, updatedBefore: page?.render.updatedAt };
      const outcome = await send(fresh);
      if (outcome?.aborted) {
        setRun({ total, done, ended: `${done ? `${done} of ${total} redrawn. ` : ''}${STILL_DRAWING}` });
        return;
      }
      // The connection dropped (decision 25): the job may be drawing at the server. The approved rest waits for the doc
      // to say how it went, and carries on with no second Approve.
      if (outcome?.lost) {
        setPaused({ inFlight, rest: ids.slice(index + 1), approved, overBudget, total, done });
        setRun({ total, done });
        return;
      }
      const words = outcome?.gated && budgetGate ? 'It goes over the budget set for this comic, so it waits for your Approve in the chat.' : stopWords(outcome, young);
      if (words) {
        setRun({ total, done, ended: `${done ? `${done} of ${total} redrawn. ` : ''}${words}${budgetGate ? budgetRest(overBudget) : ''}` });
        return;
      }
      done += 1;
      setRun({ total, done });
    }
    const all = kid ? 'All drawn again!' : `${done === total ? 'All' : `${done} of ${total}`} redrawn.`;
    setRun({ total, done, ended: `${overBudget && done === total ? `${done === 1 ? 'Redrawn.' : `${done} redrawn.`}` : all}${budgetRest(overBudget)}` });
  };
  runAllRef.current = runAll;

  /** Carry on with a dropped run whose first job nothing speaks for (it may never have started): same approval. */
  const carryOn = () => {
    const p = paused;
    if (!p) return;
    setPaused(null);
    void runAll([p.inFlight.id, ...p.rest], p.approved, p.overBudget, false, { done: p.done, total: p.total });
  };
  const stopPaused = () => {
    const p = paused;
    if (!p) return;
    setPaused(null);
    setRun({ total: p.total, done: p.done, ended: `${p.done ? `${p.done} of ${p.total} redrawn. ` : ''}Stopped here. A redraw that was still drawing lands on its own.` });
  };

  const redrawAll = () => {
    if (!online || running || !tray.items.length) return;
    const plan = trayRunPlan(doc, tray.items, neverOff);
    const usd = Object.fromEntries(tray.items.map((i) => [i.id, i.usd]));
    if (plan.reason) {
      setApproving({ reason: plan.reason, ids: plan.ids, usd, total: plan.usd, overBudget: plan.overBudget });
      return;
    }
    void runAll(plan.ids, usd, plan.overBudget, plan.budgetGate);
  };

  const approve = () => {
    const a = approving;
    setApproving(null);
    if (a) void runAll(a.ids, a.usd, a.overBudget, false);
  };

  /**
   * The one job for the changed pages: the server's own rules say whether it asks first, as for "Draw all pages". A
   * young creator approves two pages or more here first, as they did page by page.
   */
  const redrawChanged = (o: ChangedPagesOffer, approved = false) => {
    if (!online) return;
    setOfferNote(null);
    if (young && !approved && o.pageIds.length > 1) return setAsked(offerKey);
    setAsked(null);
    setRun(null);
    fire('offer', async () => {
      let outcome: StudioActOutcome | null;
      try {
        outcome = actOutcomeOf(await studioRef.current.act(o.action));
      } catch {
        outcome = { ok: false, aborted: false, retryable: true, gated: false };
      }
      // Its approval speaks for itself.
      setOfferNote(outcome?.gated ? null : stopWords(outcome, young));
    });
  };

  const keepOld = (item: TrayItem, ops: DocOp[]) => {
    const which = item.kind === 'panel' ? `panel ${item.panelNs[0]}` : `page ${item.pageN}`;
    void studio.patch(ops, { undo: true, label: `Keep the old drawing of ${which}` });
    bump((n) => n + 1);
  };

  const where = tray.pageNs.length === 1 ? `page ${tray.pageNs[0]}` : `pages ${tray.pageNs.join(', ')}`;
  const line = tray.items.length
    ? trayLine(tray, board ? doc.pages.length : undefined, offer?.againNs)
    : tray.busy.length
      ? `Page ${tray.busy[0].n} is being drawn · its changes wait`
      : take
        ? kid
          ? 'A new drawing is ready'
          : `Page ${take.n} redrawn · before and after`
        : kid
          ? 'All drawn'
          : 'Everything is up to date';
  // A dropped run: drawing, or waiting for the doc to say (it carries on by itself when the redraw lands).
  const pausedState = paused ? lostJobState(doc, paused.inFlight) : null;
  const status = paused
    ? pausedState === 'unknown' && !studio.busy && online
      ? `The connection dropped during redraw ${paused.done + 1} of ${paused.total}. If it started, it lands on its own; the rest are still approved.`
      : `Redrawing ${paused.done + 1} of ${paused.total}… The rest follow when it lands.`
    : running
      ? `Redrawing ${run!.done + 1} of ${run!.total}…`
      : run?.ended ?? (offer && offerNote ? offerNote : online ? '' : 'You’re offline. Redraw when you’re back online.');
  const offerCarryOn = !!paused && pausedState === 'unknown' && !studio.busy && online;
  // Whole pages of the board are sold as one job: here, or by "Draw 5 pages" above while some page has no picture yet.
  // A sum of their prices beside it would be a second price for the same pages.
  const changedJobs = tray.items.filter((i) => !i.pinsOnly);
  const soldWhole = board && (!!offer || (changedJobs.length > 1 && changedJobs.every((i) => i.kind === 'page')));
  const runsAll = tray.items.length > 1 && !soldWhole;
  const quick = !phone && !open && !offer && tray.items.length > 0 && (tray.items.length === 1 || runsAll) && !(board && !everyPageHasPicture(doc));

  const itemRow = (item: TrayItem) => {
    const page = pageOf(item.pageId);
    const r = page?.render;
    const imgAspect = r?.asset?.w && r.asset.h ? r.asset.w / r.asset.h : 2 / 3;
    const box = page && item.kind === 'panel' ? panelBoxOf(doc, page, item.panelIds[0]) : null;
    const revert = reverts.get(item.id) ?? null;
    const veiled = veiledWords(r?.asset, rating);
    const why = itemWhy(item);
    const name = item.kind === 'panel' ? `Panel ${item.panelNs[0]} · page ${item.pageN}` : `Page ${item.pageN}`;
    return (
      <li key={item.id} className="flex min-w-0 gap-2.5 py-2" data-testid="tray-item" data-kind={item.kind}>
        <div className="w-14 shrink-0">
          {veiled ? (
            <div
              role="img"
              aria-label={`${name}: ${veiled}`}
              data-safety-veiled
              className={cn('grid w-full place-items-center bg-[var(--ds-well)] px-1 text-center text-[10px] leading-tight', RADIUS_CONTROL, MUTED)}
              style={{ aspectRatio: String(cropAspect(box, imgAspect)) }}
            >
              {veiled}
            </div>
          ) : (
            <PanelCrop url={r?.asset ? studio.urlFor(r.asset, { width: 160 }) : undefined} box={box} imgAspect={imgAspect} alt={`${name} as drawn`} />
          )}
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <p className="m-0 text-[13px] font-medium text-[var(--ds-ink)]">{name}</p>
          <p className={cn('m-0 text-[12px] leading-snug [overflow-wrap:anywhere]', MUTED)}>{item.reasons.join(' · ')}</p>
          {why && <p className={cn('m-0 text-[11px] leading-snug', MUTED)}>{why}</p>}
          {item.light && <p className={cn('m-0 text-[11px] leading-snug', MUTED)}>A free light filter shows the new light until it’s redrawn.</p>}
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            <GhostButton
              size="sm"
              className={ITEM_BUTTON}
              busy={busyKey === item.id}
              keepFocusWhileBusy
              disabled={!online || running}
              onClick={() => redrawOne(item)}
              data-testid="tray-redraw"
            >
              <span className="min-w-0 [overflow-wrap:anywhere]">{itemAction(item, kid)}</span>{' '}
              <span className={cn('shrink-0 font-normal tabular-nums', MUTED)}>· {cost.quote(item.usd)}</span>
            </GhostButton>
            {item.pinsOnly && !!item.pinIds?.length && page && (
              // VIS-3: pinned spots go for free (Undo brings them back with their words).
              <GhostButton
                size="sm"
                className={ITEM_BUTTON}
                disabled={running}
                onClick={() => {
                  const gone = removePinOps(page, item.pinIds!);
                  if (gone.ok) void studio.patch(gone.ops, { undo: true, label: gone.label });
                }}
                data-testid="tray-unpin"
              >
                <span className="min-w-0 [overflow-wrap:anywhere]">{item.pinIds.length === 1 ? 'Remove the pin' : 'Remove the pins'}</span>{' '}
                <span className={cn('shrink-0 font-normal', MUTED)}>· free</span>
              </GhostButton>
            )}
            {revert && (
              <GhostButton size="sm" className={ITEM_BUTTON} disabled={running} onClick={() => keepOld(item, revert)} data-testid="tray-keep">
                <RotateCcw className="h-3.5 w-3.5 shrink-0" aria-hidden /> <span className="min-w-0 [overflow-wrap:anywhere]">{kid ? 'Keep it how it was' : 'Keep the old drawing'}</span>{' '}
                <span className={cn('shrink-0 font-normal', MUTED)}>· free</span>
              </GhostButton>
            )}
          </div>
          {!revert && entries && item.kind === 'panel' && !item.pinsOnly && !kid && (
            <p className={cn('m-0 text-[11px] leading-snug', MUTED)}>Keep the old drawing isn’t offered here: change it back in the Panel sheet, or redraw it.</p>
          )}
          {notes[item.id] && (
            <p role="status" className="m-0 text-[12px] leading-snug text-[var(--ds-ink)] [overflow-wrap:anywhere]">
              {notes[item.id]}
            </p>
          )}
        </div>
      </li>
    );
  };

  const list = (
    <div id={listId} className="flex min-w-0 flex-col gap-2" data-testid="tray-list">
      {take && <ChangeCard studio={studio} doc={doc} page={take} byok={byok} {...(prices ? { prices } : {})} phone={phone} kid={kid} rating={rating} onKeep={() => bump((n) => n + 1)} />}
      {tray.busy.length > 0 && (
        <p className={cn('m-0 text-[12px] leading-snug', MUTED)}>
          {tray.busy.map((b) => `Page ${b.n} is being drawn`).join(' · ')}. Its changes wait until it finishes.
        </p>
      )}
      {tray.items.length > 0 && <ul className="m-0 flex min-w-0 list-none flex-col divide-y divide-[var(--ds-hairline)] p-0">{tray.items.map(itemRow)}</ul>}
      {approving ? (
        <div className={cn('flex min-w-0 flex-col gap-2 border border-[var(--ds-hairline)] p-2.5', RADIUS_PANEL)} data-testid="tray-approve" role="group" aria-label="Approve the redraws">
          <p className="m-0 text-[13px] leading-snug text-[var(--ds-ink)]">{approveWords(approving.reason, approving.ids.length, where, kid, approving.overBudget)}</p>
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            <GhostButton ref={approveRef} size="sm" className="coarse:min-h-11" onClick={approve} data-testid="tray-approve-go">
              Approve <span className={cn('font-normal tabular-nums', MUTED)}>· {cost.quote(approving.total)}</span>
            </GhostButton>
            <GhostButton size="sm" className="coarse:min-h-11" onClick={() => setApproving(null)}>
              Not now
            </GhostButton>
          </div>
        </div>
      ) : (
        runsAll && (
          <div className="flex min-w-0 justify-end">
            <GhostButton ref={allRef} size="sm" className="min-w-0 coarse:min-h-11" disabled={!online || running} onClick={redrawAll} data-testid="tray-redraw-all">
              <span className="shrink-0">{kid ? 'Draw them all again' : 'Redraw all'}</span>{' '}
              <span className={cn('min-w-0 truncate font-normal tabular-nums', MUTED)}>· {cost.quote(tray.usd)}</span>
            </GhostButton>
          </div>
        )
      )}
    </div>
  );

  const OfferButton = drawButtonFor(doc);
  const chevron = open ? <ChevronUp className="h-4 w-4 shrink-0" aria-hidden /> : <ChevronDown className="h-4 w-4 shrink-0" aria-hidden />;
  const opener = {
    ref: barRef,
    type: 'button' as const,
    'aria-expanded': open,
    'aria-controls': phone ? undefined : listId,
    'aria-haspopup': phone ? ('dialog' as const) : undefined,
    onClick: () => setOpen((o) => !o)
  };
  const bar = cn('flex min-w-0 items-center gap-2 border border-[var(--ds-hairline)] bg-[var(--ds-surface-strong)] px-2.5 py-1', RADIUS_PANEL);

  return (
    <section
      ref={trayRef}
      aria-label="Redraw tray"
      data-testid="redraw-tray"
      data-state={held ? 'held' : running ? 'running' : approving ? 'approve' : offer ? 'offer' : tray.items.length ? (tray.items.length > 1 ? 'many' : 'one') : tray.busy.length ? 'drawing' : 'take'}
      className={cn('min-w-0', className)}
    >
      {board && <FocusHandOn within={trayRef} />}
      {held ? null : offer ? (
        // One thing to do, one price. The words wrap above the buttons on a narrow screen.
        <div className={cn(bar, 'flex-wrap justify-between py-2')}>
          <p className="m-0 min-w-0 text-[13px] text-[var(--ds-ink)] [overflow-wrap:anywhere]" data-testid="tray-line">
            {asking ? `Draw these ${offer.pageIds.length} pages again?` : line}
          </p>
          {asking ? (
            <div className="flex min-w-0 flex-wrap items-center gap-1.5" role="group" aria-label="Approve the redraws" data-testid="tray-offer-approve">
              <GhostButton ref={askRef} size="sm" className="coarse:min-h-11" disabled={!online} onClick={() => redrawChanged(offer, true)} data-testid="tray-offer-approve-go">
                Approve <span className={cn('font-normal tabular-nums', MUTED)}>· {cost.quote(offer.usd)}</span>
              </GhostButton>
              <GhostButton size="sm" className="coarse:min-h-11" onClick={() => setAsked(null)}>
                Not now
              </GhostButton>
            </div>
          ) : (
            <div className="flex min-w-0 flex-wrap items-center gap-1.5">
              <OfferButton
                ref={offerRef}
                size="sm"
                className={ITEM_BUTTON}
                busy={busyKey === 'offer'}
                keepFocusWhileBusy
                disabled={!online}
                onClick={() => redrawChanged(offer)}
                title={`Draws ${drawWhat(offer.pageIds.length, offer.sheets)}`}
                data-testid="tray-offer"
              >
                <span className="min-w-0 [overflow-wrap:anywhere]">{changedPagesLabel(offer)}</span> <span className="shrink-0 font-normal tabular-nums">· {cost.quote(offer.usd)}</span>
              </OfferButton>
              <GhostButton size="sm" className="coarse:min-h-11" {...opener} data-testid="tray-each">
                One at a time {!phone && chevron}
              </GhostButton>
            </div>
          )}
        </div>
      ) : (
        <div className={bar}>
          <button
            {...opener}
            className="flex min-h-11 min-w-0 flex-1 items-center gap-2 text-left text-[13px] text-[var(--ds-ink)]"
            data-testid="tray-bar"
          >
            <span className={cn('shrink-0', OVERLINE)}>{kid ? 'To draw' : 'Redraw'}</span>
            <span className="min-w-0 flex-1 truncate" data-testid="tray-line">
              {line}
            </span>
            {!phone && chevron}
          </button>
          {quick && (
            <GhostButton size="sm" className="shrink-0" disabled={!online || running} onClick={tray.items.length > 1 ? () => { setOpen(true); redrawAll(); } : () => redrawOne(tray.items[0])} data-testid="tray-quick">
              {tray.items.length > 1 ? (kid ? 'Draw all' : 'Redraw all') : itemAction(tray.items[0], kid)}{' '}
              <span className={cn('font-normal tabular-nums', MUTED)}>· {cost.quote(tray.items.length > 1 ? tray.usd : tray.items[0].usd)}</span>
            </GhostButton>
          )}
        </div>
      )}
      <p ref={statusRef} tabIndex={-1} role="status" aria-live="polite" className={cn('m-0 mt-1 text-[12px] leading-snug outline-none empty:hidden', running || run?.ended ? 'text-[var(--ds-ink)]' : MUTED)} data-testid="tray-status">
        {status}
      </p>
      {offerCarryOn && (
        <div className="mt-1 flex min-w-0 flex-wrap items-center gap-1.5" data-testid="tray-paused">
          <GhostButton size="sm" className="coarse:min-h-11" onClick={carryOn} data-testid="tray-carry-on">
            Carry on <span className={cn('font-normal', MUTED)}>· {plural(paused!.rest.length + 1, 'redraw')} approved</span>
          </GhostButton>
          <GhostButton size="sm" className="coarse:min-h-11" onClick={stopPaused} data-testid="tray-stop">
            Stop here
          </GhostButton>
        </div>
      )}
      {held ? null : phone ? (
        <BottomSheet open={open} onClose={() => setOpen(false)} label="Changes waiting to be redrawn" title={kid ? 'To draw' : 'Changes waiting'} anchorRef={barRef} detents={['half', 'full']}>
          <div className="min-w-0 px-4 pb-4">{list}</div>
        </BottomSheet>
      ) : (
        open && <div className="mt-2 min-w-0">{list}</div>
      )}
    </section>
  );
};

/**
 * Inside the tray, so its clean-up runs while the tray is still on the page: when the tray goes with the button that was
 * just used (its pages are on their way), focus is handed on instead of falling to the top of the page.
 */
const FocusHandOn: React.FC<{ within: React.RefObject<HTMLElement | null> }> = ({ within }) => {
  const tray = useRef<HTMLElement | null>(null);
  // Kept here: a child's layout effect runs before its parent's ref is set, and the ref is empty again at clean-up.
  useEffect(() => {
    tray.current = within.current;
  });
  useLayoutEffect(
    () => () => {
      if (tray.current?.contains(document.activeElement)) handFocusToMain();
    },
    []
  );
  return null;
};

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

export default RedrawTray;
