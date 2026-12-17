// QA scene `pins` (VIS-3; the scene contract is in qa/app/index.tsx): Point and say on the synthetic comic of the
// `direct` scene — the page with Point & say on (a tap drops a pin, a drag widens it), the open pin's words with the
// route Send takes, and the pins waiting in the Redraw tray:
//
//   ?surface=app&scene=pins                 one pin with words on panel 3 (a redraw of that panel, Add to Redraw)
//                          &state=empty      no pins yet: "Tap where something should change"
//                          &state=two        pins in two panels: one page edit in the tray
//                          &state=guide      a pin with the person's doodle (Draw it again)
//                          &who=allowance    on DreamStream's allowance: prices as a share of usage (no $)
//                          &who=kids         a picture book: the mic first and four big chips
//                          &guides=on        COMIC_DRAW_GUIDES on (Draw it shows)
//
// Over the browser-safe QA controller: a redraw is recorded in window.__qaOps; nothing is drawn, uploaded or spent.

import React, { useMemo, useState } from 'react';
import { cn } from '../../../lib/utils';
import { CANVAS_BG, HEADING, INK, MUTED, OVERLINE } from '../../../components/chat/studioDesign';
import { PinLayer } from '../../../components/comicstudio/layout/direct/PinLayer';
import { PinComposer } from '../../../components/comicstudio/layout/direct/PinComposer';
import { RedrawTray } from '../../../components/comicstudio/layout/direct/RedrawTray';
import { demoArt } from '../../../components/comicstudio/layout/direct/RedrawGallery';
import { pinsDemoDoc, type PinsDemoState } from '../../../components/comicstudio/layout/direct/PinGallery';
import { __resetPanelFixRuns } from '../../../components/comicstudio/layout/panelFixModel';
import { useQaController, type QaSceneInit } from '../../../components/comicstudio/testing/qaController';
import { addPinOps, newPin, pinsOf, removePinOps, updatePinOps } from '../../../shared/comic/direct/pins';
import { publishAllowanceStatus, type AllowanceStatus } from '../../../services/usageAllowance';
import type { QaAppScene } from '../index';

type Who = 'key' | 'allowance' | 'kids';

const QA_ALLOWANCE: AllowanceStatus = {
  enabled: true, governed: true, pctUsed: 38, pctLeft: 62, exhausted: false, crossed: [30], resetsAt: null,
  friendlyUnits: { standardPages: 50, draftPages: 120, pctPerStandardPage: 1.2, label: 'about 50 standard comic pages left' },
  usePlatformAllowance: true, byokFallbackMode: 'ask', byokAvailable: false
};

const param = <T extends string>(name: string, allowed: readonly T[], fallback: T): T => {
  if (typeof window === 'undefined') return fallback;
  const v = new URLSearchParams(window.location.search).get(name);
  return (allowed as readonly string[]).includes(v ?? '') ? (v as T) : fallback;
};

function PinsScene() {
  const state = useMemo(() => param<PinsDemoState>('state', ['empty', 'one', 'two', 'guide'], 'one'), []);
  const who = useMemo(() => param<Who>('who', ['key', 'allowance', 'kids'], 'key'), []);
  const guides = useMemo(() => param<'on' | 'off'>('guides', ['on', 'off'], 'off') === 'on', []);
  const [init] = useState<QaSceneInit>(() => {
    if (who === 'allowance') publishAllowanceStatus(QA_ALLOWANCE);
    __resetPanelFixRuns();
    return { doc: pinsDemoDoc(state, { kids: who === 'kids' }), tab: 'pages', caps: { ...(who === 'key' ? { byok: true } : {}), ...(guides ? { drawGuides: true } : {}) } };
  });
  const studio = useQaController(init);
  const doc = studio.doc;
  const page = doc?.pages[0];
  const pins = page ? pinsOf(page) : [];
  const [sel, setSel] = useState<string | null>(pins[0]?.id ?? null);
  const [open, setOpen] = useState<string | null>(pins[0]?.id ?? null);
  const openPin = page && open ? pins.find((p) => p.id === open) : undefined;
  if (!doc || !page) return null;
  const drop = (x: number, y: number, r?: number) => {
    const pin = newPin(doc, page, x, y, r !== undefined ? { r } : {});
    const added = addPinOps(page, pin);
    if (!added.ok) return;
    void studio.patch(added.ops, { undo: true, label: added.label });
    setSel(pin.id);
    setOpen(pin.id);
  };
  return (
    <main aria-labelledby="pins-title" className={cn('flex min-h-[100dvh] min-w-0 flex-col', CANVAS_BG, INK)}>
      <div className="mx-auto flex w-full min-w-0 max-w-4xl flex-col gap-3 px-4 pb-8 pt-4 sm:px-6">
        <p className={cn('m-0', OVERLINE)}>Comic Studio · Page editor</p>
        <h1 id="pins-title" className={cn('m-0 text-[length:var(--ds-text-lg)]', HEADING)}>
          Point and say
        </h1>
        <p className={cn('m-0 text-[length:var(--ds-text-sm)]', MUTED)}>Tap the page where something should change, then say or type what. Pins wait in the Redraw tray.</p>
        <div className="grid min-w-0 gap-4 md:grid-cols-[minmax(0,18rem)_minmax(0,1fr)]">
          <div className="relative w-full max-w-[18rem] overflow-hidden rounded-[var(--ds-radius-control)] border border-[var(--ds-hairline)]" style={{ aspectRatio: '2 / 3' }}>
            <img src={demoArt(page.render.asset)} alt={`Page ${page.n} as drawn`} className="absolute inset-0 h-full w-full" />
            <PinLayer
              page={page}
              active
              enabled
              selectedId={sel}
              onSelect={setSel}
              onDrop={drop}
              onChange={(id, patch) => {
                const moved = updatePinOps(page, id, patch, 'Move pin');
                if (moved.ok) void studio.patch(moved.ops, { undo: true, label: moved.label });
              }}
              onRemove={(id) => {
                const gone = removePinOps(page, [id]);
                if (gone.ok) void studio.patch(gone.ops, { undo: true, label: gone.label });
              }}
              onOpen={(id) => {
                setSel(id);
                setOpen(id);
              }}
            />
          </div>
          <div className="flex min-w-0 flex-col gap-3">
            {openPin && (
              <PinComposer
                studio={studio}
                doc={doc}
                page={page}
                pin={openPin}
                byok={who === 'key'}
                kid={who === 'kids'}
                drawGuides={guides}
                inline
                onClose={() => setOpen(null)}
                onDrawIt={() => undefined}
              />
            )}
            <RedrawTray studio={studio} doc={doc} byok={who === 'key'} defaultOpen />
          </div>
        </div>
      </div>
    </main>
  );
}

const scene: QaAppScene = { id: 'pins', title: 'Page editor: Point and say (pins, their words and the route Send takes)', Scene: PinsScene };
export default scene;
