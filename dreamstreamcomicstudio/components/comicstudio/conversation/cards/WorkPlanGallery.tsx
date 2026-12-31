// Gallery demos (Settings → Gallery → Comic Studio) for the run of a comic (docs/features/live-agent.md § Plan of work):
// the card as offered on an own key (dollars, the key's balance left) and on DreamStream's allowance (shares of the
// usage, never dollars), the run under the ActivityLine (the stepper on tablets and desktops, the slim bar on phones),
// the fresh card a checkpoint the creator ticked posts (the rest, priced now), a plan paused with Stop (its own Resume
// and End plan), and the closed one-liners; then the comic's one offer, the Book card (docs/features/simple-creation.md
// § The Book card): offered on an own key, on the allowance, moved by a reply that changed it, waiting for a look, and for
// a young creator whose balance is short (the shorter book that fits, "Ask a grown-up for more"). Synthetic only: invented comics,
// invented prices; nothing reaches the server (Approve, Make it!, Not now and the pickers do nothing here).

import React from 'react';
import { createEmptyDoc, type ComicDoc, type WorkPlan, type WorkPlanCard as WorkPlanCardData, type WorkStep } from '../../../../shared/comic/doc';
import { stepLabel } from '../../../../shared/comic/workPlan';
import type { ComicStudioController } from '../../useStudio';
import { PlanRunProgress, planRunLabel } from '../ActivityLine';
import { WorkPlanCard } from './WorkPlanCard';

const step = (id: string, kind: WorkStep['kind'], usd: number, extra: Partial<WorkStep> = {}, planKind: WorkPlan['kind'] = 'run'): WorkStep => ({
  id,
  kind,
  label: stepLabel(kind, extra.count, planKind),
  usd,
  status: 'todo',
  ...extra
});

/** An invented six-page comic's plan: the writer's plan, three cast sheets, six pages (repair passes may cost more), the cover. */
const STEPS: WorkStep[] = [
  step('gl_wp_plan', 'plan', 0.03, { count: 6, maxUsd: 0.09 }),
  step('gl_wp_sheets', 'sheets', 0.12, { count: 3 }),
  step('gl_wp_pages', 'pages', 0.48, { count: 6, maxUsd: 0.6 }),
  step('gl_wp_cover', 'cover', 0.08)
];

const plan = (id: string, over: Partial<WorkPlan>): WorkPlan => ({ id, kind: 'run', status: 'proposed', steps: STEPS, createdAt: 1, ...over });

const cardFor = (p: WorkPlan, closed?: WorkPlanCardData['closed']): WorkPlanCardData => ({
  type: 'work_plan',
  id: `${p.id}_card`,
  planId: p.id,
  kind: p.kind,
  steps: p.steps,
  ...(closed ? { closed } : {})
});

type Studio = Pick<ComicStudioController, 'act' | 'doc' | 'byok' | 'caps' | 'patch' | 'undo' | 'canUndo' | 'urlFor' | 'openPage' | 'setTab'>;
const studioFor = (workPlan: WorkPlan | undefined, who: 'own-key' | 'allowance' | 'young', doc: Partial<ComicDoc> = {}): Studio =>
  ({
    doc: { ...createEmptyDoc(`gl_${workPlan?.id ?? 'none'}`, 'A small comic', 1), ...doc, workPlan } as ComicDoc,
    act: async () => undefined,
    patch: async () => undefined,
    undo: () => undefined,
    openPage: () => undefined,
    setTab: () => undefined,
    canUndo: false,
    urlFor: () => undefined,
    byok: who === 'own-key',
    caps:
      who === 'allowance'
        ? { usage: { governed: true, pctPerStandardPage: 2 }, simple: true }
        : who === 'young'
          ? { usage: { governed: true, pctPerStandardPage: 2 }, simple: true, youngCreator: true }
          : null
  }) as unknown as Studio;

// ── The Book card (KID-4) ─────────────────────────────────────────────────────

