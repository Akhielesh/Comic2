// One drawn picture on a board page, from its stored file to the screen.
//
//   - It asks for the size it is shown at: the box is measured and the smallest stored size that fills it is picked, so
//     a wall of thumbnails never downloads originals and a large view is not a stretched thumbnail.
//   - What is near loads: a frame starts loading about a screen before it is scrolled to. The browser's own lazy loading
//     only looks ahead of the page's scroller, and the board scrolls inside the page.
//   - What the person has seen stays: a link that ran out or was renewed never blanks a picture that is on screen, and a
//     picture seen before paints at once (live/pictureLinks.ts). A smaller copy stands in while a larger one arrives.
//   - It is shown once it is decoded, over the comic's own colour, never line by line.
//   - A file that cannot be shown says so once, quietly, with Try again. It never shimmers for ever and never claims
//     that nothing was drawn.

import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { RotateCw } from 'lucide-react';
import { variantFor, type AssetRef } from '../../../shared/comic/doc';
import { canServeToOwner } from '../../../shared/comic/safety';
import { ART_PLACEHOLDER, FOCUS_RING } from '../../chat/studioDesign';
import { useImageReveal } from '../../ds/useImageReveal';
import type { StudioController } from '../types';
import { dropFile, fileOf, loadedPicture, noteLoaded, usePictureLinks } from '../live/pictureLinks';
import { cx } from './ui';

// ── Near the screen ──────────────────────────────────────────────────────────

/** The nearest ancestor that scrolls up and down (the board's panel), or null for the page itself. */
const scrollerOf = (el: Element): Element | null => {
  for (let node = el.parentElement; node && node !== document.body; node = node.parentElement) {
    const { overflowY } = getComputedStyle(node);
    if ((overflowY === 'auto' || overflowY === 'scroll') && node.clientHeight > 0) return node;
  }
  return null;
};

interface Watcher {
  io: IntersectionObserver;
  seen: Map<Element, () => void>;
}
const watchers = new WeakMap<object, Watcher>();
const PAGE = {};

/** Runs `onNear` once, when the element is within a screen of its scroller. One observer serves a whole wall. */
const watchNear = (el: Element, onNear: () => void): (() => void) => {
  if (typeof IntersectionObserver === 'undefined') {
    onNear();
    return () => undefined;
  }
  const root = scrollerOf(el);
  const key = root ?? PAGE;
  let watcher = watchers.get(key);
  if (!watcher) {
    const seen = new Map<Element, () => void>();
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const run = seen.get(entry.target);
          seen.delete(entry.target);
          io.unobserve(entry.target);
          run?.();
        }
      },
      { root, rootMargin: '100% 0px' }
    );
    watcher = { io, seen };
    watchers.set(key, watcher);
  }
  watcher.seen.set(el, onNear);
  watcher.io.observe(el);
  const { io, seen } = watcher;
  return () => {
    seen.delete(el);
    io.unobserve(el);
  };
};

// ── Which file, and whether it can be shown ──────────────────────────────────

/** Waits before the same link is tried again here, when nothing hands out a newer one. */
const RELOAD_WAITS_MS = [2_000, 8_000];

export interface PictureSource {
  /** What to put in the <img>: the current link, or the copy already on screen for the same file. */
  src?: string;
  /** Another size of the same picture that is already in memory, shown until `src` is ready. */
  standIn?: string;
  /** Nothing to show and nothing more on its way: say so, with Try again. */
  lost: boolean;
  retry(): void;
  onLoad(img: HTMLImageElement): void;
  onError(): void;
  /** Changes when the same link is to be loaded once more. */
  attempt: number;
}

/**
 * The source of one stored picture. `path` names the picture, `file` the size of it being shown (the path itself for
 * the original), and `url` that file's link now, or undefined while there is none.
 */
