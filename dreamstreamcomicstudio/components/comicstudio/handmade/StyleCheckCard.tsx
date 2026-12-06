// The Style check: page 1 beside the child's cover, before most of the money is spent. "Your cover" and "Page 1" side
// by side on a tablet or a desktop; on a phone one over the other, a swipe or a slider between them. The automatic
// check says what it found in words ("Thick marker lines and flat crayon fill match the cover." or the specific
// drift). [Looks like the cover: draw the other 14 · ≈7%] approves the rest's own card (the server offered it when
// page 1 landed); [Not quite] opens the free look chips and then [Redraw page 1 · ≈0.5%], a direct ask that states its
// cost. When the rest's card is a budget stop, the card's own budget sentence sits beside its Approve, which says
// "over budget". A Redraw that didn't finish says so (page 1 is as it was). Ink only: no hue sits near Approve or
// Redraw. Status is a word plus an icon.
//
// It is a caller of the one Style check card (../style/StyleCheckCard.tsx: the pictures, the phone's wipe and slider, the
// check in words); the buttons, the look chips and the budget sentence are the book's own.

import React from 'react';
import { TriangleAlert } from 'lucide-react';
import type { LookChipId } from '../../../shared/comic/handmade/draw';
import { Button } from '../../ds/Button';
import { StyleCheckCard as SharedStyleCheckCard, type CheckTone } from '../style/StyleCheckCard';
import type { StyleCheckView } from './drawModel';
import { LookChips } from './LookChips';

export interface StyleCheckCardProps {
  view: StyleCheckView;
  urlFor(path: string | undefined, width?: number): string | undefined;
  /** Side by side (tablet and desktop); a swipe and a slider on a phone. */
  wide: boolean;
  busy?: 'approve' | 'offer' | 'redraw' | 'verdict' | null;
  /** The rest's card is a budget stop: its sentence (the approval card's own words), said beside the Approve. */
  budgetNote?: string;
  onApprove(): void;
  onOffer(): void;
  onVerdict(verdict: 'not_quite' | null): void;
  onChip(id: LookChipId): void;
  onRedraw(): void;
}

export function StyleCheckCard({ view, urlFor, wide, busy, budgetNote, onApprove, onOffer, onVerdict, onChip, onRedraw }: StyleCheckCardProps) {
  const n = view.page.n;
  // The hourglass only while the check is on its way; a look the check never reads is the family's to judge.
  const tone: CheckTone = view.check.ok === null ? (view.check.pending ? 'pending' : 'self') : view.check.ok ? 'pass' : 'miss';
  const notQuite = view.verdict === 'not_quite';
  return (
    <SharedStyleCheckCard
      title={`Does page ${n} look like the cover?`}
      subtitle="Nothing more is drawn until you say so."
      name={`Page ${n} beside your cover`}
      left={{ label: 'Your cover', src: urlFor(view.coverPath, 720), alt: 'Your cover, as the artist drew it' }}
      right={{ label: `Page ${n}`, src: urlFor(view.pagePath, 720), alt: `Page ${n}, drawn in the same style` }}
      layout={wide ? 'side' : 'phone'}
      check={{ tone, text: view.check.text }}
      alert={view.redrawFailed ? `That redraw didn’t finish: page ${n} is as it was. You can ask for it again.` : null}
      slot="handmade-style-check"
    >
      {notQuite ? (
        <div className="flex min-w-0 flex-col gap-3">
          <LookChips on={view.chips} disabled={busy === 'redraw'} onToggle={onChip} />
          <div className="flex flex-wrap gap-2">
            <Button onClick={onRedraw} loading={busy === 'redraw'} disabled={!!busy} aria-label={view.redraw.spoken}>
              {view.redraw.label}
            </Button>
            <Button variant="ghost" onClick={() => onVerdict(null)} disabled={!!busy}>
              It looks right after all
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          {view.approve?.overBudget && budgetNote && (
            <p className="m-0 flex basis-full items-start gap-2 text-[13px] leading-5 text-[var(--ds-ink)]">
              <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
              <span>{budgetNote}</span>
            </p>
          )}
          {view.approve ? (
            <Button onClick={onApprove} loading={busy === 'approve'} disabled={!!busy} aria-label={view.approve.spoken}>
              {view.approve.label}
            </Button>
          ) : view.others > 0 ? (
            <Button onClick={onOffer} loading={busy === 'offer'} disabled={!!busy}>
              Looks like the cover: see the price for the other {view.others}
            </Button>
          ) : null}
          <Button variant="outline" onClick={() => onVerdict('not_quite')} disabled={!!busy} loading={busy === 'verdict'}>
            Not quite
          </Button>
        </div>
      )}
    </SharedStyleCheckCard>
  );
}

export default StyleCheckCard;
