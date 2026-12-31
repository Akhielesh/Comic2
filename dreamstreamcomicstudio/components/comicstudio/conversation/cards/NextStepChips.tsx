// Acting chips under the director's latest reply (contract §4.7 NextStep; director.md §3.12).
// A chip either RUNS something directly (a studio action — no director call, so no chat cost),
// navigates on the client (open the reader, a tab, undo), or sends text to the director.
// Paid chips carry their price ("Make the cover · ≈$0.07", the click is the confirmation and
// the action's quotedUsd makes a stale chip re-quote instead of overspending); a free change to the
// comic says "Free"; a step that only shows something (Read it, a tab, Share) says nothing, because it
// never costs anything. The first chip is the main step, the others are quiet (§ One calm reply).
// Governed users see the price as a share of their usage ("≈2% of your usage"), never dollars
// (conversation/cost.ts). Old messages keep working: plain `suggestions` strings
// still send themselves, and v4 object suggestions ({ label, action | tab | say }) are upgraded
// on the fly. The chip's accessible name is its visible text (label + price), so voice-control
// users can say what they see.
//
// Live queue (agent-editor plan §3 A1; only while the controller carries `queue`): while a run holds the turn with
// nothing sent (plan_pages), a text chip tapped goes to Up next (send() queues it) instead of doing nothing; a chip that
// runs an action waits until the turn is free, so nothing spends behind the director's back; client chips (open the
// reader, a tab, undo) never reach the server and stay live.
//
// Q-SETTLE (the options vanish once the creator has answered): the chips are live only while their reply is the newest
// ask and nothing was sent (ConversationPane). A tap on a chip that does something (sends words or runs an action)
// collapses the row at once to one line, "You chose: Make the cover", while it runs; the message it posts then takes the
// row away for good. A refused tap brings the chips back. Two collapses are read from live state, so a reload agrees: a
// text chip already waiting in Up next, and a free edit chip whose edit is already in the comic (a `patch` posts no
// message, so the doc is what remembers the choice; its alternatives go with it). A free edit whose page is gone is not
// offered. Navigation chips (Read it, See the pages) never collapse the row: they answer nothing.
//
// Two chips are answered right here, with nothing sent: "Keep it" under a picture drawn again (`onKeep`; the comic's own
// next steps come up in its place), and "See your book", which brings the open Book card into view.

import React, { useEffect, useRef, useState } from 'react';
import { Check, Loader2 } from 'lucide-react';
import { isPageStale, isValidNextStep, type ComicDoc, type Msg, type NextStep, type StudioTab } from '../../../../shared/comic/doc';
import { anyRenderBusy } from '../../../../shared/comic/attention';
import { DOC_LIMITS } from '../../../../shared/comic/limits';
import { SPEND_ACTION_TYPES, type DocOp } from '../../../../shared/comic/ops';
import type { ComicStudioController } from '../../useStudio';
import { DOLLAR_CONTEXT } from '../../../../services/costDisplay';
import { costFormat, useCostFormat, type CostFormat } from '../cost';
import { MUTED } from '../../../chat/studioDesign';
import { ChipBadge, ChipButton, cx } from '../ui';
import { isKeepStep, isOwnNoteStep, isQuietStep } from '../../../../shared/comic/chipPolicy';
import { revealApproval } from '../revealApproval';
import { patchStateOf, type PatchState } from './patchState';
import { planButtonPassed } from '../../../../shared/comic/planAsk';

/** A chip as rendered: a structured step, or a legacy string that is simply sent. */
export interface ChipModel {
  step: NextStep;
  /** Legacy `suggestions` string: tapping sends the label as the user's message. */
  legacy?: boolean;
}

const TABS: ReadonlySet<string> = new Set<StudioTab>(['story', 'cast', 'style', 'pages', 'cover', 'media', 'languages', 'read']);

