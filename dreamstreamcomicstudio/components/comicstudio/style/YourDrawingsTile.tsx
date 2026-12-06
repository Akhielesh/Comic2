// "Your drawings" (style-from-drawings.md): the person's own drawings in Style and whether they lead the look. One tile,
// mounted in the Style tab (its hero), the Style panel and the Style drawer. Free throughout: nothing here draws.
//
//   • "Led by your drawings (3)" or "3 drawings in Style" with [Draw like these] (pages already drawn then read out of
//     date; nothing is redrawn until the person approves it);
//   • a scrolling strip: each drawing with Send first (★, one per comic), Hide (kept, not sent) and Remove (Undo toast);
//   • [Add drawings] (the shared upload queue, its rows under the strip) and [Use a look from…] (STY-4: a picture from
//     another of their comics, their Images or this comic, adopted free with Undo; style/SourceSheet.tsx);
//   • [Exactly like mine | Inspired by them] (ds Segmented: arrow keys move it; locked at Inspired, with one line why,
//     when the read saw published art);
//   • while the drawings lead: the Look card's panel variant (style/LookCard.tsx: what the read learned, [Read my
//     drawings · ≈X], every correction free with Undo), and a neutral ink scan line on each drawing while it is studied.
//
// Phones: full width, the strip scrolls, every target is 44 px. Phones on their side (compact-h): the strip sits beside the
// controls. Tablets: two columns. The Style tab clamps it as its hero. Hidden when COMIC_STYLE_SAMPLES is off.

import React, { useId, useRef, useState } from 'react';
import { EyeOff, ImagePlus, Images, PenLine, Star, Trash2 } from 'lucide-react';
import type { RefAsset } from '../../../shared/comic/doc';
import { effectiveRating } from '../../../shared/comic/safety';
import { cn } from '../../../lib/utils';
import { Button } from '../../ds/Button';
import { Segmented } from '../../ds/Segmented';
import { FOCUS_RING, HAIRLINE, INK, MUTED, OVERLINE, RADIUS_CONTROL, RADIUS_PANEL, WRAP_TEXT } from '../../chat/studioDesign';
import { ACCEPT_ATTR, isSvgFile } from '../refs/downscale';
import { UploadQueue } from '../refs/UploadQueue';
import { isActiveUpload, useRefUpload, type UploadTransport } from '../refs/useRefUpload';
import { refOwnerKey } from '../../../shared/comic/refs';
import { SafetyVeil } from '../safety/SafetyVeil';
import { UndoToast, useTimelineEdit, type TimelineEdit } from '../timeline/UndoToast';
import type { StudioController } from '../types';
import type { StyleStrength } from '../../../shared/comic/style/ops';
import { DRAWINGS_COPY, STRENGTH_OPTIONS, STYLE_OWNER, drawingsView, leadOps, refNoun } from './drawingsModel';
import { LookCard } from './LookCard';
import { LOOK_COPY } from './lookModel';
import { SourceOpener, SourceSheet } from './SourceSheet';
import '../handmade/handmade.css';

export interface YourDrawingsTileProps {
  studio: StudioController;
  /** 'hero': the Style tab's lead tile (clamped on desktops); 'compact': the Style panel and the drawer. */
  variant?: 'hero' | 'compact';
  /** The caller's Undo bookkeeping (one toast for the whole surface); without it the tile shows its own. */
  edit?: TimelineEdit;
  className?: string;
  /** Offer [Add drawings] and the upload rows (the Style drawer has its own add: it passes false). */
  adds?: boolean;
  /** Open every picture in Style (the Style drawer: notes, moves, kind words); shown when given. */
  onManage?(): void;
  /** Test seam: the upload transport. */
  transport?: UploadTransport;
}

