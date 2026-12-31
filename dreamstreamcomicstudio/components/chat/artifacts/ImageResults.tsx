import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { cn } from '../../../lib/utils';
import type { ImageResultsArtifact } from '../../../apiTypes';
import { announce } from '../../ds/announce';
import { Button } from '../../ds/Button';
import { RevealImage, useNearViewport } from '../../ds/CoverImage';
import { LightboxDialog, type LightboxItem } from '../../ds/Lightbox';
import { Segmented } from '../../ds/Segmented';
import { Skeleton } from '../../ds/Skeleton';
import { Icon } from '../../icons';
import { CopyCredit, PictureActions } from '../PictureActions';
import { putPictureInMessage } from '../pictureInMessage';
import { FOCUS_RING, RADIUS_CONTROL, WIDGET_BODY, WIDGET_CAPTION, WIDGET_CAPTION_SIZE, WIDGET_LABEL_SIZE, WIDGET_TITLE } from '../studioDesign';
import { GlanceMeta, LongBody, PictureLight, Surface, SurfaceBody, SurfaceSubtitle, SurfaceTitle, safeHref, useCardFrame, useCompact, useMeasure } from './kit';
import { creditLine, fromWords, justifiedRows, layoutRatio, moreLikeWords, readPictures, ROW_GAP, singleBox, singleRow, sizeWords, type CardPicture } from './imageResults.model';
import { composeInChat } from './liveWords';
import './imageResults.css';

export { imagesToArtifacts, justifiedRows } from './imageResults.model';

// Pictures in the chat, found or made (docs/features/component-library.md).
//
//  • The glance is a strip that fills the line, or one picture beside its words. The full card has rows that fill the
//    width, each picture keeping its own shape.
//  • Every picture's space is reserved before it loads, so the conversation never jumps.
//  • Where a found picture comes from is written under it, with its licence when its source states one. The viewer has
//    its page, its size and who made it, and hands the picture to the next message or asks for more like it.
//  • A picture that will not load gives its place up and is named, with its page, in one line under the others. One that
//    never answers is not left as an empty box: its other copy is tried, then the box says it is still loading.

const DESKTOP_ROW = 184;
const PHONE_ROW = 124;
const PHONE_WIDTH = 480;
/** The strip of the glance. */
const [GLANCE_ROW, GLANCE_ROW_PHONE] = [116, 104];
const ROWS_AT_FIRST = 3;
const SINGLE_MAX = 420;
const [SINGLE_MAX_COMPACT, SINGLE_MAX_PHONE] = [220, 280];
/** A found picture whose shape turns out this far from its box is shown whole instead of trimmed. */
const TRIM_LIMIT = 1.5;
/** How long one copy of a picture on screen may take before the next is tried. */
export const PICTURE_WAIT_MS = 10_000;

/** A small link in a line of words, with room for a finger that moves nothing around it. */
const SMALL_LINK = `relative underline decoration-[color:var(--ds-faint)] underline-offset-2 can-hover:hover:decoration-current coarse:after:absolute coarse:after:inset-x-0 coarse:after:-inset-y-3.5 coarse:after:content-[''] ${RADIUS_CONTROL} ${FOCUS_RING}`;

const nameOf = (p: CardPicture, index: number): string => p.title || (p.source ? `Picture from ${p.source}` : `Picture ${index + 1}`);

