// The storyboard's card in the conversation (card type handmade_plan): "Storyboard · 15 pages · every one of 1,812
// words", the first words of the first pages, the badge (or "Arranged simply"), and Open the storyboard (the bench).
// No price and no colour: the storyboard is made already; drawing it is the next step, with its own approval.

import React, { useMemo } from 'react';
import { BookCheck, BookOpen } from 'lucide-react';
import type { Card, ComicDoc } from '../../../shared/comic/doc';
import { Button } from '../../ds/Button';
import { MUTED, OVERLINE, SECTION_CARD } from '../../chat/studioDesign';
import { cn } from '../../../lib/utils';
import type { CardProps } from '../extensions';
import { storyboardOf } from './castModel';
import { openHandmadeBench } from './HandmadeSlot';

type PlanCardData = Extract<Card, { type: 'handmade_plan' }>;

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The card's view (pure): its headline, a few lines of the child's words, the badge. */
export const handmadePlanCardView = (card: PlanCardData, doc: Pick<ComicDoc, 'pages' | 'cast' | 'handmade' | 'conversation'> | null) => {
  const view = doc ? storyboardOf(doc) : null;
  const words = typeof card.words === 'number' ? card.words : 0;
  const head = `Storyboard · ${plural(card.pages || view?.pages.length || 0, 'page')}${words ? ` · every one of ${words.toLocaleString('en-US')} words` : ''}`;
  const sample = (view?.pages ?? [])
    .slice(0, 2)
    .map((p) => ({ n: p.n, lines: p.panels.flatMap((pan) => pan.lines).slice(0, 2) }));
  return { head, sample, badge: view?.badge ?? null, simply: card.arranged === 'simply' };
};

export function HandmadePlanCard({ card, studio }: CardProps<PlanCardData>) {
  const v = useMemo(() => handmadePlanCardView(card, studio.doc), [card, studio.doc]);
  return (
    <section className={cn(SECTION_CARD, 'flex min-w-0 flex-col gap-3 p-4')} aria-label="Storyboard" data-card="handmade_plan">
      <div className="flex min-w-0 items-start gap-2">
        <BookCheck className="mt-0.5 size-4 shrink-0 text-[var(--ds-ink)]" aria-hidden />
        <div className="min-w-0">
          <p className="m-0 text-[15px] font-semibold leading-6 text-[var(--ds-ink)]">{v.head}</p>
          {v.badge && <p className={cn('m-0 text-[13px] leading-5', MUTED)}>{v.badge.ok ? `${v.badge.text}${v.simply ? ' · Arranged simply' : ''}` : v.badge.text}</p>}
        </div>
      </div>
      {v.sample.length > 0 && (
        <ol className="m-0 flex list-none flex-col gap-2 p-0">
          {v.sample.map((p) => (
            <li key={p.n} className="min-w-0">
              <p className={OVERLINE}>Page {p.n}</p>
              {p.lines.map((l) => (
                <p key={l.id} className="m-0 truncate text-[13px] leading-5 text-[var(--ds-ink)]">
                  {l.kind === 'caption' ? l.text : `${l.speakerName ? `${l.speakerName}: ` : ''}“${l.text}”`}
                </p>
              ))}
            </li>
          ))}
        </ol>
      )}
      <div>
        <Button size="sm" variant="outline" onClick={() => openHandmadeBench()}>
          <BookOpen aria-hidden />
          Open the storyboard
        </Button>
      </div>
    </section>
  );
}
