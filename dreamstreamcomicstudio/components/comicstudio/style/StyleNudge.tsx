// The composer's quiet "Draw my comic like these drawings? [Use my drawings]" (style-from-drawings.md): shown when the
// photos just sent from the composer are drawings by the free upload check (RefAsset.photo false) and the drawings do not
// lead yet. "Use my drawings" moves them into Style and makes them lead, in one free patch with an Undo on the studio's
// stack; "Not now" hides it. It steps aside for the handmade book nudge (three or more pages, no pages drawn yet), which
// asks the bigger question. No director call, no cost, no timer.

import React, { useState } from 'react';
import { PenLine } from 'lucide-react';
import { cn } from '../../../lib/utils';
import { Button } from '../../ds/Button';
import { MUTED } from '../../chat/studioDesign';
import { NUDGE_MIN, type NudgePhoto } from '../handmade/HandmadeNudge';
import type { StudioController } from '../types';
import { DRAWINGS_COPY, nudgeDrawings, takeDrawingsOps } from './drawingsModel';

export interface StyleNudgeProps {
  studio: StudioController;
  photos: NudgePhoto[];
  /** The drawings left the composer (now in Style): drop their attachments. */
  onTaken(paths: string[]): void;
  className?: string;
}

export function StyleNudge({ studio, photos, onTaken, className }: StyleNudgeProps) {
  const [dismissed, setDismissed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const doc = studio.doc;
  const sent = photos.map((p) => p.path).filter((p): p is string => !!p);
  const drawings = nudgeDrawings(doc, studio.caps, sent);
  // The handmade book nudge's window (a comic with no pages and no book yet, three or more pages sent): it goes first.
  const bookFirst = !!doc && doc.pages.length === 0 && !doc.handmade?.photos.length && drawings.length >= NUDGE_MIN;
  if (!doc || dismissed || !drawings.length || bookFirst) return null;

  const take = async () => {
    setBusy(true);
    setError(null);
    try {
      await studio.patch(takeDrawingsOps(doc, drawings), { label: 'Draw like your drawings' });
      onTaken(drawings);
    } catch {
      setError("Your drawings couldn't be moved to Style. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div data-slot="style-nudge" className={cn('flex flex-wrap items-center gap-x-3 gap-y-2 text-[13px] leading-5', className)}>
      <PenLine className={cn('size-4 shrink-0', MUTED)} aria-hidden />
      <p className="m-0 min-w-0 flex-1 text-[var(--ds-ink)]">{DRAWINGS_COPY.nudge}</p>
      <span className="flex gap-1.5">
        <Button size="sm" variant="outline" loading={busy} disabled={busy} onClick={() => void take()}>
          {DRAWINGS_COPY.nudgeUse}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setDismissed(true)}>
          {DRAWINGS_COPY.nudgeLater}
        </Button>
      </span>
      {error && (
        <p role="alert" className={cn('m-0 w-full text-[12px]', MUTED)}>
          {error}
        </p>
      )}
    </div>
  );
}

export default StyleNudge;
