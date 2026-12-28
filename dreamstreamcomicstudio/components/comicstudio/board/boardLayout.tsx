// The few pieces every board page is laid out with (Story, Cast, a character, Cover, Assets, Languages), so they read as
// one place and use the width they are given:
//
//   BoardPage    the page itself: one measure of padding, and the container the rest is sized against
//   BoardHead    what is on the page and the one or two things to do there
//   BoardSplit   the subject large, everything about it beside it; one column when the pane is narrow
//   PictureWall  as many equal columns as fit, never a fixed count
//   PictureCard  one picture that opens, with its name and one or two quiet lines under it
//   FactList     label and value on one line, edited in place
//   PageThumbs   pages as small pictures that open
//
// Sizes answer to the PANE, not the window: the board is 700 px wide beside the chat and 1700 px alone.

import React from 'react';
import type { AssetRef, ComicDoc, Page } from '../../../shared/comic/doc';
import { FOCUS_RING, SECTION_TITLE } from '../../chat/studioDesign';
import type { StudioController } from '../types';
import { Picture } from './Picture';
import { aspectNumber } from './balloonGeometry';
import { cx, useElementSize } from './ui';

/** The comic's own colours, for a picture's box while it loads: each picture keeps one of them. */
export const artTint = (palette: readonly string[] | undefined, key: string): React.CSSProperties => {
  const colours = (palette ?? []).filter((c) => /^#[0-9a-f]{3,8}$/i.test(c));
  if (!colours.length) return {};
  let sum = 0;
  for (let i = 0; i < key.length; i += 1) sum = (sum * 31 + key.charCodeAt(i)) >>> 0;
  // Mixed with the well, so a wall that is still loading stays calm in light and in dark.
  return { ['--ds-art' as string]: `color-mix(in srgb, ${colours[sum % colours.length]} 28%, var(--ds-well))` };
};

export const BoardPage: React.FC<{ children: React.ReactNode; label: string; className?: string; id?: string }> = ({ children, label, className, id }) => (
  <div id={id} role="region" aria-label={label} data-board-page className="min-w-0 [container-type:inline-size]">
    <div className={cx('min-w-0 space-y-6 p-4 [@container(min-width:900px)]:px-6 [@container(min-width:900px)]:py-5', className)}>{children}</div>
  </div>
);

export const BoardHead: React.FC<{ title: React.ReactNode; note?: React.ReactNode; children?: React.ReactNode; id?: string; level?: 2 | 3 }> = ({ title, note, children, id, level = 3 }) => {
  const Tag = level === 2 ? 'h2' : 'h3';
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
      <div className="flex min-w-0 flex-1 basis-40 flex-wrap items-baseline gap-x-2">
        <Tag id={id} className={cx('min-w-0 [overflow-wrap:anywhere]', SECTION_TITLE)}>
          {title}
        </Tag>
        {note && <span className="min-w-0 text-[12.5px] text-[var(--ds-muted)] [overflow-wrap:anywhere]">{note}</span>}
      </div>
      {children && <div className="flex min-w-0 flex-wrap items-center gap-2">{children}</div>}
    </div>
  );
};

/**
 * The subject and what belongs to it. `reading`: the subject is text, so it keeps a line length one can read and the
 * pictures beside it take the rest. Otherwise the subject is a picture and takes the rest itself.
 */
export const BoardSplit: React.FC<{
  children: React.ReactNode;
  aside: React.ReactNode;
  asideLabel: string;
  /** Under the subject, beside a long aside; after the aside when there is one column, so a phone reads the facts first. */
  below?: React.ReactNode;
  reading?: boolean;
  /** The widest the picture gets (a CSS length): its column stops there and the facts take the rest. */
  subjectWidth?: string;
  className?: string;
}> = ({ children, aside, asideLabel, below, reading, subjectWidth, className }) => (
  <div
    className={cx(
      // Two rows: the first is only as tall as the subject, so what is `below` it sits right under it.
      'grid min-w-0 grid-cols-[minmax(0,1fr)] items-start gap-x-8 gap-y-6',
      // One rule per width: two that both match would be settled by the order they are written into the stylesheet.
      reading
        ? '[@container(min-width:860px)_and_(max-width:1239.9px)]:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)] [@container(min-width:1240px)]:grid-cols-[minmax(0,42rem)_minmax(0,1fr)]'
        : '[@container(min-width:680px)_and_(max-width:999.9px)]:grid-cols-[minmax(0,1.15fr)_minmax(260px,1fr)] [@container(min-width:1000px)]:grid-cols-[minmax(0,min(60cqw,var(--subject-w,60cqw)))_minmax(340px,1fr)]',
      !!below && '[@container(min-width:680px)]:grid-rows-[auto_1fr]',
      className
    )}
    style={subjectWidth ? ({ '--subject-w': subjectWidth } as React.CSSProperties) : undefined}
  >
    <div className="min-w-0 space-y-5">{children}</div>
    <aside aria-label={asideLabel} className={cx('min-w-0 space-y-5', !!below && '[@container(min-width:680px)]:row-span-2')}>
      {aside}
    </aside>
    {below && <div className="min-w-0 space-y-5">{below}</div>}
  </div>
);

