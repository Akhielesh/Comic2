// The Extras row of the Publish sheet (PUB-4; docs/features/publishing-releases.md § Extras): a collector's section that
// publishes after The End and is checked like pages. Folded it reads "Extras · Alternate covers, Behind the pages ·
// Change"; open, each part is a switch:
//   - Alternate covers: up to 8 of this comic's earlier covers, picked from its cover history;
//   - Meet the cast: fn-premiere's own plate (the same switch as the board's, never a second plate);
//   - Behind the pages: the notes written on the board ("Note for readers" under each page); readers switch them on;
//   - Sketches: up to 8 of the studio's drawings behind the book (character and place sheets, the look board).
// Free: every change is one release_extras op with Undo; the pictures are checked and copied only when published. A
// picture that can't go out at the comic's rating is said in one line (readiness.leftOutExtras), never a blocker.

import React, { useEffect, useId, useRef, useState } from 'react';
import type { ComicDoc } from '../../../shared/comic/doc';
import type { PublicationOwnerView } from '../../../shared/comic/publication';
import { castPlateMembers } from '../../../shared/comic/finish';
import { coverCandidates, EXTRAS_LIMITS, extrasSummary, prunedExtras, readerNotesOf, sketchCandidates, type ExtraCandidate, type ReleaseExtras } from '../../../shared/comic/release/extras';
import { cn } from '../../../lib/utils';
import { FOCUS_RING, OVERLINE, RADIUS_CONTROL } from '../../chat/studioDesign';
import { Collapse } from '../../ds/Collapse';
import { Switch } from '../../ds/Switch';
import type { StudioController } from '../types';

export interface ExtrasRowProps {
  studio: Pick<StudioController, 'patch' | 'urlFor'>;
  doc: ComicDoc;
  view?: Pick<PublicationOwnerView, 'readiness'> | null;
  disabled?: boolean;
  /** Start open (the Gallery). */
  defaultOpen?: boolean;
  /** Unfold and bring the row into view: the Share sheet opened from a board's Extras clip ("Change the Extras"). */
  reveal?: boolean;
}

/** The Extras after one part is switched (pictures: on picks up to 8 in order, off clears the list; stale picks drop). */
export function extrasWith(doc: ComicDoc, part: 'covers' | 'notes' | 'sketches' | 'on', on: boolean): ReleaseExtras {
  const cur: ReleaseExtras = prunedExtras(doc) ?? { on: false };
  if (part === 'on') return { ...cur, on };
  if (part === 'notes') {
    const next: ReleaseExtras = { ...cur, on: true };
    if (on) next.notes = true;
    else delete next.notes;
    return next;
  }
  const key = part === 'covers' ? 'altCovers' : 'sketches';
  const pool = part === 'covers' ? coverCandidates(doc) : sketchCandidates(doc);
  const next: ReleaseExtras = { ...cur, on: true };
  if (on) next[key] = pool.slice(0, part === 'covers' ? EXTRAS_LIMITS.altCovers : EXTRAS_LIMITS.sketches).map((c) => c.path);
  else delete next[key];
  return next;
}

/** One picture picked or unpicked (≤ 8, in the person's order). */
export function extrasToggle(doc: ComicDoc, key: 'altCovers' | 'sketches', path: string): ReleaseExtras {
  const cur: ReleaseExtras = prunedExtras(doc) ?? { on: true };
  const list = cur[key] ?? [];
  const max = key === 'altCovers' ? EXTRAS_LIMITS.altCovers : EXTRAS_LIMITS.sketches;
  const nextList = list.includes(path) ? list.filter((p) => p !== path) : list.length >= max ? list : [...list, path];
  const next: ReleaseExtras = { ...cur, on: true };
  if (nextList.length) next[key] = nextList;
  else delete next[key];
  return next;
}

const Part: React.FC<{ label: string; hint: string; checked: boolean; disabled?: boolean; onChange(v: boolean): void; children?: React.ReactNode }> = ({ label, hint, checked, disabled, onChange, children }) => {
  const id = useId();
  return (
    <div className="border-t border-[var(--ds-hairline-soft)] py-2 first:border-t-0">
      <div className="flex min-h-11 items-center justify-between gap-3">
        <span className="min-w-0">
          <span id={id} className="block text-[14px] text-[var(--ds-ink)]">
            {label}
          </span>
          <span className="block text-[12px] text-[var(--ds-muted)]">{hint}</span>
        </span>
        <Switch checked={checked} disabled={disabled} aria-labelledby={id} onCheckedChange={onChange} />
      </div>
      {children}
    </div>
  );
};

const Picks: React.FC<{ items: ExtraCandidate[]; picked: readonly string[]; urlFor: ExtrasRowProps['studio']['urlFor']; label: string; disabled?: boolean; onToggle(path: string): void }> = ({ items, picked, urlFor, label, disabled, onToggle }) => (
  <ul className="m-0 mt-1 grid list-none grid-cols-4 gap-2 p-0 sm:grid-cols-6" aria-label={label}>
    {items.map((c) => {
      const on = picked.includes(c.path);
      return (
        <li key={c.path}>
          <button
            type="button"
            aria-pressed={on}
            disabled={disabled}
            onClick={() => onToggle(c.path)}
            className={cn('block w-full overflow-hidden border-2', RADIUS_CONTROL, FOCUS_RING, on ? 'border-[var(--ds-ink)]' : 'border-transparent opacity-70 hover:opacity-100')}
            title={c.label}
          >
            <span className="block aspect-[2/3] bg-[var(--ds-well)]">
              <img src={urlFor(c.asset, { width: 240 })} alt={c.label} loading="lazy" className="h-full w-full object-cover" />
            </span>
          </button>
        </li>
      );
    })}
  </ul>
);