export function usePictureSource(path: string | undefined, url: string | undefined, file: string | undefined = path): PictureSource {
  const links = usePictureLinks();
  const key = path ?? '';
  const shown = useRef<{ key: string; url: string } | null>(null);
  /** The link that failed here last, and how often this picture has failed in a row. */
  const [fault, setFault] = useState<string | null>(null);
  const fails = useRef({ key: '', n: 0 });
  if (fails.current.key !== key) fails.current = { key, n: 0 };
  const [attempt, setAttempt] = useState(0);

  const trouble = file ? links?.trouble(file) : undefined;
  const mine = shown.current?.key === key ? shown.current.url : undefined;
  const seen = trouble === 'denied' || !key ? undefined : loadedPicture(key, url);
  // The same file under a newer signature is the picture already on screen: keep it, nothing is downloaded again.
  const kept = trouble === 'denied' ? undefined : (seen?.url ?? (mine && (!url || fileOf(mine) === fileOf(url)) ? mine : undefined));
  const src = kept ?? (trouble === 'denied' ? undefined : url);
  const broken = !!fault && fault === src;
  const spent = fails.current.n > RELOAD_WAITS_MS.length;

  // The link went (it is being renewed) or changed: the one that failed is history.
  useEffect(() => {
    if (fault && fault !== url) setFault(null);
  }, [fault, url]);
  useEffect(() => {
    if (!broken || spent) return undefined;
    const timer = setTimeout(() => {
      setFault(null);
      setAttempt((n) => n + 1);
    }, RELOAD_WAITS_MS[Math.max(0, fails.current.n - 1)]);
    return () => clearTimeout(timer);
  }, [broken, spent]);

  const standIn = useMemo(() => {
    if (!key || !src || trouble === 'denied') return undefined;
    const other = loadedPicture(key);
    return other && other.file !== fileOf(src) ? other.url : undefined;
  }, [key, src, trouble]);

  const onLoad = useCallback(
    (img: HTMLImageElement) => {
      if (!key || !src) return;
      shown.current = { key, url: src };
      fails.current.n = 0;
      noteLoaded(key, img, src);
      setFault(null);
    },
    [key, src]
  );
  const onError = useCallback(() => {
    if (!src) return;
    if (shown.current?.url === src) shown.current = null;
    if (src !== url) {
      // A copy from memory whose link has run out: go back to the current link.
      dropFile(src);
      setAttempt((n) => n + 1);
      return;
    }
    fails.current.n += 1;
    setFault(src);
  }, [src, url]);
  const retry = useCallback(() => {
    fails.current.n = 0;
    setFault(null);
    setAttempt((n) => n + 1);
    if (file) links?.retry([file]);
  }, [file, links]);

  const gaveUp = !!trouble || spent;
  return { src: broken ? undefined : src, standIn, lost: !!key && gaveUp && (broken || !src), retry, onLoad, onError, attempt };
}

/**
 * For a page view that draws its own <img> (its lettering and frames sit on it): the link to draw with. A picture already
 * loaded stays on its own link while a newer one for the same file arrives, or while there is none.
 */
export function useHeldUrl(path: string | undefined, url: string | undefined): { src?: string; loaded(img: HTMLImageElement): void; failed(): boolean } {
  const denied = usePictureLinks()?.trouble(path ?? '') === 'denied';
  const mine = useRef<{ path: string; url: string } | null>(null);
  const last = path && mine.current?.path === path ? mine.current.url : undefined;
  const held = !path || denied ? undefined : (loadedPicture(path, url)?.url ?? (last && (!url || fileOf(last) === fileOf(url)) ? last : undefined));
  const src = held ?? url;
  return {
    src,
    loaded: (img) => {
      if (!path || !src) return;
      mine.current = { path, url: src };
      noteLoaded(path, img, src);
    },
    /** True when only the kept copy failed: the current link is drawn next, and nothing is wrong with it. */
    failed: () => {
      if (!src) return false;
      dropFile(src);
      if (mine.current?.url === src) mine.current = null;
      return src !== url;
    }
  };
}

// ── The image ────────────────────────────────────────────────────────────────

export interface HeldImageProps {
  source: PictureSource;
  alt: string;
  fit?: 'contain' | 'cover';
  /** In the first screen: ahead of everything else in the browser's queue. */
  priority?: boolean;
  /** Only the full-size original exists (the QA image budget counts these). */
  heavy?: boolean;
  /** Try again is offered (default). A picture inside a button shows the state only. */
  canRetry?: boolean;
  /** The <img>'s own look (a rounded corner, a filter). */
  imgClassName?: string;
}

/** Fills its (positioned) box: the comic's colour, then the decoded picture, or the one quiet line when it is lost. */
export const HeldImage: React.FC<HeldImageProps> = ({ source, alt, fit = 'contain', priority, heavy, canRetry = true, imgClassName }) => {
  const { src, standIn, lost, attempt, onLoad, onError, retry } = source;
  const box = useRef<HTMLSpanElement | null>(null);
  const [near, setNear] = useState(false);
  useEffect(() => (box.current ? watchNear(box.current, () => setNear(true)) : undefined), []);
  const reveal = useImageReveal(src ? `${fileOf(src)}#${attempt}` : '', { enabled: !!src });
  const ready = !!src && reveal.shown && reveal.phase !== 'error';
  const layer = cx('absolute inset-0 h-full w-full', fit === 'cover' ? 'object-cover' : 'object-contain', imgClassName);
  const phase = ready || (standIn && !lost) ? 'ready' : lost ? 'lost' : 'wait';
  return (
    <span ref={box} className="absolute inset-0 block" data-pic="" data-picture-phase={phase}>
      {phase === 'wait' && <span className={cx('absolute inset-0', ART_PLACEHOLDER)} {...(src ? { 'aria-hidden': true } : { role: 'img', 'aria-label': `Loading ${alt}` })} />}
      {standIn && !ready && !lost && <img src={standIn} alt="" aria-hidden draggable={false} className={layer} />}
      {src && (
        <img
          key={`${fileOf(src)}#${attempt}`}
          ref={reveal.ref}
          src={src}
          alt={alt}
          // The browser's own lazy loading stays the floor; a frame near the screen is promoted ahead of it.
          loading={near || priority ? 'eager' : 'lazy'}
          fetchPriority={priority ? 'high' : 'auto'}
          decoding="async"
          draggable={false}
          onLoad={(e) => onLoad(e.currentTarget)}
          onError={onError}
          className={cx(layer, 'transition-opacity duration-[var(--ds-motion-medium)] motion-reduce:transition-none', reveal.fromCache && 'transition-none')}
          style={ready ? undefined : { opacity: 0 }}
          {...(heavy ? { 'data-heavy-img': '' } : {})}
        />
      )}
      {lost && <LostPicture alt={alt} onRetry={canRetry ? retry : undefined} />}
    </span>
  );
};

