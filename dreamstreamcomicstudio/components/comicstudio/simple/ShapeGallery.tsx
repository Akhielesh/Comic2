// Gallery demos (Settings → Gallery → Comic Studio) for the right book (KID-3, docs/features/simple-creation.md § The
// right book): the Shape tiles on a phone at 320 (88 px), a phone held sideways (compact, both rows in one view), a
// tablet (128 px, a 3 × 2 grid) and a desktop (160 px), with the draw line in a governed person's words; and the
// picture starters as a phone's swipe row and a desktop's three across. Synthetic only: each demo holds its own
// invented format, a tap reaches no server and spends nothing, and a starter's tap only shows the words it would send.

import React, { useState } from 'react';
import { DEFAULT_FORMAT, type Format } from '../../../shared/comic/doc';
import type { FormFactor } from '../mobile/formFactor';
import { FormFactorProvider, formFactorFor } from '../mobile/useFormFactor';
import { StorySeeds } from '../start/StorySeeds';
import { ShapeTiles } from './ShapeTiles';

const PHONE_320 = formFactorFor({ w: 320, h: 640, coarse: true });
const PHONE_SIDEWAYS = formFactorFor({ w: 844, h: 390, coarse: true });
const TABLET = formFactorFor({ w: 768, h: 1024, coarse: true });
const DESKTOP = formFactorFor({ w: 1440, h: 900 });

/** The draw line as a governed person reads it: a share of the usage, never a price. */
const NOTE = 'About 6% of your usage to draw all 6 on Nano Banana 2.1 · planning is free until you approve.';

const Caption: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <figcaption className="text-[11px] font-medium text-[var(--ds-muted)]">{children}</figcaption>
);

/** One demo's own format: a tap moves its own check, never another demo's. */
const TilesDemo: React.FC<{ ff: FormFactor; start: Partial<Format>; lengths: readonly [number, number, number] }> = ({ ff, start, lengths }) => {
  const [format, setFormat] = useState<Format>({ ...DEFAULT_FORMAT, ...start });
  const [more, setMore] = useState(false);
  return (
    <FormFactorProvider value={ff}>
      <ShapeTiles
        format={format}
        lengths={lengths}
        onFormat={(patch) => setFormat((f) => ({ ...f, ...patch }))}
        note={NOTE}
        more={{ open: more, onToggle: () => setMore((m) => !m) }}
      />
      {more ? <p className="mt-2 text-[11.5px] text-[var(--ds-muted)]">Here the studio opens today’s full Format panel.</p> : null}
    </FormFactorProvider>
  );
};

const SeedsDemo: React.FC<{ ff: FormFactor }> = ({ ff }) => {
  const [sent, setSent] = useState<string | null>(null);
  return (
    <FormFactorProvider value={ff}>
      <StorySeeds onPick={setSent} />
      <p role="status" className="mt-2 min-h-[1.25rem] text-[11.5px] text-[var(--ds-ink)] [overflow-wrap:anywhere]">
        {sent ? `Would send: “${sent}”` : ''}
      </p>
    </FormFactorProvider>
  );
};

export function ShapeGallery() {
  return (
    <div className="grid gap-4 sm:grid-cols-2" data-slot="shape-gallery">
      <figure className="m-0 space-y-1.5">
        <Caption>Shape tiles · a phone at 320 (88 px tiles in the sheet; a kids book’s 4 · 6 · 8)</Caption>
        <div className="max-w-[320px]">
          <TilesDemo ff={PHONE_320} start={{ kind: 'storybook', pageAspect: '3:4', pageCount: 4 }} lengths={[4, 6, 8]} />
        </div>
      </figure>
      <figure className="m-0 space-y-1.5">
        <Caption>Shape tiles · a phone held sideways (compact art: both rows and More options in one view)</Caption>
        <TilesDemo ff={PHONE_SIDEWAYS} start={{ pageCount: 6 }} lengths={[4, 6, 8]} />
      </figure>
      <figure className="m-0 space-y-1.5">
        <Caption>Shape tiles · a tablet (128 px tiles, a 3 × 2 grid; a grown-up’s simple comic: 4 · 6 · 12)</Caption>
        <TilesDemo ff={TABLET} start={{ pageCount: 6 }} lengths={[4, 6, 12]} />
      </figure>
      <figure className="m-0 space-y-1.5">
        <Caption>Shape tiles · a desktop (160 px tiles; arrow keys move, Enter or Space picks)</Caption>
        <TilesDemo ff={DESKTOP} start={{ kind: 'manga', readingDirection: 'rtl', pageCount: 8 }} lengths={[4, 6, 8]} />
      </figure>
      <figure className="m-0 space-y-1.5">
        <Caption>Picture starters · a phone (one swipe row; a tap sends the picture’s idea)</Caption>
        <div className="max-w-[320px]">
          <SeedsDemo ff={PHONE_320} />
        </div>
      </figure>
      <figure className="m-0 space-y-1.5">
        <Caption>Picture starters · a tablet or a desktop (three across)</Caption>
        <SeedsDemo ff={DESKTOP} />
      </figure>
    </div>
  );
}

export default ShapeGallery;
