// The live status line docked above the composer: what the studio is doing right now
// ("Drawing page 3…"), with the rest collapsed behind "+2", and Stop for running jobs.
//
// A run of pictures says how far it is, not which one started last (§ One calm reply): "5 of 12 pages drawn" and Stop, with
// no badge and no "+N" for its own drawings. The number changes page by page, so the line itself is not read out for each
// one: the start and the end of a run are each said once, in a region of their own (RunAnnouncer.tsx).
//
// When renders are still landing with no stream of this tab's own (after a reload, or heard from another tab) it says so.
//
// Each line carries a tiny cost badge (events.ts `activity.cost`): "Free" when software does
// the work, "AI" for a cheap text step, "Image" for a paid drawing — and while a run is going,
// what software saved in it ("Saved ≈$0.07 — done by software, no AI cost", decisions-final
// #6; governed users read it as a share of their usage, never dollars). Honest and subtle:
// badges only appear when the server says what a step costs.
//
// Presence (agent-editor plan §3 A2/A4): when the step names where the director is working (`activity.where`, read as
// studio.presence), the line says the place in words beside its label: "Moving a balloon… page 2 · 1 balloon".
// Steps that name no place read exactly as before.
//
// Plan of work (live-agent.md § Plan of work): while an approved plan runs, this same line leads with where the run is
// ("Step 2 of 4 · Drawing page 3…", borrowing only an activity of the kind the row runs, never a Director edit; while it
// draws several pictures, the count alone: "5 of 12 pages drawn") and shows the run under it, unless it counts: a slim
// bar on phones, a stepper of the rows on tablets and desktops. Its Stop pauses the plan
// (the plan's card then offers Resume). While a Director turn is in flight the line offers no Stop: the composer's Stop
// is the turn's, and it leaves the plan running. One status line, never a second one.
//
// One rule for the words (dr-dock): activityLineLabel is what this line and the phone's Director Dock both say.
//
// The turn's own line (work-receipts.md): while the reply is on its way and the conversation shows it in view
// (ConversationPane's DirectorProgress: "Updating the cast…", else "Thinking…"), this line leaves the turn's steps to it and
// shows only other work beside the turn (a plan's run, renders landing, a job's step), else nothing: the same words are
// never live in two places.

import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Square } from 'lucide-react';
import type { WorkPlan } from '../../../shared/comic/doc';
import { progressOf } from '../../../shared/comic/workPlan';
import { cn } from '../../../lib/utils';
import type { ActivityItem, StudioPresence } from '../types';
import type { ComicStudioController } from '../useStudio';
import { activeActivities, presencePlace } from '../studioReducer';
import { useFormFactor } from '../mobile/useFormFactor';
import { drawingRunOf, runLine } from './runNews';
import { useCostFormat } from './cost';
import { cx, plural } from './ui';
import { RADIUS_CONTROL, TONE_CHIP, TRANSITION } from '../../chat/studioDesign';

export type ActivityCost = 'free' | 'text' | 'image';

/** A live label as a line under way: "Updating the cast" → "Updating the cast…" (one that ends a sentence keeps its mark). */
export const ellipsize = (label: string) => {
  const clean = label.trim();
  if (!clean) return 'Working…';
  return /[.…!?]$/.test(clean) ? clean : `${clean}…`;
};

/** The cost class the server attached to an activity line (absent on older servers). */
export const activityCost = (a: ActivityItem | undefined): ActivityCost | undefined => {
  const c = (a as (ActivityItem & { cost?: unknown }) | undefined)?.cost;
  return c === 'free' || c === 'text' || c === 'image' ? c : undefined;
};

const COST_BADGE: Record<ActivityCost, { text: string; title: string; cls: string }> = {
  free: {
    text: 'Free',
    title: 'Free. The studio does this without AI.',
    cls: TONE_CHIP.success
  },
  text: {
    text: 'AI',
    title: 'Uses the AI writer. A fraction of a cent.',
    cls: 'bg-[var(--ds-well-strong)] text-[var(--ds-muted)]'
  },
  image: {
    text: 'Image',
    title: 'Draws a picture. You saw the price before it started.',
    cls: 'bg-[var(--ds-accent-soft)] text-[var(--ds-ink)]'
  }
};

