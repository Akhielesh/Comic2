// The charts of a sheet, drawn with the app's own where the file puts them: on the cells. Pressed, one opens larger, with
// everything the chart card can do. Loaded when a sheet has a chart.
import React, { useMemo, useState } from 'react';
import type { ChartArtifact } from '../../../apiTypes';
import type { SheetChart } from '../../../packages/platform-read/src/contract';
import { cn } from '../../../lib/utils';
import { ChartCard } from '../../chat/artifacts/ChartCard';
import { BarPlot, MultiLineChart, PiePlot, resolveTheme, ScatterPlot, type PlotLine } from '../../chat/artifacts/kit';
import { CHART_PLOT_BG, CLIP_TEXT, INK, MUTED, RADIUS_CONTROL } from '../../chat/studioDesign';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../../ds/Dialog';
import { IconButton } from '../../ds/IconButton';
import { Icon } from '../../icons';
import type { Layout } from './layout';

const short = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2, notation: 'compact' });
const full = new Intl.NumberFormat('en-US', { maximumFractionDigits: 4 });
const write = (n: number): string => (Math.abs(n) >= 100_000 ? short.format(n) : full.format(n));
const num = (v: number | null | undefined): number => (v === null || v === undefined ? NaN : v);

const asCard = (chart: SheetChart, source: string): ChartArtifact =>
  ({
    variant: chart.as === 'pie' ? 'pie' : chart.as === 'scatter' ? 'scatter' : chart.as === 'line' ? 'line' : chart.as === 'area' ? 'area' : chart.stacked ? 'stacked-bar' : chart.series.length > 1 ? 'grouped-bar' : 'bar',
    source: { name: source },
    series: chart.series.map((s) => ({
      name: s.name,
      points: s.values.flatMap((y, i) => (y === null ? [] : [{ x: chart.as === 'scatter' ? (s.x?.[i] ?? i + 1) : (chart.labels[i] ?? `${i + 1}`), y }]))
    }))
  }) as ChartArtifact;

const Plot: React.FC<{ chart: SheetChart; label: string; height: number }> = ({ chart, label, height }) => {
  const [focus, setFocus] = useState<number | null>(null);
  const colours = useMemo(() => resolveTheme({ palette: 'brand' }).series, []);
  const count = Math.max(chart.labels.length, ...chart.series.map((s) => s.values.length));
  const labels = Array.from({ length: count }, (_, i) => chart.labels[i] ?? `${i + 1}`);
  const lines: PlotLine[] = chart.series.map((s, i) => ({ name: s.name || `Series ${i + 1}`, color: colours[i % colours.length], values: labels.map((_, k) => num(s.values[k])) }));
  if (chart.as === 'pie') {
    const values = chart.series[0]?.values ?? [];
    return <PiePlot className="mx-auto h-full" label={label} focus={focus} onFocus={setFocus} onPick={setFocus} formatValue={write} slices={values.map((v, i) => ({ name: labels[i], value: Math.max(0, v ?? 0), color: colours[i % colours.length] }))} />;
  }
  if (chart.as === 'scatter') return <ScatterPlot label={label} height={height} showAxis formatX={write} formatValue={write} series={chart.series.map((s, i) => ({ name: s.name, color: colours[i % colours.length], points: s.values.flatMap((y, k) => (y === null ? [] : [{ x: s.x?.[k] ?? k + 1, y }])) }))} />;
  if (chart.as === 'line' || chart.as === 'area') return <MultiLineChart lines={lines} labels={labels} label={label} area={chart.as === 'area'} height={height} showAxis formatValue={write} formatTick={write} />;
  return <BarPlot lines={lines} labels={labels} label={label} stacked={Boolean(chart.stacked)} height={height} showAxis formatValue={write} />;
};

export interface SheetChartsProps {
  layout: Layout;
  /** The file they are in, named as where the figures come from. */
  file: string;
  /** From where the pane they lie in begins, in the sheet. */
  above: number;
  before: number;
  /** Lines in view: a chart far away is not drawn. */
  near: { first: number; last: number };
}

