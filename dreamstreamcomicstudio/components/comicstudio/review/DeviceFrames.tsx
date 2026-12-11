// The real reader in a phone, a tablet and a desktop frame (dr-eye; docs/features/comic-studio-v4.md § Review my comic).
// Each frame lays the reader out at the device's own size (375 × 667, 820 × 1180, 1440 × 900 CSS px) and scales the
// whole frame to fit its column, so what shows is what that screen shows. Read-only: no share, report, download or
// full screen, and paging or a layout pick in a frame is never remembered (the owner's own place and layout stay).
// Side by side on wide screens; on a phone the frames sit in one swipeable row with a dot per frame.
//
// On a touch screen a frame drawn smaller than its device (every frame on a phone or a tablet) is a still picture
// (inert): its reader's own buttons would be smaller than a finger there. The page stepper under the frames turns
// all three screens together, with 44 px targets, on every screen.

import React, { useCallback, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { cn } from '../../../lib/utils';
import type { AssetRef, ComicDoc } from '../../../shared/comic/doc';
import { DEVICE_FRAMES, type DeviceId } from '../../../shared/comic/deviceProof';
import { FOCUS_RING, MUTED, RADIUS_PANEL, SHADOW_SOFT } from '../../chat/studioDesign';
import { IconButton, useElementSize } from '../board/ui';
import { useFormFactor } from '../mobile/useFormFactor';
import { ComicReaderView } from '../reader/ComicReaderView';

export const DEVICE_ORDER: readonly DeviceId[] = ['phone', 'tablet', 'desktop'];

/** The scale a device frame is drawn at in a column `width` px wide (never above 1, never below a sliver). */
export const frameScale = (device: DeviceId, width: number): number => {
  const w = DEVICE_FRAMES[device].w;
  if (!(width > 0)) return 0.25;
  return Math.max(0.12, Math.min(1, width / w));
};

interface FrameProps {
  device: DeviceId;
  doc: ComicDoc;
  urlFor: (asset?: AssetRef | string | null, opts?: { width?: number }) => string | undefined;
  /** The page every frame opens on (0 = the cover); a change re-opens them there. */
  page: number;
  /** Devices a note marks (the frame says so in its caption). */
  marked?: boolean;
  /** A touch screen: a frame drawn smaller than its device is a still picture (its reader's buttons would be too small). */
  coarse: boolean;
}

/** A frame is a still picture on a touch screen when it is drawn smaller than its device. */
export const frameIsStill = (coarse: boolean, scale: number): boolean => coarse && scale < 1;

const DeviceFrame: React.FC<FrameProps> = ({ device, doc, urlFor, page, marked, coarse }) => {
  const spec = DEVICE_FRAMES[device];
  const [measure, size] = useElementSize<HTMLDivElement>();
  const scale = frameScale(device, size.width);
  const still = frameIsStill(coarse, scale);
  return (
    <figure className="m-0 grid min-w-0 content-start gap-1.5" data-device={device} aria-label={`${spec.label}, ${spec.w} by ${spec.h}`}>
      <div ref={measure} className="min-w-0">
        <div
          className={cn('relative overflow-hidden border border-[var(--ds-hairline)] bg-[var(--ds-canvas)]', RADIUS_PANEL, SHADOW_SOFT)}
          style={{ height: Math.round(spec.h * scale), width: Math.round(spec.w * scale) }}
        >
          <div
            className="absolute left-0 top-0 origin-top-left"
            style={{ width: spec.w, height: spec.h, transform: `scale(${scale})` }}
            inert={still || undefined}
            data-frame-still={still || undefined}
          >
            <ComicReaderView
              key={`${device}-${page}`}
              doc={doc}
              urlFor={urlFor}
              initialPage={page}
              autoFocus={false}
              zoomable={false}
              chrome="docked"
              fullscreenControl={false}
              rememberReading={false}
              layout={device === 'phone' ? 'single' : 'auto'}
              className="h-full w-full"
            />
          </div>
        </div>
      </div>
      <figcaption className={cn('flex items-center gap-1.5 text-[12px]', MUTED)}>
        <span className="font-medium text-[var(--ds-ink)]">{spec.label}</span>
        <span className="tabular-nums">
          {spec.w} × {spec.h}
        </span>
        {marked ? <span>· a note is about this screen</span> : null}
      </figcaption>
    </figure>
  );
};

export interface DeviceFramesProps {
  doc: ComicDoc;
  urlFor: FrameProps['urlFor'];
  page: number;
  /** The frames the shown note is about. */
  marked?: readonly DeviceId[];
  /** One swipeable row with dots (a phone) instead of the frames side by side. */
  swipe: boolean;
  /** Turn every frame to another page (0 = the cover): the stepper under the frames. */
  onPage?: (page: number) => void;
}

/** What the stepper says: the cover, or the page among the comic's pages. */
export const framePageLabel = (page: number, pages: number): string => (page <= 0 ? 'Cover' : `Page ${Math.min(page, pages)} of ${pages}`);

/** One stepper under the frames: it turns all three screens together (44 px targets on every screen). */
const PageStepper: React.FC<{ page: number; pages: number; onPage: (page: number) => void }> = ({ page, pages, onPage }) => (
  <div className="flex min-w-0 items-center justify-center gap-1" role="group" aria-label="Page on all three screens" data-testid="frame-pages">
    <IconButton label="Previous page on all three screens" disabled={page <= 0} onClick={() => onPage(Math.max(0, page - 1))}>
      <ChevronLeft className="h-4 w-4" aria-hidden />
    </IconButton>
    <span className={cn('min-w-[7.5rem] text-center text-[12px] tabular-nums', MUTED)} aria-live="polite">
      {framePageLabel(page, pages)}
    </span>
    <IconButton label="Next page on all three screens" disabled={page >= pages} onClick={() => onPage(Math.min(pages, page + 1))}>
      <ChevronRight className="h-4 w-4" aria-hidden />
    </IconButton>
  </div>
);

export const DeviceFrames: React.FC<DeviceFramesProps> = ({ doc, urlFor, page, marked = [], swipe, onPage }) => {
  const coarse = useFormFactor().coarse;
  const pages = doc.pages.length;
  const stepper = onPage && pages > 0 ? <PageStepper page={page} pages={pages} onPage={onPage} /> : null;
  const rowRef = useRef<HTMLDivElement>(null);
  const [current, setCurrent] = useState(0);
  const onScroll = useCallback(() => {
    const row = rowRef.current;
    if (!row || !row.clientWidth) return;
    setCurrent(Math.max(0, Math.min(DEVICE_ORDER.length - 1, Math.round(row.scrollLeft / row.clientWidth))));
  }, []);
  const goTo = (i: number) => {
    const row = rowRef.current;
    const reduce = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    row?.scrollTo({ left: i * row.clientWidth, behavior: reduce ? 'auto' : 'smooth' });
    setCurrent(i);
  };
  const frames = DEVICE_ORDER.map((d) => <DeviceFrame key={d} device={d} doc={doc} urlFor={urlFor} page={page} marked={marked.includes(d)} coarse={coarse} />);
  if (!swipe) {
    return (
      <div className="grid min-w-0 gap-2" data-testid="device-frames">
        <div className="grid min-w-0 grid-cols-[minmax(0,0.6fr)_minmax(0,1fr)_minmax(0,1.6fr)] items-start gap-4">{frames}</div>
        {stepper}
      </div>
    );
  }
  return (
    <div className="grid min-w-0 gap-2" data-testid="device-frames">
      <div
        ref={rowRef}
        onScroll={onScroll}
        // The row itself takes focus (arrow keys scroll it): on a touch screen its frames are still pictures, so nothing
        // inside it is focusable (WAI-ARIA carousel: a labelled region).
        role="region"
        tabIndex={0}
        className={cn('flex min-w-0 snap-x snap-mandatory overflow-x-auto overscroll-x-contain rounded-[var(--ds-radius-sm)] [scrollbar-width:none]', FOCUS_RING)}
        aria-roledescription="carousel"
        aria-label="The comic on three screens"
      >
        {frames.map((f, i) => (
          <div key={DEVICE_ORDER[i]} className="w-full min-w-0 shrink-0 snap-center px-1" aria-roledescription="slide" aria-label={`${i + 1} of ${DEVICE_ORDER.length}`}>
            {f}
          </div>
        ))}
      </div>
      {stepper}
      <div className="flex justify-center gap-1" role="group" aria-label="Screens">
        {DEVICE_ORDER.map((d, i) => (
          <button
            key={d}
            type="button"
            onClick={() => goTo(i)}
            aria-label={`Show the ${DEVICE_FRAMES[d].label.toLowerCase()}`}
            aria-current={current === i ? 'true' : undefined}
            className={cn('grid h-11 w-11 place-items-center rounded-full', FOCUS_RING)}
          >
            <span aria-hidden className={cn('block h-2 w-2 rounded-full', current === i ? 'bg-[var(--ds-ink)]' : 'bg-[var(--ds-hairline)]')} />
          </button>
        ))}
      </div>
    </div>
  );
};

export default DeviceFrames;
