// The Style check: page 1 beside the child's cover, before most of the money is spent. "Your cover" and "Page 1" side
// by side on a tablet or a desktop; on a phone a swipe row (scroll-snap, one at a time, both labelled). The automatic
// check says what it found in words ("Thick marker lines and flat crayon fill match the cover." or the specific
// drift). [Looks like the cover: draw the other 14 · ≈7%] approves the rest's own card (the server offered it when
// page 1 landed); [Not quite] opens the free look chips and then [Redraw page 1 · ≈0.5%], a direct ask that states its
// cost. When the rest's card is a budget stop, the card's own budget sentence sits beside its Approve, which says
// "over budget". A Redraw that didn't finish says so (page 1 is as it was). Ink only: no hue sits near Approve or
// Redraw. Status is a word plus an icon.

import React from 'react';
import { CircleAlert, CircleCheck, Eye, Hourglass, TriangleAlert } from 'lucide-react';
import type { LookChipId } from '../../../shared/comic/handmade/draw';
import { Button } from '../../ds/Button';
import { MUTED, OVERLINE, RADIUS_CONTROL, SECTION_CARD } from '../../chat/studioDesign';
import { cn } from '../../../lib/utils';
import type { StyleCheckView } from './drawModel';
import { LookChips } from './LookChips';

export interface StyleCheckCardProps {
  view: StyleCheckView;
  urlFor(path: string | undefined, width?: number): string | undefined;
  /** Side by side (tablet and desktop); a swipe row on a phone. */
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

function Picture({ label, src, alt }: { label: string; src?: string; alt: string }) {
  return (
    <figure className="m-0 flex min-w-0 snap-center flex-col gap-1.5">
      <figcaption className={OVERLINE}>{label}</figcaption>
      <div className={cn('relative aspect-[3/4] w-full overflow-hidden border border-[var(--ds-hairline)] bg-[var(--ds-well)]', RADIUS_CONTROL)}>
        {src ? <img src={src} alt={alt} className="absolute inset-0 size-full object-contain" /> : <span className={cn('absolute inset-0 grid place-items-center text-[13px]', MUTED)}>Loading…</span>}
      </div>
    </figure>
  );
}

export function StyleCheckCard({ view, urlFor, wide, busy, budgetNote, onApprove, onOffer, onVerdict, onChip, onRedraw }: StyleCheckCardProps) {
  const n = view.page.n;
  const cover = <Picture label="Your cover" src={urlFor(view.coverPath, 720)} alt="Your cover, as the artist drew it" />;
  const page = <Picture label={`Page ${n}`} src={urlFor(view.pagePath, 720)} alt={`Page ${n}, drawn in the same style`} />;
  // The hourglass only while the check is on its way; a look the check never reads is the family's to judge.
  const Icon = view.check.ok === null ? (view.check.pending ? Hourglass : Eye) : view.check.ok ? CircleCheck : CircleAlert;
  const notQuite = view.verdict === 'not_quite';
  return (
    <section className={cn(SECTION_CARD, 'flex min-w-0 flex-col gap-4 p-4')} aria-label={`Page ${n} beside your cover`} data-slot="handmade-style-check">
      <div className="flex min-w-0 flex-col gap-1">
        <h3 className="m-0 text-[15px] font-semibold leading-5 text-[var(--ds-ink)]">Does page {n} look like the cover?</h3>
        <p className={cn('m-0 text-[13px] leading-5', MUTED)}>Nothing more is drawn until you say so.</p>
      </div>
      {wide ? (
        <div className="grid grid-cols-2 gap-3">
          {cover}
          {page}
        </div>
      ) : (
        <div className="-mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-1 [scrollbar-width:none]" role="group" aria-label={`Swipe between your cover and page ${n}`} tabIndex={0}>
          <div className="w-[82%] shrink-0">{cover}</div>
          <div className="w-[82%] shrink-0">{page}</div>
        </div>
      )}
      <p className="m-0 flex items-start gap-2 text-[14px] leading-5 text-[var(--ds-ink)]" role="status" aria-live="polite">
        <Icon className="mt-0.5 size-4 shrink-0" aria-hidden />
        <span>{view.check.text}</span>
      </p>
      {view.redrawFailed && (
        <p className="m-0 flex items-start gap-2 text-[13px] leading-5 text-[var(--ds-ink)]" role="alert">
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>That redraw didn’t finish: page {n} is as it was. You can ask for it again.</span>
        </p>
      )}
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
    </section>
  );
}

export default StyleCheckCard;
