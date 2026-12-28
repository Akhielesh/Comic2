// Gallery demos (Settings → Gallery → Comic Studio) for planning a comic (docs/features/comic-studio-v4.md § Watch the
// plan, § One approval): the Pages tab while the Director paces the story, while it writes page 5 of 8, and as the strip
// over a plan being replaced. Synthetic only: an invented comic; nothing reaches the server.

import React from 'react';
import type { PlanPreviewPage, PlanPreviewPanel } from '../../../shared/comic/events';
import type { ShotType } from '../../../shared/comic/doc';
import type { PlanPreview } from '../types';
import { PlanProgress } from './PlanProgress';

const BEATS = [
  'The tide clock on the harbour wall stops at four, and the sea stops with it.',
  'Ada climbs the frozen tower with a borrowed lantern and finds the great gear cracked.',
  'Inside the clock a child is sitting on the pendulum, holding it still with both hands.',
  'The child will let go only if somebody tells the sea to give the boats back.',
  'Ada rows out over the stopped water and reads eleven names aloud.',
  'One by one the harbour lamps answer her from the dark.',
  'She comes back at dawn with a rope over her shoulder and every boat behind it.',
  'The child lets go. The clock strikes, and the tide comes home.'
];
const G = 0.03;
const row = (y: number, h: number, widths: number[]) => {
  const free = 1 - 2 * G - (widths.length - 1) * G * 0.6;
  const sum = widths.reduce((a, b) => a + b, 0);
  let x = G;
  return widths.map((w) => {
    const box = { x, y, w: (free * w) / sum, h };
    x += box.w + G * 0.6;
    return box;
  });
};
/** Rows of a page as [share of the height, panel widths]. */
const LAYOUTS: [number, number[]][][] = [
  [[3, [1]], [2, [1, 1]]],
  [[2, [3, 2]], [2, [1]], [2, [1, 1]]],
  [[1, [1]]],
  [[2, [1, 1]], [2, [2, 3]]],
  [[2, [1]], [3, [1]], [1.6, [1, 1, 1]]]
];
const SHOTS: ShotType[] = ['establishing', 'medium', 'close_up', 'over_shoulder', 'insert', 'wide'];

/** A page as the writer has just finished it. */
export const previewPage = (n: number): PlanPreviewPage => {
  const layout = LAYOUTS[(n - 1) % LAYOUTS.length];
  const free = 1 - 2 * G - (layout.length - 1) * G * 0.6;
  const sum = layout.reduce((a, [h]) => a + h, 0);
  const panels: PlanPreviewPanel[] = [];
  let y = G;
  for (const [share, widths] of layout) {
    const h = (free * share) / sum;
    for (const box of row(y, h, widths)) panels.push({ n: panels.length + 1, box, shot: SHOTS[(n + panels.length) % SHOTS.length], speech: panels.length % 3, captions: panels.length ? 0 : 1, sfx: 0 });
    y += h + G * 0.6;
  }
  return { n, summary: BEATS[n - 1], panels };
};

const preview = (id: string, over: Partial<PlanPreview>): PlanPreview => ({
  id, phase: 'pages', total: BEATS.length, done: 0, outline: [], pages: {}, startedAt: Date.now() - 34_000, streamIds: [], ...over
});
const written = (count: number) => Object.fromEntries(Array.from({ length: count }, (_, i) => [i + 1, previewPage(i + 1)]));
const outline = BEATS.map((summary, i) => ({ n: i + 1, summary }));

const Caption: React.FC<{ children: React.ReactNode }> = ({ children }) => <figcaption className="text-[11px] font-medium text-[var(--ds-muted)]">{children}</figcaption>;

export function PlanningGallery() {
  const demos = React.useMemo(
    () => ({
      pacing: preview('gl_plan_pacing', { phase: 'outline', total: 4, startedAt: Date.now() }),
      writing: preview('gl_plan_writing', { done: 4, outline, pages: written(4) }),
      replacing: preview('gl_plan_replacing', { done: 6, outline, pages: written(6), startedAt: Date.now() - 71_000 })
    }),
    []
  );
  return (
    <div className="space-y-5" data-slot="planning-gallery">
      <figure className="m-0 space-y-1.5">
        <Caption>Watch the plan: each page’s idea turns into its wireframe, in place, as it is written</Caption>
        <PlanProgress preview={demos.writing} aspect="2:3" />
      </figure>
      <figure className="m-0 space-y-1.5">
        <Caption>The first seconds: the story is being paced, and every page already has its place</Caption>
        <PlanProgress preview={demos.pacing} aspect="2:3" />
      </figure>
      <figure className="m-0 space-y-1.5">
        <Caption>Planning again: a strip over the pages that stay until the new plan is ready</Caption>
        <PlanProgress preview={demos.replacing} aspect="2:3" replacing={8} />
      </figure>
    </div>
  );
}

export default PlanningGallery;
