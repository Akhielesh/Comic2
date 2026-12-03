// The Check step of the Book bench (free, and asked before anything is planned): the family reads the words against
// the handwriting, fixes what is unclear, settles the order and who is speaking, and confirms.
//
//   Phone                       one column: each line under its strip of handwriting, and a sticky strip on top (it can
//                               be folded away) showing the line being looked at, outlined, with its neighbours.
//   Tablet landscape, desktop   side by side: the page with the line's box outlined, and the lines. J / K go to the
//                               next / previous page, Enter takes the focused line's first word to check (or checks
//                               the line and moves on).
//   Tablet portrait             the same, stacked.
//
// A header counts the words left to check (Previous / Next jump to them; screen readers hear "Word 2 of 4 to check").
// The order strip shows each join's reason; a suspected missing page gets its card. Confirm is free: "These are the
// words" once every word is checked, else "Use the text as it is" (the family's choice; it blocks nothing).
//
// After "Remove the photos of the book" a page has no picture any more: it shows its words only (no photo pane, no
// handwriting strips, no sticky strip, no "Read this page"), and the order strip shows page numbers.

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, CircleHelp } from 'lucide-react';
import { photosRemoved } from '../../../shared/comic/handmade/book';
import { NARRATOR_ID } from '../../../shared/comic/handmade/reading';
import type { HandmadeBook } from '../../../shared/comic/handmade/types';
import { Button } from '../../ds/Button';
import { MUTED, OVERLINE, Z } from '../../chat/studioDesign';
import { cn } from '../../../lib/utils';
import { announce } from '../../ds/announce';
import { BookChoices } from './BookChoices';
import { LineStrip, LINES_FRAME } from './LineStrip';
import { GapCard, OrderStrip } from './OrderStrip';
import { PhotoPane, ZoomStrip } from './PhotoPane';
import { blockedCopy, pageImageOf, pageReadLabel, PICTURE_PAGE, secondLookOffered, type CheckView } from './readModel';
import type { HandmadeRead } from './useHandmadeRead';

export interface ReadThroughProps {
  book: HandmadeBook;
  check: CheckView;
  reader: HandmadeRead;
  /** Side by side (≥ 900 px and not a tablet held upright). */
  wide: boolean;
  urlFor(path: string | undefined, width?: number): string | undefined;
  /** "Add the photo" for a missing page: pick it, and it is put in the gap. */
  onAddForGap(gapId: string): void;
}

type Focus = { photoId: string; lineId: string } | null;
type OpenWord = { photoId: string; lineId: string; index: number } | null;

const isTyping = (t: EventTarget | null) => t instanceof HTMLElement && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);

