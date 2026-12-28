// Assets: every picture in this comic as one wall, at its own shape: every page and cover version, sheets, places, style
// options and board, photos, chat uploads, deleted pages and the archive, in book order. Each tile says whose it is and
// which version, so the wall needs no heading per owner. Filters, search and sort are local; a tile asks for its link
// only when it is near the view (cheap on a 300-image archive). Only the person's own pictures are here: examples from
// the platform's library used to follow them and read as somebody else's art in the comic. The archive counter
// ("Archive 241/300") shows from 80 % full, so the cap is never a surprise and never noise; past the cap the studio says
// what it removed.

import React, { useId, useMemo, useRef, useState } from 'react';
import { Search, Star } from 'lucide-react';
import type { StudioController } from '../types';
import { EmptyArt } from '../library/procedural/EmptyArt';
import { artTint } from '../board/boardLayout';
import { Picture } from '../board/Picture';
import {
  MEDIA_FILTERS,
  archiveUsage,
  collectMedia,
  filterMedia,
  groupMedia,
  mediaCounts,
  type MediaFilter,
  type MediaItem,
  type MediaSort
} from './bookModel';
import { MediaPreview } from './MediaPreview';
import { UndoToast, useTimelineEdit } from './UndoToast';
import { Badge, BlockedTile, cx, FOCUS_RING, TimelineDialog } from './ui';
import { useCostFormat } from '../conversation/cost';
import { amountInSentence } from '../../../services/costDisplay';
import { WRAP_TEXT } from '../../chat/studioDesign';

/** The archive counter and its rule show from this share of the cap (80 %). */
export const ARCHIVE_LINE_FROM = 0.8;

export interface MediaBinProps {
  studio: StudioController;
  initialFilter?: MediaFilter;
}

/** A tile no narrower than a tall page and no wider than a double spread, whatever was uploaded. */
const tileRatio = (item: MediaItem): number => {
  const w = item.w ?? item.asset.w;
  const h = item.h ?? item.asset.h;
  return Math.min(2.4, Math.max(0.55, w && h ? w / h : 1));
};

/**
 * One picture at its own shape. The tiles of a row share one height: each starts at that height's width and grows in
 * proportion to its shape, so a row always ends flush and nothing is cropped.
 */
const MediaTile: React.FC<{ item: MediaItem; studio: StudioController; tint: React.CSSProperties; several: boolean; onOpen(): void }> = ({ item, studio, tint, several, onOpen }) => {
  const label = `${item.owner.label}${item.versionLabel ? `, ${item.versionLabel}` : ''}${item.archived ? ', archived' : ''}${item.role === 'deleted_page' ? ', deleted' : ''}`;
  // Which version matters only beside another one: a page with one picture is just "Page 10". The full label is the tile's name.
  const which = item.panelSource ?? (several ? item.versionLabel : undefined);
  const ratio = tileRatio(item);
  return (
    <li className="min-w-0" style={{ flexGrow: ratio, flexShrink: 1, flexBasis: `calc(var(--tile-h) * ${ratio.toFixed(3)})` }}>
      <button type="button" onClick={onOpen} aria-label={label} title={label} className={cx('group block w-full min-w-0 rounded-lg text-left', FOCUS_RING)}>
        <span
          className="relative block w-full overflow-hidden rounded-lg border border-[var(--ds-hairline)] bg-[var(--ds-well)] can-hover:group-hover:border-[var(--ds-muted)]"
          style={{ aspectRatio: String(ratio), ...tint }}
        >
          {item.blocked ? <BlockedTile compact /> : <Picture asset={item.asset} urlFor={studio.urlFor} alt="" canRetry={false} whenNear />}
          {(item.archived || item.role === 'deleted_page' || item.stale) && (
            <span className="absolute left-1 top-1 flex gap-0.5">
              {/* Over the thumbnail: opaque tone surfaces (TONE_CHIP_ON_ART), readable on any art. */}
              {item.role === 'deleted_page' && (
                <Badge tone="danger" onArt>
                  Deleted
                </Badge>
              )}
              {item.archived && <Badge onArt>Archived</Badge>}
              {item.stale && item.current && (
                <Badge tone="warn" onArt>
                  Out of date
                </Badge>
              )}
            </span>
          )}
        </span>
        <span aria-hidden className={cx('mt-1 block px-0.5 text-[11.5px] leading-4 text-[var(--ds-muted)]', WRAP_TEXT)}>
          <span className="text-[var(--ds-ink)]">{item.owner.label}</span>
          {which && <span className="tabular-nums"> {which}</span>}
          {item.starred && <Star className="ml-1 inline-block h-3 w-3 fill-current align-[-1px]" />}
        </span>
      </button>
    </li>
  );
};

