// QA scene `director-dock` (dr-dock; the scene contract is in qa/app/index.tsx; docs/features/director-dock.md): the
// Director Dock a phone shows above its tab bar while the Board is on screen, in each of its four states, in phone-width
// frames so every width can measure it:
//
//   working   the Director at work: the chat's live line word for word, the live dot, the step's clock
//   held      an approval waits: "Waiting for your OK" in plain ink (no price, no colour, no Approve on the dock)
//   queued    work running with two notes in Up next: "Up next · 2"
//   idle      the last thing the Director said
//
// and the pill a phone held sideways puts at the foot of its rail. `?open=working|held|queued|idle` opens that frame's
// ask sheet as the studio does: at its half detent (the last three entries and the box), or at full for a held approval,
// with focus on its card.
// A tap on any dock opens its sheet too. Over the browser-safe QA controller (components/comicstudio/testing/
// qaController.ts): nothing reaches the network and nothing spends; every send and action is recorded in
// window.__qaOps. Synthetic comics only. The frames are 430 px at most and shrink with the page, so 320 px is measured.

import React, { useMemo, useRef, useState } from 'react';
import { cn } from '../../../lib/utils';
import { CANVAS_BG, HEADING, INK, MUTED, OVERLINE, RADIUS_PANEL } from '../../../components/chat/studioDesign';
import type { ComicDoc, Gate, Msg, RenderState } from '../../../shared/comic/doc';
import { DirectorDock, DirectorSheet, askSheetDetentFor } from '../../../components/comicstudio/mobile/shell/DirectorDock';
import type { StudioComposerHandle } from '../../../components/comicstudio/conversation/StudioComposer';
import { QA_NOW, makeQaDoc } from '../../../components/comicstudio/testing/qaFixtures';
import { useQaController, type QaSceneInit } from '../../../components/comicstudio/testing/qaController';
import type { QaAppScene } from '../index';

export const DOCK_SCENE_STATES = ['working', 'held', 'queued', 'idle'] as const;
export type DockSceneState = (typeof DOCK_SCENE_STATES)[number];

const CAPTIONS: Record<DockSceneState, string> = {
  working: 'The Director at work',
  held: 'An approval waits',
  queued: 'Two notes in Up next',
  idle: 'What the Director said last'
};

const openParam = (): DockSceneState | null => {
  if (typeof window === 'undefined') return null;
  const v = new URLSearchParams(window.location.search).get('open');
  return (DOCK_SCENE_STATES as readonly string[]).includes(v ?? '') ? (v as DockSceneState) : null;
};

/** A render the fixture left drawing, at rest (nothing is under way in the idle frames). */
const atRest = <R extends RenderState>(r: R): R => (r.status === 'queued' || r.status === 'rendering' ? { ...r, status: 'none' } : r);

/** A drawn one-page comic, nothing drawing, whose last reply asks something, so the idle dock has a sentence to show. */
const idleDoc = (): ComicDoc => {
  const base = makeQaDoc('lake-1p');
  const doc: ComicDoc = {
    ...base,
    pages: base.pages.map((p) => ({ ...p, render: atRest(p.render) })),
    cast: base.cast.map((c) => ({ ...c, sheet: atRest(c.sheet) })),
    places: base.places.map((p) => ({ ...p, sheet: atRest(p.sheet) })),
    style: { ...base.style, options: base.style.options.map((o) => ({ ...o, render: atRest(o.render) })) }
  };
  const said: Msg[] = [
    { id: 'dd_u1', role: 'user', text: 'Make the frog sing louder.', at: QA_NOW - 60_000 },
    { id: 'dd_m1', role: 'assistant', text: 'The frog is belting it out now. Want me to letter his song on page 1?', at: QA_NOW - 50_000 }
  ];
  return { ...doc, conversation: [...doc.conversation, ...said] };
};

/** The same comic with a drawing waiting for its OK: an open gate and the reply that carries its card. */
const heldDoc = (): ComicDoc => {
  const doc = idleDoc();
  const gate: Gate = {
    id: 'dd_gate',
    // The quote the card shows travels with the action (cost-optimization.md § Every spend binds its quote).
    action: { type: 'render_pages', pageIds: [doc.pages[0]?.id ?? 'p1'], force: true, quotedUsd: 0.04 },
    title: 'Redraw page 1?',
    summary: 'Page 1, redrawn with the frog singing louder.',
    estimateUsd: 0.04,
    imageCount: 1,
    model: 'Nano Banana 2.1',
    createdAt: QA_NOW - 20_000,
    status: 'open',
    reason: 'redraw'
  };
  const ask: Msg = { id: 'dd_m2', role: 'assistant', text: 'Here is the redraw I would make.', at: QA_NOW - 20_000, cards: [{ type: 'gate', id: 'dd_gate_card', gateId: gate.id }] };
  return { ...doc, gate, conversation: [...doc.conversation, ask] };
};

