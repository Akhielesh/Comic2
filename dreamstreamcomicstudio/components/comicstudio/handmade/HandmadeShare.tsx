// The share sheet's part for a handmade book (product spec §3 step 9): before any share, what a family link shows of
// the child. "Hide the artist's name on the cover" (on) with a preview, a box when none was found; an optional
// dedication ("For Grandma", ReaderSettings.dedication); and "Names in this story": where the artist's name appears in
// the words a link shows (the by-line's salted hashes, matched on the device) and in the title drawn on the cover (part
// of the picture: retyping the comic's title never clears it), and the names in the story, so real friends' names are a
// choice. Publishing waits for a box over the name (or the name shown), and for an explicit "Share with the name in it"
// when the name is in the words or the drawn title. Ink controls only; nothing here spends.

import React, { useEffect, useId, useMemo, useState } from 'react';
import { CircleCheck, CircleHelp, TriangleAlert } from 'lucide-react';
import type { ComicDoc } from '../../../shared/comic/doc';
import { DOC_LIMITS } from '../../../shared/comic/limits';
import { mentionPlaceWords, namesCheck, type NamesCheck as NamesCheckResult } from '../../../shared/comic/handmade/privacy';
import { Button } from '../../ds/Button';
import { CHIP, CHIP_VARIANT, FIELD, MUTED, OVERLINE, TONE_TEXT } from '../../chat/studioDesign';
import { cn } from '../../../lib/utils';
import type { StudioController } from '../types';
import { BylineControls, useByline } from './BylineCard';
import type { BylineView } from './bylineModel';

type UrlFor = (path: string | undefined, width?: number) => string | undefined;

/** Why Publish waits for the family, in words (null: nothing holds it). */
export const handmadeShareHold = (byline: BylineView | null, names: NamesCheckResult, acknowledged: boolean): string | null => {
  if (byline?.hide && !byline.box) return 'Draw a box over the artist’s name to hide it, or choose to show the name.';
  if (names.byline.length && !acknowledged) {
    return names.byline.every((m) => m.place === 'cover_art')
      ? 'The artist’s name is in the title drawn on the cover. Make the box cover it, or share with the name in it.'
      : 'The artist’s name is in the words. Change them, or share with the name in it.';
  }
  return null;
};

/** "Names in this story". */
export function NamesCheck({ check, acknowledged, onAcknowledge }: { check: NamesCheckResult; acknowledged: boolean; onAcknowledge(): void }) {
  const heading = useId();
  const found = check.byline.length > 0;
  // The title the child drew on the cover is part of the picture: retyping the comic's title never changes it.
  const onCover = check.byline.some((m) => m.place === 'cover_art');
  const inWords = check.byline.some((m) => m.place !== 'cover_art');
  return (
    <section aria-labelledby={heading} className="flex min-w-0 flex-col gap-2">
      <p id={heading} className={OVERLINE}>
        Names in this story
      </p>
      {found ? (
        <div className="flex min-w-0 flex-col gap-2" role="group" aria-label="Where the artist’s name appears">
          <p className="m-0 flex items-start gap-2 text-[13px] leading-5 text-[var(--ds-ink)]">
            <TriangleAlert aria-hidden className={cn('mt-0.5 size-4 shrink-0', TONE_TEXT.warning)} />
            <span>{inWords ? 'The artist’s name appears in the words anyone with the link will read:' : 'The artist’s name is on the cover anyone with the link will see:'}</span>
          </p>
          <ul className="m-0 flex list-none flex-col gap-1 p-0 pl-6">
            {check.byline.slice(0, 8).map((m, i) => (
              <li key={`${m.place}-${m.page ?? 0}-${i}`} className="text-[13px] leading-5 text-[var(--ds-ink)] [overflow-wrap:anywhere]">
                <span className="font-medium">{mentionPlaceWords(m)}:</span> <span className={MUTED}>“{m.text}”</span>
              </li>
            ))}
            {check.byline.length > 8 && <li className={cn('text-[13px] leading-5', MUTED)}>and {check.byline.length - 8} more</li>}
          </ul>
          {onCover && (
            <p className={cn('m-0 pl-6 text-[12px] leading-5', MUTED)}>
              The title drawn on the cover is part of the picture, and only the box over the name is hidden: changing the comic’s title doesn’t change it. Make the box cover
              the name in the drawn title too, or keep it.
            </p>
          )}
          {inWords && <p className={cn('m-0 pl-6 text-[12px] leading-5', MUTED)}>Change those words in the studio (the title, the book’s pages, Check for the story’s words), or keep them.</p>}
          {!acknowledged ? (
            <div className="pl-6">
              <Button size="sm" variant="outline" onClick={onAcknowledge}>
                Share with the name in it
              </Button>
            </div>
          ) : (
            <p className="m-0 pl-6 text-[12px] leading-5 text-[var(--ds-ink)]" role="status">
              The name stays in the words.
            </p>
          )}
        </div>
      ) : check.known ? (
        <p className="m-0 flex items-start gap-2 text-[13px] leading-5 text-[var(--ds-ink)]">
          <CircleCheck aria-hidden className={cn('mt-0.5 size-4 shrink-0', TONE_TEXT.success)} />
          <span>The artist’s name isn’t in the words.</span>
        </p>
      ) : (
        // Nothing to match it against: never a green "isn't there".
        <p className="m-0 flex items-start gap-2 text-[13px] leading-5 text-[var(--ds-ink)]">
          <CircleHelp aria-hidden className={cn('mt-0.5 size-4 shrink-0', MUTED)} />
          <span>We couldn’t read the artist’s name from the cover. Look for it in the title and the words yourself.</span>
        </p>
      )}
      {check.names.length > 0 && (
        <div className="flex min-w-0 flex-col gap-1.5">
          <p className="m-0 text-[13px] leading-5 text-[var(--ds-ink)]">These names appear in the story. Real friends’ names will be visible to anyone with the link.</p>
          <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0" aria-label="Names in the story">
            {check.names.map((n) => (
              <li key={n} className={cn(CHIP, CHIP_VARIANT.filled, 'text-[13px] leading-5')}>
                {n}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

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