export const MediaBin: React.FC<MediaBinProps> = ({ studio, initialFilter = 'all' }) => {
  const doc = studio.doc;
  const [filter, setFilter] = useState<MediaFilter>(initialFilter);
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<MediaSort>('book');
  /** The previewed image, by PATH: an action in the preview (use for a page, restore, star) regroups the
   *  list, and an index would then silently point at a different image. */
  const [previewPath, setPreviewPath] = useState<string | null>(null);
  const lastPreviewIdx = useRef(0);
  const edit = useTimelineEdit(studio);
  const searchId = useId();
  const sortId = useId();

  const all = useMemo(() => (doc ? collectMedia(doc) : []), [doc]);
  const counts = useMemo(() => mediaCounts(all), [all]);
  const shown = useMemo(() => filterMedia(all, filter, query), [all, filter, query]);
  const flat = useMemo(() => groupMedia(shown, sort).flatMap((g) => g.items), [shown, sort]);
  const versionsOf = useMemo(() => {
    const n = new Map<string, number>();
    for (const it of all) if (it.versionLabel && !it.panelSource) n.set(it.owner.key, (n.get(it.owner.key) ?? 0) + 1);
    return n;
  }, [all]);
  // The open image's place in the current list; when it left the filtered set (a restored page leaves
  // "Deleted"), its neighbour is shown instead of closing under the user's finger.
  let preview: number | null = null;
  if (previewPath !== null && flat.length) {
    const at = flat.findIndex((it) => it.path === previewPath);
    preview = at >= 0 ? at : Math.min(lastPreviewIdx.current, flat.length - 1);
    lastPreviewIdx.current = preview;
  }
  const setPreview = (i: number | null) => setPreviewPath(i === null ? null : flat[i]?.path ?? null);
  // Recorded costs in the viewer's terms (governed users never see dollars).
  const cost = useCostFormat(studio);

  if (!doc) return null;
  const archive = archiveUsage(doc);
  // The archive line earns its place only near the cap: "Archive 0/300" on every visit was noise.
  const archiveNearFull = archive.cap > 0 && archive.used >= archive.cap * ARCHIVE_LINE_FROM;
  const spentOnImages = all.reduce((n, it) => n + (typeof it.costUsd === 'number' ? it.costUsd : 0), 0);

  return (
    <div className="min-w-0 space-y-4 [container-type:inline-size]">
      <div className="flex min-w-0 flex-col gap-2 [@container(min-width:820px)]:flex-row [@container(min-width:820px)]:items-center [@container(min-width:820px)]:justify-between">
        <div
          role="radiogroup"
          aria-label="Show"
          className="-mx-1 -my-1.5 flex min-w-0 gap-1 overflow-x-auto overscroll-x-contain px-1 py-1.5 [scrollbar-width:none]"
          onKeyDown={(e) => {
            if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
            e.preventDefault();
            const visible = MEDIA_FILTERS.filter((f) => f.id === filter || f.id === 'all' || counts[f.id] > 0);
            const i = visible.findIndex((f) => f.id === filter);
            const next = visible[(i + (e.key === 'ArrowRight' ? 1 : -1) + visible.length) % visible.length];
            setFilter(next.id);
            (e.currentTarget.querySelector(`[data-filter="${next.id}"]`) as HTMLElement | null)?.focus();
          }}
        >
          {MEDIA_FILTERS.map((f) => {
            const on = f.id === filter;
            const n = counts[f.id];
            if (!on && !n && f.id !== 'all') return null;
            return (
              <button
                key={f.id}
                type="button"
                role="radio"
                aria-checked={on}
                tabIndex={on ? 0 : -1}
                data-filter={f.id}
                onClick={() => setFilter(f.id)}
                className={cx(
                  'tap-target inline-flex h-8 shrink-0 items-center gap-1 rounded-full border px-3 text-[12px] font-medium',
                  FOCUS_RING,
                  on ? 'border-ds-accent/40 bg-[var(--ds-accent-soft)] text-[var(--ds-ink)]' : 'border-[var(--ds-hairline)] text-[var(--ds-muted)] hover:bg-[var(--ds-hover)] hover:text-[var(--ds-ink)]'
                )}
              >
                {f.label}
                <span className="tabular-nums text-[11px] opacity-80">{n}</span>
              </button>
            );
          })}
        </div>
        <div className="flex min-w-0 items-center gap-2 [@container(min-width:820px)]:w-[22rem] [@container(min-width:820px)]:shrink-0">
          <div className="relative min-w-0 flex-1 basis-40">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--ds-muted)]" aria-hidden />
            <label htmlFor={searchId} className="sr-only">
              Search by page, character or place
            </label>
            <input
              id={searchId}
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Page 3, a name, cover"
              className="h-9 w-full rounded-xl border coarse:h-11 border-[var(--ds-hairline)] bg-[var(--ds-surface-strong)] pl-8 pr-3 text-[16px] text-[var(--ds-ink)] placeholder:text-[var(--ds-faint)] focus:border-[var(--ds-focus)] focus:outline-none sm:text-[12.5px]"
            />
          </div>
          <label htmlFor={sortId} className="sr-only">
            Sort
          </label>
          <select
            id={sortId}
            value={sort}
            onChange={(e) => setSort(e.target.value as MediaSort)}
            className={`h-9 shrink-0 rounded-xl border coarse:h-11 border-[var(--ds-hairline)] bg-[var(--ds-surface-strong)] px-2 text-[16px] text-[var(--ds-ink)] focus:outline-none ${FOCUS_RING} sm:text-[12.5px]`}
          >
            <option value="book">Book order</option>
            <option value="newest">Newest first</option>
          </select>
        </div>
      </div>

      {!flat.length ? (
        <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-[var(--ds-hairline)] px-6 py-10 text-center">
          <EmptyArt variant="media" />
          <p className="text-[14px] font-semibold text-[var(--ds-ink)]">{all.length ? 'Nothing matches' : 'No images yet'}</p>
          <p className="max-w-sm text-[13px] text-[var(--ds-muted)]">
            {all.length ? 'Try another filter or search.' : 'Every page, cover, sheet and upload lands here as you make the comic, with all its versions.'}
          </p>
        </div>
      ) : (
        <ul
          aria-label={sort === 'newest' ? 'Pictures, newest first' : 'Pictures in book order'}
          className="flex min-w-0 flex-wrap gap-x-2 gap-y-3 [--tile-h:7.5rem] [@container(min-width:640px)]:gap-x-2.5 [@container(min-width:640px)_and_(max-width:1239.9px)]:[--tile-h:10.5rem] [@container(min-width:1240px)]:[--tile-h:12.5rem]"
        >
          {flat.map((it) => (
            <MediaTile key={it.path} item={it} studio={studio} tint={artTint(doc.style.palette, it.owner.key)} several={(versionsOf.get(it.owner.key) ?? 0) > 1} onOpen={() => setPreviewPath(it.path)} />
          ))}
          {/* Takes what is left of the last row, so its pictures keep the wall's height. */}
          <li aria-hidden className="h-0 min-w-0" style={{ flex: '1000 1 0px' }} />
        </ul>
      )}

      {(archiveNearFull || spentOnImages > 0) && (
      <footer className="border-t border-[var(--ds-hairline-soft)] pt-2 text-[11.5px] leading-relaxed text-[var(--ds-muted)]">
        {archiveNearFull && (
          <p data-archive-line>
            <span className="font-semibold tabular-nums text-[var(--ds-ink)]">
              Archive {archive.used}/{archive.cap}
            </span>{' '}
            · Starred images are never removed. Once the archive is full, the oldest unstarred versions that nothing uses are removed, and the studio tells you when.
          </p>
        )}
        {spentOnImages > 0 && <p className="tabular-nums">These pictures cost {amountInSentence(cost.exact(spentOnImages), 'some of your usage')}.</p>}
      </footer>
      )}

      <TimelineDialog open={preview !== null && !!flat[preview]} onClose={() => setPreview(null)} title={preview !== null && flat[preview] ? flat[preview].owner.label : 'Image'} wide>
        {preview !== null && flat[preview] && <MediaPreview studio={studio} doc={doc} items={flat} index={preview} onIndex={setPreview} edit={edit} />}
      </TimelineDialog>
      <UndoToast entry={edit.toast} onUndo={edit.undo} onDismiss={edit.dismiss} />
    </div>
  );
};

export default MediaBin;