/** The 12-page comic at work, with nothing waiting for an OK (the fixture's own gate closed), so the dock says the work. */
const workingDoc = (): ComicDoc => {
  const doc = makeQaDoc('heist-12p');
  return { ...doc, gate: doc.gate ? { ...doc.gate, status: 'approved' } : null, ...(doc.workPlan?.status === 'proposed' ? { workPlan: undefined } : {}) };
};

const initFor = (state: DockSceneState): QaSceneInit => {
  switch (state) {
    case 'working':
      return { doc: workingDoc(), tab: 'pages', state: 'busy' };
    case 'queued':
      return { doc: workingDoc(), tab: 'pages', state: 'queued' };
    case 'held':
      return { doc: heldDoc(), tab: 'pages', state: 'idle' };
    default:
      return { doc: idleDoc(), tab: 'pages', state: 'idle' };
  }
};

const Frame: React.FC<{ state: DockSceneState; openAtStart: boolean }> = ({ state, openAtStart }) => {
  const [init] = useState(() => initFor(state));
  const studio = useQaController(init);
  const [open, setOpen] = useState(openAtStart);
  // The studio's own opening rule: full while an approval waits, else half.
  const [detent, setDetent] = useState(() => askSheetDetentFor(studio.doc));
  const composer = useRef<StudioComposerHandle | null>(null);
  const openSheet = () => {
    setDetent(askSheetDetentFor(studio.doc));
    setOpen(true);
  };
  return (
    <figure className="m-0 flex min-w-0 flex-col gap-2" data-dock-frame={state}>
      <figcaption className={cn('m-0', OVERLINE)}>{CAPTIONS[state]}</figcaption>
      <div className={cn('mx-auto flex w-full max-w-[430px] min-w-0 flex-col overflow-hidden border border-[var(--ds-hairline)] bg-[var(--ds-well)]', RADIUS_PANEL)}>
        {/* The board, above the dock (a quiet stand-in: the studio's own board is measured on the studio surface). */}
        <div aria-hidden className="h-20" />
        <DirectorDock studio={studio} variant="bar" open={open} onOpen={openSheet} onDictate={openSheet} />
      </div>
      <DirectorSheet studio={studio} open={open} onClose={() => setOpen(false)} detent={detent} onDetent={setDetent} composerRef={composer} />
    </figure>
  );
};

/** The landscape rail's foot, with the pill for the held and working states. */
const RailFrame: React.FC = () => {
  const [working] = useState(() => initFor('queued'));
  const [held] = useState(() => initFor('held'));
  const busy = useQaController(working);
  const waiting = useQaController(held);
  return (
    <figure className="m-0 flex min-w-0 flex-col gap-2" data-dock-frame="rail">
      <figcaption className={cn('m-0', OVERLINE)}>A phone held sideways</figcaption>
      <div className={cn('flex min-w-0 gap-3 border border-[var(--ds-hairline)] bg-[var(--ds-surface-strong)] p-2', RADIUS_PANEL)}>
        <DirectorDock studio={busy} variant="rail" open={false} onOpen={() => undefined} />
        <DirectorDock studio={waiting} variant="rail" open={false} onOpen={() => undefined} />
      </div>
    </figure>
  );
};

function DirectorDockScene() {
  const openAtStart = useMemo(openParam, []);
  return (
    <main aria-labelledby="director-dock-title" className={cn('flex min-h-[100dvh] min-w-0 flex-col', CANVAS_BG, INK)}>
      <header className="mx-auto flex w-full min-w-0 max-w-3xl shrink-0 flex-col gap-2 px-4 pb-2 pt-4 sm:px-6">
        <p className={cn('m-0', OVERLINE)}>On a phone’s board</p>
        <h1 id="director-dock-title" className={cn('m-0 text-[length:var(--ds-text-lg)]', HEADING)}>
          The Director Dock
        </h1>
        <p className={cn('m-0 text-[length:var(--ds-text-sm)]', MUTED)}>Tap a dock, or swipe it up, to ask the Director without leaving the board. Press and hold to talk.</p>
      </header>
      <div className="mx-auto grid w-full min-w-0 max-w-3xl grid-cols-1 gap-5 px-4 pb-10 sm:px-6 md:grid-cols-2">
        {DOCK_SCENE_STATES.map((state) => (
          <Frame key={state} state={state} openAtStart={openAtStart === state} />
        ))}
        <RailFrame />
      </div>
    </main>
  );
}

const scene: QaAppScene = { id: 'director-dock', title: 'The Director Dock on a phone’s board: working, waiting for your OK, Up next and idle, with its ask sheet', Scene: DirectorDockScene };
export default scene;