const WALL_GAP = 16;

/**
 * How many columns a wall of large pictures gets: between `min` wide and about two thirds more, whichever leaves the
 * fewest empty places in the last row (seven pictures stand as four and three, not as six and one). 0 = not measured.
 */
export const wallColumns = (width: number, count: number, min: number): number => {
  if (width <= 0 || count <= 0) return 0;
  const most = Math.max(1, Math.floor((width + WALL_GAP) / (min + WALL_GAP)));
  const fewest = Math.min(most, Math.max(1, Math.ceil((width + WALL_GAP) / (min * 1.65 + WALL_GAP))));
  let best = most;
  for (let cols = most; cols >= fewest; cols -= 1) if ((cols - (count % cols)) % cols < (best - (count % best)) % best) best = cols;
  return best;
};

/** `min` is the narrowest a column gets before the wall drops one (px, or a CSS length). `balance`: large pictures with no near-empty last row. */
export const PictureWall: React.FC<{ children: React.ReactNode; min: number | string; label?: string; className?: string; as?: 'ul' | 'div'; balance?: boolean }> = ({
  children,
  min,
  label,
  className,
  as: Tag = 'div',
  balance
}) => {
  const [ref, { width }] = useElementSize<HTMLElement>();
  const cols = balance && typeof min === 'number' ? wallColumns(width, React.Children.count(children), min) : 0;
  return (
    <Tag
      ref={balance ? (ref as React.Ref<never>) : undefined}
      {...(label ? { 'aria-label': label, ...(Tag === 'div' ? { role: 'group' } : {}) } : {})}
      className={cx('grid min-w-0 items-start gap-x-4 gap-y-6', className)}
      style={{ gridTemplateColumns: cols ? `repeat(${cols}, minmax(0, 1fr))` : `repeat(auto-fill, minmax(min(100%, ${typeof min === 'number' ? `${min}px` : min}), 1fr))` }}
    >
      {children}
    </Tag>
  );
};

/**
 * A picture with its name under it; the whole card opens it. Controls inside the picture (a failed drawing's Retry) and
 * in `action` (after it, so painted over it) stay their own targets above the card's.
 */
export const PictureCard: React.FC<{
  id?: string;
  label: string;
  picture: React.ReactNode;
  title: string;
  /** Beside the name: a status that is not simply "drawn". */
  mark?: React.ReactNode;
  lines?: React.ReactNode;
  action?: React.ReactNode;
  openLabel: string;
  onOpen(): void;
  /** Off while the picture has choices of its own (a content warning): only the name opens the card then. */
  wholeCard?: boolean;
  'data-testid'?: string;
  'data-kind'?: string;
}> = ({ id, label, picture, title, mark, lines, action, openLabel, onOpen, wholeCard = true, ...data }) => (
  <article id={id} aria-label={label} {...data} className={cx('group/card relative flex min-w-0 flex-col gap-2 rounded-xl focus:outline-none')}>
    <div className="min-w-0 transition-transform duration-[var(--ds-motion-medium)] motion-reduce:transition-none can-hover:group-hover/card:-translate-y-0.5">{picture}</div>
    <div className="min-w-0 px-0.5">
      <div className="flex min-w-0 items-center gap-2">
        <button
          type="button"
          onClick={onOpen}
          aria-label={openLabel}
          className={cx(
            'min-w-0 truncate rounded-md text-left text-[15px] font-semibold text-[var(--ds-ink)] coarse:min-h-11',
            FOCUS_RING,
            wholeCard && "after:absolute after:inset-0 after:rounded-xl after:content-['']"
          )}
        >
          {title}
        </button>
        {mark && <span className="shrink-0">{mark}</span>}
      </div>
      {lines && <div className="mt-0.5 min-w-0 space-y-0.5 text-[12.5px] leading-snug text-[var(--ds-muted)] [overflow-wrap:anywhere]">{lines}</div>}
    </div>
    {action && <div className="relative flex min-w-0 flex-wrap items-center gap-2 px-0.5">{action}</div>}
  </article>
);

