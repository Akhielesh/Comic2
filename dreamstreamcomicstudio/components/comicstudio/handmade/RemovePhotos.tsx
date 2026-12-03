// Comic settings for a handmade book: "Remove the photos of the book" (product spec §3 step 9, §9 rule 11). The original
// photos and the straightened pages leave the book and storage; the cover, its shared copy with the name hidden, the
// drawings the cast uses, the look's board and every word stay, and "Their page" is gone. It is offered once the cover
// is straight and every page is read and the words confirmed (removePhotosHold says what is missing, in place of the
// button: until then the photos are the only copy). It asks first (it can't be undone) and says what happened, in words;
// files storage couldn't delete are finished by "Finish removing the photos". Free; one action
// (handmade_forget_photos), nothing on a timer.

import React, { useState } from 'react';
import { Check, ImageOff, Trash2 } from 'lucide-react';
import { photosRemoved, removePhotosHold } from '../../../shared/comic/handmade/book';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '../../ds/AlertDialog';
import { Button } from '../../ds/Button';
import { MUTED, OVERLINE, TONE_TEXT } from '../../chat/studioDesign';
import { cn } from '../../../lib/utils';
import type { StudioController } from '../types';
import { actOutcomeOf } from '../actOutcome';

/** The photos a book still holds (originals in storage). */
export const photosLeftOf = (studio: Pick<StudioController, 'doc'>): number => (studio.doc?.handmade?.photos ?? []).filter((p) => !!p.ref).length;

export function RemovePhotos({ studio }: { studio: StudioController }) {
  const book = studio.doc?.handmade;
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  if (!book) return null;
  const left = photosLeftOf(studio);
  const removed = photosRemoved(book) && left === 0;
  const pending = removed && (book.removePending?.length ?? 0) > 0;
  const hold = left > 0 ? removePhotosHold(book) : null;

  const remove = async () => {
    setBusy(true);
    setProblem(null);
    try {
      const out = actOutcomeOf(await studio.act({ type: 'handmade_forget_photos' }));
      if (out && !out.ok && !out.aborted && !out.skipped) setProblem(out.error || 'Couldn’t remove the photos just now. Nothing was changed. Try again in a moment.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-label="Photos of the book">
      <p className={cn(OVERLINE, 'mb-1.5')}>Photos of the book</p>
      {removed && !pending ? (
        <p className="m-0 flex items-start gap-2 text-[13px] leading-5 text-[var(--ds-ink)]" role="status">
          <Check aria-hidden className={cn('mt-0.5 size-4 shrink-0', TONE_TEXT.success)} />
          <span>The photos of the book were removed. The words, the cover and the drawings are kept.</span>
        </p>
      ) : pending ? (
        <div className="flex flex-col gap-2">
          <p className="m-0 text-[13px] leading-5 text-[var(--ds-ink)]">The photos are out of the book. Some of their files are still in storage, private to you.</p>
          <div>
            <Button variant="outline" size="sm" loading={busy} onClick={() => void remove()}>
              <ImageOff aria-hidden />
              Finish removing the photos
            </Button>
          </div>
          {problem && (
            <p className="m-0 text-[13px] leading-5 text-[var(--ds-ink)]" role="alert">
              {problem}
            </p>
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          <p className={cn('m-0 text-[12px] leading-5', MUTED)}>
            {left === 1 ? 'The photo you took of the book stays' : `The ${left} photos you took of the book stay`} private, only for you. Remove them once the comic is
            made: the cover, the drawings the cast uses and every word stay.
          </p>
          {hold ? (
            <p className="m-0 text-[13px] leading-5 text-[var(--ds-ink)]" data-slot="remove-photos-hold">
              {hold}
            </p>
          ) : (
            <div>
              <Button variant="outline" size="sm" disabled={busy || left === 0} onClick={() => setOpen(true)}>
                <ImageOff aria-hidden />
                {busy ? 'Removing the photos…' : 'Remove the photos of the book'}
              </Button>
            </div>
          )}
          {problem && (
            <p className="m-0 text-[13px] leading-5 text-[var(--ds-ink)]" role="alert">
              {problem}
            </p>
          )}
        </div>
      )}
      <AlertDialog open={open} onOpenChange={setOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove the photos of the book?</AlertDialogTitle>
            <AlertDialogDescription>
              The original photos and the straightened pages are deleted. The cover, its shared copy with the name hidden, the drawings the cast uses, the look and every word
              stay. “Their page” in your reader goes away. This can’t be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep them</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => void remove()}>
              <Trash2 aria-hidden />
              Remove the photos
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
