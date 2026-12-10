// The real reader in a phone, a tablet and a desktop frame (dr-eye; docs/features/comic-studio-v4.md § Review my comic).
// Each frame lays the reader out at the device's own size (375 × 667, 820 × 1180, 1440 × 900 CSS px) and scales the
// whole frame to fit its column, so what shows is what that screen shows. Read-only: no share, report, download or
// full screen, and paging or a layout pick in a frame is never remembered (the owner's own place and layout stay).
// Side by side on wide screens; on a phone the frames sit in one swipeable row with a dot per frame.

import React, { useCallback, useRef, useState } from 'react';
import { cn } from '../../../lib/utils';
import type { AssetRef, ComicDoc } from '../../../shared/comic/doc';
import { DEVICE_FRAMES, type DeviceId } from '../../../shared/comic/deviceProof';
import { FOCUS_RING, MUTED, RADIUS_PANEL, SHADOW_SOFT } from '../../chat/studioDesign';
import { useElementSize } from '../board/ui';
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
}

const DeviceFrame: React.FC<FrameProps> = ({ device, doc, urlFor, page, marked }) => {
  const spec = DEVICE_FRAMES[device];
  const [measure, size] = useElementSize<HTMLDivElement>();
  const scale = frameScale(device, size.width);
  return (
    <figure className="m-0 grid min-w-0 content-start gap-1.5" data-device={device} aria-label={`${spec.label}, ${spec.w} by ${spec.h}`}>
      <div ref={measure} className="min-w-0">
        <div
          className={cn('relative overflow-hidden border border-[var(--ds-hairline)] bg-[var(--ds-canvas)]', RADIUS_PANEL, SHADOW_SOFT)}
          style={{ height: Math.round(spec.h * scale), width: Math.round(spec.w * scale) }}
        >
          <div className="absolute left-0 top-0 origin-top-left" style={{ width: spec.w, height: spec.h, transform: `scale(${scale})` }}>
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
}

export const DeviceFrames: React.FC<DeviceFramesProps> = ({ doc, urlFor, page, marked = [], swipe }) => {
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
  const frames = DEVICE_ORDER.map((d) => <DeviceFrame key={d} device={d} doc={doc} urlFor={urlFor} page={page} marked={marked.includes(d)} />);
  if (!swipe) return <div className="grid min-w-0 grid-cols-[minmax(0,0.6fr)_minmax(0,1fr)_minmax(0,1.6fr)] items-start gap-4" data-testid="device-frames">{frames}</div>;
  return (
    <div className="grid min-w-0 gap-2" data-testid="device-frames">
      <div
        ref={rowRef}
        onScroll={onScroll}
        className="flex min-w-0 snap-x snap-mandatory overflow-x-auto overscroll-x-contain [scrollbar-width:none]"
        aria-roledescription="carousel"
        aria-label="The comic on three screens"
      >
        {frames.map((f, i) => (
          <div key={DEVICE_ORDER[i]} className="w-full min-w-0 shrink-0 snap-center px-1" aria-roledescription="slide" aria-label={`${i + 1} of ${DEVICE_ORDER.length}`}>
            {f}
          </div>
        ))}
      </div>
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
