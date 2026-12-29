// "variations" card: "show me three versions of page 1" (docs/features/comic-studio-v4.md § Change the structure). Each
// version is the page laid out another way, as a drawing of its pictures; nothing was drawn to make them.
//
//   a page with no drawing   a tap lays it out, free, with Undo; tap another to compare.
//   a drawn page             its own pictures, cut to the new places. A tap only picks one; Approve · price lays it out
//                            and draws it again.
//
// Ink only: a price can sit under the tiles.

import React, { useState } from 'react';
import { Check, Undo2 } from 'lucide-react';
import type { ComicDoc } from '../../../../../shared/comic/doc';
import type { DocOp } from '../../../../../shared/comic/ops';
import { inverseOps } from '../../../../../shared/comic/undo';
import { aspectValue } from '../../../../../shared/comic/composition/family';
import type { LayoutTake, VariationsCard as VariationsData } from '../../../../../shared/comic/structure/card';
import { rowShape } from '../../../../../shared/comic/structure/layouts';
import { planPlaced } from '../../../../../shared/comic/structure/edit';
import { plainView } from '../../../../../shared/comic/structure/views';
import { cn } from '../../../../../lib/utils';
import { FOCUS_RING, MUTED, RADIUS_CONTROL, TRANSITION, WRAP_TEXT } from '../../../../chat/studioDesign';
import type { CardProps } from '../../../extensions';
import { CardShell, GhostButton, PrimaryButton } from '../../ui';
import { changeThenDraw, DRAW_WORDS, structureOptionsFor, useEdits } from './edits';
import { PageStage, STAGE_ART_WIDTH } from './PageStage';

type Props = Pick<CardProps<VariationsData>, 'card' | 'studio'>;
const COUNT = ['', 'One', 'Two', 'Three', 'Four'];

