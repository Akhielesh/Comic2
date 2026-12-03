// QA scene `work-plan` (kids-talk KID-1 / ag-plan; the scene contract is in qa/app/index.tsx): the Director's plan of
// work in the real reply rows (docs/features/live-agent.md § Plan of work). "Make the whole comic" gets one card: every
// step left in order, each Free or priced, a "Show me first" checkpoint under each paid row after the first, the total
// and what is left, then Approve (ink) and Not now.
//
//   ?surface=app&scene=work-plan                    offered, on DreamStream's allowance (shares of the usage, no $)
//                              &who=key             offered on an own key (dollars, the key's balance left)
//                              &state=running       approved and running: the ActivityLine's "Step 3 of 4 · …" with the
//                                                   run under it (a slim bar on phones, a stepper on wider screens)
//                              &state=paused        paused with Stop: the run's message carries the Resume chip
//
// Over the browser-safe QA controller (components/comicstudio/testing/qaController.ts): nothing reaches the network
// and nothing spends; Approve, Not now, Stop and Resume are recorded in window.__qaOps. The allowance view reads a
// synthetic usage status published before the first render, so no status is fetched. Synthetic plan and prices only.

import React, { useMemo, useState } from 'react';
import { cn } from '../../../lib/utils';
import { CANVAS_BG, HEADING, INK, MUTED, OVERLINE } from '../../../components/chat/studioDesign';
import { Segmented } from '../../../components/ds';
import type { ComicDoc, Msg, RenderState, WorkPlan, WorkStep } from '../../../shared/comic/doc';
import { ceilingFor, planMaxUsd, planTotalUsd, stepLabel } from '../../../shared/comic/workPlan';
import { AssistantMessage, UserBubble } from '../../../components/comicstudio/conversation/MessageItem';
import { ActivityLine } from '../../../components/comicstudio/conversation/ActivityLine';
import { QA_NOW, makeQaDoc } from '../../../components/comicstudio/testing/qaFixtures';
import { useQaController, type QaSceneInit } from '../../../components/comicstudio/testing/qaController';
import { publishAllowanceStatus, type AllowanceStatus } from '../../../services/usageAllowance';
import type { QaAppScene } from '../index';

export type WorkPlanSceneState = 'offered' | 'running' | 'paused';
export type WorkPlanSceneWho = 'allowance' | 'key';

/** A synthetic governed usage status: 62% left, one Standard page about 1.2% of the usage. */
const QA_ALLOWANCE: AllowanceStatus = {
  enabled: true, governed: true, pctUsed: 38, pctLeft: 62, exhausted: false, crossed: [30], resetsAt: null,
  friendlyUnits: { standardPages: 50, draftPages: 120, pctPerStandardPage: 1.2, label: 'about 50 standard comic pages left' },
  usePlatformAllowance: true, byokFallbackMode: 'ask', byokAvailable: false
};

const PLAN_ID = 'wp_qa_plan';
const CARD_ID = 'wp_qa_card';

const step = (id: string, kind: WorkStep['kind'], usd: number, extra: Partial<WorkStep> = {}): WorkStep => ({
  id,
  kind,
  label: stepLabel(kind, extra.count),
  usd,
  status: 'todo',
  ...extra
});

/** An invented six-page comic: the plan (free), two cast sheets, six pages (repair passes may cost more), the cover. */
const STEPS: WorkStep[] = [
  step('wp_qa_plan_step', 'plan', 0, { count: 6 }),
  step('wp_qa_sheets', 'sheets', 0.08, { count: 2 }),
  step('wp_qa_pages', 'pages', 0.48, { count: 6, maxUsd: 0.6 }),
  step('wp_qa_cover', 'cover', 0.08)
];

const settled = <R extends RenderState>(r: R): R => (r.status === 'queued' || r.status === 'rendering' ? { ...r, status: 'ready' } : r);