const ICON_BTN = cn('inline-flex h-11 w-11 shrink-0 items-center justify-center text-[var(--ds-muted)] transition-colors hover:bg-[var(--ds-hover)] hover:text-[var(--ds-ink)] aria-pressed:bg-[var(--ds-active)] aria-pressed:text-[var(--ds-ink)] motion-reduce:transition-none', RADIUS_CONTROL, FOCUS_RING);

const imageFiles = (list: FileList | null | undefined): File[] =>
  Array.from(list || []).filter((f) => isSvgFile(f) || !f.type || f.type.startsWith('image/') || /\.(heic|heif|avif)$/i.test(f.name));

const DrawingItem: React.FC<{
  studio: StudioController;
  refAsset: RefAsset;
  n: number;
  rating: ReturnType<typeof effectiveRating>['rating'];
  /** The read is studying this drawing (a neutral ink scan line; never the spark). */
  studying?: boolean;
  onRemove(): void;
}> = ({ studio, refAsset: r, n, rating, studying, onRemove }) => {
  const src = studio.urlFor(r, { width: 240 });
  // A picture the free upload check read as a photo is called one (it can still lead, as a source).
  const noun = refNoun(r);
  const name = `${noun === 'photo' ? 'Photo' : 'Drawing'} ${n}`;
  const set = (patch: { best?: boolean; hidden?: boolean }, label: string) => void studio.patch([{ op: 'style_sample', path: r.path, ...patch }], { label });
  return (
    <li className="w-[8.75rem] shrink-0 snap-start" data-drawing={r.path} data-hidden={r.hidden ? '' : undefined}>
      <div className={cn('relative aspect-square overflow-hidden bg-[var(--ds-well)]', RADIUS_CONTROL, HAIRLINE)}>
        <SafetyVeil asset={r} rating={rating}>
          {src ? (
            <img src={src} alt={name} loading="lazy" decoding="async" draggable={false} className={cn('h-full w-full object-cover', r.hidden && 'opacity-40')} />
          ) : (
            <span className="studio-shimmer block h-full w-full" role="img" aria-label={name} />
          )}
        </SafetyVeil>
        {studying && <span className="hm-scan" aria-hidden data-slot="drawing-scan" />}
        {(r.best || r.hidden) && (
          <span className="pointer-events-none absolute inset-x-1 bottom-1 flex flex-wrap gap-1">
            {r.best && <span className="rounded-full bg-[var(--ds-surface-strong)] px-1.5 py-0.5 text-[10.5px] font-medium text-[var(--ds-ink)]">{DRAWINGS_COPY.first}</span>}
            {r.hidden && <span className="rounded-full bg-[var(--ds-surface-strong)] px-1.5 py-0.5 text-[10.5px] font-medium text-[var(--ds-ink)]">{DRAWINGS_COPY.kept}</span>}
          </span>
        )}
      </div>
      <div className="mt-1 flex justify-between gap-0.5" role="group" aria-label={name}>
        <button type="button" className={ICON_BTN} aria-pressed={!!r.best} aria-label={DRAWINGS_COPY.star(n, noun)} title={DRAWINGS_COPY.star(n, noun)} onClick={() => set({ best: !r.best }, 'Send a drawing first')}>
          <Star className={cn('h-4 w-4', r.best && 'fill-current')} aria-hidden />
        </button>
        <button type="button" className={ICON_BTN} aria-pressed={!!r.hidden} aria-label={DRAWINGS_COPY.hide(n, noun)} title={DRAWINGS_COPY.hide(n, noun)} onClick={() => set({ hidden: !r.hidden }, r.hidden ? 'Send a drawing again' : 'Keep a drawing, not sent')}>
          <EyeOff className="h-4 w-4" aria-hidden />
        </button>
        <button type="button" className={ICON_BTN} aria-label={DRAWINGS_COPY.remove(n, noun)} title={DRAWINGS_COPY.remove(n, noun)} onClick={onRemove}>
          <Trash2 className="h-4 w-4" aria-hidden />
        </button>
      </div>
    </li>
  );
};

