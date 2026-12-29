import React, { memo, useRef } from 'react';
import { cn } from '../../../lib/utils';
import { Badge } from '../../ds/Badge';
import { Skeleton } from '../../ds/Skeleton';
import { ArtifactBoundary } from '../artifacts/ArtifactBoundary';
import { DensityProvider } from '../artifacts/kit';
import { FADE_IN, FOCUS_RING, HAIRLINE, INK, LIFT, MUTED, RADIUS_PANEL, SHADOW_SOFT, TRANSITION, TWO_LINE_TEXT } from '../studioDesign';
import { useNear } from './nearViewport';
import type { WallItem } from './wallItems';

/** The width a widget is drawn at before it is scaled to the tile: a phone-sized chat card. */
export const DEMO_WIDTH = 400;
/** The height of a tile's picture, in px. Fixed, so nothing moves when a widget arrives or leaves. */
export const TILE_PICTURE = 184;

interface WidgetTileProps {
  item: WallItem;
  /** The tile's width over DEMO_WIDTH. */
  scale: number;
  onOpen: (item: WallItem) => void;
}

// The widget is a picture here: it is live, but `inert`, so its buttons take no focus and no taps. The whole tile is
// one button that opens the detail view, where the widget works.
export const WidgetTile = memo(function WidgetTile({ item, scale, onOpen }: WidgetTileProps) {
  const ref = useRef<HTMLElement>(null);
  const near = useNear(ref);
  return (
    <article
      ref={ref}
      data-widget-tile={item.id}
      data-widget-tile-ready={near ? '' : undefined}
      className={cn('group relative isolate flex h-full min-w-0 flex-col overflow-hidden bg-[var(--ds-surface)]', RADIUS_PANEL, HAIRLINE, SHADOW_SOFT, LIFT)}
    >
      <div className="relative overflow-hidden border-b border-[var(--ds-hairline-soft)] bg-[var(--ds-canvas)]" style={{ height: TILE_PICTURE }}>
        {near ? (
          <div
            inert
            aria-hidden="true"
            className={cn('absolute left-0 top-0 flex origin-top-left flex-col overflow-hidden p-3 [contain:strict] [mask-image:linear-gradient(to_bottom,black_78%,transparent)]', FADE_IN)}
            style={{ width: DEMO_WIDTH, height: TILE_PICTURE / scale, transform: `scale(${scale})` }}
          >
            {/* Auto margins centre a short widget and leave a tall one starting at its top. */}
            <div className="my-auto min-w-0 shrink-0">
              <ArtifactBoundary label={item.type}>
                <DensityProvider value="detailed">{item.node}</DensityProvider>
              </ArtifactBoundary>
            </div>
          </div>
        ) : (
          <div className="flex h-full flex-col gap-2 p-3" aria-hidden="true">
            <Skeleton className="h-4 w-1/3" />
            <Skeleton className="min-h-0 w-full flex-1" />
          </div>
        )}
        <Badge variant="outline" className="absolute bottom-2 right-2 bg-[var(--ds-surface)]">Sample</Badge>
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5 px-3 py-2.5">
        <h3 className={cn('m-0 truncate text-[13px] font-semibold leading-5', INK)}>{item.label}</h3>
        <p className={cn('m-0 text-[12px] leading-4', TWO_LINE_TEXT, MUTED, TRANSITION, 'can-hover:group-hover:text-[var(--ds-ink)]')}>
          {item.prompt ? `“${item.prompt}”` : item.line}
        </p>
      </div>
      <button type="button" onClick={() => onOpen(item)} aria-label={`Open ${item.label}`} className={cn('absolute inset-0 cursor-pointer', RADIUS_PANEL, FOCUS_RING, '-outline-offset-2')} />
    </article>
  );
});
