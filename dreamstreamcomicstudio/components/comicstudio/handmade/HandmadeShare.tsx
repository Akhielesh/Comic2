// The share sheet's part for a handmade book (product spec §3 step 9): before any share, what a family link shows of
// the child. "Hide the artist's name on the cover" (on) with a preview, a box when none was found; an optional
// dedication ("For Grandma", ReaderSettings.dedication); and "Names in this story": where the artist's name appears in
// the words a link shows (the by-line's salted hashes, matched on the device) and in the title drawn on the cover (part
// of the picture: retyping the comic's title never clears it), and the names in the story, so real friends' names are a
// choice. Publishing waits for a box over the name (or the name shown), and for an explicit "Share with the name in it"
// when the name is in the words or the drawn title. Ink controls only; nothing here spends.
//
// Its own chunk: the share sheet loads it only for a handmade book (ShareSheet useHandmadeKit), so the Share button of
// every other comic, and of the public reader, never carries the by-line card, its model or the box editor (the sheet
// holds Publish until this chunk is here). "Names in this story" is NamesCheck.tsx and what holds Publish is
// bylineModel.handmadeShareHold: the chat's publish card, in the studio only, imports those two directly.

import React, { useEffect, useId, useMemo, useState } from 'react';
import type { ComicDoc } from '../../../shared/comic/doc';
import { DOC_LIMITS } from '../../../shared/comic/limits';
import { namesCheck, type NamesCheck as NamesCheckResult } from '../../../shared/comic/handmade/privacy';
import { FIELD, MUTED, OVERLINE } from '../../chat/studioDesign';
import { cn } from '../../../lib/utils';
import type { StudioController } from '../types';
import { BylineControls, useByline } from './BylineCard';
import { NamesCheck } from './NamesCheck';

// The share sheet reads the by-line and what holds Publish through this chunk, so it never carries the model itself.
export { bylineViewOf, handmadeShareHold } from './bylineModel';

type UrlFor = (path: string | undefined, width?: number) => string | undefined;

/** The optional dedication, saved when the field is left (a free reader setting the publish gate reads). */
function Dedication({ studio }: { studio: StudioController }) {
  const saved = studio.doc?.reader?.dedication ?? '';
  const [text, setText] = useState(saved);
  useEffect(() => setText(saved), [saved]);
  const id = useId();
  const commit = () => {
    const next = text.replace(/\s+/g, ' ').trim().slice(0, DOC_LIMITS.readerTextChars);
    if (next === saved) return;
    // An empty field clears it (null, as the Reader tab's own field does).
    void studio.patch([{ op: 'reader', patch: { dedication: (next || null) as unknown as string } }], { label: next ? 'write the dedication' : 'remove the dedication' });
  };
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <label htmlFor={id} className="text-[13px] font-medium text-[var(--ds-ink)]">
        A dedication <span className={cn('font-normal', MUTED)}>(optional)</span>
      </label>
      <input
        id={id}
        type="text"
        value={text}
        maxLength={DOC_LIMITS.readerTextChars}
        placeholder="For Grandma"
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            commit();
          }
        }}
        className={cn(FIELD, 'min-h-11 px-3 text-[14px]')}
      />
      <p className={cn('m-0 text-[12px] leading-5', MUTED)}>Shown inside the cover. It never fills in the artist’s name.</p>
    </div>
  );
}

export interface HandmadeShareProps {
  studio: StudioController;
  doc: ComicDoc;
  /** The names check, worked out once per doc by the sheet (it holds Publish on it too). */
  check?: NamesCheckResult;
  coarse?: boolean;
  /** The link is live: changes reach readers after an update. */
  live?: boolean;
  acknowledged: boolean;
  onAcknowledge(): void;
}

/** The share sheet's section for a handmade book: the artist's name, the dedication and the names check. */
export function HandmadeShare({ studio, doc, check: given, coarse, live, acknowledged, onAcknowledge }: HandmadeShareProps) {
  const { view, setHide, setBox, setNoName, retry, problem } = useByline(studio);
  const own = useMemo(() => (given ? null : namesCheck(doc)), [doc, given]);
  const check = given ?? own!;
  const urlFor: UrlFor = (path, width) => (path ? studio.urlFor(path, width ? { width } : undefined) : undefined);
  return (
    <div className="flex min-w-0 flex-col gap-4" data-slot="handmade-share">
      {view && (
        <section aria-label="The artist’s name" className="flex min-w-0 flex-col gap-2">
          <p className={OVERLINE}>The artist’s name</p>
          <BylineControls
            view={view}
            urlFor={urlFor}
            coarse={coarse}
            problem={problem}
            onHide={(h) => void setHide(h)}
            onBox={(b) => void setBox(b)}
            onNoName={() => void setNoName()}
            onRetry={() => void retry()}
            compact
          />
          {live && <p className={cn('m-0 text-[12px] leading-5', MUTED)}>Readers see a change here after you update the link.</p>}
        </section>
      )}
      {!live && <Dedication studio={studio} />}
      <NamesCheck check={check} acknowledged={acknowledged} onAcknowledge={onAcknowledge} />
    </div>
  );
}
