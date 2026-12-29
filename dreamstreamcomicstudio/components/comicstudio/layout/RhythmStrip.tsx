// The book in a row (docs/features/page-compositions.md § The book strip): every page as a small true picture of its
// layout, in order, with the moment it serves under it, so a run of look-alike pages shows at a glance.
//
//   • A page opens its Layout sheet. An undrawn page can also be shuffled from here (the pointer's button, or S).
//   • "Re-pace the book" shows the pages as the Director would lay them out now, with what changes and what stays, and
//     changes nothing until it is used: one free edit with one Undo.
//   • Drawn pages show their art and the word Drawn; pages waiting for an approval keep the layout its price names.
//   • While the Director is still planning, the pages to come are empty sheets.
//
// Ink only. Phones scroll it sideways. Arrows move, Enter opens. No timers and no requests of its own.

import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Shuffle } from 'lucide-react';
import type { ComicDoc, Page } from '../../../shared/comic/doc';
import type { PriceBook } from '../../../shared/comic/modelLock';
import { layoutAudienceOf } from '../../../shared/comic/composition/audience';
import { cellsOn } from '../../../shared/comic/composition/cells';
import { rechoosePages } from '../../../shared/comic/composition/change';
import { aspectValue } from '../../../shared/comic/composition/family';
import { effectiveRating, safetyStatusOf } from '../../../shared/comic/safety';
import { cn } from '../../../lib/utils';
import { CLIP_TEXT, FOCUS_RING, MUTED, RADIUS_CONTROL, TRANSITION } from '../../chat/studioDesign';
import { Button } from '../../ds/Button';
import { ComicPageView } from '../board/ComicPageView';
import { GhostButton, IconButton } from '../board/ui';
import type { StudioController } from '../types';
import { CompositionThumb } from './CompositionThumb';
import { LayoutSheet } from './LayoutSheet';
import { repacePreview, rhythmShown, rhythmView, type RhythmTile } from './rhythmModel';

/** The strip's words, plain or for kids. */
export const rhythmCopy = (kids: boolean) => ({
  heading: kids ? 'Your pages in order' : 'The book, page by page',
  repace: kids ? 'Lay them out again' : 'Re-pace the book',
  use: 'Use these',
  keep: 'Keep as it is',
  free: 'Free · Undo puts it back',
  changed: 'New',
  keys: 'Arrows move through the pages. Enter opens the layouts. S tries another layout.',
  coming: (n: number) => `${n} more page${n === 1 ? ' is' : 's are'} being planned`,
  shuffled: (n: number) => `Page ${n} has another layout.`,
  onlyOne: (n: number) => `Page ${n} has only one layout for its panels.`,
  repaced: (n: number) => `${n} page${n === 1 ? ' has a' : 's have'} new layout${n === 1 ? '' : 's'}.`,
  failed: "That didn't save. Try again."
});

export interface RhythmStripProps {
  studio: StudioController;
  doc: ComicDoc;
  /** The person's own key (the Layout sheet's Redraw price). */
  byok: boolean;
  prices?: PriceBook;
  /** Pages in an open approval: their layouts wait with it. */
  waiting?: ReadonlySet<string>;
  className?: string;
}

/** A drawn page's own art, small and unlettered; undefined while it has none that may be shown here. */
const artOf = (studio: StudioController, doc: ComicDoc, page: Page | undefined): React.ReactNode => {
  const asset = page?.render.asset;
  if (!page || !asset?.path) return undefined;
  const verdict = safetyStatusOf(asset.safety, effectiveRating(doc, studio.caps?.ratingCeiling).rating);
  if (verdict === 'blocked' || verdict === 'over_rating') return undefined;
  const imageUrl = studio.urlFor(asset, { width: 160 });
  return imageUrl ? <ComicPageView doc={doc} page={page} imageUrl={imageUrl} alt="" hideLettering develop={false} /> : undefined;
};

