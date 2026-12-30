import React, { useMemo } from 'react';
import { Box, CircleAlert, TriangleAlert } from 'lucide-react';
import type { Design3DArtifact } from '../../../apiTypes';
import { normalizeDesignData } from '../../../shared/design3d/normalize';
import { cn } from '../../../lib/utils';
import { CHART_PLOT_BG, CHIP, CHIP_VARIANT, RADIUS_CONTROL, STATUS_INK } from '../studioDesign';
import { Surface, SurfaceSubtitle, SurfaceTitle, useCompact } from './kit';
import { IsoPreview } from './design3d/IsoPreview';
import { Design3DWorkspace, useDesignSummary } from './design3d/Design3DWorkspace';

// A physical object the chat model designed with `build_3d_design` (server: ai/tools/design3d.ts), as named
// parts in the 3D design language (shared/design3d). The card solves the design itself (placement, sizes,
// mass) and runs the engines (mechanics, electricity, flight, water, heat) on it, so what it shows never
// depends on numbers a model wrote. The person turns it, pulls it apart, switches looks (hologram, solid,
// x-ray, blueprint), picks a part to read about it, ask about it or change it, and downloads it for a 3D
// printer. Later messages change the same design part by part: the page sends the newest design back with each
// turn (services/chatDesign3d.ts), and the parts a version changed are marked.
//
// The 3D library loads only when a card comes into view, and only one card is live at a time; every other
// state (the small view, a browser with no 3D) draws the same design as a flat picture.

const ESTIMATE = 'Sizes, mass and checks are estimates from simple shapes and the figures given. Check a design before you build from it.';

const Body: React.FC<{ data: Design3DArtifact; compact: boolean }> = ({ data, compact }) => {
  const summary = useDesignSummary(data);
  const header = (
    <span className="flex min-w-0 items-center gap-2">
      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--ds-well-strong)] text-[var(--ds-ink)]">
        <Box className="h-4 w-4" aria-hidden />
      </span>
      <span className="min-w-0">
        <SurfaceTitle>{data.title}</SurfaceTitle>
        <SurfaceSubtitle>3D design</SurfaceSubtitle>
      </span>
    </span>
  );
  const meta = (
    <span className={cn(CHIP, CHIP_VARIANT.outline, 'tabular-nums')}>
      {data.parts.length} part{data.parts.length === 1 ? '' : 's'}
    </span>
  );

  if (compact) {
    const Icon = summary.worst?.level === 'fail' ? CircleAlert : TriangleAlert;
    return (
      <Surface header={header} right={meta}>
        <div className="min-w-0 space-y-2 border-t border-[var(--ds-hairline-soft)] px-3 py-2">
          <div className={cn('h-36 border border-[var(--ds-hairline)] p-2', RADIUS_CONTROL, CHART_PLOT_BG)}>
            <IsoPreview solved={summary.solved} label={`Drawing of ${data.title}`} />
          </div>
          <p className="text-[12px] leading-5 tabular-nums text-[var(--ds-muted)]">
            {summary.size}, about {summary.mass}
          </p>
          {summary.worst && (
            <p className="flex items-start gap-1.5 text-[12px] leading-5 text-[var(--ds-ink)]">
              <Icon className={cn('mt-0.5 size-4 shrink-0', STATUS_INK[summary.worst.level === 'fail' ? 'error' : 'attention'])} aria-hidden />
              <span className="min-w-0 line-clamp-2 [overflow-wrap:anywhere]">{summary.worst.text}</span>
            </p>
          )}
        </div>
      </Surface>
    );
  }

  return (
    <Surface header={header} right={meta} footer={<p className="text-[11px] leading-4 text-[var(--ds-muted)]">{ESTIMATE}</p>}>
      <div className="min-w-0 space-y-3 border-t border-[var(--ds-hairline-soft)] px-3 py-3">
        {data.summary && <p className="text-[13px] leading-5 text-[var(--ds-ink)] [overflow-wrap:anywhere]">{data.summary}</p>}
        <Design3DWorkspace data={data} summary={summary} layout="card" />
      </div>
    </Surface>
  );
};

export const Design3DCard: React.FC<{ data: Design3DArtifact }> = ({ data: raw }) => {
  const compact = useCompact();
  // The data is whatever a model wrote: read it through the same gate the server uses before drawing anything.
  const data = useMemo(() => normalizeDesignData(raw), [raw]);
  if (!data) {
    return (
      <Surface header={<SurfaceTitle>3D design</SurfaceTitle>}>
        <p className="px-3 pb-3 text-[12px] text-[var(--ds-muted)]">This design has no parts to show.</p>
      </Surface>
    );
  }
  return <Body data={data} compact={compact} />;
};
