// The Style check in the conversation (card 'style_check', style-from-drawings.md § Same hand): page 1 of a run missed
// the person's drawings in Exactly, so the rest of the run waits on them. "Your drawings ↔ Page 1" (the one Style check
// card: side by side on a tablet or a desktop, a wipe with a swipe and a slider on a phone), what the check found in
// words, and three buttons:
//   • [Redraw page 1 closer · ≈x]  a direct ask: page 1 drawn again with what drifted named (render_pages styleNote);
//                                  it starts on the tap, states its cost, and the balance check still applies;
//   • [Keep going]                 page 1 is kept and the rest is drawn under the approval already given (style_keep);
//                                  a price that grew since asks again (the server's stale-quote rule);
//   • [Change the look]            free: opens Style, where the Look card is.
// While page 1 is drawing again the card says so and its buttons wait. Page 1 drawn again closer and passing leaves
// Keep going alone while the rest still waits (nothing runs on its own). A plan of work that ended (End plan) closes the
// card with one plain line. The card settles once the person chose (Keep going), page 1 passes with nothing waiting, or
// the plan ended (shared/comic/settle.ts 'style_check'). Ink only: no hue near the price or the buttons.

import React, { useState } from 'react';
import { Palette, RotateCcw } from 'lucide-react';
import type { Card } from '../../../shared/comic/doc';
import { cn } from '../../../lib/utils';
import { MUTED } from '../../chat/studioDesign';
import { Button } from '../../ds/Button';
import { actOutcomeOf } from '../actOutcome';
import { studioByok } from '../board/boardModel';
import { useCostFormat } from '../conversation/cost';
import type { CardProps } from '../extensions';
import { useFormFactor } from '../mobile/useFormFactor';
import { useStudioPrices } from '../usage/useStudioPrices';
import { SAME_HAND_COPY, styleCheckChatView } from './sameHandModel';
import { StyleCheckCard } from './StyleCheckCard';

type StyleCheckCardData = Extract<Card, { type: 'style_check' }>;

export interface StyleCheckChatCardProps extends Pick<CardProps<StyleCheckCardData>, 'card' | 'studio'> {
  /** Force a layout (the Gallery and tests); by default the window decides (a phone wipes, wider shows both). */
  layout?: 'side' | 'phone';
}

export const StyleCheckChatCard: React.FC<StyleCheckChatCardProps> = ({ card, studio, layout: forced }) => {
  const cost = useCostFormat(studio);
  const prices = useStudioPrices(studio);
  const form = useFormFactor();
  const [busy, setBusy] = useState<'redraw' | 'keep' | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const doc = studio.doc;
  if (!doc) return null;
  const view = styleCheckChatView(doc, card, cost, { byok: studioByok(studio, doc), ...(prices ? { prices } : {}) });
  if (!view) return null;
  const n = view.page.n;
  const layout = forced ?? (form.widthClass === 'compact' ? 'phone' : 'side');
  const sampleSrc = view.sample ? studio.urlFor(view.sample, { width: 720 }) : undefined;
  const pageSrc = view.page.render.asset ? studio.urlFor(view.page.render.asset, { width: 720 }) : undefined;
  const waiting = view.state === 'redrawing';
  // Page 1 passed (drawn again closer): only the rest is left to draw, and only if something of it still waits.
  const passed = view.state === 'pass';
  const decided = view.ended || view.state === 'kept' || (passed && !view.restWaits);
  const subtitle = view.ended ? SAME_HAND_COPY.ended : decided ? undefined : passed ? SAME_HAND_COPY.waitsPass : SAME_HAND_COPY.waits;

  const run = async (key: 'redraw' | 'keep', action: Parameters<typeof studio.act>[0]) => {
    if (busy) return;
    setProblem(null);
    setBusy(key);
    try {
      const out = actOutcomeOf(await studio.act(action));
      if (out && !out.ok && !out.aborted && !out.gated) setProblem(out.error || SAME_HAND_COPY.problem);
    } catch {
      setProblem(SAME_HAND_COPY.problem);
    } finally {
      setBusy(null);
    }
  };

  return (
    <StyleCheckCard
      title={SAME_HAND_COPY.title(n)}
      subtitle={subtitle}
      name={SAME_HAND_COPY.name(n)}
      left={{ label: SAME_HAND_COPY.drawings, src: sampleSrc, alt: 'One of your drawings, the one the check read' }}
      right={{ label: `Page ${n}`, src: pageSrc, alt: `Page ${n} as it was drawn` }}
      layout={layout}
      check={{ tone: waiting ? 'pending' : view.state === 'miss' ? 'miss' : 'pass', text: view.words }}
      alert={problem}
      slot="style-check-card"
      className="max-w-full"
    >
      {!decided && (
        <div className="flex min-w-0 flex-col gap-2">
          <div className="flex min-w-0 flex-wrap gap-2">
            {!passed && (
              <Button onClick={() => void run('redraw', view.redraw.action)} loading={busy === 'redraw'} disabled={!!busy || waiting} aria-label={view.redraw.spoken}>
                <RotateCcw aria-hidden />
                {view.redraw.label}
              </Button>
            )}
            <Button variant={passed ? 'default' : 'outline'} onClick={() => void run('keep', { type: 'style_keep', pageId: view.page.id })} loading={busy === 'keep'} disabled={!!busy || waiting}>
              {SAME_HAND_COPY.keep}
            </Button>
            <Button variant="ghost" onClick={() => studio.runClientAction({ type: 'open_tab', tab: 'style' })} disabled={!!busy}>
              <Palette aria-hidden />
              {SAME_HAND_COPY.change}
            </Button>
          </div>
          <p className={cn('m-0 text-[12.5px] leading-snug', MUTED)}>
            {passed ? SAME_HAND_COPY.keepNotePass(view.keep.pages, view.keep.cover) : SAME_HAND_COPY.keepNote(n, view.keep.pages, view.keep.cover)}
          </p>
        </div>
      )}
    </StyleCheckCard>
  );
};

export default StyleCheckChatCard;
