// Gallery demo "Work receipts" (Settings → Gallery → Comic Studio; docs/features/work-receipts.md): a Director reply
// with its receipt row, "Changed 4 things · Details". On a tablet or a desktop Details open inline; on a phone the 44 px
// row opens a bottom sheet. Each change has its own working Undo (and Redo) over the demo's own copy of the comic; the
// redraw offers "Keep the previous version"; a change made since says so; a step that could not finish shows in the
// row. Synthetic only: an invented comic and invented words; nothing reaches the server and nothing spends.

import React, { useMemo, useState } from 'react';
import { cn } from '../../../lib/utils';
import { createEmptyDoc, emptyRender, normalizeDoc, type ComicDoc } from '../../../shared/comic/doc';
import { applyOps, type DocOp, type StudioAction } from '../../../shared/comic/ops';
import type { Voice } from '../../../shared/comic/voice';
import { ChatMarkdown } from '../../chat/ChatMarkdown';
import { OVERLINE, RADIUS_PANEL } from '../../chat/studioDesign';
import { ReceiptRow, type ReceiptStudio } from './ReceiptRow';
import { receiptDemo, type ReceiptDemoState } from './receiptDemo';

/** An invented one-page comic: a small fox in a puddle. */
export const receiptGalleryBase = (): ComicDoc => {
  const doc = createEmptyDoc('gallery_receipts', 'Puddle Jump', 0);
  return normalizeDoc({
    ...doc,
    cast: [{ id: 'gl_rc_pip', name: 'Pip', tier: 'lead', look: { summary: 'A small fox in yellow boots' }, refs: [], sheet: emptyRender() }],
    pages: [
      {
        id: 'gl_rc_pg1',
        n: 1,
        summary: 'Pip jumps into a puddle',
        layout: 'Row 1: one wide panel.',
        panels: [{ id: 'gl_rc_p1', n: 1, size: 'wide', shot: 'medium', action: 'Pip jumps into the puddle', castIds: ['gl_rc_pip'], lines: [{ id: 'gl_rc_l1', kind: 'sfx', text: 'Plop!' }] }],
        render: { status: 'ready', history: [], asset: { path: 'gallery/receipts/page-1.png', source: 'generated', at: 0 } },
        balloons: []
      }
    ]
  });
};

const Demo: React.FC<{ voice: Voice; phone: boolean; state?: ReceiptDemoState; failedStep?: boolean; caption: string }> = ({ voice, phone, state, failedStep, caption }) => {
  const [doc, setDoc] = useState(() => receiptDemo(receiptGalleryBase(), { voice, state, failedStep }).doc);
  const studio = useMemo<ReceiptStudio>(
    () => ({
      doc,
      patch: async (ops: DocOp[]) => setDoc((d) => applyOps(d, ops, Date.now())),
      act: async (action: StudioAction) => {
        if (action.type === 'restore_render') setDoc((d) => applyOps(d, [{ op: 'render_use', target: action.target, path: action.path, at: Date.now() }], Date.now()));
      }
    }),
    [doc]
  );
  const reply = doc.conversation[doc.conversation.length - 1];
  return (
    <figure className={cn('m-0 min-w-0 space-y-2 border border-[var(--ds-hairline)] bg-[var(--ds-surface)] p-3', RADIUS_PANEL)} data-receipt-demo={`${voice}:${phone ? 'phone' : 'wide'}`}>
      <figcaption className={OVERLINE}>{caption}</figcaption>
      <div className="min-w-0 text-[14px] leading-relaxed text-[var(--ds-ink)] [overflow-wrap:anywhere]">
        <ChatMarkdown text={reply.text} className="comicstudio-md" />
      </div>
      {reply.receipt && <ReceiptRow msg={{ id: reply.id, receipt: reply.receipt }} studio={studio} voice={voice} phone={phone} />}
    </figure>
  );
};

export function ReceiptGallery() {
  return (
    <div className="flex flex-col gap-4" data-slot="receipt-gallery">
      <div className="grid gap-4 sm:grid-cols-2">
        <Demo voice="balanced" phone={false} caption="Tablet and desktop · Details open inline, each change with its own Undo" />
        <Demo voice="balanced" phone={false} state="changed" failedStep caption="Changed since · a step that couldn’t finish" />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Demo voice="balanced" phone caption="On a phone · a 44 px row opens a sheet" />
        <Demo voice="young" phone={false} state="drawing" caption="Young voice · still drawing" />
      </div>
    </div>
  );
}

export default ReceiptGallery;