/** "CC BY-SA 4.0, by A. Painter", linked to the terms. Nothing when the source states no licence. */
const Licence: React.FC<{ picture: CardPicture }> = ({ picture: { licence } }) => {
  if (!licence) return null;
  const terms = safeHref(licence.url);
  return (
    <span className="min-w-0 [overflow-wrap:anywhere]">
      {terms ? (
        <a href={terms} target="_blank" rel="noopener noreferrer" className={SMALL_LINK}>
          {licence.name}
        </a>
      ) : (
        licence.name
      )}
      {licence.author ? `, by ${licence.author}` : ''}
    </span>
  );
};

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
  /** One of the first: asked for at once, before the rest. */
  first?: boolean;
  onOpen: (index: number) => void;
  /** Neither copy came. */
  onFail: (picture: CardPicture) => void;
  tileRef: (index: number, el: HTMLButtonElement | null) => void;
}> = ({ picture, index, count, width, height, large = false, whole = false, more = 0, first = false, onOpen, onFail, tileRef }) => {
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

  const gone = !src;
  useEffect(() => {
    if (gone) onFail(picture);
  }, [gone, onFail, picture]);
  // The only picture of a card has no row to leave: it says so where it would have been.
  if (!src) {
    return (
      <div style={{ width, height }} data-slot="picture-missing" className={cn('grid place-items-center overflow-hidden bg-[var(--ds-well)] p-2 text-center', WIDGET_CAPTION, RADIUS_CONTROL)}>
        This picture did not load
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
        <span className={cn('absolute inset-0 grid place-items-center p-2 text-center', WIDGET_CAPTION)}>Still loading</span>
      ) : <Skeleton className="absolute inset-0 h-full w-full rounded-none" />}
      <span className="absolute inset-0 m-auto block h-full w-full" style={cap}>
        <RevealImage
          key={src}
          src={src}
          alt=""
          revealKey={src}
          priority={large || first}
          fit={trimmed ? 'cover' : 'contain'}
          referrerPolicy="no-referrer"
          fallback={null}
          className={trimmed ? 'transition-transform duration-[var(--ds-motion-slow)] ease-[var(--ds-ease-enter)] motion-safe:can-hover:group-hover/picture:scale-[1.03]' : undefined}
        />
      </span>
      {more ? (
        <span aria-hidden="true" className={cn('absolute inset-0 flex items-end justify-end bg-gradient-to-tl from-black/80 via-black/30 to-transparent p-2 text-white rtl:bg-gradient-to-tr', WIDGET_LABEL_SIZE, 'font-semibold')}>{`+${more}`}</span>
      ) : !large && picture.title && width > 90 ? (
        <span aria-hidden="true" className={cn('picture-name absolute inset-x-0 bottom-0 truncate bg-gradient-to-t from-black/75 to-transparent px-2 pb-1.5 pt-6 text-start text-white', WIDGET_CAPTION_SIZE)}>{picture.title}</span>
      ) : null}
    </button>
  );
};

/** Where it is from, linked to its page, with its size and licence. */
const Origin: React.FC<{ picture: CardPicture; className?: string }> = ({ picture, className }) => {
  const page = safeHref(picture.pageUrl);
  return (
    <GlanceMeta
      className={className}
      items={[
        picture.source ? (page ? (
          <a key="page" href={page} target="_blank" rel="noopener noreferrer" className={cn(SMALL_LINK, '[overflow-wrap:anywhere]')}>{picture.source}</a>
        ) : picture.source) : null,
        sizeWords(picture.size),
        picture.licence ? <Licence key="licence" picture={picture} /> : null
      ]}
    />
  );
};

/** What to do with a picture: hand it to the next message, or ask for more of the same. */
const NextSteps: React.FC<{ picture: CardPicture; query?: string; generated: boolean; onDone?: () => void }> = ({ picture, query, generated, onDone }) => (
  <>
    <Button
      size="sm"
      variant="outline"
      onClick={() => {
        void putPictureInMessage(picture).then((how) => {
          announce(how === 'attached' ? 'The picture is in the message box' : 'A link to the picture is in the message box');
          onDone?.();
        });
      }}
    >
      <Icon name="chat" size={16} />
      Use in my next message
    </Button>
    {generated ? null : (
      <Button
        size="sm"
        variant="ghost"
        onClick={() => {
          composeInChat(moreLikeWords(picture, query));
          onDone?.();
        }}
      >
        <Icon name="search" size={16} />
        Find more like this
      </Button>
    )}
  </>
);

type Shown = 'all' | 'licensed';

