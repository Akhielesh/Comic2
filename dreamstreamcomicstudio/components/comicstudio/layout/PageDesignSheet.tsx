// The Page design sheet (LAY-4; docs/features/page-compositions.md § Page designs): every design the comic's pages can
// wear, each card a real mini-page of the person's own page 1 in it, and the tweak rows for the design on the pages.
// Opened from the Style tab, the Pages tab header and the page editor's page actions (board/PageDesignEntry.tsx).
//
//   • A tap (or Enter / Space) dresses every page in that design at once: one page_design op through studio.patch, with
//     Undo; when the design's Type differs, its balloon lettering look comes in the same change (one Undo puts both
//     back). Arrows move between the cards. Classic is the pages as drawn.
//   • Tweak rows (DesignTweaks) change the design on the pages: free, at once, with Undo.
//   • Young voices (layoutAudienceOf) see four big cards, Picture book first, and no tweak rows.
//   • A handmade book or a webtoon has no design (the entry points do not show; the sheet says so if reached).
//
// Free and ink only: no price, no spend control, no hue (the paper swatches are the comic's own colour). No timers and
// no requests of its own: the cards' pictures are the page's own variants, fetched like any thumbnail.

import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { layoutAudienceOf } from '../../../shared/comic/composition/audience';
import { designable, designEntry } from '../../../shared/comic/composition/designs';
import type { PageDesignId } from '../../../shared/comic/doc';
import { cn } from '../../../lib/utils';
import { MUTED, OVERLINE } from '../../chat/studioDesign';
import { AdaptiveSheet } from '../mobile/sheets/AdaptiveSheet';
import type { StudioController } from '../types';
import { DesignCard } from './DesignCard';
import { DesignTweaks } from './DesignTweaks';
import { designChoices, designPickOps, designTweakOps, previewPageOf, withDesign, type TweakKey, type DesignTweaks as Tweaks } from './designModel';

/** The sheet's words, plain or for young voices (never "child", an age or a name). */
export const designCopy = (kids: boolean) => ({
  title: kids ? 'How your pages look' : 'Page design',
  group: kids ? 'Ways your pages can look' : 'Page designs',
  lead: kids ? 'Pick one. Every page changes, and Undo puts it back.' : 'Paper, margins, page numbers and where the words go. Every page changes at once; free, and Undo puts it back.',
  keys: 'Arrows move between the designs. Enter or Space uses one.',
  done: (name: string) => (kids ? `Your pages look like ${name} now.` : `Every page now wears ${name}.`),
  tweaked: 'The page design changed.',
  failed: "That design didn't save. Try again.",
  none: 'A handmade book keeps its own pages, and a webtoon scrolls without pages, so neither has a page design.',
  tweaks: 'Fine-tune'
});

export interface PageDesignPickerProps {
  studio: StudioController;
  /** Focus the card on the pages when it opens (a sheet). */
  autoFocus?: boolean;
  className?: string;
}