export const ExtrasRow: React.FC<ExtrasRowProps> = ({ studio, doc, view, disabled, defaultOpen = false, reveal = false }) => {
  const [open, setOpen] = useState(defaultOpen);
  const panelId = useId();
  const rowRef = useRef<HTMLElement>(null);
  // Asked for (the board's "Change the Extras"): unfold and bring the row into view, even in a sheet already mounted.
  useEffect(() => {
    if (!reveal) return;
    setOpen(true);
    rowRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [reveal]);
  if (doc.handmade || doc.set) return null;
  const ex = prunedExtras(doc);
  const on = !!ex?.on;
  const covers = coverCandidates(doc);
  const sketches = sketchCandidates(doc);
  const castCount = castPlateMembers(doc).length;
  const notedPages = doc.pages.filter((p) => p.readerNote?.trim()).length;
  const commit = (extras: ReleaseExtras, label: string) => void studio.patch([{ op: 'release_extras', extras }], { label });
  const leftOut = view?.readiness?.leftOutExtras ?? 0;
  const readersSee = on ? readerNotesOf(doc).length : 0;
  return (
    <section ref={rowRef} aria-label="Extras" className="min-w-0" data-part="extras-row">
      <button type="button" aria-expanded={open} aria-controls={panelId} onClick={() => setOpen((v) => !v)} className={cn('flex min-h-11 w-full items-center justify-between gap-3 text-left', RADIUS_CONTROL, FOCUS_RING)}>
        <span className="min-w-0 truncate text-[14px] text-[var(--ds-ink)]">
          <span className={cn(OVERLINE, 'mr-1.5')}>Extras</span> {extrasSummary(doc)}
        </span>
        <span className="shrink-0 text-[13px] font-medium text-[var(--ds-ink)] underline-offset-2 hover:underline">{open ? 'Done' : 'Change'}</span>
      </button>
      <Collapse open={open} id={panelId}>
        <div className="pb-2">
          <Part label="Publish Extras after The End" hint="A collector’s section, checked like pages. Free." checked={on} disabled={disabled} onChange={(v) => commit(extrasWith(doc, 'on', v), v ? 'Turn the Extras on' : 'Turn the Extras off')} />
          {on && (
            <>
              <Part
                label="Alternate covers"
                hint={covers.length ? `Up to ${EXTRAS_LIMITS.altCovers} of this comic’s earlier covers` : 'No earlier covers yet: a redrawn cover shows up here'}
                checked={!!ex?.altCovers?.length}
                disabled={disabled || !covers.length}
                onChange={(v) => commit(extrasWith(doc, 'covers', v), 'Change the alternate covers')}
              >
                {!!ex?.altCovers?.length && <Picks items={covers} picked={ex.altCovers} urlFor={studio.urlFor} label="Pick alternate covers" disabled={disabled} onToggle={(p) => commit(extrasToggle(doc, 'altCovers', p), 'Change the alternate covers')} />}
              </Part>
              <Part
                label="Meet the cast"
                hint={castCount ? 'The cast page, with each character’s drawing' : 'Draw a character sheet first'}
                checked={!!doc.book?.castPage}
                disabled={disabled || !castCount}
                onChange={(v) => void studio.patch([{ op: 'book', patch: { castPage: v } }], { label: v ? 'Show Meet the cast' : 'Hide Meet the cast' })}
              />
              <Part
                label="Behind the pages"
                hint={notedPages ? `${notedPages} ${notedPages === 1 ? 'page has' : 'pages have'} a note for readers` : 'Write a “Note for readers” under a page on the board'}
                checked={!!ex?.notes}
                disabled={disabled}
                onChange={(v) => commit(extrasWith(doc, 'notes', v), v ? 'Publish the notes for readers' : 'Keep the notes private')}
              />
              <Part
                label="Sketches"
                hint={sketches.length ? `Up to ${EXTRAS_LIMITS.sketches} drawings behind the book` : 'Character sheets and the look board show up here'}
                checked={!!ex?.sketches?.length}
                disabled={disabled || !sketches.length}
                onChange={(v) => commit(extrasWith(doc, 'sketches', v), 'Change the sketches')}
              >
                {!!ex?.sketches?.length && <Picks items={sketches} picked={ex.sketches} urlFor={studio.urlFor} label="Pick sketches" disabled={disabled} onToggle={(p) => commit(extrasToggle(doc, 'sketches', p), 'Change the sketches')} />}
              </Part>
              {ex?.notes && !readersSee && <p className="m-0 text-[12px] text-[var(--ds-muted)]">No page has a note yet, so readers won’t see this part.</p>}
              {leftOut > 0 && (
                <p className="m-0 text-[12px] text-[var(--ds-ink)]" role="status">
                  {leftOut} {leftOut === 1 ? 'picture doesn’t' : 'pictures don’t'} fit this comic’s rating and {leftOut === 1 ? 'is' : 'are'} left out.
                </p>
              )}
            </>
          )}
        </div>
      </Collapse>
    </section>
  );
};

export default ExtrasRow;
