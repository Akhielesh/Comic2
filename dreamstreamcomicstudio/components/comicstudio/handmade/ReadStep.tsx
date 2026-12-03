// The Read step of the Book bench: the tray with each page's read layer (a neutral ink scan line on the photos this read
// reads, its words typing in as they land, a picture page said in words, a page or a cover that could not be read in
// words with Retake and "Read this page", the cover's figures traced), the live line ("Reading page 3 of 8"), the
// standard approval card when the read must wait for one, and the bottom bar: the Read button that states its price
// (ink; never a hue or the spark), or Stop while it reads, with one muted line saying the photos go to our reading
// model. Leaving is safe: the stream keeps reading (live/studioStreams.ts holds it) and the doc carries every page.

import React, { useMemo } from 'react';
import { BookOpenText, Square } from 'lucide-react';
import type { Card } from '../../../shared/comic/doc';
import { storyPhotos } from '../../../shared/comic/handmade/reading';
import { Button } from '../../ds/Button';
import { MUTED } from '../../chat/studioDesign';
import { cn } from '../../../lib/utils';
import { GateCard } from '../conversation/cards/GateCard';
import type { ComicStudioController } from '../useStudio';
import type { StudioController } from '../types';
import type { TileView } from './handmadeModel';
import { PhotoTray, type PhotoTrayProps } from './PhotoTray';
import type { TileReadView } from './PhotoTile';
import { coverFoundOf, pageReadLabel, READ_NOTE, readingNow, tileReadOf } from './readModel';
import type { HandmadeRead } from './useHandmadeRead';
import './handmade.css';

export interface ReadStepProps {
  studio: StudioController;
  reader: HandmadeRead;
  tray: Omit<PhotoTrayProps, 'readOf' | 'trayOnly'>;
}

/** The live line: what the read is doing now (the stream's activity), or what it found. */
const liveLineOf = (studio: StudioController, reader: HandmadeRead): string | null => {
  const book = studio.doc?.handmade;
  const live = [...(studio.activity ?? [])].reverse().find((a) => a.phase === 'start' && a.cost === 'text' && /^(Reading|Looking again|Putting the pages)/.test(a.label));
  if (live) return live.label;
  if (reader.bar.running) return 'Reading your book';
  if (!book) return null;
  if (book.status === 'interrupted') return 'The reading stopped part-way. The pages already read are kept.';
  if (book.status === 'review' && book.joins && Object.keys(book.joins).length) return 'Put in order from the writing';
  return null;
};

export function ReadStep({ studio, reader, tray }: ReadStepProps) {
  const doc = studio.doc;
  const book = doc?.handmade;
  const running = reader.bar.running;
  const gate = doc?.gate && doc.gate.status === 'open' && doc.gate.action.type === 'handmade_read' ? doc.gate : null;
  const gateCard = useMemo<Extract<Card, { type: 'gate' }> | null>(() => (gate ? { type: 'gate', id: `bench_${gate.id}`, gateId: gate.id } : null), [gate]);
  const story = useMemo(() => (book ? storyPhotos(book) : []), [book]);
  const numberOf = useMemo(() => new Map(story.map((p, i) => [p.id, i + 1])), [story]);
  const found = coverFoundOf(book);
  const line = liveLineOf(studio, reader);

  const readOf = (tile: TileView): TileReadView | undefined => {
    const photo = tile.photo;
    if (!book || !photo) return undefined;
    const now = readingNow(book, photo);
    if (photo.id === book.coverPhotoId) {
      if (now) return { state: 'reading', reading: true };
      const c = book.cover;
      if (!c || c.photoId !== photo.id) return undefined;
      if (c.failed) {
        const again = pageReadLabel(book, photo.id, { byok: reader.byok, cost: reader.cost });
        return { state: 'failed', reading: false, message: "I couldn't read the cover.", ...(!running ? { again: { label: again.label, onRead: () => void reader.read([photo.id]) } } : {}), retake: false };
      }
      return { state: 'read', reading: false, traced: { boxes: [...c.figures.map((f) => f.box), ...c.objects.map((o) => o.box)], found: found ?? '' } };
    }
    const n = numberOf.get(photo.id);
    if (!n) return undefined;
    const view = tileReadOf(photo, book, n, now);
    const again = view.state === 'failed' || view.state === 'changed' ? pageReadLabel(book, photo.id, { byok: reader.byok, cost: reader.cost }) : null;
    return { ...view, reading: now, ...(again && !running ? { again: { label: again.label, onRead: () => void reader.read([photo.id]) } } : {}) };
  };

  return (
    <div className="flex min-w-0 flex-col gap-4" data-slot="handmade-read">
      {line && (
        <p className={cn('m-0 flex items-center gap-2 text-[13px] leading-5', MUTED)} role="status" aria-live="polite">
          <BookOpenText className="size-4 shrink-0" aria-hidden />
          {line}
        </p>
      )}
      {gateCard && <GateCard card={gateCard} studio={studio as ComicStudioController} />}
      {reader.problem && (
        <p className="m-0 text-[13px] leading-5 text-[var(--ds-ink)]" role="alert">
          {reader.problem}
        </p>
      )}
      <PhotoTray {...tray} trayOnly readOf={readOf} />
    </div>
  );
}

/** The Read step's bottom bar: the Read button with its price, or Stop while the book is read. */
export function ReadBarView({ reader, onCheck }: { reader: HandmadeRead; onCheck(): void }) {
  const { bar } = reader;
  if (bar.running) {
    return (
      <div className="flex min-w-0 flex-1 flex-wrap items-center justify-end gap-3">
        <p className={cn('m-0 min-w-0 flex-1 text-[13px] leading-5', MUTED)} aria-live="polite">
          Reading your book. You can leave; it keeps going.
        </p>
        <Button variant="outline" onClick={() => void reader.stop()}>
          <Square aria-hidden />
          Stop
        </Button>
      </div>
    );
  }
  if (!bar.label) {
    return (
      <div className="flex min-w-0 flex-1 items-center justify-end gap-3">
        <p className={cn('m-0 min-w-0 flex-1 text-[13px] leading-5', MUTED)}>Every page is read.</p>
        <Button onClick={onCheck}>Check the words</Button>
      </div>
    );
  }
  return (
    <div className="flex min-w-0 flex-1 flex-col items-stretch gap-1.5 sm:flex-row sm:items-center sm:justify-end sm:gap-3">
      <p className={cn('order-2 m-0 min-w-0 text-[12px] leading-4 sm:order-1 sm:flex-1', MUTED)}>{READ_NOTE}</p>
      <Button
        className="order-1 sm:order-2"
        disabled={bar.disabled || reader.sending === 'read'}
        loading={reader.sending === 'read'}
        onClick={() => void reader.read()}
      >
        {bar.label}
      </Button>
    </div>
  );
}