export const PageDesignPicker: React.FC<PageDesignPickerProps> = ({ studio, autoFocus, className }) => {
  const doc = studio.doc;
  const kids = doc ? layoutAudienceOf(doc, studio.caps) : false;
  const choices = useMemo(() => (doc ? designChoices(doc, kids) : []), [doc, kids]);
  const previews = useMemo(() => (doc ? choices.map((c) => withDesign(doc, c.design)) : []), [doc, choices]);
  const page = useMemo(() => (doc ? previewPageOf(doc) : null), [doc]);
  const [note, setNote] = useState<string | null>(null);
  const groupRef = useRef<HTMLDivElement>(null);
  const keysId = useId();
  const leadId = useId();

  useEffect(() => {
    if (!autoFocus) return;
    groupRef.current?.querySelector<HTMLElement>('[role="radio"][tabindex="0"]')?.focus({ preventScroll: true });
    // Once, when the sheet opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!doc || !page) return null;
  const copy = designCopy(kids);
  if (!designable(doc)) return <p className={cn('m-0 text-[12.5px]', MUTED, className)}>{copy.none}</p>;

  const pick = (id: PageDesignId) => {
    const ops = designPickOps(doc, id);
    if (!ops.length) return;
    setNote(copy.done(designEntry(id).label));
    void studio.patch(ops, { label: 'Undo page design', onFailed: () => setNote(copy.failed) });
  };
  const tweak = <K extends TweakKey>(key: K, value: Tweaks[K]) => {
    const ops = designTweakOps(doc, key, value);
    if (!ops.length) return;
    setNote(copy.tweaked);
    // A run of arrow keys on one row is one Undo.
    void studio.patch(ops, { label: 'Undo page design', coalesce: `page-design-${key}`, onFailed: () => setNote(copy.failed) });
  };
  const tabbable = choices.find((c) => c.current)?.id ?? choices[0]?.id;
  const onKeyDown = (e: React.KeyboardEvent) => {
    const radios = Array.from(groupRef.current?.querySelectorAll<HTMLElement>('[role="radio"]') ?? []);
    const at = radios.indexOf(document.activeElement as HTMLElement);
    if (at < 0) return;
    const rtl = getComputedStyle(groupRef.current!).direction === 'rtl';
    const fwd = rtl ? 'ArrowLeft' : 'ArrowRight';
    const back = rtl ? 'ArrowRight' : 'ArrowLeft';
    let next = -1;
    if (e.key === fwd || e.key === 'ArrowDown') next = (at + 1) % radios.length;
    else if (e.key === back || e.key === 'ArrowUp') next = (at - 1 + radios.length) % radios.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = radios.length - 1;
    if (next < 0) return;
    e.preventDefault();
    radios[next].focus({ preventScroll: false });
  };
  const designed = choices.some((c) => c.current && c.id !== 'classic');

  return (
    <div className={cn('flex min-w-0 flex-col gap-3', className)} data-testid="page-design-picker" data-kids={kids || undefined}>
      <p id={leadId} className={cn('m-0 text-[12.5px] leading-snug', MUTED)}>
        {copy.lead}
      </p>
      <div
        ref={groupRef}
        role="radiogroup"
        aria-label={copy.group}
        aria-describedby={kids ? leadId : `${leadId} ${keysId}`}
        className={cn('grid min-w-0 gap-2', kids ? 'grid-cols-2' : 'grid-cols-2 sm:grid-cols-3')}
        onKeyDown={onKeyDown}
      >
        {choices.map((c, i) => (
          <DesignCard
            key={c.id}
            choice={c}
            preview={previews[i]}
            page={page}
            urlFor={studio.urlFor}
            kids={kids}
            tabbable={c.id === tabbable}
            onPick={() => pick(c.id)}
          />
        ))}
      </div>
      <p id={keysId} className="sr-only">
        {copy.keys}
      </p>
      {!kids && designed && (
        <section aria-label={copy.tweaks} className="flex min-w-0 flex-col gap-2 border-t border-[var(--ds-hairline)] pt-3">
          <p className={cn('m-0', OVERLINE)}>{copy.tweaks}</p>
          <DesignTweaks doc={doc} onTweak={tweak} />
        </section>
      )}
      <p role="status" aria-live="polite" className={cn('m-0 min-h-[1em] text-[12px]', MUTED)}>
        {note}
      </p>
    </div>
  );
};

export interface PageDesignSheetProps {
  open: boolean;
  onClose: () => void;
  anchorRef?: React.RefObject<HTMLElement | null>;
  studio: StudioController;
}

export const PageDesignSheet: React.FC<PageDesignSheetProps> = ({ open, onClose, anchorRef, studio }) => {
  const kids = studio.doc ? layoutAudienceOf(studio.doc, studio.caps) : false;
  const title = designCopy(kids).title;
  return (
    <AdaptiveSheet
      open={open}
      onClose={onClose}
      label={title}
      title={title}
      {...(anchorRef ? { anchorRef, strategy: 'fixed' as const } : {})}
      placement="below"
      align="start"
      detents={['content', 'full']}
      panel
      className="w-[min(540px,calc(100vw-24px))]"
    >
      <div className="p-3" data-testid="page-design-sheet">
        <PageDesignPicker studio={studio} autoFocus />
      </div>
    </AdaptiveSheet>
  );
};

export default PageDesignSheet;
