// A scheduled link's row in the Share sheet (PUB-5; docs/features/publishing-releases.md § Out on Friday):
// "Release · Scheduled Fri 5:00 pm", then Release now (publishes it now, checked again), Change (a new day and time,
// with the same When chips) and Cancel (takes the link down, after the sheet's own confirm). Until the time, the link
// shows readers a Coming soon page with the cover and the date. Nothing here ticks: the words are worked out when the
// sheet renders, and the row is gone once the owner view says the comic is out.

import React, { useId, useState } from 'react';
import { CalendarClock } from 'lucide-react';
import type { PublicationOwnerView } from '../../../shared/comic/publication';
import { scheduledLine, spokenWhen } from '../../../shared/comic/release/schedule';
import { cn } from '../../../lib/utils';
import { FOCUS_RING, RADIUS_CONTROL, TONE_TEXT } from '../../chat/studioDesign';
import { Button } from '../../ds/Button';
import { Collapse } from '../../ds/Collapse';
import { WhenPicker } from './WhenPicker';

export interface ReleaseRowProps {
  view: Pick<PublicationOwnerView, 'releaseAt' | 'released'>;
  tz: string;
  /** When the sheet opened (the Change chips are worked out from it). */
  now: number;
  kids?: boolean;
  busy?: boolean;
  onReleaseNow(): void;
  onChange(at: number): void;
  onCancel(): void;
}

export const ReleaseRow: React.FC<ReleaseRowProps> = ({ view, tz, now, kids, busy, onReleaseNow, onChange, onCancel }) => {
  const [changing, setChanging] = useState(false);
  const [next, setNext] = useState<number | null>(null);
  const changeId = useId();
  const at = view.releaseAt;
  if (typeof at !== 'number' || view.released) return null;
  const linkBtn = cn('min-h-[44px] px-2 text-[13px] font-medium underline-offset-4 hover:underline touch-manipulation disabled:opacity-45', RADIUS_CONTROL, FOCUS_RING);
  return (
    <section aria-label="Release" className="min-w-0 space-y-1" data-release-row="">
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <p className="m-0 flex min-w-0 items-center gap-2 text-[13px] text-[var(--ds-ink)]">
          <CalendarClock aria-hidden className="h-4 w-4 shrink-0" />
          <span className="min-w-0">
            <span className="font-medium">Release</span> · <span className="tabular-nums">{scheduledLine(at, tz, now)}</span>
            <span className="sr-only">: it comes out {spokenWhen(at, tz)}. Until then the link shows a Coming soon page.</span>
          </span>
        </p>
        <div className="flex flex-wrap items-center gap-1">
          <button type="button" className={cn(linkBtn, 'text-[var(--ds-ink)]')} disabled={busy} onClick={onReleaseNow}>
            Release now
          </button>
          <button
            type="button"
            className={cn(linkBtn, 'text-[var(--ds-ink)]')}
            disabled={busy}
            aria-expanded={changing}
            aria-controls={changeId}
            onClick={() => {
              setNext(null);
              setChanging((v) => !v);
            }}
          >
            Change
          </button>
          <button type="button" className={cn(linkBtn, TONE_TEXT.danger)} disabled={busy} onClick={onCancel}>
            Cancel
          </button>
        </div>
      </div>
      <Collapse open={changing} id={changeId}>
        <div className="min-w-0 space-y-2 pt-1">
          <WhenPicker value={next} onChange={setNext} now={now} tz={tz} kids={kids} disabled={busy} later />
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setChanging(false)} disabled={busy}>
              Keep {scheduledLine(at, tz, now).replace(/^Scheduled · /, '')}
            </Button>
            <Button
              variant="default"
              disabled={busy || next === null || next === at}
              onClick={() => {
                if (next === null) return;
                setChanging(false);
                onChange(next);
              }}
            >
              Move it
            </Button>
          </div>
        </div>
      </Collapse>
    </section>
  );
};

export default ReleaseRow;
