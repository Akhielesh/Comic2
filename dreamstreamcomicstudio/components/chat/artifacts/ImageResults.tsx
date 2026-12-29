import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ExternalLink, ImageOff } from 'lucide-react';
import { cn } from '../../../lib/utils';
import type { ImageResultsArtifact } from '../../../apiTypes';
import { Button } from '../../ds/Button';
import { RevealImage, useNearViewport } from '../../ds/CoverImage';
import { LightboxDialog, type LightboxItem } from '../../ds/Lightbox';
import { Skeleton } from '../../ds/Skeleton';
import { PictureActions } from '../PictureActions';
import { CHIP, DENSITY, FOCUS_RING, RADIUS_CONTROL } from '../studioDesign';
import { Surface, SurfaceSubtitle, SurfaceTitle, safeHref, useCompact } from './kit';
import { useMeasure } from './kit/Chart';
import { justifiedRows, layoutRatio, readPictures, ROW_GAP, singleBox, singleRow, type CardPicture } from './imageResults.model';

export { imagesToArtifacts, justifiedRows } from './imageResults.model';

// Pictures in the chat, found or made (docs/features/component-library.md).
//
//  • One picture gets the card's full width. Several sit in rows that fill it, each keeping its own shape.
//  • Every picture's space is reserved before it loads, so the conversation never jumps.
//  • Where a found picture comes from is written under it, and its page is one press away in the viewer.
//  • A picture that will not load says so, and still links to its page. One that never answers is not left as an empty
//    box: its other copy is tried, then the box says it is still loading.

const DESKTOP_ROW = 168;
const PHONE_ROW = 120;
const PHONE_WIDTH = 480;
const COMPACT_ROW = 96;
const ROWS_AT_FIRST = 3;
const SINGLE_MAX = 420;
const SINGLE_MAX_COMPACT = 200;
/** A found picture whose shape turns out this far from its box is shown whole instead of trimmed. */
const TRIM_LIMIT = 1.5;
/** How long one copy of a picture on screen may take before the next is tried. */
export const PICTURE_WAIT_MS = 10_000;

const nameOf = (p: CardPicture, index: number): string => p.title || (p.source ? `Picture from ${p.source}` : `Picture ${index + 1}`);

