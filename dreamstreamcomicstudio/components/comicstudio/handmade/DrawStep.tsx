// The Draw step of the Book bench: page 1 first, then the rest in the same hand, on the child's own notebook paper.
//
//   offer          the approval card (the existing GateCard, ink): "Draw your comic: 15 pages and 2 character cards ·
//                  ≈8%", [Draw page 1 first · ≈0.5%] (its Approve, the default focus), [Draw all 15 pages · ≈8%] (a
//                  priced click on the same card) and [Not now]. Without a card yet: [See what it costs] (free).
//   page 1 drawing the Comes Alive stage on page 1 alone ("Drawing page 1…"): the rest waits for its own approval.
//   style check    page 1 beside the cover (StyleCheckCard): "Looks like the cover" approves the rest's own card;
//                  "Not quite" opens the free look chips and a priced Redraw.
//   drawing/more   the Comes Alive stage; a drifted page (or a redraw that didn't finish) offers its priced redraw;
//                  pages still to draw get their card. Any open drawing card shows on the bench, whatever the phase.
//   done           "Your book is drawn" and [Read your book]: the reader opens on its cover intro. Watched live, the
//                  reader opens by itself once the last page has faded in (that fade's own end event; at once under
//                  reduced motion): the child's real cover lifts, then page 1 turns. Only a run that drew pages for the
//                  first time does this; redrawing one page of a finished book stays on the bench.
//
// Every paid button is ink and states its price; nothing here spends on its own. The stage follows the doc the run's
// own stream updates; nothing polls.

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen } from 'lucide-react';
import type { Card } from '../../../shared/comic/doc';
import type { StudioAction } from '../../../shared/comic/ops';
import { buildSource } from '../../../shared/comic/handmade/source';
import { drawPhaseOf, drawablePages, handmadeDrawGate, handmadeDrawTargets, revealOf, toggleLookChip, type LookChipId } from '../../../shared/comic/handmade/draw';
import { Button } from '../../ds/Button';
import { MUTED } from '../../chat/studioDesign';
import { cn } from '../../../lib/utils';
import { GateCard, gateReasonCopy } from '../conversation/cards/GateCard';
import { useCostFormat } from '../conversation/cost';
import type { ComicStudioController } from '../useStudio';
import { actOutcomeOf } from '../actOutcome';
import type { StudioController } from '../types';
import { useStudioPrices } from '../usage/useStudioPrices';
import { usePrefersReducedMotion } from '../../studio/kit/motion';
import { ComesAlive } from './ComesAlive';
import { drawCardOf, redrawOf, styleCheckOf } from './drawModel';
import { StyleCheckCard } from './StyleCheckCard';

export interface DrawStepProps {
  studio: StudioController;
  presentation: 'phone' | 'tablet' | 'desktop';
  urlFor(path: string | undefined, width?: number): string | undefined;
  /** Close the bench (the reader opens behind it otherwise). */
  onClose?(): void;
}

type Busy = 'approve' | 'offer' | 'redraw' | 'verdict' | string | null;

export function useDrawActions(studio: StudioController) {
  const [busy, setBusy] = useState<Busy>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const run = async (key: Busy, ...actions: StudioAction[]) => {
    setBusy(key);
    setProblem(null);
    try {
      for (const action of actions) {
        const out = actOutcomeOf(await studio.act(action));
        if (out && !out.ok && !out.aborted && !out.skipped) {
          setProblem(out.error || 'That didn’t go through. Try again in a moment.');
          return;
        }
      }
    } finally {
      setBusy(null);
    }
  };
  return { busy, problem, run };
}