const SheetCharts: React.FC<SheetChartsProps> = ({ layout, file, above, before, near }) => {
  const [open, setOpen] = useState<number | null>(null);
  const { rows, columns, charts, zoom } = layout;
  const chosen = open === null ? undefined : charts[open];
  const nameOf = (chart: SheetChart, i: number): string => chart.title?.trim() || (chart.series.length === 1 && chart.series[0].name) || `Chart ${i + 1}`;
  return (
    <>
      {charts.map((chart, i) => {
        const last = { row: chart.to?.row ?? chart.at.row + 15, column: chart.to?.column ?? chart.at.column + 7 };
        if (last.row < near.first || chart.at.row > near.last) return null;
        const width = Math.max(180 * zoom, columns.start(last.column + (chart.to ? 0 : 1)) - columns.start(chart.at.column));
        const height = Math.max(140 * zoom, rows.start(last.row + (chart.to ? 0 : 1)) - rows.start(chart.at.row));
        const title = nameOf(chart, i);
        const many = chart.as === 'pie' ? chart.labels.length : chart.series.length;
        const colours = resolveTheme({ palette: 'brand' }).series;
        const names = chart.as === 'pie' ? chart.labels : chart.series.map((s, k) => s.name || `Series ${k + 1}`);
        return (
          <section
            key={i}
            data-sheet-over=""
            aria-label={`Chart: ${title}`}
            className={cn('sheet-chart flex flex-col overflow-hidden border border-[var(--ds-hairline)] p-3 shadow-[shadow:var(--ds-shadow-soft)]', CHART_PLOT_BG, RADIUS_CONTROL)}
            style={{ insetInlineStart: columns.start(chart.at.column) - before, top: rows.start(chart.at.row) - above, width, height, cursor: 'default', whiteSpace: 'normal' }}
          >
            {/* The button may be larger than its line under a finger; the plot keeps its place. */}
            <div className="relative flex h-7 shrink-0 items-center pe-9">
              <h3 dir="auto" className={cn('m-0 flex-1 text-[length:var(--ds-text-sm)] font-semibold', INK, CLIP_TEXT)}>{title}</h3>
              <IconButton label={`Open ${title} larger`} size="sm" className="absolute end-0 top-1/2 -translate-y-1/2" onClick={() => setOpen(i)}><Icon name="expand" className="size-4" /></IconButton>
            </div>
            <div className="min-h-0 flex-1"><Plot chart={chart} label={title} height={Math.max(60, height - 28 - 24 - (many > 1 ? 24 : 0))} /></div>
            {many > 1 ? (
              <ul className="m-0 flex max-h-10 shrink-0 list-none flex-wrap gap-x-3 gap-y-0.5 overflow-hidden p-0 pt-1.5">
                {names.slice(0, 12).map((n, k) => <li key={k} className={cn('flex max-w-full items-center gap-1.5 text-[length:var(--ds-text-xs)] leading-4', MUTED)}><span aria-hidden="true" className="size-2 shrink-0 rounded-full" style={{ background: colours[k % colours.length] }} /><span dir="auto" className="truncate">{n}</span></li>)}
              </ul>
            ) : null}
          </section>
        );
      })}
      <Dialog open={Boolean(chosen)} onOpenChange={(on) => (on ? undefined : setOpen(null))}>
        {chosen && open !== null ? (
          <DialogContent size="lg">
            <DialogHeader>
              <DialogTitle>{nameOf(chosen, open)}</DialogTitle>
              <DialogDescription className="sr-only">The chart from this sheet, larger, with other ways to look at it</DialogDescription>
            </DialogHeader>
            <ChartCard data={asCard(chosen, `${file}, ${layout.sheet.name}`)} />
          </DialogContent>
        ) : null}
      </Dialog>
    </>
  );
};
export default SheetCharts;