/** One picture in its reserved box. It tries its small copy, then the full one, then says it did not load. */
const Tile: React.FC<{
  picture: CardPicture;
  index: number;
  count: number;
  width: number;
  height: number;
  /** Full copy first: the only picture of a card is drawn large. */
  large?: boolean;
  /** Never trimmed. */
  whole?: boolean;
  /** Pictures not drawn, counted on the last one ("+8"). */
  more?: number;
  onOpen: (index: number) => void;
  tileRef: (index: number, el: HTMLButtonElement | null) => void;
}> = ({ picture, index, count, width, height, large = false, whole = false, more = 0, onOpen, tileRef }) => {
  const tries = useMemo(() => [...new Set((large ? [picture.src, picture.thumb] : [picture.thumb, picture.src]).filter((s): s is string => !!s))], [picture, large]);
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<{ width: number; height: number } | null>(null);
  const src = tries[attempt];
  const name = nameOf(picture, index);
  // Counted from when the picture is on screen: one further down has not been asked for yet.
  const [nearRef, near] = useNearViewport<HTMLButtonElement>('100px');
  const [late, setLate] = useState(false);
  const waiting = near && !loaded && !late;
  useEffect(() => {
    if (!waiting) return;
    const timer = window.setTimeout(() => {
      if (attempt < tries.length - 1) setAttempt((n) => n + 1);
      else setLate(true);
    }, PICTURE_WAIT_MS);
    return () => window.clearTimeout(timer);
  }, [waiting, attempt, tries.length]);
  const setTile = useCallback((el: HTMLButtonElement | null) => {
    nearRef(el);
    tileRef(index, el);
  }, [nearRef, tileRef, index]);

  if (!src) {
    const page = safeHref(picture.pageUrl);
    return (
      <div style={{ width, height }} data-slot="picture-missing" className={cn('flex flex-col items-center justify-center gap-1 overflow-hidden bg-[var(--ds-well)] p-2 text-center text-[11px] leading-4 text-[var(--ds-muted)]', RADIUS_CONTROL)}>
        <ImageOff aria-hidden="true" className="size-4 shrink-0" />
        <span className="line-clamp-2 [overflow-wrap:anywhere]">{picture.title || 'This picture did not load'}</span>
        {page ? (
          <a href={page} target="_blank" rel="noopener noreferrer" aria-label={`Open source: ${name}`} className={`${cn('inline-flex items-center justify-center px-1 font-medium text-[var(--ds-ink)] underline underline-offset-2', RADIUS_CONTROL, DENSITY.coarse)} ${FOCUS_RING}`}>
            Open source
          </a>
        ) : null}
      </div>
    );
  }

  const trimmed = !whole && !!loaded && (() => {
    const r = loaded.width / loaded.height / (width / height);
    return Math.max(r, 1 / r) <= TRIM_LIMIT;
  })();
  // A small picture of unknown size keeps its own size inside the box.
  const cap = loaded && large && !picture.size ? { maxWidth: loaded.width, maxHeight: loaded.height } : undefined;
  return (
    <button
      type="button"
      ref={setTile}
      onClick={() => onOpen(index)}
      style={{ width, height }}
      aria-label={more ? `Open picture ${index + 1} of ${count}, and ${more} more: ${name}` : count > 1 ? `Open picture ${index + 1} of ${count}: ${name}` : `Open picture: ${name}`}
      title={picture.title || undefined}
      className={`${cn('group/picture relative block shrink-0 cursor-zoom-in overflow-hidden bg-[var(--ds-well)]', RADIUS_CONTROL)} ${FOCUS_RING}`}
      onLoadCapture={(e) => {
        const img = e.target as HTMLImageElement;
        // A drawing (SVG) may arrive without a size of its own: it is here all the same.
        setLoaded(img.naturalWidth && img.naturalHeight ? { width: img.naturalWidth, height: img.naturalHeight } : { width, height });
      }}
      onErrorCapture={() => {
        setLoaded(null);
        setAttempt((n) => n + 1);
      }}
    >
      {loaded ? null : late ? (
        <span className="absolute inset-0 grid place-items-center p-2 text-center text-[11px] leading-4 text-[var(--ds-muted)]">Still loading</span>
      ) : <Skeleton className="absolute inset-0 h-full w-full rounded-none" />}
      <span className="absolute inset-0 m-auto block h-full w-full" style={cap}>
        <RevealImage
          key={src}
          src={src}
          alt=""
          revealKey={src}
          priority={large}
          fit={trimmed ? 'cover' : 'contain'}
          referrerPolicy="no-referrer"
          fallback={null}
          className={trimmed ? 'transition-transform duration-[var(--ds-motion-slow)] ease-[var(--ds-ease-enter)] motion-safe:can-hover:group-hover/picture:scale-[1.03]' : undefined}
        />
      </span>
      {more ? <span aria-hidden="true" className={cn(CHIP, 'absolute bottom-1.5 end-1.5 border-[var(--ds-hairline)] bg-[var(--ds-raised)] tabular-nums text-[var(--ds-ink)]')}>{`+${more}`}</span> : null}
    </button>
  );
};