export const YourDrawingsTile: React.FC<YourDrawingsTileProps> = ({ studio, variant = 'compact', edit: shared, adds = true, onManage, className, transport }) => {
  const own = useTimelineEdit(studio);
  const edit = shared ?? own;
  const uploads = useRefUpload(studio, transport ? { transport } : {});
  const pick = useRef<HTMLInputElement>(null);
  const titleId = useId();
  // "Use a look from…" (STY-4): a picture the person already has, adopted for free.
  const [sourceOpen, setSourceOpen] = useState(false);
  const sourceBtn = useRef<HTMLButtonElement>(null);
  const doc = studio.doc;
  if (!doc) return null;
  const view = drawingsView(doc, studio.caps);
  if (!view.on) return null;

  const key = refOwnerKey(STYLE_OWNER);
  const mine = uploads.items.filter((i) => refOwnerKey(i.owner) === key);
  const active = mine.filter((i) => isActiveUpload(i.state)).length;
  const full = (doc.style.refs?.length ?? 0) + active >= view.cap;
  const rating = effectiveRating(doc, studio.caps?.ratingCeiling).rating;
  const hero = variant === 'hero';
  const count = view.refs.length;
  const studying = view.led && doc.style.profile?.status === 'reading';

  const headline = view.leads ? DRAWINGS_COPY.led(view.sent) : count ? DRAWINGS_COPY.inStyle(count) : DRAWINGS_COPY.overline;
  // Read out politely when it changes (the drawings lead or stop, one is kept or sent again, how close changes).
  const spoken = view.leads ? `${headline}. ${view.strength === 'inspired' ? DRAWINGS_COPY.inspired : DRAWINGS_COPY.exact}.` : `${headline}.`;
  const lead = () => edit.commit(leadOps(doc), DRAWINGS_COPY.nowLead, { label: 'Draw like your drawings' });
  const stop = () => edit.commit([{ op: 'style_lead', lead: null }], DRAWINGS_COPY.wordsLead, { label: 'Style words lead' });
  const strength = (value: StyleStrength) => void studio.patch(leadOps(doc, value), { label: value === 'exact' ? DRAWINGS_COPY.exact : DRAWINGS_COPY.inspired });
  const remove = (r: RefAsset) => edit.commit([{ op: 'ref_remove', owner: STYLE_OWNER, path: r.path }], DRAWINGS_COPY.removed, { label: 'Remove a drawing' });
  const add = (files: File[]) => files.length && void uploads.add(files, STYLE_OWNER);

  return (
    <section
      aria-labelledby={titleId}
      data-slot="your-drawings"
      data-led={view.led ? '' : undefined}
      className={cn('min-w-0 bg-[var(--ds-surface)] p-3 sm:p-4', RADIUS_PANEL, HAIRLINE, hero && 'mx-auto w-full max-w-[56rem]', className)}
      onPaste={(e) => {
        const files = imageFiles(e.clipboardData?.files);
        if (adds && files.length && !full) {
          e.preventDefault();
          add(files);
        }
      }}
    >
      <div className="flex min-w-0 flex-wrap items-start justify-between gap-x-3 gap-y-1">
        <div className="min-w-0 flex-1">
          <p className={OVERLINE}>{DRAWINGS_COPY.overline}</p>
          <h3 id={titleId} className={cn('m-0 mt-0.5 font-semibold leading-snug', INK, WRAP_TEXT, hero ? 'text-[length:var(--ds-text-lg)]' : 'text-[14px]')}>
            <PenLine className={cn('mr-1.5 inline h-4 w-4 align-[-2px]', MUTED)} aria-hidden />
            {headline}
          </h3>
        </div>
        {view.leads && (
          <Button size="sm" variant="ghost" onClick={stop}>
            {DRAWINGS_COPY.stop}
          </Button>
        )}
      </div>

      <p className="sr-only" role="status" aria-live="polite" data-slot="drawings-live">
        {spoken}
      </p>
      {count === 0 && <p className={cn('m-0 mt-2 text-[13px] leading-snug', MUTED)}>{DRAWINGS_COPY.empty}</p>}
      {view.leads && count > 0 && !view.led && <p className={cn('m-0 mt-2 text-[13px] leading-snug', MUTED)}>{DRAWINGS_COPY.allHidden}</p>}

      <div className={cn('mt-3 grid min-w-0 items-start gap-3', count > 0 && 'md:grid-cols-[minmax(0,1fr)_minmax(0,16rem)] compact-h:grid-cols-[minmax(0,1fr)_auto]')}>
        {count > 0 && (
          <ul aria-label={DRAWINGS_COPY.stripName} className="-mx-1 flex min-w-0 snap-x gap-2 overflow-x-auto px-1 pb-1 [scrollbar-width:thin]">
            {view.refs.map((r, i) => (
              <DrawingItem key={r.path} studio={studio} refAsset={r} n={i + 1} rating={rating} studying={studying && !r.hidden && r.role !== 'inspiration'} onRemove={() => remove(r)} />
            ))}
          </ul>
        )}
        <div className="flex min-w-0 flex-col gap-2">
          {view.leads && (
            <Segmented<StyleStrength> label={DRAWINGS_COPY.strengthLabel} value={view.strength} onChange={strength} options={STRENGTH_OPTIONS} disabled={view.published} fullWidth />
          )}
          {view.leads && view.published && <p className={cn('m-0 text-[12px] leading-snug', MUTED)}>{LOOK_COPY.strengthLocked}</p>}
          {!view.leads && count > 0 && (
            <>
              <Button variant="outline" onClick={lead}>
                <PenLine aria-hidden />
                {DRAWINGS_COPY.drawLike}
              </Button>
              {view.drawnPages > 0 && <p className={cn('m-0 text-[12px] leading-snug', MUTED)}>{DRAWINGS_COPY.drawnPagesNote(view.drawnPages)}</p>}
            </>
          )}
          {adds && (
            <Button variant="ghost" disabled={full} onClick={() => pick.current?.click()}>
              <ImagePlus aria-hidden />
              {DRAWINGS_COPY.add}
            </Button>
          )}
          {adds && full && <p className={cn('m-0 text-[12px] leading-snug', MUTED)}>{DRAWINGS_COPY.full(view.cap)}</p>}
          <SourceOpener buttonRef={sourceBtn} onOpen={() => setSourceOpen(true)} />
          <SourceSheet open={sourceOpen} onClose={() => setSourceOpen(false)} studio={studio} anchorRef={sourceBtn} onPickFiles={adds && !full ? () => pick.current?.click() : undefined} />
          {onManage && (
            <Button variant="ghost" onClick={onManage}>
              <Images aria-hidden />
              {DRAWINGS_COPY.manage}
            </Button>
          )}
          <input
            ref={pick}
            type="file"
            accept={ACCEPT_ATTR}
            multiple
            hidden
            data-testid="drawings-picker"
            onChange={(e) => {
              add(imageFiles(e.target.files));
              e.target.value = '';
            }}
          />
        </div>
      </div>

      {view.led && <LookCard variant="panel" studio={studio} edit={edit} className="mt-3" />}

      {adds && (
        <UploadQueue
          className="mt-2"
          items={mine}
          onCancel={uploads.cancel}
          onRetry={uploads.retry}
          onDismiss={uploads.dismiss}
          onRemoveNew={(item) => {
            uploads.dismiss(item.id);
            if (item.ref) void studio.patch([{ op: 'ref_remove', owner: STYLE_OWNER, path: item.ref.path }], { label: 'Remove a drawing' });
          }}
        />
      )}
      {!shared && <UndoToast entry={own.toast} onUndo={own.undo} onDismiss={own.dismiss} />}
    </section>
  );
};

export default YourDrawingsTile;