/** An invented four-page kids book: the story, two characters' pictures, four pages and a cover. */
const BOOK_STEPS: WorkStep[] = [
  step('gl_bk_plan', 'plan', 0.02, { count: 4, maxUsd: 0.05 }, 'book'),
  step('gl_bk_sheets', 'sheets', 0.08, { count: 2 }, 'book'),
  step('gl_bk_pages', 'pages', 0.32, { count: 4, maxUsd: 0.4 }, 'book'),
  step('gl_bk_cover', 'cover', 0.08, {}, 'book')
];
const bookPlan = (id: string, over: Partial<WorkPlan>): WorkPlan => ({ id, kind: 'book', status: 'proposed', steps: BOOK_STEPS, createdAt: 1, ...over });
const character = (id: string, name: string, tier: 'lead' | 'support') => ({ id, name, tier, refs: [], sheet: { status: 'none', history: [] } });
const BASE = createEmptyDoc('gl_book', 'Bo and the Moon Kite', 1);
const BOOK_DOC = {
  brief: { ...BASE.brief, logline: 'Bo builds a kite that flies all the way to the moon, and brings a friend back.', audience: 'Kids' },
  format: { ...BASE.format, pageCount: 4 },
  style: { ...BASE.style, status: 'locked', presetId: 'watercolor-storybook' },
  cast: [character('gl_bk_bo', 'Bo', 'lead'), character('gl_bk_pip', 'Pip', 'support')]
} as unknown as Partial<ComicDoc>;
/** The same comic with two more pages, as the reply that changed it moved the card. */
const BOOK_LONGER_DOC = { ...BOOK_DOC, format: { ...BASE.format, pageCount: 6 } } as unknown as Partial<ComicDoc>;
/** Three looks are out for the person to pick. */
const BOOK_WAITING_DOC = {
  ...BOOK_DOC,
  style: { ...BASE.style, options: [{ id: 'gl_look', label: 'Ink', spec: 'ink', render: { status: 'rendering', history: [] } }] }
} as unknown as Partial<ComicDoc>;
const BOOK_KEY = bookPlan('gl_bk_key', { left: { usd: 4.2 } });
const BOOK_ALLOWANCE = bookPlan('gl_bk_allowance', { left: { pct: 63 } });
const BOOK_SHORT = bookPlan('gl_bk_short', { left: { pct: 0.8 }, short: { fits: 4 } });
const BOOK_MOVED = bookPlan('gl_bk_moved', {
  left: { usd: 4.2 },
  was: { usd: 0.5, reason: 'pages', n: 6 },
  steps: BOOK_STEPS.map((s) => (s.kind === 'pages' ? { ...s, count: 6, usd: 0.48, maxUsd: 0.6 } : s))
});
const BOOK_WAITING = bookPlan('gl_bk_waiting', { left: { usd: 4.2 } });
const BOOK_SIMPLE_DOC = { ...BOOK_DOC, settings: { ...BASE.settings, voice: 'simple' } } as unknown as Partial<ComicDoc>;
const BOOK_SHORT_DOC = { ...BOOK_LONGER_DOC, settings: { ...BASE.settings, voice: 'young' } } as unknown as Partial<ComicDoc>;

const OFFERED_KEY = plan('gl_wp_key', { left: { usd: 4.2 } });
const OFFERED_ALLOWANCE = plan('gl_wp_allowance', { left: { pct: 63 } });
const RUNNING = plan('gl_wp_running', {
  status: 'running',
  approvedUsd: 0.71,
  approvedAt: 2,
  steps: STEPS.map((s, i) => ({ ...s, status: i < 2 ? 'done' : i === 2 ? 'running' : 'todo' }))
});
const CHECKPOINT = plan('gl_wp_checkpoint', {
  stop: { reason: 'checkpoint', stepId: 'gl_wp_pages', at: 3 },
  left: { usd: 4.08 },
  steps: STEPS.slice(2)
});
const PAUSED = plan('gl_wp_paused', {
  status: 'paused',
  approvedUsd: 0.71,
  approvedAt: 2,
  stop: { reason: 'stopped', at: 3 },
  steps: STEPS.map((s, i) => ({ ...s, status: i < 2 ? 'done' : 'todo' }))
});

const Caption: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <figcaption className="text-[11px] font-medium text-[var(--ds-muted)]">{children}</figcaption>
);