const Versions: React.FC<Props & { doc: ComicDoc }> = ({ card, studio, doc }) => {
  const page = doc.pages.find((p) => p.id === card.pageId);
  const [picked, setPicked] = useState<string | null>(null);
  const [back, setBack] = useState<DocOp[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const take = card.takes.find((t) => t.id === picked);
  const now = useEdits(studio, doc, take?.edits);
  const heading = <p className={cn('m-0 text-[14px] font-semibold leading-snug text-[var(--ds-ink)]', WRAP_TEXT)}>{`${COUNT[card.takes.length] ?? card.takes.length} ${card.takes.length === 1 ? 'way' : 'ways'} to lay out page ${page?.n ?? card.n}`}</p>;
  // The same pictures as when the versions were made, whatever happened to their words.
  const same = !!page && page.panels.length === card.before.pictures.length && page.panels.every((p, i) => p.id === card.before.pictures[i].id);
  if (!same) {
    return (
      <CardShell aria-label="Page versions" className="flex min-w-0 max-w-full flex-col gap-2">
        {heading}
        <p role="status" className={cn('m-0 text-[12.5px] leading-snug', MUTED, WRAP_TEXT)}>
          {page ? 'This page has other pictures now. Ask again and I’ll lay out new ones.' : 'This page is no longer in the comic.'}
        </p>
      </CardShell>
    );
  }
  const art = page.render.asset?.path ? studio.urlFor(page.render.asset, { width: STAGE_ART_WIDTH }) : undefined;
  const drawn = !!page.render.asset?.path;
  const drawing = page.render.status === 'queued' || page.render.status === 'rendering';
  const current = rowShape(plainView(doc, page));
  const isNow = (t: LayoutTake) => rowShape(t.view) === current;

  const lay = async (t: LayoutTake) => {
    const plan = planPlaced(doc, t.edits, structureOptionsFor(doc, studio.caps));
    if (plan.ok === false) return setNote(plan.reason);
    setNote('');
    setBusy(true);
    let saved = true;
    // One step back is always the page before the first version was tried here.
    const undo = back ?? inverseOps(doc, plan.ops);
    try {
      await studio.patch(plan.ops, { label: `Page ${page.n} layout`, onFailed: () => (saved = false) });
      if (saved) setBack(undo);
      else setNote('That didn’t save. Try again.');
    } finally {
      setBusy(false);
    }
  };
  const putBack = async () => {
    if (!back) return;
    const ops = back;
    setBack(null);
    setNote('');
    await studio.patch(ops, {
      label: `Page ${page.n} layout`,
      onFailed: () => {
        setBack(ops);
        setNote('That didn’t save. Try again.');
      }
    });
  };
  const approve = async () => {
    if (!take || !now.plan || now.plan.ok === false) return;
    setBusy(true);
    setNote('');
    try {
      const out = await changeThenDraw(studio, doc, now.plan.ops, now.plan.draw, now.usd, `Page ${page.n} layout`);
      setNote(DRAW_WORDS[out]);
      if (out === 'done' || out === 'gated') setPicked(null);
    } catch {
      setNote('That didn’t go through. Try again in a moment.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <CardShell aria-label="Page versions" className="flex min-w-0 max-w-full flex-col gap-3">
      {heading}
      <ul className="m-0 grid list-none grid-cols-2 gap-2 p-0 sm:grid-cols-[repeat(auto-fit,minmax(8rem,1fr))]">
        {card.takes.map((t) => {
          const on = drawn ? picked === t.id : isNow(t);
          return (
            <li key={t.id} className="min-w-0">
              <button
                type="button"
                aria-pressed={on}
                disabled={busy || drawing}
                onClick={() => (drawn ? setPicked(picked === t.id ? null : t.id) : on ? undefined : void lay(t))}
                className={cn(
                  'flex h-full w-full min-w-0 flex-col gap-2 border bg-[var(--ds-surface)] p-2 text-left disabled:cursor-not-allowed disabled:opacity-60',
                  RADIUS_CONTROL,
                  TRANSITION,
                  FOCUS_RING,
                  on ? 'border-[var(--ds-ink)]' : 'border-[var(--ds-hairline)] hover:bg-[var(--ds-hover)]'
                )}
                data-testid="variation-tile"
              >
                <PageStage before={[]} after={[t.view]} was={card.before} aspect={aspectValue(doc.format.pageAspect)} artOf={art ? () => art : undefined} play={false} labels={false} className="mx-auto max-w-[7rem]" />
                <span className="flex min-w-0 items-center gap-1 text-[12.5px] font-medium leading-snug text-[var(--ds-ink)]">
                  {on && <Check className="h-3.5 w-3.5 shrink-0" aria-hidden />}
                  <span className={WRAP_TEXT}>{t.name}</span>
                </span>
                {t.why && <span className={cn('text-[12px] leading-snug', MUTED, WRAP_TEXT)}>{t.why}</span>}
              </button>
            </li>
          );
        })}
      </ul>
      <div className="flex min-h-8 flex-wrap items-center gap-x-3 gap-y-1 coarse:min-h-11">
        {drawn && take && now.plan?.ok && (
          <PrimaryButton size="sm" busy={busy} disabled={busy || drawing || studio.busy} onClick={() => void approve()} aria-label={now.price ? `Approve, ${now.spoken}` : 'Approve'} data-testid="variation-approve">
            Approve{now.price ? ` · ${now.price}` : ''}
          </PrimaryButton>
        )}
        {!drawn && back && (
          <GhostButton size="sm" onClick={() => void putBack()} data-testid="variation-undo">
            <Undo2 className="h-3.5 w-3.5" aria-hidden /> Undo
          </GhostButton>
        )}
        <p role="status" className={cn('m-0 min-w-0 text-[12.5px] leading-snug', MUTED, WRAP_TEXT)}>
          {note ||
            (now.plan && now.plan.ok === false && take
              ? now.plan.reason
              : drawing
                ? 'This page is drawing. You can change it when it lands.'
                : drawn
                  ? take
                    ? 'Draws the page again. The drawing you have stays in Versions.'
                    : 'This page is drawn. Pick one to see what it costs to draw again.'
                  : back
                    ? 'Laid out. Try another, or keep it.'
                    : 'Free. Tap one to use it.')}
        </p>
      </div>
    </CardShell>
  );
};

export const VariationsCard: React.FC<Props> = ({ card, studio }) => (studio.doc ? <Versions card={card} studio={studio} doc={studio.doc} /> : null);

export default VariationsCard;