export const ImageResults: React.FC<{ data: ImageResultsArtifact }> = ({ data }) => {
  const compact = useCompact();
  const [measure, { width: measured }] = useMeasure<HTMLDivElement>();
  const pictures = useMemo(() => readPictures(data), [data]);
  const [all, setAll] = useState(false);
  const [open, setOpen] = useState<number | null>(null);
  /** The picture last shown in the viewer: focus goes back to its tile. */
  const last = useRef(0);
  const tiles = useRef(new Map<number, HTMLButtonElement>());
  const tileRef = useCallback((index: number, el: HTMLButtonElement | null) => {
    if (el) tiles.current.set(index, el);
    else tiles.current.delete(index);
  }, []);
  const onOpen = useCallback((index: number) => {
    last.current = index;
    setOpen(index);
  }, []);

  const generated = data?.generated === true;
  const count = pictures.length;
  const width = Math.floor(measured);
  const layout = useMemo(() => {
    const ratios = pictures.map((p) => layoutRatio(p, generated));
    if (count < 2 || width <= 0) return [];
    if (compact) {
      const row = singleRow(ratios, width, COMPACT_ROW);
      return row ? [row] : [];
    }
    return justifiedRows(ratios, width, width < PHONE_WIDTH ? PHONE_ROW : DESKTOP_ROW);
  }, [pictures, generated, count, width, compact]);

  const items = useMemo<LightboxItem[]>(
    () =>
      pictures.map((p, i) => {
        const page = safeHref(p.pageUrl);
        return {
          key: p.src,
          src: p.src,
          thumb: p.thumb,
          alt: nameOf(p, i),
          width: p.size?.width,
          height: p.size?.height,
          caption:
            p.title || p.source ? (
              <>
                {p.title ? <span className="line-clamp-2 text-[var(--ds-ink)]">{p.title}</span> : null}
                {p.source ? (
                  page ? (
                    <a href={page} target="_blank" rel="noopener noreferrer" className={`${cn('inline-flex max-w-full items-center gap-1 underline-offset-2 hover:underline', RADIUS_CONTROL, DENSITY.coarse)} ${FOCUS_RING}`}>
                      <span className="truncate">{p.source}</span>
                      <ExternalLink aria-hidden="true" className="size-3 shrink-0" />
                    </a>
                  ) : (
                    <span>{p.source}</span>
                  )
                ) : null}
              </>
            ) : undefined
        };
      }),
    [pictures]
  );

  const heading = data?.title || (data?.query ? `Pictures of ${data.query}` : '');
  if (!count) {
    return (
      <Surface header={heading ? <SurfaceTitle>{heading}</SurfaceTitle> : undefined}>
        <p className={cn('px-3 pb-3 text-[13px] text-[var(--ds-muted)]', !heading && 'pt-3')}>There are no pictures to show here.</p>
      </Surface>
    );
  }

  const rows = compact || all ? layout : layout.slice(0, ROWS_AT_FIRST);
  const drawn = rows.reduce((n, r) => n + r.cells.length, 0);
  const only = count === 1 ? pictures[0] : null;
  const box = only && width > 0 ? singleBox(only, width, compact ? SINGLE_MAX_COMPACT : SINGLE_MAX, generated) : null;
  const current = Math.min(open ?? last.current, count - 1);

  return (
    <Surface
      header={
        heading && !only ? (
          <>
            <SurfaceTitle>{heading}</SurfaceTitle>
            <SurfaceSubtitle>{`${count} pictures`}</SurfaceSubtitle>
          </>
        ) : undefined
      }
    >
      <div className={cn('p-3', heading && !only && 'pt-0')}>
        <div ref={measure} className="min-w-0">
          {only && box ? (
            <figure className="m-0">
              <div className={cn('flex justify-center bg-[var(--ds-well)]', RADIUS_CONTROL)} style={{ minHeight: box.height }}>
                <Tile picture={only} index={0} count={1} width={box.width} height={box.height} large whole onOpen={onOpen} tileRef={tileRef} />
              </div>
              {only.title || only.source ? (
                <figcaption className="mt-2 flex min-w-0 items-baseline gap-2 text-[12px] leading-4 text-[var(--ds-muted)]">
                  {only.title ? <span className="min-w-0 truncate text-[var(--ds-ink)]">{only.title}</span> : null}
                  {only.source ? <span className="shrink-0">{only.source}</span> : null}
                </figcaption>
              ) : null}
            </figure>
          ) : null}
          {only ? null : (
            <ul className="m-0 flex list-none flex-col p-0" style={{ gap: ROW_GAP }} aria-label={heading || 'Pictures'}>
              {rows.map((row, r) => {
                const sourced = !compact && row.cells.some((c) => pictures[c.index].source);
                return (
                  <li key={r}>
                    <ul className="m-0 flex list-none p-0" style={{ gap: ROW_GAP }}>
                      {row.cells.map((cell, c) => {
                        const picture = pictures[cell.index];
                        const isLast = compact && c === row.cells.length - 1;
                        return (
                          <li key={picture.src} className="min-w-0 shrink-0" style={{ width: cell.width }}>
                            <Tile picture={picture} index={cell.index} count={count} width={cell.width} height={row.height} whole={generated} more={isLast ? count - drawn : 0} onOpen={onOpen} tileRef={tileRef} />
                            {sourced ? <p className="mt-1 h-4 truncate text-[11px] leading-4 text-[var(--ds-muted)]">{picture.source}</p> : null}
                          </li>
                        );
                      })}
                    </ul>
                  </li>
                );
              })}
            </ul>
          )}
          {!compact && layout.length > ROWS_AT_FIRST ? (
            <Button variant="ghost" size="sm" className="mt-2 w-full" aria-expanded={all} onClick={() => setAll((v) => !v)}>
              {all ? 'Show fewer' : `Show all ${count}`}
            </Button>
          ) : null}
        </div>
      </div>
      <LightboxDialog
        open={open !== null}
        onOpenChange={(next) => {
          if (!next) setOpen(null);
        }}
        items={items}
        index={current}
        onIndexChange={(next) => {
          last.current = next;
          setOpen(next);
        }}
        label={heading || (count > 1 ? 'Pictures' : nameOf(pictures[0], 0))}
        referrerPolicy="no-referrer"
        // The last picture seen may sit in a row that is folded away: then its card's last visible tile takes focus.
        returnFocus={() => tiles.current.get(last.current) ?? [...tiles.current.entries()].sort(([a], [b]) => b - a)[0]?.[1]}
        actions={(item) => <PictureActions src={item.src ?? ''} name={item.alt} />}
      />
    </Surface>
  );
};