export function ReadThrough({ book, check, reader, wide, urlFor, onAddForGap }: ReadThroughProps) {
  const [focus, setFocus] = useState<Focus>(null);
  const [open, setOpen] = useState<OpenWord>(null);
  const [cursor, setCursor] = useState(0);
  const [stripOpen, setStripOpen] = useState(true);
  const advance = useRef(false);
  const root = useRef<HTMLDivElement>(null);
  const toCheck = check.toCheck;

  // Position words for every word to check ("Word 2 of 4 to check").
  const positions = useMemo(() => {
    const m = new Map<string, Map<number, string>>();
    toCheck.forEach((w, i) => {
      const key = `${w.photoId}:${w.lineId}`;
      if (!m.has(key)) m.set(key, new Map());
      m.get(key)!.set(w.index, `Word ${i + 1} of ${toCheck.length} to check`);
    });
    return m;
  }, [toCheck]);

  const lineEl = (photoId: string, lineId: string) => root.current?.querySelector<HTMLElement>(`[data-line-key="${photoId}:${lineId}"] [data-slot="handmade-line"]`);

  const goToWord = useCallback(
    (i: number) => {
      if (!toCheck.length) return;
      const k = ((i % toCheck.length) + toCheck.length) % toCheck.length;
      const w = toCheck[k];
      setCursor(k);
      setFocus({ photoId: w.photoId, lineId: w.lineId });
      const line = book.photos.find((p) => p.id === w.photoId)?.read?.lines.find((l) => l.id === w.lineId);
      setOpen({ photoId: w.photoId, lineId: w.lineId, index: w.index < 0 ? line?.unclear?.length ?? 0 : w.index });
      requestAnimationFrame(() => lineEl(w.photoId, w.lineId)?.scrollIntoView({ block: 'center', behavior: 'smooth' }));
      announce(`Word ${k + 1} of ${toCheck.length} to check`);
    },
    [toCheck, book.photos]
  );

  // After an answer the next word opens (the list has moved on by one).
  useEffect(() => {
    if (!advance.current) return;
    advance.current = false;
    if (toCheck.length) goToWord(Math.min(cursor, toCheck.length - 1));
    else announce('Every word is checked');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [toCheck]);

  const pages = check.pages;
  const pageIndexOf = (photoId: string | undefined) => pages.findIndex((p) => p.photo.id === photoId);
  const focusLine = (photoId: string, lineId: string) => {
    setFocus({ photoId, lineId });
    requestAnimationFrame(() => {
      const el = lineEl(photoId, lineId);
      el?.focus({ preventScroll: false });
      el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    });
  };
  const focusPage = (i: number) => {
    const p = pages[Math.max(0, Math.min(pages.length - 1, i))];
    const first = p?.lines.find((l) => !l.breakLine);
    if (p && first) focusLine(p.photo.id, first.line.id);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (isTyping(e.target) || e.altKey || e.ctrlKey || e.metaKey) return;
    const at = pageIndexOf(focus?.photoId);
    if (e.key === 'j' || e.key === 'J') {
      e.preventDefault();
      focusPage(at + 1);
    } else if (e.key === 'k' || e.key === 'K') {
      e.preventDefault();
      focusPage(at - 1);
    } else if (e.key === 'Enter' && focus && (e.target as HTMLElement).dataset.slot === 'handmade-line') {
      e.preventDefault();
      const page = pages[at];
      const idx = page?.lines.findIndex((l) => l.line.id === focus.lineId) ?? -1;
      const item = page?.lines[idx];
      if (!page || !item) return;
      const words = positions.get(`${focus.photoId}:${focus.lineId}`);
      if (words?.size) {
        const first = [...words.keys()].sort((a, b) => a - b)[0];
        setOpen({ ...focus, index: first < 0 ? item.line.unclear?.length ?? 0 : first });
        return;
      }
      if (!item.line.checked) void reader.patchLine(page.photo.id, item.line.id, { checked: true }, 'check a line of the book');
      const next = page.lines.slice(idx + 1).find((l) => !l.breakLine) ?? pages[at + 1]?.lines.find((l) => !l.breakLine);
      if (next) focusLine(next.photoId, next.line.id);
    }
  };

  const focusedPage = pages[Math.max(0, pageIndexOf(focus?.photoId))];
  const focusedBox = focus ? focusedPage?.lines.find((l) => l.line.id === focus.lineId)?.line.box ?? null : null;
  const hasI = check.source.quotes.some((q) => (q.speakerId ?? q.suggested) === NARRATOR_ID);
  const orderKeys = book.order.map((it) => ('photoId' in it ? it.photoId : `gap:${it.gapId}`));

  const pageBlock = (page: (typeof pages)[number]) => {
    const flat = pageImageOf(page.photo);
    const url = flat ? urlFor(flat.path, 1080) : undefined;
    const fw = flat?.w ?? 1536;
    const fh = flat?.h ?? 2048;
    // The photo was removed: the words only (nothing to look at, nothing to read again).
    const gone = !page.photo.ref && !flat;
    const readIt = !gone && (page.state === 'unread' || page.state === 'failed') ? pageReadLabel(book, page.photo.id, { byok: reader.byok, cost: reader.cost }) : null;
    const lines = (
      <div className={LINES_FRAME}>
        {page.state === 'picture' && <p className={cn('m-0 p-2 text-[13px]', MUTED)}>{PICTURE_PAGE}.</p>}
        {gone && (page.state === 'unread' || page.state === 'failed') && (
          <p className={cn('m-0 p-2 text-[13px] leading-5', MUTED)}>This page wasn’t read before its photo was removed, so it has no words here.</p>
        )}
        {readIt && (
          <div className="flex flex-col items-start gap-2 p-2" data-slot="handmade-check-unread">
            <p className="m-0 text-[13px] leading-5 text-[var(--ds-ink)]">
              {page.state === 'unread' ? 'Not read yet.' : 'This page couldn’t be read. Read it again, or retake it on the Read step.'}
            </p>
            <Button size="sm" variant="outline" className="h-auto min-h-8 whitespace-normal py-1 text-left" disabled={reader.bar.running || reader.sending === 'read'} onClick={() => void reader.read([page.photo.id])}>
              {readIt.label}
            </Button>
          </div>
        )}
        {page.lines.map((item) => (
          <div key={item.line.id} data-line-key={`${page.photo.id}:${item.line.id}`}>
            <LineStrip
              item={item}
              url={url}
              w={fw}
              h={fh}
              showStrip={!wide && !gone}
              quotes={check.source.quotes}
              names={check.names}
              narratorId={book.text?.narratorId}
              focused={focus?.photoId === page.photo.id && focus.lineId === item.line.id}
              positions={positions.get(`${page.photo.id}:${item.line.id}`) ?? new Map()}
              openWord={open && open.photoId === page.photo.id && open.lineId === item.line.id ? open.index : null}
              onOpenWord={(index) => setOpen(index === null ? null : { photoId: page.photo.id, lineId: item.line.id, index })}
              onFocus={() => setFocus({ photoId: page.photo.id, lineId: item.line.id })}
              onPatch={(patch, label) => void reader.patchLine(page.photo.id, item.line.id, patch, label)}
              onAnswered={() => {
                advance.current = true;
              }}
            />
          </div>
        ))}
      </div>
    );
    return (
      <section key={page.photo.id} aria-label={`Page ${page.number}`} className="flex min-w-0 flex-col gap-2" data-slot="handmade-check-page">
        <p className={OVERLINE}>Page {page.number}</p>
        {wide && !gone ? (
          <div className="grid min-w-0 grid-cols-2 items-start gap-4">
            <div className="sticky top-2">
              <PhotoPane url={url} w={fw} h={fh} alt={`Page ${page.number} as straightened`} focus={focus?.photoId === page.photo.id ? focusedBox : null} boxes={page.lines.map((l) => l.line.box)} />
            </div>
            {lines}
          </div>
        ) : (
          lines
        )}
      </section>
    );
  };

  // "Change the words" goes to the first stopped page (the title's line, when the title is what stopped).
  const titlePage = pages.find((p) => p.lines.some((l) => l.title));
  const firstBlocked = check.blocked ? (check.blocked.pages.includes(0) && titlePage ? titlePage : pages.find((p) => check.blocked!.pages.includes(p.number))) : undefined;
  const coverTitleStopped = !!check.blocked?.pages.includes(0) && check.titleFromCover;
  const stripFlat = focusedPage ? pageImageOf(focusedPage.photo) : undefined;
  const noPhotos = photosRemoved(book);

  return (
    <div ref={root} className="flex min-w-0 flex-col gap-5" data-slot="handmade-check" onKeyDown={onKeyDown}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="m-0 flex items-center gap-2 text-[15px] font-medium text-[var(--ds-ink)]" aria-live="polite">
          {toCheck.length > 0 && <CircleHelp className="size-4" aria-hidden />}
          {check.counter}
        </p>
        {toCheck.length > 0 && (
          <div className="flex gap-1.5">
            <Button size="sm" variant="outline" onClick={() => goToWord(cursor - 1)}>
              <ChevronUp aria-hidden />
              Previous
            </Button>
            <Button size="sm" variant="outline" onClick={() => goToWord(open ? cursor + 1 : cursor)}>
              <ChevronDown aria-hidden />
              Next
            </Button>
          </div>
        )}
      </div>

      {check.blocked && (
        <section role="alert" data-slot="handmade-blocked" className="flex flex-col gap-2 rounded-[var(--ds-radius-control)] border border-[var(--ds-hairline)] bg-[var(--ds-surface)] p-3">
          <p className="m-0 text-[14px] leading-5 text-[var(--ds-ink)]">{blockedCopy(check.blocked)}</p>
          <div className="flex flex-wrap gap-2">
            {firstBlocked && (
              <Button size="sm" variant="outline" onClick={() => focusPage(pages.indexOf(firstBlocked))}>
                Change the words
              </Button>
            )}
            {coverTitleStopped && (
              // The cover's own title is not the family's to edit here: the words can go ahead without it.
              <Button size="sm" variant="outline" loading={reader.sending === 'confirm'} onClick={() => void reader.confirm({ noTitle: true })}>
                Leave the title out
              </Button>
            )}
            {secondLookOffered(check.blocked) && (
              <Button size="sm" variant="ghost" loading={reader.sending === 'confirm'} onClick={() => void reader.confirm({ secondLook: true })}>
                Ask for a second look
              </Button>
            )}
          </div>
        </section>
      )}
      {check.changedSinceConfirm && <p className="m-0 text-[13px] leading-5 text-[var(--ds-ink)]">Changed since you confirmed. Confirm again to use these words.</p>}
      {reader.problem && (
        <p className="m-0 text-[13px] leading-5 text-[var(--ds-ink)]" role="alert">
          {reader.problem}
        </p>
      )}

      <div className="flex min-w-0 flex-col gap-3">
        <p className={OVERLINE}>Story order</p>
        <OrderStrip items={check.order} keys={orderKeys} thumbOf={(id) => {
          const p = book.photos.find((x) => x.id === id);
          const flat = p ? pageImageOf(p) : undefined;
          return flat ? urlFor(flat.path, 160) : undefined;
        }} onMove={(key, index) => void reader.moveTo(key, index)} noPhotos={noPhotos} />
        {check.gaps
          .filter((g) => g.state === 'suspected')
          .map((g) => (
            <GapCard key={g.gapId} between={g.between} onAdd={() => onAddForGap(g.gapId)} onNothing={() => void reader.answerGap(g.gapId, 'dismissed')} onContinue={() => void reader.answerGap(g.gapId, 'continue')} />
          ))}
      </div>

      {!wide && focusedPage && focusedBox && stripFlat && (
        <div className={cn('sticky top-0 flex flex-col gap-1 bg-[var(--ds-surface)] pb-2', Z.stage)} data-slot="handmade-zoom-strip">
          <button type="button" className={cn('inline-flex min-h-10 items-center gap-1.5 self-start text-[13px] font-medium', MUTED)} aria-expanded={stripOpen} onClick={() => setStripOpen((o) => !o)}>
            {stripOpen ? <ChevronUp className="size-4" aria-hidden /> : <ChevronDown className="size-4" aria-hidden />}
            {stripOpen ? `Hide page ${focusedPage.number}` : `Show page ${focusedPage.number}`}
          </button>
          {stripOpen && focusedBox && (
            <ZoomStrip url={stripFlat ? urlFor(stripFlat.path, 1080) : undefined} w={stripFlat?.w} h={stripFlat?.h} box={focusedBox} label={`The handwriting of the line being checked, page ${focusedPage.number}`} />
          )}
        </div>
      )}

      {pages.map(pageBlock)}

      <BookChoices
        names={check.names}
        text={{ spelling: book.text?.spelling ?? 'as_written', tags: book.text?.tags ?? 'keep', narratorId: book.text?.narratorId }}
        tidy={check.tidy}
        tags={check.tags}
        hasI={hasI}
        onChange={(patch) => void reader.setChoices(patch)}
      />
    </div>
  );
}

/** The Check step's bottom bar: confirm the words (free; once every page is in). */
export function ConfirmBar({ check, reader, onDone }: { check: CheckView; reader: HandmadeRead; onDone(): void }) {
  const done = check.confirmed && !check.changedSinceConfirm;
  const reading = reader.bar.running;
  return (
    <div className="flex min-w-0 flex-1 items-center justify-end gap-3">
      <p className={cn('m-0 min-w-0 flex-1 text-[13px] leading-5', MUTED)} aria-live="polite">
        {done
          ? `These are the words: ${check.source.words} words.`
          : reading
            ? 'You can confirm once every page is read.'
            : check.toCheck.length
              ? `${check.counter}. Free.`
              : 'Free.'}
      </p>
      {done ? (
        <Button onClick={onDone}>Done</Button>
      ) : (
        <Button loading={reader.sending === 'confirm'} disabled={reading || reader.sending === 'confirm' || !check.source.words} onClick={() => void reader.confirm()}>
          {check.confirmLabel}
        </Button>
      )}
    </div>
  );
}
