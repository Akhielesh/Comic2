// The composer's quiet nudge: three or more photos in a comic with no pages that look like pages of a handmade book
// (the free upload check described them as a drawing, handwriting or paper, or this device's paper detector reads
// them as a sheet of paper). "Use these photos" moves them from the composer into the book without sending them again
// (handmade_take_inbox, free) and opens the Book bench. No director call, no cost.

import React, { useEffect, useMemo, useState } from 'react';
import { BookOpen } from 'lucide-react';
import { refInboxOf } from '../../../shared/comic/doc';
import { actOutcomeOf } from '../useStudio';
import type { StudioController } from '../types';
import { Button } from '../../ds/Button';
import { MUTED } from '../../chat/studioDesign';
import { cn } from '../../../lib/utils';
import { openHandmadeBench } from './HandmadeSlot';

/** What the free upload check says when a photo shows a drawing, handwriting or paper. */
const PAPER_WORDS = /\b(hand[- ]?drawn|drawing|drawn|sketch|crayon|marker|handwrit\w*|written|writing|notebook|paper|page|lined|doodle)\b/i;
export const NUDGE_MIN = 3;

export interface NudgePhoto {
  path?: string;
  previewUrl?: string;
}

/** The paper score of a local preview (a 160 px draw of it; the detector loads only when a nudge is possible). */
const paperOfPreview = async (url: string): Promise<number> => {
  const img = new Image();
  img.decoding = 'async';
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error('unreadable'));
    img.src = url;
  });
  const scale = Math.min(1, 160 / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(1, Math.round(img.naturalWidth * scale));
  const h = Math.max(1, Math.round(img.naturalHeight * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return 0;
  ctx.drawImage(img, 0, 0, w, h);
  const { paperScore } = await import('../../../shared/comic/handmade/detect');
  return paperScore({ data: ctx.getImageData(0, 0, w, h).data, w, h });
};

export function HandmadeNudge({ studio, photos, onTaken, className }: { studio: StudioController; photos: NudgePhoto[]; onTaken(paths: string[]): void; className?: string }) {
  const doc = studio.doc;
  const [paperish, setPaperish] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const eligible = !!doc && doc.pages.length === 0 && !(doc.handmade?.photos.length);
  const inbox = useMemo(() => (doc ? refInboxOf(doc) : []), [doc]);
  const sent = photos.filter((p): p is NudgePhoto & { path: string } => !!p.path && inbox.some((r) => r.path === p.path));

  const described = (path: string) => {
    const ref = inbox.find((r) => r.path === path);
    return !!ref && (ref.subject === 'artwork' || PAPER_WORDS.test(ref.caption || ''));
  };

  // Ask this device only about photos the upload check did not already describe, and only when a nudge is possible.
  useEffect(() => {
    if (!eligible || sent.length < NUDGE_MIN) return undefined;
    let live = true;
    for (const p of sent) {
      if (described(p.path) || p.path in paperish || !p.previewUrl) continue;
      void paperOfPreview(p.previewUrl)
        .then((score) => live && setPaperish((m) => ({ ...m, [p.path]: score >= 0.35 })))
        .catch(() => live && setPaperish((m) => ({ ...m, [p.path]: false })));
    }
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eligible, sent.map((p) => p.path).join('|')]);

  const pages = sent.filter((p) => described(p.path) || paperish[p.path]);
  if (!eligible || dismissed || pages.length < NUDGE_MIN) return null;

  const take = async () => {
    setBusy(true);
    const paths = pages.map((p) => p.path);
    const res = actOutcomeOf(await studio.act({ type: 'handmade_take_inbox', paths }));
    setBusy(false);
    if (res && !res.ok) return;
    onTaken(paths);
    openHandmadeBench();
  };

  return (
    <div data-slot="handmade-nudge" className={cn('flex flex-wrap items-center gap-x-3 gap-y-2 text-[13px] leading-5', className)}>
      <BookOpen className={cn('size-4 shrink-0', MUTED)} aria-hidden />
      <p className="m-0 min-w-0 flex-1 text-[var(--ds-ink)]">These look like pages of a handmade book. Make a comic from them?</p>
      <span className="flex gap-1.5">
        <Button size="sm" variant="outline" loading={busy} disabled={busy} onClick={() => void take()}>
          Use these photos
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setDismissed(true)}>
          Not now
        </Button>
      </span>
    </div>
  );
}
