// A software page (title, Previously…, Meet the cast, "The End", back cover) drawn from plates.ts as an SVG: crisp at any size,
// no layout shift, no overflow, React-escaped text. Used by the timeline clips, the plate editor and
// the studio reader (P2-READER-PUBLIC renders plate slots with it); exports use the same layout.

import React, { useId, useMemo } from 'react';
import { storedBookOf, type ComicDoc } from '../../../shared/comic/doc';
import { creditLinesOf } from '../../../shared/comic/book';
import { FOCUS_RING, TONE_TEXT } from '../../chat/studioDesign';
import { PLATE_COLORS, PLATE_FONTS, plateLayout, type PlateKind, type PlateLayout } from './plates';
import { SET_LIMITS, type PreviouslyPlate } from '../../../shared/comic/release/set';

export interface PlateViewProps {
  doc: ComicDoc;
  /** The book plate to lay out; absent when `layout` is given (a collection's plates: plates.ts setPlateLayout). */
  kind?: PlateKind;
  /** Signed URL for a storage path (the back cover's art vignette, the Meet the cast figures). */
  urlFor?: (path: string) => string | undefined;
  className?: string;
  /** Hide from assistive tech when a parent already labels it (timeline clips). */
  decorative?: boolean;
  /** Precomputed layout (tests, exports). */
  layout?: PlateLayout;
  /** Which plate of a section that spans several ("Behind the pages"). */
  part?: number;
}

export const PlateView: React.FC<PlateViewProps> = ({ doc, kind, urlFor, className, decorative, layout: given, part = 0 }) => {
  const layout = useMemo(() => given ?? plateLayout(doc, kind ?? 'title', part), [given, doc, kind, part]);
  const clipId = useId().replace(/:/g, '');
  const artUrl = layout.art ? urlFor?.(layout.art.path) : undefined;
  return (
    <svg
      viewBox={`0 0 ${layout.width} ${layout.height}`}
      preserveAspectRatio="xMidYMid meet"
      className={className}
      role={decorative ? undefined : 'img'}
      aria-hidden={decorative || undefined}
      aria-label={decorative ? undefined : layout.alt}
      focusable="false"
    >
      <rect x={0} y={0} width={layout.width} height={layout.height} fill={(layout.colors ?? PLATE_COLORS).paper} />
      {layout.art && (
        <g>
          <clipPath id={`plate-art-${clipId}`}>
            <rect x={layout.art.x} y={layout.art.y} width={layout.art.w} height={layout.art.h} rx={14} />
          </clipPath>
          <rect x={layout.art.x} y={layout.art.y} width={layout.art.w} height={layout.art.h} rx={14} fill="#e9e2d4" />
          {artUrl && (
            <image
              href={artUrl}
              x={layout.art.x}
              y={layout.art.y}
              width={layout.art.w}
              height={layout.art.h}
              preserveAspectRatio="xMidYMid slice"
              clipPath={`url(#plate-art-${clipId})`}
            />
          )}
        </g>
      )}
      {(layout.figures ?? []).map((f, i) => {
        const url = urlFor?.(f.path);
        return (
          <g key={f.id} data-figure={f.id}>
            <clipPath id={`plate-fig-${clipId}-${i}`}>
              <rect x={f.frame.x} y={f.frame.y} width={f.frame.w} height={f.frame.h} rx={14} />
            </clipPath>
            <rect x={f.frame.x} y={f.frame.y} width={f.frame.w} height={f.frame.h} rx={14} fill="#e9e2d4" />
            {url && (
              <image href={url} x={f.image.x} y={f.image.y} width={f.image.w} height={f.image.h} preserveAspectRatio="none" clipPath={`url(#plate-fig-${clipId}-${i})`} />
            )}
          </g>
        );
      })}
      {layout.rules.map((r, i) => (
        <line key={i} x1={r.x1} y1={r.y1} x2={r.x2} y2={r.y2} stroke={(layout.colors ?? PLATE_COLORS).accent} strokeWidth={3} strokeLinecap="round" />
      ))}
      {layout.texts.map((t) => (
        <text
          key={t.id}
          x={t.x}
          y={t.y}
          textAnchor="middle"
          lang={t.lang}
          direction={t.dir}
          fontFamily={PLATE_FONTS[t.font]}
          fontSize={t.fontSize}
          fontWeight={t.weight}
          fontStyle={t.italic ? 'italic' : undefined}
          fill={(layout.colors ?? PLATE_COLORS)[t.tone]}
        >
          {t.lines.map((line, i) => (
            <tspan key={i} x={t.x} dy={i === 0 ? 0 : t.lineGap}>
              {line}
            </tspan>
          ))}
        </text>
      ))}
    </svg>
  );
};

export default PlateView;

// ── Plate editor (ClipMenu "Edit text") ──────────────────────────────────────

/** Edits the free text of a software page: credits (The End) or the blurb (back cover). The title
 *  page shows the cover title/tagline (or the comic title/logline), edited where they live. */