/** Where the director is working, in words (pure; it lives beside the presence slice in studioReducer.ts). */
export { presencePlace };

/** The live line presence belongs to: the newest one with its label (presence carries the label of its start). */
const presenceLineId = (active: ActivityItem[], presence: StudioPresence | null | undefined): string | undefined => {
  if (!presence?.label) return undefined;
  for (let i = active.length - 1; i >= 0; i -= 1) if ((active[i].label || '').trim() === presence.label) return active[i].id;
  return undefined;
};

/**
 * The place words beside a label, muted. Visible text only, so a button's name still starts with what it shows; the
 * space sits outside the span so the computed name keeps it ("balloon… page 2", not "balloon…page 2").
 */
const PlaceWords: React.FC<{ words: string }> = ({ words }) => (
  <>
    {' '}
    <span data-activity-where className="text-[var(--ds-muted)]">
      {words}
    </span>
  </>
);

/** A governed user's words for the AI-writer step: no money words at all (P1-LIMITS rule). */
export const GOVERNED_TEXT_COST_TITLE = 'Uses the AI writer. It barely touches your usage.';

export const CostBadge: React.FC<{ cost: ActivityCost; className?: string; governed?: boolean }> = ({ cost, className, governed }) => {
  const b = COST_BADGE[cost];
  const title = governed && cost === 'text' ? GOVERNED_TEXT_COST_TITLE : b.title;
  return (
    <span title={title} className={cx('inline-flex shrink-0 items-center rounded-full px-1.5 py-px text-[10px] font-semibold leading-4', b.cls, className)}>
      {b.text}
      <span className="sr-only">{`. ${title}`}</span>
    </span>
  );
};

/**
 * What software saved during the current run: the doc's running savedUsd minus its value when
 * the line was last idle. Pure helper for tests; the component keeps the baseline in a ref.
 */
export const savedSince = (currentSavedUsd: number | undefined, baseline: number | undefined): number => {
  const now = typeof currentSavedUsd === 'number' && Number.isFinite(currentSavedUsd) ? currentSavedUsd : 0;
  const base = typeof baseline === 'number' && Number.isFinite(baseline) ? baseline : now;
  const d = Math.round((now - base) * 10000) / 10000;
  return d > 0 ? d : 0;
};

/** The comic's plan of work while it runs (null otherwise). */
export const runningPlanOf = (doc: { workPlan?: WorkPlan } | null | undefined): WorkPlan | null =>
  doc?.workPlan?.status === 'running' && Array.isArray(doc.workPlan.steps) && doc.workPlan.steps.length > 0 ? doc.workPlan : null;

/**
 * The newest live activity that can be the running row's own: a drawing for a sheets, pages or cover row, the writer for
 * the plan row, the reading model for the read row ("I study your drawings"). A Director edit beside the run ("Editing
 * dialogue", free) is never the plan's step.
 */
export const planActivityOf = (plan: Pick<WorkPlan, 'steps'>, active: readonly ActivityItem[]): ActivityItem | undefined => {
  const step = progressOf(plan).step;
  const want: ActivityCost | null = !step ? null : step.kind === 'plan' || step.kind === 'read' ? 'text' : step.kind === 'ready' ? null : 'image';
  if (!want) return undefined;
  for (let i = active.length - 1; i >= 0; i -= 1) if (activityCost(active[i]) === want) return active[i];
  return undefined;
};

/**
 * The line's words while a plan runs: "Step 2 of 4 · Drawing page 3…" (what the row is drawing right now when the server
 * said so, planActivityOf, else the row's own words: "Step 2 of 4 · Drawing pages…").
 */
export const planRunLabel = (plan: Pick<WorkPlan, 'steps'>, latest?: string): string => {
  const at = progressOf(plan);
  const doing = latest && latest.trim() ? latest : at.label;
  return `Step ${at.index} of ${at.total} · ${ellipsize(doing)}`;
};