/** v4 `SuggestionChip` objects ({ label, action?, tab?, say? }) → NextStep. */
const upgradeLegacyObject = (s: unknown): NextStep | null => {
  if (!s || typeof s !== 'object') return null;
  const o = s as { label?: unknown; action?: unknown; tab?: unknown; say?: unknown; usd?: unknown };
  if (typeof o.label !== 'string' || !o.label.trim()) return null;
  const usd = typeof o.usd === 'number' && Number.isFinite(o.usd) && o.usd >= 0 ? { usd: o.usd } : {};
  if (o.action && typeof o.action === 'object' && typeof (o.action as { type?: unknown }).type === 'string') {
    const a = o.action as { type: string; pageId?: unknown };
    // open_reader / open_page used to ride in `action`; they are client actions now.
    if (a.type === 'open_reader') return { label: o.label, client: { type: 'open_reader' }, usd: 0 };
    if (a.type === 'open_page' && typeof a.pageId === 'string') return { label: o.label, client: { type: 'open_page', pageId: a.pageId }, usd: 0 };
    return { label: o.label, action: o.action as NextStep['action'], ...usd };
  }
  if (typeof o.tab === 'string' && TABS.has(o.tab)) return { label: o.label, client: { type: 'open_tab', tab: o.tab as StudioTab }, usd: 0 };
  return { label: o.label, ...(typeof o.say === 'string' && o.say.trim() ? { say: o.say } : {}), ...usd };
};

/**
 * Free, client-only next steps for a reply that carries none. Nothing before there are pages (the reply says what comes
 * next, and planning them costs), and nothing while something draws (the line above the message box is the answer).
 */
export const fallbackNextSteps = (doc: ComicDoc | null): NextStep[] => {
  if (!doc?.pages.length || doc.gate?.status === 'open' || doc.workPlan?.status === 'running' || anyRenderBusy(doc)) return [];
  const drawable = doc.pages.filter((p) => p.panels.length > 0);
  const allDrawn = drawable.length > 0 && drawable.every((p) => p.render.status === 'ready' && !isPageStale(doc, p));
  if (allDrawn) return [{ label: 'Read it', client: { type: 'open_reader' }, usd: 0 }];
  return [{ label: 'See the pages', client: { type: 'open_tab', tab: 'pages' }, usd: 0 }];
};

/** The chips a message offers: nextSteps → legacy suggestions → free fallbacks. */
export const chipsFor = (msg: Msg, doc: ComicDoc | null, opts: { fallback?: boolean } = {}): ChipModel[] => {
  const steps = Array.isArray(msg.nextSteps) ? msg.nextSteps.filter(isValidNextStep).slice(0, DOC_LIMITS.nextSteps) : [];
  if (steps.length) return steps.map((step) => ({ step }));
  const legacy = Array.isArray(msg.suggestions) ? (msg.suggestions as unknown[]) : [];
  const fromLegacy: ChipModel[] = [];
  for (const s of legacy) {
    if (typeof s === 'string') {
      if (s.trim() && !fromLegacy.some((c) => c.step.label === s)) fromLegacy.push({ step: { label: s }, legacy: true });
    } else {
      const step = upgradeLegacyObject(s);
      if (step) fromLegacy.push({ step });
    }
    if (fromLegacy.length >= 4) break;
  }
  if (fromLegacy.length) return fromLegacy;
  return opts.fallback ? fallbackNextSteps(doc).map((step) => ({ step })) : [];
};

const DOLLARS = costFormat(DOLLAR_CONTEXT);

/** The tooltip on a price that a tap agrees to. */
export const PAID_TITLE = 'About this much. Tapping is your OK, and the price is checked again before anything is drawn.';

/**
 * Price badge text: "Free" at $0, "≈$0.07" when paid (or "≈2% of your usage" for a governed
 * user), nothing when unpriced.
 */
export const priceBadge = (usd: number | undefined, cost: CostFormat = DOLLARS): string | undefined => {
  if (typeof usd !== 'number' || !Number.isFinite(usd) || usd < 0) return undefined;
  return usd === 0 ? 'Free' : cost.badge(usd);
};

const priceOf = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : undefined);