export const FactList: React.FC<{ children: React.ReactNode; label?: string; className?: string }> = ({ children, label, className }) => (
  <div role="group" aria-label={label} className={cx('min-w-0 divide-y divide-[var(--ds-hairline-soft)]', className)}>
    {children}
  </div>
);

/** The value brings its own accessible name (an InlineField's label): the printed label is for the eye. */
export const Fact: React.FC<{ label: string; children: React.ReactNode; hint?: React.ReactNode }> = ({ label, children, hint }) => (
  <div className="grid min-w-0 grid-cols-[6.5rem_minmax(0,1fr)] items-start gap-x-2 py-1">
    <span aria-hidden className="pt-[7px] text-[12.5px] text-[var(--ds-muted)] coarse:pt-3">
      {label}
    </span>
    <div className="min-w-0">
      {children}
      {hint && <p className="px-2 pb-1 text-[11.5px] leading-snug text-[var(--ds-muted)]">{hint}</p>}
    </div>
  </div>
);

/** "1, 2, 4–6": the pages something is on, in book order. */
export const pageRanges = (numbers: readonly number[]): string => {
  const sorted = [...new Set(numbers)].sort((a, b) => a - b);
  const out: string[] = [];
  for (let i = 0; i < sorted.length; i += 1) {
    let end = i;
    while (sorted[end + 1] === sorted[end] + 1) end += 1;
    out.push(end - i >= 2 ? `${sorted[i]}–${sorted[end]}` : sorted.slice(i, end + 1).join(', '));
    i = end;
  }
  return out.join(', ');
};

/** One page as a small picture at the book's own shape; a page not drawn yet is its number on the paper. */
export const PageThumb: React.FC<{ doc: ComicDoc; page: Page; urlFor: StudioController['urlFor']; className?: string }> = ({ doc, page, urlFor, className }) => {
  const asset: AssetRef | undefined = page.render.asset;
  return (
    <span
      className={cx('relative block w-full overflow-hidden rounded-lg border bg-[var(--ds-well)]', asset ? 'border-[var(--ds-hairline)]' : 'border-dashed border-[var(--ds-hairline)]', className)}
      style={{ aspectRatio: String(asset?.w && asset?.h ? asset.w / asset.h : aspectNumber(doc.format.pageAspect)), ...artTint(doc.style.palette, page.id) }}
    >
      {asset ? (
        <Picture asset={asset} urlFor={urlFor} alt="" fit="cover" canRetry={false} />
      ) : (
        <span aria-hidden className="absolute inset-0 grid place-items-center text-[13px] font-medium tabular-nums text-[var(--ds-faint)]">
          {page.n}
        </span>
      )}
    </span>
  );
};

export const PageThumbs: React.FC<{ doc: ComicDoc; pages: readonly Page[]; studio: StudioController; min?: number | string; label: string }> = ({ doc, pages, studio, min = 64, label }) => (
  <PictureWall as="ul" min={min} label={label} className="gap-x-2 gap-y-2.5">
    {pages.map((page) => (
      <li key={page.id} className="min-w-0">
        <button
          type="button"
          onClick={() => studio.openPage(page.id)}
          aria-label={`Open page ${page.n}`}
          title={page.summary || undefined}
          className={cx('block w-full min-w-0 rounded-lg text-left', FOCUS_RING)}
        >
          <PageThumb doc={doc} page={page} urlFor={studio.urlFor} />
          <span aria-hidden className="mt-1 block text-center text-[11.5px] tabular-nums text-[var(--ds-muted)]">
            {page.n}
          </span>
        </button>
      </li>
    ))}
  </PictureWall>
);