/** The run under the line: a slim bar on phones, the rows as a stepper on wider screens. */
export const PlanRunProgress: React.FC<{ plan: Pick<WorkPlan, 'steps'>; slim: boolean }> = ({ plan, slim }) => {
  const at = progressOf(plan);
  const done = plan.steps.filter((s) => s.status === 'done').length;
  if (slim) {
    // Done rows fill the bar; the running row counts as half.
    const running = plan.steps.some((s) => s.status === 'running') ? 0.5 : 0;
    const pct = Math.min(100, Math.round(((done + running) / Math.max(1, at.total)) * 100));
    return (
      <div className="mx-1 mb-1 h-1 overflow-hidden rounded-full bg-[var(--ds-well-strong)]" data-plan-run="bar" aria-hidden>
        <div className="h-full rounded-full bg-[var(--ds-ink)] transition-[width] duration-[var(--ds-motion-medium)] motion-reduce:transition-none" style={{ width: `${pct}%` }} />
      </div>
    );
  }
  return (
    <ol className="mb-1 ml-4 flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11.5px] text-[var(--ds-muted)]" data-plan-run="stepper" aria-label="Plan of work">
      {plan.steps.map((step, i) => {
        const current = step.status === 'running' || (step.status !== 'done' && i === at.index - 1);
        return (
          <li key={step.id} className="flex min-w-0 items-center gap-1" aria-current={current ? 'step' : undefined}>
            {i > 0 && <span aria-hidden className="h-px w-2.5 bg-[var(--ds-hairline)]" />}
            {step.status === 'done' && <Check className="h-3 w-3 shrink-0 text-[var(--ds-ink)]" aria-hidden />}
            <span className={cn('truncate', current && 'font-medium text-[var(--ds-ink)]')}>
              {step.label}
              {step.status === 'done' && <span className="sr-only"> (done)</span>}
            </span>
          </li>
        );
      })}
    </ol>
  );
};

export interface ActivityLineProps {
  studio: ComicStudioController;
  className?: string;
  /**
   * Phones with the board out of sight: the status itself opens the board where the work shows
   * ("Drawing page 3… View"). It replaces the separate "N pages rendering · View" pill, so the chat
   * keeps one status row instead of two (P1-QA phone-content: the message list keeps ≥ 45 %).
   */
  onView?: () => void;
  /** What View opens, for its spoken name ("View the pages"). */
  viewLabel?: string;
  /**
   * The turn's own live line is in view in the conversation (DirectorProgress): the Director's steps and its "Thinking…"
   * are said there, so this line shows only other work, or nothing.
   */
  turnInView?: boolean;
}

/** The controller facts the live line reads (ActivityLine and the phone's Director Dock). */
export type LiveLineSource = Pick<ComicStudioController, 'activity' | 'busy' | 'attachOnly' | 'renderingTotal' | 'doc' | 'messageBusy' | 'cancelling'>;

/** What the live line says right now: its words, the activity they came from, and the run it belongs to. */
export interface LiveLine {
  label: string;
  /** The line's own activity (the newest, or the running plan row's). */
  latest?: ActivityItem;
  /** The live activities the line shows (without the turn's own steps while its line is in view). */
  active: ActivityItem[];
  plan: WorkPlan | null;
  /** Renders landing with no stream of this tab's own. */
  detached: boolean;
  /** A Stop now would pause the running plan (no Director turn in flight). */
  pausing: boolean;
  /** The line counts a run's pictures ("5 of 12 pages drawn"). */
  counting?: boolean;
}

/**
 * The live line's words, one rule for the chat's ActivityLine and the phone's Director Dock (dr-dock), so the two never
 * say different things. Null while nothing is under way (or, with `turnInView`, while the turn's own line in the
 * conversation says it all).
 */