/** The chip runs a paid action (the server bills it without another gate: the tap is the OK). */
export const isSpendStep = (step: NextStep): boolean => !!step.action && SPEND_ACTION_TYPES.has(step.action.type);

/**
 * The chip's price: its own `usd`, else the quote its spend action carries. A paid action is
 * never shown cheaper than the quote it will be billed against (a "Free" badge on a $0.14
 * action would be a lie), so for spend actions the higher of the two wins.
 */
export const chipUsd = (step: NextStep): number | undefined => {
  const own = priceOf(step.usd);
  const quoted = isSpendStep(step) ? priceOf((step.action as { quotedUsd?: unknown }).quotedUsd) : undefined;
  if (own !== undefined && quoted !== undefined) return Math.max(own, quoted);
  // Client steps (open the reader, a tab, undo…) never reach the server: free by construction,
  // so "Read it" is badged the same whether or not the server priced it.
  if (own === undefined && quoted === undefined && step.client && !step.action) return 0;
  return own ?? quoted;
};

/** A price as servers write it at the end of a label: Free, ≈$0.14, ≈2% of your usage, <0.1% of your usage. */
const PRICE = String.raw`(?:free|[≈<]\s*\$[\d.,]+|[≈<]\s*[\d.,]+%\s*of\s+your\s+usage)`;
const PRICE_SUFFIX = new RegExp(String.raw`(?:\s*\(${PRICE}\)|\s+[·•–—-]\s*${PRICE})\s*$`, 'i');

/**
 * The label as shown next to its badge: a server label that already spells out the price
 * ("Fit to 4:5 (Free)", "Draw 2 pages · ≈$0.14", "Draw 2 pages · ≈2% of your usage") loses that
 * suffix, so the price reads once — and a governed user never sees a dollar suffix.
 */
export const chipLabel = (label: string, badge: string | undefined): string => {
  if (!badge) return label;
  const trimmed = label.replace(PRICE_SUFFIX, '').trim();
  return trimmed || label;
};

/**
 * The step as it is run. A spend action always carries the quote the user saw: an unpriced one
 * gets quotedUsd 0, so anything that costs money comes back as a priced approval card instead of
 * being billed on a tap that showed no price (the server re-gates a quote it would exceed).
 */
export const stepToRun = (step: NextStep): NextStep => {
  if (!isSpendStep(step) || priceOf((step.action as { quotedUsd?: unknown }).quotedUsd) !== undefined) return step;
  return { ...step, action: { ...step.action!, quotedUsd: priceOf(step.usd) ?? 0 } as NextStep['action'] };
};

/** The two honest reasons a change is free. */
export const FREE_BY_STUDIO = 'Free. The studio does this without AI.';
export const FREE_FOR_YOU = 'Free for you.';

/** Actions the editor does in software (no model call at all): the ones that may say FREE_BY_STUDIO. */
const SOFTWARE_ACTIONS: ReadonlySet<string> = new Set([
  'patch', 'restore_plan', 'fit_render', 'restore_render', 'show_breakdown', 'approve_plan', 'pick_style', 'cancel', 'decline_gate', 'ref_crop'
]);

/** What a chip's badge says: its price, "Free" for a free change, and nothing on a step that only shows something. */
export const chipBadge = (step: NextStep, cost: CostFormat = DOLLARS): string | undefined => (step.client && !step.action ? undefined : priceBadge(chipUsd(step), cost));

/** The label beside that badge (a server's own "(Free)" goes from a step that shows no badge too). */
const labelOf = (step: NextStep, badge: string | undefined): string => chipLabel(step.label, badge ?? (step.client && !step.action ? 'Free' : undefined));

/** The trust line on a "Free" badge: only work done purely in software says that no AI draws or writes. */
export const freeTitle = (step: NextStep): string => {
  const a = step.action as { type?: string; useVision?: boolean } | undefined;
  if (a?.type && (SOFTWARE_ACTIONS.has(a.type) || (a.type === 'relayout_balloons' && !a.useVision))) return FREE_BY_STUDIO;
  return FREE_FOR_YOU;
};