/** The scene's comic: lake-1p with nothing drawing, the ask, the reply with the card, and (paused) the run's message. */
export const workPlanSceneDoc = (state: WorkPlanSceneState, who: WorkPlanSceneWho): ComicDoc => {
  const base = makeQaDoc('lake-1p');
  const steps: WorkStep[] =
    state === 'offered' ? STEPS : STEPS.map((s, i) => ({ ...s, status: i < 2 ? 'done' : i === 2 && state === 'running' ? 'running' : 'todo' }));
  const approved = state === 'offered' ? {} : { approvedUsd: planTotalUsd(STEPS), ceiling: ceilingFor(planMaxUsd(STEPS)), approvedAt: QA_NOW + 2_000 };
  const workPlan: WorkPlan = {
    id: PLAN_ID,
    kind: 'run',
    status: state === 'offered' ? 'proposed' : state,
    steps,
    createdAt: QA_NOW + 1_000,
    cardId: CARD_ID,
    left: who === 'allowance' ? { pct: QA_ALLOWANCE.pctLeft } : { usd: 4.2 },
    ...approved,
    ...(state === 'paused' ? { stop: { reason: 'stopped' as const, at: QA_NOW + 3_000 } } : {})
  };
  const msgs: Msg[] = [
    { id: 'wp_qa_u0', role: 'user', text: 'Make the whole comic, please. Six pages and a cover.', at: QA_NOW + 900 },
    {
      id: 'wp_qa_a0',
      role: 'assistant',
      text: 'Here is all the work left, in order. One Approve runs it.',
      at: QA_NOW + 1_000,
      cards: [{ type: 'work_plan', id: CARD_ID, planId: PLAN_ID, kind: 'run', steps: STEPS }]
    }
  ];
  if (state === 'paused') {
    const left = planTotalUsd(STEPS.slice(2));
    msgs.push({
      id: 'wp_qa_a1',
      role: 'assistant',
      text: 'Paused before step 3 of 4 (“Draw 6 pages”). Anything already drawing finishes and is kept; nothing new starts until you resume.',
      at: QA_NOW + 3_000,
      runAt: QA_NOW + 2_000,
      nextSteps: [{ label: 'Resume', action: { type: 'resume_work_plan', planId: PLAN_ID }, usd: left }]
    });
  }
  return {
    ...base,
    id: 'proj_qa_work_plan',
    conversation: msgs,
    workPlan,
    pages: base.pages.map((p) => ({ ...p, render: settled(p.render) })),
    cast: base.cast.map((c) => ({ ...c, sheet: settled(c.sheet) })),
    places: base.places.map((p) => ({ ...p, sheet: settled(p.sheet) })),
    style: { ...base.style, options: base.style.options.map((o) => ({ ...o, render: settled(o.render) })) },
    cover: { ...base.cover, render: settled(base.cover.render) }
  };
};

const param = <T extends string>(name: string, allowed: readonly T[], fallback: T): T => {
  if (typeof window === 'undefined') return fallback;
  const v = new URLSearchParams(window.location.search).get(name);
  return (allowed as readonly string[]).includes(v ?? '') ? (v as T) : fallback;
};

/** The reply column for one state: the real rows (the latest reply shows its chips) and, while it runs, the ActivityLine. */
const Column: React.FC<{ state: WorkPlanSceneState; who: WorkPlanSceneWho }> = ({ state, who }) => {
  const [init] = useState<QaSceneInit>(() => ({ doc: workPlanSceneDoc(state, who), tab: 'pages', caps: who === 'key' ? { byok: true } : {} }));
  const studio = useQaController(init);
  const doc = studio.doc;
  const msgs = doc?.conversation || [];
  const last = msgs[msgs.length - 1]?.id;
  return (
    <div className="mx-auto flex w-full min-w-0 max-w-3xl flex-col gap-6 px-4 pb-8 pt-2 sm:px-6">
      <div role="log" aria-label="Messages" className="flex min-w-0 flex-col gap-6">
        {msgs.map((m) =>
          m.role === 'user' ? (
            <UserBubble key={m.id} text={m.text} attachments={m.attachments} urlFor={studio.urlFor} studio={studio} latest />
          ) : (
            <AssistantMessage key={m.id} msg={m} studio={studio} showSuggestions={m.id === last && state === 'paused'} />
          )
        )}
      </div>
      {state === 'running' && <ActivityLine studio={studio} />}
    </div>
  );
};

function WorkPlanScene() {
  const who = useMemo(() => param<WorkPlanSceneWho>('who', ['allowance', 'key'], 'allowance'), []);
  // The allowance view reads a synthetic usage status (published before the first render: nothing is fetched).
  useState(() => {
    if (who === 'allowance') publishAllowanceStatus(QA_ALLOWANCE);
    return null;
  });
  const [state, setState] = useState<WorkPlanSceneState>(() => param<WorkPlanSceneState>('state', ['offered', 'running', 'paused'], 'offered'));
  return (
    <main aria-labelledby="work-plan-title" className={cn('flex min-h-[100dvh] min-w-0 flex-col', CANVAS_BG, INK)}>
      <header className="mx-auto flex w-full min-w-0 max-w-3xl shrink-0 flex-col gap-2 px-4 pb-2 pt-4 sm:px-6">
        <p className={cn('m-0', OVERLINE)}>Director chat</p>
        <h1 id="work-plan-title" className={cn('m-0 text-[length:var(--ds-text-lg)]', HEADING)}>
          Plan of work
        </h1>
        <p className={cn('m-0 text-[length:var(--ds-text-sm)]', MUTED)}>
          {who === 'allowance' ? 'On DreamStream’s allowance: shares of the usage, never dollars.' : 'On an own key: dollars, and what the key has left.'}
        </p>
        <Segmented<WorkPlanSceneState>
          label="Plan state"
          className="w-full max-w-sm"
          value={state}
          onChange={setState}
          options={[
            { value: 'offered', label: 'Offered' },
            { value: 'running', label: 'Running' },
            { value: 'paused', label: 'Paused' }
          ]}
        />
      </header>
      <Column key={state} state={state} who={who} />
    </main>
  );
}

const scene: QaAppScene = { id: 'work-plan', title: 'Director chat: the plan of work (offered, running, paused)', Scene: WorkPlanScene };
export default scene;