export const activityLineLabel = (studio: LiveLineSource, opts: { turnInView?: boolean } = {}): LiveLine | null => {
  const all = activeActivities(studio.activity);
  const turnInView = !!opts.turnInView;
  // The turn's steps, while its own line shows them in the conversation, are not repeated here.
  const active = turnInView ? all.filter((a) => a.source !== 'director') : all;
  // Renders landing with no stream of this tab's own: none at all, or only an attach hearing work started elsewhere
  // (a reload mid-render, another tab). Their start lines went out before the attach joined, so the doc's count speaks.
  const detached = (!studio.busy || !!studio.attachOnly) && studio.renderingTotal > 0;
  const plan = runningPlanOf(studio.doc);
  const visible = all.length > 0 || !!studio.busy || detached || !!plan;
  if (!visible) return null;
  // Nothing beside the turn: its own line says it all (a Stop winding down still says so here).
  if (turnInView && !plan && !detached && !active.length && !studio.cancelling) return null;
  // The line's own activity: the newest one, or while a plan runs the newest that is its running row's (the rest,
  // a Director edit beside the run included, stay behind "+N").
  const latest = plan ? planActivityOf(plan, active) : active[active.length - 1];
  // A Stop pressed while a Director turn runs is the turn's (the server stops only the turn), so only a Stop with no turn
  // in flight pauses the plan, and only then does the line say so.
  const pausing = !!plan && !studio.messageBusy;
  // A run of several pictures: how many are done says more than which one started last. A turn's own step that is newer
  // (the Director at work beside the run) keeps its words.
  const drawingNow = !!plan || detached || (!!studio.busy && !studio.messageBusy) || active.some((a) => activityCost(a) === 'image');
  const run = drawingNow && latest?.source !== 'director' ? drawingRunOf(studio.doc) : null;
  const counted = runLine(run);
  const label = studio.cancelling
    ? pausing
      ? 'Pausing. What is being drawn now finishes and is kept…'
      : 'Stopping. What is being drawn now finishes and is kept…'
    : counted
      ? // "5 of 12 pages drawn" is a count, not a step under way: no "…" after it.
        /^\d/.test(counted)
        ? counted
        : ellipsize(counted)
      : plan
        ? planRunLabel(plan, latest?.label)
        : latest
          ? ellipsize(latest.label)
          : detached
            ? `${plural(studio.renderingTotal, 'picture')} still drawing…`
            : studio.messageBusy
              ? 'Thinking…'
              : 'Working…';
  return { label, latest, active, plan, detached, pausing, ...(counted && !studio.cancelling ? { counting: true } : {}) };
};