export function DrawStep({ studio, presentation, urlFor, onClose }: DrawStepProps) {
  const doc = studio.doc;
  const reduced = usePrefersReducedMotion();
  // The last page landing while the family watches: the book opens on its cover intro once that page has faded in.
  // Only a run that drew a page for the first time completes the book: redrawing one page of a finished book (a drift
  // fix) lands back on "done" without opening the reader over the bench.
  const phaseNow = doc?.handmade ? drawPhaseOf(doc) : 'none';
  const firstDrawing = !!doc?.handmade && (phaseNow === 'drawing' || phaseNow === 'pilot_drawing') && drawablePages(doc).some((p) => !p.render.asset?.path);
  const lastPhase = useRef(phaseNow);
  const freshRun = useRef(false);
  const [finale, setFinale] = useState(false);
  useEffect(() => {
    const was = lastPhase.current;
    lastPhase.current = phaseNow;
    if (firstDrawing) freshRun.current = true;
    if (phaseNow === 'done' && (was === 'drawing' || was === 'pilot_drawing') && freshRun.current) setFinale(true);
    if (phaseNow !== 'drawing' && phaseNow !== 'pilot_drawing') freshRun.current = false;
  }, [phaseNow, firstDrawing]);
  const openBook = () => {
    setFinale(false);
    onClose?.();
    studio.runClientAction?.({ type: 'open_reader', immersive: true, intro: true });
  };
  useEffect(() => {
    if (finale && reduced) openBook();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [finale, reduced]);
  const cost = useCostFormat(studio);
  const prices = useStudioPrices(studio);
  const byok = !!studio.caps?.byok;
  const { busy, problem, run } = useDrawActions(studio);
  const book = doc?.handmade;
  const source = useMemo(() => (book ? buildSource(book) : null), [book]);
  if (!doc || !book) return null;
  const opts = { byok, cost, ...(prices ? { prices } : {}) };
  const phase = drawPhaseOf(doc);
  const gate = handmadeDrawGate(doc);
  const pilot = book.pilot?.pageId;
  // Page 1 drawing first: the stage is page 1 alone ("Drawing page 1…"); the rest waits for its own approval.
  const view = revealOf(doc, source, phase === 'pilot_drawing' && pilot ? { only: pilot } : {});
  const wide = presentation !== 'phone';
  // Any other open drawing card (a page redraw that waits, a plain render) shows here too: none is ever hidden.
  const otherGate = doc.gate?.status === 'open' && doc.gate.action.type === 'render_pages' && !gate ? doc.gate : null;
  const gateCard = (id: string): Extract<Card, { type: 'gate' }> => ({ type: 'gate', id: `bench_${id}`, gateId: id });
  const plainGate = gate ? <GateCard card={gateCard(gate.gate.id)} studio={studio as ComicStudioController} /> : null;
  const redrawFor = (pageId: string) => {
    const page = doc.pages.find((p) => p.id === pageId);
    // A drifted page (its check found it), or a redraw that didn't finish: the priced Redraw, asked for again.
    return page && (page.render.qc?.handmade || (page.render.status === 'failed' && page.render.asset?.path)) ? { ...redrawOf(doc, page, 'Redraw closer to the cover', opts), pageId } : null;
  };
  const stage = (
    <ComesAlive
      view={view}
      urlFor={urlFor}
      presentation={presentation}
      redrawOf={redrawFor}
      onRedraw={(id) => {
        const r = redrawFor(id);
        if (r) void run(id, r.action);
      }}
      busy={busy}
      onRevealed={finale ? () => openBook() : undefined}
    />
  );

  let body: React.ReactNode;
  if (phase === 'none') {
    body = <p className={cn('m-0 text-[13px] leading-5', MUTED)}>Make the storyboard first: the pages it lays out are what gets drawn.</p>;
  } else if (phase === 'offer') {
    if (gate?.kind === 'first') {
      const card = drawCardOf(doc, gate.gate.estimateUsd, opts);
      body = (
        <GateCard
          card={gateCard(gate.gate.id)}
          studio={studio as ComicStudioController}
          host={{ title: card.title, reason: card.reason, approveLabel: card.first.label, approveSpoken: card.first.spoken, alternative: { label: card.all.label, spoken: card.all.spoken, action: card.all.action }, focusApprove: true }}
        />
      );
    } else if (gate) {
      // A card for every page (Draw all came back as a budget stop or a fresh price): its own approval, shown as is.
      body = plainGate;
    } else {
      body = (
        <div className="flex min-w-0 flex-col items-start gap-3">
          <p className="m-0 text-[14px] leading-5 text-[var(--ds-ink)]">Page 1 is drawn first, so you can see it beside the cover before the rest. Nothing is drawn until you approve.</p>
          <Button variant="outline" onClick={() => void run('offer', { type: 'handmade_draw', scope: 'first' })} loading={busy === 'offer'}>
            See what it costs
          </Button>
        </div>
      );
    }
  } else if (phase === 'style_check') {
    const check = styleCheckOf(doc, opts);
    body = check ? (
      <StyleCheckCard
        view={check}
        urlFor={urlFor}
        wide={wide}
        busy={busy === 'approve' || busy === 'offer' || busy === 'redraw' || busy === 'verdict' ? busy : null}
        {...(check.approve?.overBudget && gate ? { budgetNote: gateReasonCopy(gate.gate, doc, cost) } : {})}
        onApprove={() => check.approve && void run('approve', { type: 'patch', ops: [{ op: 'handmade_pilot', verdict: 'looks_right' }] }, { type: 'approve_gate', gateId: check.approve.gateId })}
        onOffer={() => void run('offer', { type: 'handmade_draw', scope: 'rest', verdict: 'looks_right' })}
        onVerdict={(v) => void run('verdict', { type: 'patch', ops: [{ op: 'handmade_pilot', verdict: v }] })}
        onChip={(id: LookChipId) => void studio.patch([{ op: 'style', patch: toggleLookChip(doc.style, id) }], { label: 'make the look more like the cover' })}
        onRedraw={() => void run('redraw', check.redraw.action)}
      />
    ) : null;
  } else {
    const left = handmadeDrawTargets(doc, 'rest').length;
    body = (
      <div className="flex min-w-0 flex-col gap-4">
        {phase === 'done' && (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="m-0 text-[15px] font-semibold leading-5 text-[var(--ds-ink)]">Your book is drawn.</p>
            <Button onClick={openBook}>
              <BookOpen aria-hidden />
              Read your book
            </Button>
          </div>
        )}
        {plainGate}
        {phase === 'more' && !gate && left > 0 && (
          <div className="flex flex-wrap items-center gap-3">
            <p className={cn('m-0 text-[13px] leading-5', MUTED)}>{left === 1 ? 'One page is still to draw.' : `${left} pages are still to draw.`}</p>
            <Button variant="outline" onClick={() => void run('offer', { type: 'handmade_draw', scope: 'rest' })} loading={busy === 'offer'}>
              See what the rest costs
            </Button>
          </div>
        )}
        {stage}
      </div>
    );
  }
  return (
    <div className="flex min-w-0 flex-col gap-4" data-slot="handmade-draw" data-phase={phase}>
      {phase === 'pilot_drawing' ? (
        <>
          {plainGate}
          {stage}
        </>
      ) : (
        body
      )}
      {otherGate && <GateCard card={gateCard(otherGate.id)} studio={studio as ComicStudioController} />}
      {problem && (
        <p className="m-0 text-[13px] leading-5 text-[var(--ds-ink)]" role="alert">
          {problem}
        </p>
      )}
    </div>
  );
}

/** The Draw step's bottom bar: where the drawing is, in words; nothing here spends. */
export function DrawBar({ studio, onDone }: { studio: StudioController; onDone(): void }) {
  const doc = studio.doc;
  const phase = doc ? drawPhaseOf(doc) : 'none';
  // The count lives on the stage (its own live line): this bar says only what changes with the phase, so a screen
  // reader hears each landed page once.
  const pilotId = doc?.handmade?.pilot?.pageId;
  const pilotN = (pilotId && doc?.pages.find((p) => p.id === pilotId)?.n) || 1;
  const words =
    phase === 'offer'
      ? 'Nothing is drawn until you approve.'
      : phase === 'pilot_drawing'
        ? `Drawing page ${pilotN}. You’ll see it beside the cover before anything else is drawn.`
        : phase === 'drawing'
          ? 'You can close this: the book keeps drawing, and the chat says when it’s done.'
          : phase === 'style_check'
            ? `Check page ${pilotN} beside the cover before the rest is drawn.`
            : phase === 'done'
              ? 'Every page is drawn.'
              : '';
  return (
    <div className="flex min-w-0 flex-1 items-center justify-end gap-3">
      <p className={cn('m-0 min-w-0 flex-1 text-[13px] leading-5', MUTED)} aria-live="polite">
        {words}
      </p>
      <Button variant={phase === 'done' ? 'outline' : 'default'} onClick={onDone}>
        Done
      </Button>
    </div>
  );
}

export default DrawStep;
