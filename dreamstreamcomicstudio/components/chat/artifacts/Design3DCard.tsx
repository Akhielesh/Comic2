import React, { lazy, Suspense, useMemo } from 'react';
import { Box } from 'lucide-react';
import type { Design3DArtifact } from '../../../apiTypes';
import { normalizeDesignData } from '../../../shared/design3d/normalize';
import { cn } from '../../../lib/utils';
import { reportLevel } from '../../../shared/design3d/engines';
import { CHART_PLOT_BG, CHIP, CHIP_VARIANT, RADIUS_CONTROL } from '../studioDesign';
import { Surface, SurfaceSubtitle, SurfaceTitle, useCompact } from './kit';
import { IsoPreview } from './design3d/IsoPreview';
import { useDesignSummary } from './design3d/useDesignSummary';
import { LEVEL_WORD, LevelIcon } from './design3d/uiLevels';
import { leadingReports } from './design3d/uiModel';

// A physical object the chat model designed with `build_3d_design` (server: ai/tools/design3d.ts), as named
// parts in the 3D design language (shared/design3d). The card solves the design itself (placement, sizes,
// mass) and runs the engines (shared/design3d/engines: mechanics, electricity, flight, aerodynamics, structure,
// water, heat) on it, so what it shows never
// depends on numbers a model wrote. The person turns it, pulls it apart, switches looks (hologram, solid,
// x-ray, blueprint), picks a part to read about it, ask about it or change it, and downloads it for a 3D
// printer. Later messages change the same design part by part: the page sends the newest design back with each
// turn (services/chatDesign3d.ts), and the parts a version changed are marked.
//
// The 3D library loads only when a card comes into view, and only one card is live at a time; every other
// state (the small view, a browser with no 3D) draws the same design as a flat picture. The small view is that
// picture with the key figures, one mark per engine and the worst thing any engine found.

// The interface around the stage (tools, filters, reports, the heads-up layer and its stylesheet) is its own chunk:
// a chat that never shows a full design card never downloads it, and it stays out of the first-load CSS.
const Design3DWorkspace = lazy(() => import('./design3d/Design3DWorkspace').then((m) => ({ default: m.Design3DWorkspace })));

const ESTIMATE = 'Sizes, mass and checks are estimates from simple shapes and the figures given. Check a design before you build from it.';

const Body: React.FC<{ data: Design3DArtifact; compact: boolean }> = ({ data, compact }) => {
  const summary = useDesignSummary(data);
  const header = (
    <span className="flex min-w-0 items-center gap-2">
      <span className={cn('flex h-7 w-7 shrink-0 items-center justify-center bg-[var(--ds-well-strong)] text-[var(--ds-ink)]', RADIUS_CONTROL)}>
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
      {summary.solved.parts.length} part{summary.solved.parts.length === 1 ? '' : 's'}
    </span>
  );

  if (compact) {
    return (
      <Surface header={header} right={meta}>
        <div className="min-w-0 space-y-2 border-t border-[var(--ds-hairline-soft)] px-3 py-2">
          <div className={cn('h-36 border border-[var(--ds-hairline)] p-2', RADIUS_CONTROL, CHART_PLOT_BG)}>
            <IsoPreview solved={summary.solved} label={`Drawing of ${data.title}`} />
          </div>
          <dl className="flex min-w-0 flex-wrap gap-x-4 gap-y-1 text-[12px] leading-5">
            <div className="min-w-0">
              <dt className="text-[11px] leading-4 text-[var(--ds-muted)]">Size</dt>
              <dd className="tabular-nums text-[var(--ds-ink)] [overflow-wrap:anywhere]">{summary.size}</dd>
            </div>
            <div className="min-w-0">
              <dt className="text-[11px] leading-4 text-[var(--ds-muted)]">Mass</dt>
              <dd className="tabular-nums text-[var(--ds-ink)] [overflow-wrap:anywhere]">about {summary.mass}</dd>
            </div>
            <div className="min-w-0">
              <dt className="text-[11px] leading-4 text-[var(--ds-muted)]">Version</dt>
              <dd className="tabular-nums text-[var(--ds-ink)]">{data.version}</dd>
            </div>
          </dl>
          {summary.reports.length > 0 && (
            <ul aria-label="Checks" className="flex min-w-0 flex-wrap gap-x-3 gap-y-0.5 text-[12px] leading-5 text-[var(--ds-ink)]">
              {leadingReports(summary.reports).map((r) => (
                <li key={r.id} className="flex min-w-0 items-center gap-1">
                  <LevelIcon level={reportLevel(r)} className="size-3.5" />
                  <span className="min-w-0 truncate">{r.label}</span>
                  <span className="sr-only">: {LEVEL_WORD[reportLevel(r)]}</span>
                </li>
              ))}
            </ul>
          )}
          {summary.worst && (
            <p className="flex items-start gap-1.5 text-[12px] leading-5 text-[var(--ds-ink)]">
              <LevelIcon level={summary.worst.level} className="mt-0.5" />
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
        <Suspense
          fallback={
            // The flat drawing in the stage's own box, so nothing jumps when the interface arrives.
            <div className={cn('h-[18rem] border border-[var(--ds-hairline)] p-3', RADIUS_CONTROL, CHART_PLOT_BG)}>
              <IsoPreview solved={summary.solved} label={`Drawing of ${data.title}`} />
            </div>
          }
        >
          <Design3DWorkspace data={data} summary={summary} layout="card" />
        </Suspense>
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