export const ImageResults: React.FC<{ data: ImageResultsArtifact }> = ({ data }) => {
  const compact = useCompact();
  const { showAll } = useCardFrame();
  const [measure, { width: measured }] = useMeasure<HTMLDivElement>();
  const found = useMemo(() => readPictures(data), [data]);
  const [failed, setFailed] = useState<readonly CardPicture[]>([]);
  const [which, setWhich] = useState<Shown>('all');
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
  const onFail = useCallback((picture: CardPicture) => setFailed((was) => (was.includes(picture) ? was : [...was, picture])), []);

  const generated = data?.generated === true;
  const lost = useMemo(() => found.filter((p) => failed.includes(p)), [found, failed]);
  /** The ones that came, unless none did: then the card says so in their place. */
  const there = useMemo(() => (lost.length < found.length ? found.filter((p) => !lost.includes(p)) : found), [found, lost]);
  const licensed = there.filter((p) => p.licence).length;
  const pictures = useMemo(() => (which === 'licensed' && licensed ? there.filter((p) => p.licence) : there), [there, which, licensed]);
  const count = pictures.length;
  const width = Math.floor(measured);
  const phone = width < PHONE_WIDTH;
  const layout = useMemo(() => {
    const ratios = pictures.map((p) => layoutRatio(p, generated));
    if (count < 2 || width <= 0) return [];
    if (compact) {
      const row = singleRow(ratios, width, phone ? GLANCE_ROW_PHONE : GLANCE_ROW);
      return row ? [row] : [];
    }
    return justifiedRows(ratios, width, phone ? PHONE_ROW : DESKTOP_ROW);
  }, [pictures, generated, count, width, compact, phone]);

  const items = useMemo<LightboxItem[]>(
    () =>
      pictures.map((p, i) => ({
        key: p.src,
        src: p.src,
        thumb: p.thumb,
        alt: nameOf(p, i),
        width: p.size?.width,
        height: p.size?.height,
        caption: (
          <span className="grid gap-2 medium:justify-items-center">
            <span className="grid min-w-0">
              {p.title ? <span className={cn('line-clamp-2', WIDGET_BODY)}>{p.title}</span> : null}
              <Origin picture={p} />
            </span>
            <span className="flex flex-wrap gap-1.5 medium:justify-center"><NextSteps picture={p} query={data?.query} generated={generated} onDone={() => setOpen(null)} /></span>
          </span>
        )
      })),
    [pictures, generated, data?.query]
  );

  const heading = data?.title || (data?.query ? `Pictures of ${data.query}` : '');
  if (!count) {
    return (
      <Surface tone={compact ? 'plain' : 'card'} header={heading ? <SurfaceTitle>{heading}</SurfaceTitle> : undefined}>
        <SurfaceBody className={heading ? undefined : 'pt-[var(--widget-pad)]'}><p className={cn('m-0', WIDGET_BODY)}>There are no pictures to show here.</p></SurfaceBody>
      </Surface>
    );
  }

  const drawn = layout.reduce((n, r) => n + r.cells.length, 0);
  const only = count === 1 && found.length - lost.length < 2 ? pictures[0] : null;
  const alone = count === 1 ? pictures[0] : null;
  const box = alone && width > 0 ? singleBox(alone, compact && width >= PHONE_WIDTH ? Math.floor(width / 2) : width, !compact ? SINGLE_MAX : phone ? SINGLE_MAX_PHONE : SINGLE_MAX_COMPACT, generated) : null;
  const current = Math.min(open ?? last.current, count - 1);

  const missing = lost.length && lost.length < found.length ? (
    <p className={cn('m-0', WIDGET_CAPTION)}>
      {lost.length === 1 ? 'One did not load: ' : `${lost.length} did not load: `}
      {lost.slice(0, 3).map((p, i) => {
        const page = safeHref(p.pageUrl);
        const name = nameOf(p, i);
        return (
          <React.Fragment key={p.src}>
            {i ? ', ' : ''}
            {page ? <a href={page} target="_blank" rel="noopener noreferrer" aria-label={`Open source: ${name}`} className={SMALL_LINK}>{name}</a> : name}
          </React.Fragment>
        );
      })}
      {lost.length > 3 ? ` and ${lost.length - 3} more` : ''}
    </p>
  ) : null;

  const strip = alone ? null : (
    <ul className="m-0 flex list-none flex-col p-0" style={{ gap: compact ? ROW_GAP : ROW_GAP + 4 }} aria-label={heading || 'Pictures'}>
      {layout.map((row, r) => (
        <li key={r}>
          <ul className="m-0 flex list-none p-0" style={{ gap: ROW_GAP }}>
            {row.cells.map((cell, c) => {
              const picture = pictures[cell.index];
              const isLast = compact && c === row.cells.length - 1;
              return (
                <li key={picture.src} className="min-w-0 shrink-0" style={{ width: cell.width }}>
                  <PictureLight className={RADIUS_CONTROL}>
                    <Tile picture={picture} index={cell.index} count={count} width={cell.width} height={row.height} whole={generated} more={isLast ? count - drawn : 0} first={r === 0} onOpen={onOpen} onFail={onFail} tileRef={tileRef} />
                  </PictureLight>
                  {!compact && (picture.source || picture.licence) ? (
                    <div title={picture.licence?.author ? `By ${picture.licence.author}` : undefined}><GlanceMeta className="mt-1" items={[picture.source ? <span key="source" className="block truncate">{picture.source}</span> : null, picture.licence?.name]} /></div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </li>
      ))}
    </ul>
  );

  const viewer = (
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
      // The last picture seen may have no tile of its own in the glance: then its last one takes focus.
      returnFocus={() => tiles.current.get(last.current) ?? [...tiles.current.entries()].sort(([a], [b]) => b - a)[0]?.[1]}
      actions={(item, at) => {
        const credit = pictures[at] ? creditLine(pictures[at]) : undefined;
        return (
          <>
            {credit ? <CopyCredit credit={credit} /> : null}
            <PictureActions src={item.src ?? ''} name={item.alt} />
          </>
        );
      }}
    />
  );

  const single = alone && box ? (
    <Tile key={alone.src} picture={alone} index={0} count={1} width={box.width} height={box.height} large whole onOpen={onOpen} onFail={onFail} tileRef={tileRef} />
  ) : null;

  if (compact) {
    return (
      <Surface tone="plain">
        <SurfaceBody className="pt-[var(--widget-pad)]">
          <div ref={measure} className="min-w-0">
            {alone ? (
              <figure className={cn('m-0 flex gap-x-4 gap-y-2.5', phone && 'flex-col')}>
                {single}
                <figcaption className="grid min-w-0 flex-1 content-center gap-2">
                  <div>
                    {alone.title || data.title ? <p className={cn(WIDGET_TITLE, 'line-clamp-3')}>{alone.title || data.title}</p> : null}
                    <Origin picture={alone} className="mt-0.5" />
                  </div>
                  <div className="-ms-0.5 flex flex-wrap gap-1.5"><NextSteps picture={alone} query={data.query} generated={generated} /></div>
                </figcaption>
              </figure>
            ) : (
              <>
                {strip}
                <GlanceMeta
                  className="mt-2"
                  items={[
                    data.title || (data.query ? `${count} pictures of ${data.query}` : `${count} pictures`),
                    fromWords(pictures),
                    missing,
                    showAll && drawn < count ? <button key="all" type="button" onClick={showAll} className={SMALL_LINK}>{`See all ${count}`}</button> : null
                  ]}
                />
              </>
            )}
          </div>
        </SurfaceBody>
        {viewer}
      </Surface>
    );
  }

  // The first rows, and enough of the next to say that there is more.
  const height = layout.slice(0, ROWS_AT_FIRST).reduce((n, r) => n + r.height + ROW_GAP + 4 + 20, 0);
  return (
    <Surface
      header={
        heading && !only ? (
          <>
            <SurfaceTitle>{heading}</SurfaceTitle>
            <SurfaceSubtitle>{`${there.length} pictures`}</SurfaceSubtitle>
          </>
        ) : undefined
      }
      right={licensed && licensed < there.length ? (
        <Segmented size="sm" label="Which pictures" value={which} onChange={(v: Shown) => setWhich(v)} options={[{ value: 'all', label: 'All' }, { value: 'licensed', label: 'Licence stated' }]} />
      ) : undefined}
    >
      <SurfaceBody className={heading && !only ? undefined : 'pt-[var(--widget-pad)]'}>
        <div ref={measure} className="min-w-0">
          {alone ? (
            <figure className="m-0">
              <div className={cn('relative flex justify-center overflow-hidden bg-[var(--ds-well)]', RADIUS_CONTROL)} style={{ minHeight: box?.height }}>
                {/* The room beside a picture takes its colours from the picture. */}
                {box && box.width < width && /^(?:data:|blob:|\/)/.test(alone.src) ? <img src={alone.src} alt="" aria-hidden="true" className="pointer-events-none absolute inset-0 size-full scale-125 object-cover opacity-40 blur-2xl" /> : null}
                <div className="relative">{single}</div>
              </div>
              <figcaption className="mt-2.5 flex min-w-0 flex-wrap items-start justify-between gap-x-4 gap-y-2">
                <div className="min-w-0 flex-1 basis-56">
                  {alone.title ? <p className={cn('m-0', WIDGET_BODY)}>{alone.title}</p> : null}
                  <Origin picture={alone} className="mt-0.5" />
                </div>
                <div className="-ms-0.5 flex flex-wrap gap-1.5"><NextSteps picture={alone} query={data.query} generated={generated} /></div>
              </figcaption>
            </figure>
          ) : layout.length > ROWS_AT_FIRST ? (
            <div className="-mx-[var(--widget-pad)]"><LongBody limit={height + 40} more={`Show all ${count}`} className="px-[var(--widget-pad)]">{strip}</LongBody></div>
          ) : strip}
        </div>
        {missing ? <div className="mt-2">{missing}</div> : null}
        {!generated && !alone ? (
          <p className={cn('m-0 mt-2', WIDGET_CAPTION)}>{licensed ? 'A licence is shown where the picture’s source states one.' : 'No licence was stated for these. Ask the source before you use one.'}</p>
        ) : null}
      </SurfaceBody>
      {viewer}
    </Surface>
  );
};