export const ActivityLine: React.FC<ActivityLineProps> = ({ studio, className, onView, viewLabel = 'View the pages', turnInView = false }) => {
  const [open, setOpen] = useState(false);
  const line = activityLineLabel(studio, { turnInView });
  // Something is under way at all (the turn's own line in view or not): the savings baseline holds while it is.
  const visible = !!(turnInView ? activityLineLabel(studio) : line);
  const savedUsd = studio.doc?.spend.savedUsd;
  const fmt = useCostFormat(studio);
  const ff = useFormFactor();
  const phone = ff.layout === 'single' || ff.layout === 'single-rail';

  // Baseline of "saved by software" while idle; the delta during a run is what this run saved.
  const baseline = useRef<number | undefined>(savedUsd);
  useEffect(() => {
    if (!visible) baseline.current = savedUsd ?? 0;
  }, [visible, savedUsd]);

  if (!line) return null;
  const { label, latest, active, plan, detached, pausing, counting } = line;
  // The run's own drawings are in its count, not behind "+N".
  const rest = active.filter((a) => (counting ? activityCost(a) !== 'image' : a !== latest));
  const others = rest.length;
  // A running plan can be paused whenever no Director turn is in flight (its run is this tab's action stream, or one
  // heard from elsewhere); during a turn the composer's Stop is the turn's own.
  const canStop = (studio.busy && !studio.messageBusy) || detached || pausing;
  const cost = studio.cancelling || counting ? undefined : activityCost(latest);
  const saved = savedSince(savedUsd, baseline.current);
  // Presence: the place goes beside the line it came from (not beside a job's line that happens to be newer).
  const place = studio.cancelling ? null : presencePlace(studio.doc, studio.presence);
  const placeLineId = place ? presenceLineId(active, studio.presence) : undefined;
  const latestPlace = latest && !counting && placeLineId === latest.id ? place : null;

  return (
    <div className={cx('min-w-0 px-1', className)}>
      {/* Wraps on a narrow phone: the badges and Stop drop to a second line instead of squeezing
          what the studio is doing down to "Dra…" (the label keeps at least 8rem). */}
      <div {...(counting ? { 'data-run-count': '' } : { role: 'status', 'aria-live': 'polite' as const })} className="flex min-h-[28px] min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-[12.5px] text-[var(--ds-muted)]">
        <span className="relative flex h-2 w-2 shrink-0" aria-hidden>
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[var(--ds-accent)] opacity-40 motion-reduce:animate-none" />
          <span className="relative inline-flex h-2 w-2 rounded-full bg-[var(--ds-accent)]" />
        </span>
        {onView ? (
          <button
            type="button"
            onClick={onView}
            title={`${latestPlace ? `${label} ${latestPlace}` : label} ${viewLabel}`}
            data-activity-view
            className={cx(
              'flex min-h-[28px] min-w-0 flex-1 basis-[8rem] items-center gap-1.5 text-left text-[var(--ds-ink)] hover:bg-[var(--ds-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ds-ring)] coarse:min-h-[44px]',
              RADIUS_CONTROL,
              TRANSITION
            )}
          >
            <span className="min-w-0 truncate">
              {label}
              {latestPlace && <PlaceWords words={latestPlace} />}
            </span>{' '}
            <span className="shrink-0 font-medium text-[var(--ds-accent)]">
              View{' '}
              <span className="sr-only">{viewLabel.replace(/^View\s*/, '')}</span>
            </span>
          </button>
        ) : (
          <span className="min-w-0 flex-1 basis-[8rem] truncate text-[var(--ds-ink)]" title={latestPlace ? `${label} ${latestPlace}` : label}>
            {label}
            {latestPlace && <PlaceWords words={latestPlace} />}
          </span>
        )}
        {cost && <CostBadge cost={cost} governed={fmt.governed} />}
        {saved > 0 && (
          <span
            className={`shrink-0 rounded-full px-1.5 py-px text-[10.5px] font-medium leading-4 ${TONE_CHIP.success}`}
            title="Free. The studio did this without AI."
          >
            {fmt.saved(saved)}
            <span className="sr-only">. The studio did this without AI.</span>
          </span>
        )}
        {others > 0 && (
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
            title={`${others} more ${others === 1 ? 'step' : 'steps'}`}
            className="inline-flex min-h-[28px] shrink-0 items-center gap-0.5 rounded-full px-2 py-0.5 text-[11.5px] font-medium hover:bg-[var(--ds-hover)] hover:text-[var(--ds-ink)] coarse:min-h-[44px] coarse:min-w-[44px] coarse:justify-center"
          >
            +{others}
            <ChevronDown className={cx('h-3 w-3 transition-transform motion-reduce:transition-none', open && 'rotate-180')} aria-hidden />
          </button>
        )}
        {canStop && !studio.cancelling && (
          <button
            type="button"
            onClick={() => void studio.cancel()}
            // A real 44 px pill on touch (no ::after spill under the composer — P1-QA hit-target finding).
            className="inline-flex min-h-[28px] shrink-0 items-center gap-1 rounded-full border border-[var(--ds-hairline)] px-2.5 py-0.5 text-[11.5px] font-medium hover:bg-[var(--ds-hover)] hover:text-[var(--ds-ink)] coarse:min-h-[44px] coarse:px-3.5"
            title={pausing ? 'Pause here. Pictures being drawn now finish and are kept. Resume carries on.' : 'Stop here. Pictures being drawn now finish and are kept.'}
          >
            <Square className="h-2.5 w-2.5 fill-current" aria-hidden /> Stop
          </button>
        )}
      </div>
      {/* While the line counts the pictures, the count is the progress: the card in the chat has the one bar. */}
      {plan && !studio.cancelling && !counting && <PlanRunProgress plan={plan} slim={phone} />}
      {open && others > 0 && (
        <ul className="mb-1 ml-4 space-y-0.5 border-l border-[var(--ds-hairline)] pl-3 text-[12px] text-[var(--ds-muted)]">
          {rest
            .slice()
            .reverse()
            .map((a) => {
              const c = activityCost(a);
              return (
                <li key={a.id} className="flex min-w-0 items-center gap-1.5">
                  <span className="min-w-0 truncate">
                    {ellipsize(a.label)}
                    {place && a.id === placeLineId && <PlaceWords words={place} />}
                  </span>
                  {c && <CostBadge cost={c} governed={fmt.governed} />}
                </li>
              );
            })}
        </ul>
      )}
    </div>
  );
};