/** Text chips go to the director, so they wait while a turn is streaming (or queue, with the live queue on). */
export const sendsText = (c: ChipModel) => c.legacy || (!c.step.action && !c.step.client);

/** The words a text chip sends (runNextStep: its `say`, else its label). */
export const chipText = (c: ChipModel): string => ((!c.legacy && typeof c.step.say === 'string' && c.step.say.trim() ? c.step.say : c.step.label) || '').trim();

/** A chip that answers the reply (sends words or runs an action); navigation chips (Read it, a tab) answer nothing. */
export const answersReply = (c: ChipModel): boolean => sendsText(c) || !!c.step.action;

const sameWords = (a: string, b: string): boolean => a.replace(/\s+/g, ' ').trim().toLowerCase() === b.replace(/\s+/g, ' ').trim().toLowerCase();

/** Where a free edit chip's edit stands in the live doc ('live' for any other chip). */
const chipPatchState = (c: ChipModel, doc: ComicDoc | null | undefined): PatchState =>
  doc && c.step.action?.type === 'patch' ? patchStateOf(doc, (c.step.action as { ops?: DocOp[] }).ops) : 'live';

/**
 * A free edit chip whose edit is already in the comic (or whose page is gone), or a chip about a plan the comic does not
 * have any more: it is not offered as a button again.
 */
export const chipAlreadyDone = (c: ChipModel, doc: ComicDoc | null | undefined): boolean => chipPatchState(c, doc) !== 'live' || (!!doc && planButtonPassed(doc, c.step.action));

/** The free edit chip the creator chose: its edit is in the comic now (the row reads it as the choice, after a reload too). */
export const chipChosenInDoc = (c: ChipModel, doc: ComicDoc | null | undefined): boolean => chipPatchState(c, doc) === 'done';

/**
 * Whether a chip is unavailable right now. Without the live queue a text chip waits for the director (and for a text
 * chip already on its way). With it, a text chip queues instead and only an action chip waits for the turn lock.
 */
export const chipDisabled = (chip: ChipModel, opts: { pending: boolean; textPending: boolean; messageBusy: boolean; queueMode: boolean; turnLocked: boolean }): boolean => {
  if (opts.pending) return true;
  if (opts.queueMode) return !!chip.step.action && !chip.legacy && opts.turnLocked;
  return sendsText(chip) && (opts.messageBusy || opts.textPending);
};

export interface NextStepChipsProps {
  chips: ChipModel[];
  studio: ComicStudioController;
  className?: string;
  /** Keep it (under a picture drawn again): answered here, nothing is sent. Absent, the chip sends its words. */
  onKeep?: () => void;
  /** What the person just decided, in a word or two, before the steps that came up ("Kept."). */
  note?: string;
  /** Something else in the reply is the main step (an open Approve, a question): every chip is quiet. */
  quiet?: boolean;
}

/**
 * A redraw of a page whose drawing does not show the comic as it is now. A free edit beside it ("Make the words fit on page
 * 2") was only the first half, so taking that one leaves the redraw standing.
 */
const redrawsOldPicture = ({ step: { action } }: ChipModel, doc: ComicDoc | null | undefined): boolean =>
  !!doc && action?.type === 'render_pages' && doc.pages.some((p) => !!action.pageIds?.includes(p.id) && !!p.render.asset?.path && isPageStale(doc, p));
/** A chip that is never the main step: the person's own note and "Make another". */
const alwaysQuiet = (step: NextStep): boolean => isOwnNoteStep(step) || isQuietStep(step);
/** The way back to the Book card is the main step where it leads (the book waits for its yes), quiet after another. */
const isWayBack = (step: NextStep): boolean => step.client?.type === 'show_book';