export const RhythmStrip: React.FC<RhythmStripProps> = ({ studio, doc, byok, prices, waiting, className }) => {
  const kids = layoutAudienceOf(doc, studio.caps);
  const cells = cellsOn(doc, studio.caps);
  const copy = rhythmCopy(kids);
  const view = useMemo(() => rhythmView(doc, { kids, waiting }), [doc, kids, waiting]);
  const [previewing, setPreviewing] = useState(false);
  const preview = useMemo(() => (previewing ? repacePreview(doc, { kids, cells, waiting }) : null), [previewing, doc, kids, cells, waiting]);
  const shown = useMemo(() => (preview ? rhythmView(preview.after, { kids, waiting }) : view), [preview, view, kids, waiting]);
  const [at, setAt] = useState(0);
  const [openId, setOpenId] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const anchor = useRef<HTMLElement | null>(null);
  const list = useRef<HTMLUListElement>(null);
  const repaceButton = useRef<HTMLSpanElement>(null);
  const headingId = useId();
  const keysId = useId();
  const tabStop = Math.min(at, Math.max(0, shown.tiles.length - 1));

  // The preview's buttons leave with it: focus goes back to the button that opened it.
  const wasPreviewing = useRef(false);
  useEffect(() => {
    if (wasPreviewing.current && !previewing) repaceButton.current?.querySelector('button')?.focus({ preventScroll: true });
    wasPreviewing.current = previewing;
  }, [previewing]);

  if (!rhythmShown(doc, studio.caps)) return null;

  const aspect = aspectValue(doc.format.pageAspect);
  const width = aspect > 1.05 ? 'w-[76px]' : aspect < 0.6 ? 'w-11' : 'w-14';

  const go = (i: number) => {
    const next = Math.max(0, Math.min(shown.tiles.length - 1, i));
    setAt(next);
    const el = list.current?.querySelector<HTMLElement>(`[data-tile="${next}"]`);
    el?.focus({ preventScroll: true });
    el?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  };

  const shuffle = (t: RhythmTile) => {
    if (t.lock || previewing) return;
    const [choice] = rechoosePages(doc, [t.pageId], { kids, shuffle: true, cells });
    if (!choice) return setNote(copy.onlyOne(t.n));
    setNote(copy.shuffled(t.n));
    void studio.patch([{ op: 'page_composition', pageId: t.pageId, composition: choice.composition }], { label: `Undo layout on page ${t.n}`, onFailed: () => setNote(copy.failed) });
  };

  const open = (t: RhythmTile, el: HTMLElement) => {
    if (previewing || t.lock === 'waiting') return;
    anchor.current = el;
    setOpenId(t.pageId);
  };

  const use = () => {
    if (!preview?.ops.length) return;
    setPreviewing(false);
    setNote(copy.repaced(preview.changed.size));
    void studio.patch(preview.ops, { label: 'Undo new layouts', onFailed: () => setNote(copy.failed) });
  };

  const onKeyDown = (e: React.KeyboardEvent, i: number) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') go(i + 1);
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') go(i - 1);
    else if (e.key === 'Home') go(0);
    else if (e.key === 'End') go(shown.tiles.length - 1);
    else if (e.key.toLowerCase() === 's' && !shown.tiles[i]?.lock) shuffle(shown.tiles[i]);
    else return;
    e.preventDefault();
  };

  return (
    <section aria-labelledby={headingId} className={cn('min-w-0', className)} data-testid="rhythm-strip">
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <h3 id={headingId} className="m-0 text-[12.5px] font-semibold text-[var(--ds-ink)]">
          {copy.heading}
        </h3>
        {view.canRepace && !previewing && (
          <span ref={repaceButton}>
            <GhostButton
              size="xs"
              onClick={() => {
                setNote(null);
                setPreviewing(true);
              }}
              data-testid="rhythm-repace"
            >
              {copy.repace}
            </GhostButton>
          </span>
        )}
      </div>
      <ul
        ref={list}
        aria-describedby={keysId}
        // The padding leaves a tile's focus ring room inside the scroller.
        className="-mx-2.5 mb-0 mt-0.5 flex min-w-0 snap-x list-none gap-1 overflow-x-auto overscroll-x-contain scroll-px-1 p-1"
      >
        {shown.tiles.map((t, i) => {
          const isNew = !!preview?.changed.has(t.pageId);
          const art = t.lock === 'drawn' ? artOf(studio, doc, doc.pages.find((p) => p.id === t.pageId)) : undefined;
          const word = isNew ? copy.changed : t.word;
          return (
            <li key={t.pageId} className="group relative shrink-0 snap-start" data-page={t.pageId} data-lock={t.lock ?? undefined}>
              <button
                type="button"
                data-tile={i}
                tabIndex={i === tabStop ? 0 : -1}
                aria-label={isNew ? t.spoken.replace(`Page ${t.n}`, `Page ${t.n}. ${copy.changed} layout`) : t.spoken}
                aria-haspopup="dialog"
                aria-expanded={openId === t.pageId}
                aria-disabled={previewing || t.lock === 'waiting' || undefined}
                onFocus={() => setAt(i)}
                onClick={(e) => open(t, e.currentTarget)}
                onKeyDown={(e) => onKeyDown(e, i)}
                className={cn(
                  'flex min-h-11 min-w-11 flex-col items-center gap-1 p-1.5 text-center aria-disabled:cursor-default',
                  !previewing && t.lock !== 'waiting' && 'hover:bg-[var(--ds-hover)]',
                  openId === t.pageId && 'bg-[var(--ds-surface-strong)]',
                  RADIUS_CONTROL,
                  TRANSITION,
                  FOCUS_RING
                )}
              >
                <span className={cn('block', width, preview && !isNew && 'opacity-50')}>
                  {art ? (
                    <span className="relative block overflow-hidden after:pointer-events-none after:absolute after:inset-0 after:border after:border-[var(--ds-hairline)] after:content-['']">{art}</span>
                  ) : (
                    <CompositionThumb cells={t.thumb.cells} shadow={t.thumb.shadow} aspect={aspect} morph />
                  )}
                </span>
                <span className="block text-[11px] leading-tight" aria-hidden>
                  <span className="block font-medium tabular-nums text-[var(--ds-ink)]">{t.n}</span>{' '}
                  <span className={cn('block', CLIP_TEXT, isNew ? 'font-medium text-[var(--ds-ink)]' : MUTED)}>{word || ' '}</span>
                </span>
              </button>
              {!t.lock && !previewing && (
                // Pointer only: on touch the Layout sheet one tap away has Shuffle, and the keyboard has S.
                <IconButton
                  label={`Another layout for page ${t.n}`}
                  size="sm"
                  tabIndex={-1}
                  onClick={() => shuffle(t)}
                  className="absolute right-0 top-0 hidden border border-[var(--ds-hairline)] bg-[var(--ds-raised)] opacity-0 focus-visible:opacity-100 group-hover:opacity-100 can-hover:inline-flex"
                  data-testid="rhythm-shuffle"
                >
                  <Shuffle className="h-3.5 w-3.5" aria-hidden />
                </IconButton>
              )}
            </li>
          );
        })}
        {!previewing &&
          Array.from({ length: Math.min(view.coming, 24) }, (_, k) => (
            <li key={`coming-${k}`} aria-hidden className="shrink-0 p-1.5" data-coming>
              <span className={cn('studio-shimmer block border border-[var(--ds-hairline)]', width)} style={{ aspectRatio: String(aspect) }} />
            </li>
          ))}
      </ul>
      <p id={keysId} className="sr-only">
        {copy.keys}
      </p>
      {view.coming > 0 && !previewing && <p className={cn('m-0 mt-1 text-[12px]', MUTED)}>{copy.coming(view.coming)}</p>}
      {preview && (
        <div className="mt-1.5 flex min-w-0 flex-wrap items-center gap-2" data-testid="rhythm-preview">
          <p role="status" className="m-0 min-w-0 basis-full text-[12.5px] leading-snug text-[var(--ds-ink)]">
            {preview.words}
          </p>
          {preview.ops.length > 0 && (
            // While an approval is open its Approve is the screen's one primary action.
            <Button size="sm" variant={doc.gate?.status === 'open' ? 'outline' : 'default'} onClick={use} data-testid="rhythm-use">
              {copy.use}
            </Button>
          )}
          <GhostButton size="sm" onClick={() => setPreviewing(false)} data-testid="rhythm-keep">
            {preview.ops.length ? copy.keep : 'OK'}
          </GhostButton>
          {preview.ops.length > 0 && <span className={cn('text-[12px]', MUTED)}>{copy.free}</span>}
        </div>
      )}
      <p role="status" aria-live="polite" className={cn('m-0 text-[12px]', note && !preview ? 'mt-1' : 'sr-only', MUTED)}>
        {preview ? '' : note}
      </p>
      {openId && <LayoutSheet open onClose={() => setOpenId(null)} anchorRef={anchor} studio={studio} pageId={openId} byok={byok} {...(prices ? { prices } : {})} />}
    </section>
  );
};

export default RhythmStrip;