export const PlateEditor: React.FC<{
  doc: ComicDoc;
  kind: PlateKind;
  urlFor?: (path: string) => string | undefined;
  /** A young person's comic (youngPersonIn): their own credit lines show on a shared link, so their name stays out of them. */
  young?: boolean;
  onSave(patch: { credits?: string[] | null; blurb?: string | null; previously?: PreviouslyPlate }): void;
  onEditCover(): void;
  onClose(): void;
}> = ({ doc, kind, urlFor, young, onSave, onEditCover, onClose }) => {
  const book = doc.book;
  // The lines the page prints now, the software's included, so the box never opens empty over words the person can see.
  const printed = creditLinesOf(doc).map((l) => l.text).join('\n');
  const [credits, setCredits] = React.useState(printed);
  // The lines the software would write: offered back once the person has their own.
  const automatic = React.useMemo(() => {
    const { credits: _own, ...rest } = storedBookOf(doc);
    return creditLinesOf({ ...doc, book: rest }).map((l) => l.text);
  }, [doc]);
  const [blurb, setBlurb] = React.useState(book?.blurb ?? '');
  const [recap, setRecap] = React.useState(book?.previously?.text ?? '');
  const creditLines = credits
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  const tooMany = creditLines.length > 8 || creditLines.some((l) => l.length > 120);
  const tooLong = kind === 'previously' ? recap.length > SET_LIMITS.previouslyChars || !recap.trim() : blurb.length > 600;
  const field = 'mt-1 w-full rounded-xl border border-[var(--ds-hairline)] bg-[var(--ds-surface-strong)] px-3 py-2 text-[16px] text-[var(--ds-ink)] focus:border-[var(--ds-focus)] focus:outline-none sm:text-[13px]';
  const preview = {
    ...doc,
    book: { ...storedBookOf(doc), credits: creditLines.slice(0, 8), blurb, ...(kind === 'previously' ? { previously: { on: true, text: recap } } : {}) }
  };
  return (
    <div className="grid min-w-0 gap-4 sm:grid-cols-[minmax(0,180px)_minmax(0,1fr)]">
      <div className="mx-auto w-full max-w-[180px] overflow-hidden rounded-lg border border-[var(--ds-hairline)]">
        <PlateView doc={preview} kind={kind} urlFor={urlFor} />
      </div>
      <div className="min-w-0 space-y-3 text-[13px] text-[var(--ds-ink)]">
        {kind === 'title' && (
          <>
            <p className="text-[var(--ds-muted)]">The title page shows the cover title and tagline (or the comic’s title and logline), and your name once the book has it. Change the words on the Cover tab, free.</p>
            <button type="button" onClick={onEditCover} className={`tap-target h-9 rounded-xl border border-[var(--ds-hairline)] px-3 font-medium hover:bg-[var(--ds-hover)] ${FOCUS_RING}`}>
              Edit cover text
            </button>
          </>
        )}
        {kind === 'cast' && (
          <>
            <p className="text-[var(--ds-muted)]">
              Up to six of your cast with a drawn sheet, leads first, each with their name and part in the story. Change a picture by redrawing that sheet in Cast; this page itself is free.
            </p>
            <button type="button" onClick={onClose} className={`tap-target h-9 rounded-xl border border-[var(--ds-hairline)] px-3 font-medium hover:bg-[var(--ds-hover)] ${FOCUS_RING}`}>
              Done
            </button>
          </>
        )}
        {kind === 'end' && (
          <label className="block">
            <span className="font-medium">Credits</span>
            <span className="block text-[12px] text-[var(--ds-muted)]">One line each, up to 8 lines of 120 characters.</span>
            {young && <span className="block text-[12px] text-[var(--ds-muted)]">These lines show on a shared link, so leave your own name out.</span>}
            <textarea rows={5} value={credits} onChange={(e) => setCredits(e.target.value)} className={field} aria-invalid={tooMany || undefined} />
            {tooMany && <span className={`text-[12px] ${TONE_TEXT.danger}`}>Up to 8 lines of 120 characters.</span>}
          </label>
        )}
        {kind === 'end' && Array.isArray(book?.credits) && automatic.length > 0 && (
          <button
            type="button"
            onClick={() => {
              onSave({ credits: null });
              onClose();
            }}
            className={`tap-target h-9 max-w-full rounded-xl border border-[var(--ds-hairline)] px-3 text-left font-medium hover:bg-[var(--ds-hover)] ${FOCUS_RING}`}
          >
            Write them for me again
          </button>
        )}
        {kind === 'back_cover' && (
          <label className="block">
            <span className="font-medium">Back-cover blurb</span>
            <span className="block text-[12px] text-[var(--ds-muted)]">Empty uses the logline. Up to 600 characters ({blurb.length}/600).</span>
            <textarea rows={5} value={blurb} onChange={(e) => setBlurb(e.target.value)} className={field} aria-invalid={tooLong || undefined} />
          </label>
        )}
        {kind === 'previously' && (
          <label className="block">
            <span className="font-medium">Previously…</span>
            <span className="block text-[12px] text-[var(--ds-muted)]">
              What happened in the last issue, in a sentence or two. Up to {SET_LIMITS.previouslyChars} characters ({recap.length}/{SET_LIMITS.previouslyChars}).
            </span>
            <textarea rows={4} value={recap} onChange={(e) => setRecap(e.target.value)} className={field} aria-invalid={tooLong || undefined} />
          </label>
        )}
        {(kind === 'end' || kind === 'back_cover' || kind === 'previously') && (
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={kind === 'end' ? tooMany : tooLong}
              onClick={() => {
                // Unchanged automatic lines stay automatic: they go on following the cast and the maker's name.
                const same = kind === 'end' && creditLines.join('\n') === printed;
                if (!same) onSave(
                  kind === 'end' ? { credits: creditLines } : kind === 'previously' ? { previously: { on: true, text: recap.trim() } } : { blurb: blurb.trim() ? blurb.trim() : null }
                );
                onClose();
              }}
              className={`tap-target h-9 rounded-xl bg-[var(--ds-accent-fill)] px-4 font-semibold text-[var(--ds-on-accent)] hover:bg-[var(--ds-accent-fill-hover)] ${FOCUS_RING} disabled:opacity-45`}
            >
              Save · Free
            </button>
            <button type="button" onClick={onClose} className={`tap-target h-9 rounded-xl border border-[var(--ds-hairline)] px-3 font-medium hover:bg-[var(--ds-hover)] ${FOCUS_RING}`}>
              Cancel
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