export function WorkPlanGallery() {
  const demos = React.useMemo(
    () => ({
      key: studioFor(OFFERED_KEY, 'own-key'),
      allowance: studioFor(OFFERED_ALLOWANCE, 'allowance'),
      running: studioFor(RUNNING, 'own-key'),
      checkpoint: studioFor(CHECKPOINT, 'own-key'),
      paused: studioFor(PAUSED, 'own-key'),
      gone: studioFor(undefined, 'own-key'),
      bookKey: studioFor(BOOK_KEY, 'own-key', BOOK_DOC),
      bookMoved: studioFor(BOOK_MOVED, 'own-key', BOOK_LONGER_DOC),
      bookWaiting: studioFor(BOOK_WAITING, 'own-key', BOOK_WAITING_DOC),
      bookAllowance: studioFor(BOOK_ALLOWANCE, 'allowance', BOOK_SIMPLE_DOC),
      bookShort: studioFor(BOOK_SHORT, 'young', BOOK_SHORT_DOC)
    }),
    []
  );
  return (
    <div className="grid gap-4 sm:grid-cols-2" data-slot="work-plan-gallery">
      <figure className="m-0 space-y-1.5">
        <Caption>What happens next · offered on an own key (one Approve runs every step)</Caption>
        <WorkPlanCard card={cardFor(OFFERED_KEY)} studio={demos.key} />
      </figure>
      <figure className="m-0 space-y-1.5">
        <Caption>On DreamStream’s allowance · shares of the usage, never dollars</Caption>
        <WorkPlanCard card={cardFor(OFFERED_ALLOWANCE)} studio={demos.allowance} />
      </figure>
      <figure className="m-0 space-y-1.5">
        <Caption>Running · the card ticks off its rows</Caption>
        <WorkPlanCard card={cardFor(RUNNING)} studio={demos.running} />
      </figure>
      <figure className="m-0 space-y-1.5">
        <Caption>{`The ActivityLine while it runs · “${planRunLabel(RUNNING)}”`}</Caption>
        <div className="space-y-3">
          <PlanRunProgress plan={RUNNING} slim={false} />
          <PlanRunProgress plan={RUNNING} slim />
        </div>
      </figure>
      <figure className="m-0 space-y-1.5">
        <Caption>At a checkpoint the creator ticked · a fresh card with the rest, priced now</Caption>
        <WorkPlanCard card={cardFor(CHECKPOINT)} studio={demos.checkpoint} />
      </figure>
      <figure className="m-0 space-y-1.5">
        <Caption>Paused with Stop · Resume carries on under the same approval, End plan keeps what it made</Caption>
        <WorkPlanCard card={cardFor(PAUSED)} studio={demos.paused} />
      </figure>
      <figure className="m-0 space-y-1.5">
        <Caption>Closed · a newer price replaced it, done, or ended</Caption>
        <div className="space-y-2">
          <WorkPlanCard card={cardFor(OFFERED_KEY, 'replaced')} studio={demos.gone} />
          <WorkPlanCard card={cardFor(RUNNING, 'done')} studio={demos.gone} />
          <WorkPlanCard card={cardFor(PAUSED, 'ended')} studio={demos.gone} />
        </div>
      </figure>
      <figure className="m-0 space-y-1.5" data-gallery-demo="book-card">
        <Caption>Book card · the comic’s one offer: free Look, Length, Characters and In your book, one Approve</Caption>
        <WorkPlanCard card={cardFor(BOOK_KEY)} studio={demos.bookKey} />
      </figure>
      <figure className="m-0 space-y-1.5">
        <Caption>Book card, moved by a reply that made it longer · it says how the price changed, once</Caption>
        <WorkPlanCard card={cardFor(BOOK_MOVED)} studio={demos.bookMoved} />
      </figure>
      <figure className="m-0 space-y-1.5">
        <Caption>Book card, while looks are out to pick from · one line, no price and no button</Caption>
        <WorkPlanCard card={cardFor(BOOK_WAITING)} studio={demos.bookWaiting} />
      </figure>
      <figure className="m-0 space-y-1.5">
        <Caption>Book card on DreamStream’s allowance · Make it! for a simple voice, shares never dollars</Caption>
        <WorkPlanCard card={cardFor(BOOK_ALLOWANCE)} studio={demos.bookAllowance} />
      </figure>
      <figure className="m-0 space-y-1.5">
        <Caption>Book card, a young creator who is short · the shorter book that fits, Ask a grown-up for more</Caption>
        <WorkPlanCard card={cardFor(BOOK_SHORT)} studio={demos.bookShort} />
      </figure>
    </div>
  );
}

export default WorkPlanGallery;