const LostPicture: React.FC<{ alt: string; onRetry?: () => void }> = ({ alt, onRetry }) => (
  <span className="absolute inset-0 grid place-items-center overflow-hidden bg-[var(--ds-well)] p-1.5 text-center text-[var(--ds-muted)] [container-type:size]">
    <span className="flex min-w-0 max-w-full flex-col items-center gap-1">
      <span className="hidden max-w-full text-[12px] leading-snug [@container(min-width:120px)_and_(min-height:72px)]:block">This picture didn’t load.</span>
      {onRetry && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onRetry();
          }}
          aria-label={`Try again: ${alt}`}
          title="Try again"
          className={cx('tap-target pointer-events-auto inline-flex h-7 items-center gap-1 rounded-full px-2 text-[12px] font-medium text-[var(--ds-ink)] can-hover:hover:bg-[var(--ds-hover)]', FOCUS_RING)}
        >
          <RotateCw className="h-3.5 w-3.5" aria-hidden />
          <span className="hidden [@container(min-width:96px)]:inline">Try again</span>
        </button>
      )}
    </span>
  </span>
);

// ── A stored picture at the size it is shown ─────────────────────────────────

/** Before the box has a width (a test, a hidden tab): a card's worth. */
const UNMEASURED_PX = 300;
/** A picture may be shown a little larger than its file before the next size is worth its bytes. */
const UPSCALE_OK = 1.25;

const dpr = (): number => {
  const d = typeof window !== 'undefined' && typeof window.devicePixelRatio === 'number' ? window.devicePixelRatio : 1;
  return Math.min(Math.max(d || 1, 1), 2);
};

/** The stored size for a box this wide. With sizes stored, never the original: the largest of them is a full view. */
export const fileForWidth = (asset: AssetRef, cssWidth: number, ratio = dpr()): { path: string; heavy: boolean } => {
  const pick = variantFor(asset, cssWidth / UPSCALE_OK, ratio);
  if (pick.path !== asset.path) return { path: pick.path, heavy: false };
  const largest = [...(asset.variants ?? [])].filter((v) => v?.path && v.w > 0).sort((a, b) => b.w - a.w)[0];
  if (largest) return { path: largest.path, heavy: false };
  return { path: asset.path, heavy: !(typeof asset.w === 'number' && asset.w > 0 && asset.w <= cssWidth * ratio * 1.5) };
};

/** The width an element is laid out at, read before the first paint. Null until it is mounted. */
export const useBoxWidth = (): [React.RefObject<HTMLSpanElement | null>, number | null] => {
  const ref = useRef<HTMLSpanElement | null>(null);
  const [width, setWidth] = useState<number | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    // In steps, and only ever up: a panel being dragged does not swap files at every pixel.
    const measure = () => {
      const w = Math.ceil(el.getBoundingClientRect().width / 40) * 40;
      setWidth((prev) => (prev === null ? w : Math.max(prev, w)));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width];
};

export interface PictureProps extends Omit<HeldImageProps, 'source' | 'heavy'> {
  asset: AssetRef;
  urlFor: StudioController['urlFor'];
  className?: string;
  /** In a wall of hundreds: its link is not even asked for until it is within a screen of the view. */
  whenNear?: boolean;
}

/** A stored picture filling its positioned box. A blocked one is never asked for: put the safety veil around it. */
export const Picture: React.FC<PictureProps> = ({ asset, urlFor, className, whenNear, ...image }) => {
  const [ref, width] = useBoxWidth();
  const [near, setNear] = useState(!whenNear);
  useEffect(() => (!near && ref.current ? watchNear(ref.current, () => setNear(true)) : undefined), [near, ref]);
  const links = usePictureLinks();
  const allowed = canServeToOwner(asset);
  let file = allowed && near && width !== null ? fileForWidth(asset, width || UNMEASURED_PX) : null;
  // A size that was never stored or is broken: the original is the picture.
  if (file && file.path !== asset.path && links?.trouble(file.path) === 'denied') file = { path: asset.path, heavy: true };
  const url = file ? urlFor(file.path) : undefined;
  const source = usePictureSource(allowed ? asset.path : undefined, url, file?.path);
  return (
    <span ref={ref} className={cx('absolute inset-0 block', className)}>
      {allowed && <HeldImage source={source} heavy={file?.heavy} {...image} />}
    </span>
  );
};