export const NextStepChips: React.FC<NextStepChipsProps> = ({ chips: offered, studio, className, onKeep, note, quiet }) => {
  // Per chip: a long-running navigation (opening the reader) never freezes the others, and a chip that is running cannot
  // be tapped twice. A chip that answers the reply collapses the whole row while it runs (below).
  const [pending, setPending] = useState<ReadonlySet<string>>(() => new Set());
  // Q-SETTLE: the chip the creator tapped, while it runs (the row reads one line until its message takes the row away).
  const [chosen, setChosen] = useState<string | null>(null);
  const cost = useCostFormat(studio);
  const pendingRef = useRef(new Set<string>());
  const mounted = useRef(true);
  const noteRef = useRef<HTMLSpanElement>(null);
  const keptHere = useRef(false);
  const queueMode = Array.isArray(studio.queue);
  const turnLocked = queueMode ? (studio.turnLocked ?? studio.messageBusy) : studio.messageBusy;
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  // The chip that was tapped is gone once the picture is kept: focus goes to the words that say so, never to the page.
  useEffect(() => {
    if (!note || !keptHere.current) return;
    keptHere.current = false;
    noteRef.current?.focus({ preventScroll: true });
  }, [note]);
  // Keys come from the offered row (label and place), before anything is left out: a doc update that retires another
  // chip never shifts them, so `pending` and `chosen` keep pointing at the chip that was tapped.
  const keyed = offered.map((chip, i) => ({ chip, key: `${chip.step.label}:${i}` }));
  // A free edit already in the comic is the creator's choice: the whole row reads it (from the live doc, so a reload and a
  // second tab agree). One whose page is gone is simply not offered.
  const live = keyed.filter((k) => !chipAlreadyDone(k.chip, studio.doc));
  const doneInDoc = live.some((k) => redrawsOldPicture(k.chip, studio.doc)) ? undefined : keyed.find((k) => chipChosenInDoc(k.chip, studio.doc));
  if (!doneInDoc && !live.length && !note) return null;
  // A text chip already waiting in Up next answered this reply too (the queue is the controller's, kept per project).
  const queuedTexts = queueMode ? (studio.queue || []).map((n) => (typeof n?.text === 'string' ? n.text : '')).filter(Boolean) : [];
  const queued = live.find((k) => sendsText(k.chip) && queuedTexts.some((t) => sameWords(t, chipText(k.chip))));
  const tapped = chosen !== null ? keyed.find((k) => k.key === chosen) : undefined;
  const settledOn = tapped ?? doneInDoc ?? queued;
  if (settledOn) {
    const chip = settledOn.chip;
    const running = !!tapped && pending.has(tapped.key);
    const label = labelOf(chip.step, chipBadge(chip.step, cost));
    return (
      <div
        className={cx('flex min-h-7 min-w-0 items-center gap-2 pt-0.5 coarse:min-h-11', className)}
        role="group"
        aria-label="Next steps"
        aria-busy={running || undefined}
        data-chips-settled=""
      >
        <span aria-hidden className="grid size-3.5 shrink-0 place-items-center">
          {running ? <Loader2 className={cx('size-3.5 animate-spin motion-reduce:animate-none', MUTED)} /> : <Check className={cx('size-3.5', MUTED)} strokeWidth={2.5} />}
        </span>
        <span className="min-w-0 text-[13px] leading-snug text-[var(--ds-muted)] [overflow-wrap:anywhere]">
          You chose: <span className="text-[var(--ds-ink)]">{label}</span>
          {settledOn === queued && !tapped ? ' · Up next' : ''}
        </span>
      </div>
    );
  }

  const tap = async (chip: ChipModel, key: string) => {
    if (pendingRef.current.has(key)) return;
    if (onKeep && isKeepStep(chip.step)) {
      keptHere.current = true;
      onKeep();
      return;
    }
    // The Book card is in this chat: bring it into view. When it isn't in what is on screen, the studio puts it back.
    if (chip.step.client?.type === 'show_book') {
      if (!revealApproval(document)) void studio.act({ type: 'offer_book' });
      return;
    }
    pendingRef.current.add(key);
    setPending(new Set(pendingRef.current));
    // Answering the reply collapses the row at once; navigating does not.
    if (answersReply(chip)) setChosen(key);
    try {
      if (chip.legacy) await studio.send(chip.step.label);
      else await studio.runNextStep(stepToRun(chip.step));
    } catch (err) {
      console.warn('[comicstudio] next step failed', err);
    } finally {
      pendingRef.current.delete(key);
      if (mounted.current) {
        setPending(new Set(pendingRef.current));
        // Done: the message it posted has already taken this row away (only the newest reply shows chips), or a free edit
        // is now in the comic, which keeps the row at its one line. Still here otherwise means it was refused: the chips
        // come back.
        setChosen((cur) => (cur === key ? null : cur));
      }
    }
  };

  const mainKey = quiet ? undefined : live.find((k, i) => !alwaysQuiet(k.chip.step) && (i === 0 || !isWayBack(k.chip.step)))?.key;
  return (
    <div className={cx('flex flex-wrap gap-2 pt-0.5', className)} role="group" aria-label="Next steps">
      {note && (
        <span ref={noteRef} role="status" tabIndex={-1} data-chips-note="" className="inline-flex min-h-7 items-center gap-1.5 text-[13px] text-[var(--ds-muted)] outline-none coarse:min-h-11">
          <Check className="size-3.5 shrink-0" strokeWidth={2.5} aria-hidden />
          {note}
        </span>
      )}
      {live.map(({ chip, key }) => {
        const badge = chipBadge(chip.step, cost);
        const label = labelOf(chip.step, badge);
        const busy = pending.has(key);
        // Text chips wait for the director (or queue into Up next); a second text chip waits for the first one's turn.
        const disabled = chipDisabled(chip, {
          pending: busy,
          textPending: live.some((k) => sendsText(k.chip) && pending.has(k.key)),
          messageBusy: studio.messageBusy,
          queueMode,
          turnLocked
        });
        const queuesNow = queueMode && turnLocked && sendsText(chip);
        return (
          <ChipButton
            key={key}
            look={key === mainKey ? 'main' : 'quiet'}
            onClick={() => void tap(chip, key)}
            disabled={disabled}
            aria-busy={busy || undefined}
            title={queuesNow ? 'Adds to Up next. The Director reads it after this step.' : disabled && queueMode && turnLocked ? 'You can tap this after this step.' : undefined}
            // The badge wraps under the label when both no longer fit on one line ("uses a little of your usage" is
            // ~150 px), so the label keeps whole words instead of breaking letter by letter beside it.
            className="min-w-0 flex-wrap"
          >
            {/* The chip's own line breaking moves the badge under the label only when both do not fit at their natural
                widths, so the label is never squeezed beside it; alone on its line it breaks between words (a word
                longer than the line still breaks). No minimum width: one would push a short label's badge ("Read it ·
                Free") onto a second line at every width. The spinner and the label are one item that never wraps, so a
                pending chip never puts its spinner on a line of its own above a long label. */}
            <span data-next-step-lead="" className="inline-flex min-w-0 items-center gap-1.5">
              {busy && <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin motion-reduce:animate-none" aria-hidden />}
              <span data-next-step-label="" className="min-w-0 [overflow-wrap:break-word]">
                {label}
              </span>
            </span>
            {/* The name a screen reader announces is the visible text: "Make the cover, ≈2% of your usage". */}
            {badge && <span className="sr-only">,</span>}
            {badge && ' '}
            {/* The shared chip badge (ui.tsx): ink on the well for a price or a share of usage, never a hue beside it; a
                one-word badge never wraps, a longer one only between words. */}
            {badge && (
              <ChipBadge
                tone={badge === 'Free' ? 'free' : 'paid'}
                title={
                  badge === 'Free'
                    ? freeTitle(chip.step)
                    : chip.step.action?.type === 'plan_pages' && chip.step.action.replaces
                      ? 'Tapping is your OK. The price is checked again before anything is written'
                    : isSpendStep(chip.step)
                      ? PAID_TITLE
                      : 'About this much. You see the price again before anything is drawn.'
                }
              >
                {badge}
              </ChipBadge>
            )}
          </ChipButton>
        );
      })}
    </div>
  );
};
