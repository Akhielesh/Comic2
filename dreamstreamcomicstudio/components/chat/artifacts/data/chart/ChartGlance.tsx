// A chart in a glance: the sentence it says and one drawing of it, without controls. The chart card shows it when it is
// compact; a dashboard and a board of numbers draw their charts with it too.
import React from 'react';
import type { ChartArtifact } from '../../../../../apiTypes';
import { cn } from '../../../../../lib/utils';
import { WIDGET_BODY, WIDGET_LABEL, WIDGET_LEAD, WIDGET_MEASURE } from '../../../studioDesign';
import { LinkGroup, useWidgetView } from '../../kit';
import { BarRows, type BarRow } from '../BarRows';
import { formatDatum, percentText } from '../figures';
import { OriginLine } from '../Origin';
import { Dots } from './Dots';
import { against, bySize, gapsOf, placeName, tellChart, type ChartModel, type Serie, type View } from './model';
import { PartsBar, partsOf } from './Parts';
import { Plot } from './Plot';

const NONE: ReadonlySet<number> = new Set();
const GLANCE = 4;

/** The names of a chart as rows of bars, in the order given. */
export const rowsOf = (chart: ChartModel, series: readonly Serie[], order: readonly number[], view: View, base: number | null): BarRow[] =>
  order.map((i) => {
    const say = (v: number) => formatDatum(v, chart.unit);
    const row: BarRow = { id: `place:${i}`, name: placeName(chart, i) };
    if (series.length === 1) {
      const v = series[0].values[i];
      const note = base !== null && base !== i && Number.isFinite(v) ? `${against(v, series[0].values[base], chart.unit)}` : undefined;
      return { ...row, value: Number.isFinite(v) ? v : null, text: Number.isFinite(v) ? say(v) : 'No figure', color: series[0].color, note: note || undefined };
    }
    const sum = series.reduce((a, s) => a + (Number.isFinite(s.values[i]) ? s.values[i] : 0), 0);
    const parts = series.map((s) => {
      const v = s.values[i];
      const ok = Number.isFinite(v);
      return { name: s.name, color: s.color, value: !ok ? null : view === 'share' ? (sum ? (v / sum) * 100 : 0) : v, text: ok ? say(v) : 'No figure' };
    });
    if (view === 'stacked') return { ...row, parts, piled: true, text: say(Number(sum.toPrecision(12))) };
    if (view === 'share') {
      const lead = parts.reduce((a, b) => ((b.value ?? 0) > (a.value ?? 0) ? b : a));
      return { ...row, parts, piled: true, text: sum ? `${percentText(lead.value ?? 0)} ${lead.name}` : 'No figure' };
    }
    return { ...row, parts };
  });

export const reach = (rows: readonly BarRow[]): [number, number] => {
  const values = rows.flatMap((r) => (r.piled ? [(r.parts ?? []).reduce((a, p) => a + (p.value ?? 0), 0)] : r.parts ? r.parts.map((p) => p.value ?? 0) : [r.value ?? 0]));
  return [Math.min(0, ...values), Math.max(0, ...values)];
};

/** What each colour is, as plain words: the rows below carry the figures. */
export const Names: React.FC<{ chart: ChartModel }> = ({ chart }) => (
  <ul className="m-0 mb-2 flex list-none flex-wrap gap-x-4 gap-y-0.5 p-0">
    {chart.series.map((s) => (
      <li key={s.index} className={cn('inline-flex min-w-0 items-center gap-1.5', WIDGET_LABEL)}>
        <span aria-hidden="true" className="size-2.5 shrink-0 rounded-[2px]" style={{ background: s.color }} />
        <span className="min-w-0 truncate">{s.name}</span>
      </li>
    ))}
  </ul>
);

/** Takes a series away or brings it back. The last one stays: an empty plot answers nothing. */
export const flip = (prev: ReadonlySet<number>, i: number, count: number): ReadonlySet<number> => {
  const next = new Set(prev);
  if (!next.delete(i) && next.size < count - 1) next.add(i);
  return next;
};

export const ChartGlance: React.FC<{
  data: ChartArtifact;
  chart: ChartModel;
  palette: readonly string[];
  /** Inside another card, which says where its figures come from itself. */
  bare?: boolean;
}> = ({ data, chart, palette, bare = false }) => {
  const [hidden, setHidden] = useWidgetView<ReadonlySet<number>>(bare ? `hidden:${data.title ?? ''}` : 'hidden', NONE);
  const shown = chart.series.filter((s) => !hidden.has(s.index));
  const say = tellChart(chart, shown);
  const label = data.title || say;
  const order = bySize(chart, shown).filter((i) => shown.some((s) => Number.isFinite(s.values[i])));
  const most = shown.length > 1 ? GLANCE + 1 : GLANCE + 2;
  const few = order.slice(0, order.length <= most ? most : GLANCE);
  const names = chart.axis === 'names' && !chart.parts;
  const rows = names ? rowsOf(chart, shown.slice(0, 3), few, chart.first === 'stacked' ? 'stacked' : 'bars', null) : [];
  const [low, high] = reach(rows);
  const cut = names && order.length > few.length ? `The ${few.length} largest of ${order.length}` : '';
  const notes = [cut, chart.first === 'dots' && data.xLabel && data.yLabel && `${data.yLabel} upwards, ${data.xLabel.charAt(0).toLowerCase()}${data.xLabel.slice(1)} along the bottom`, shown.length > 3 && names && `Three of ${shown.length} series`, gapsOf(chart, shown)].filter(Boolean) as string[];
  return (
    <LinkGroup>
      {say ? <p className={cn(data.title || bare ? cn('m-0', WIDGET_BODY) : WIDGET_LEAD, WIDGET_MEASURE)}>{say}</p> : null}
      <div className="mt-2">
        {chart.parts ? (
          <PartsBar parts={partsOf(chart, palette)} label={label} />
        ) : names ? (
          <>
            {chart.series.length > 1 ? <Names chart={{ ...chart, series: shown.slice(0, 3) }} /> : null}
            <BarRows rows={rows} label={label} low={low} high={high} thick={chart.series.length > 1 && !rows[0]?.piled ? 7 : 10} />
          </>
        ) : chart.first === 'dots' ? (
          <Dots chart={chart} hidden={hidden} label={label} small xLabel={data.xLabel} yLabel={data.yLabel} />
        ) : (
          <Plot chart={chart} view={chart.first === 'line' || chart.first === 'stacked' ? chart.first : chart.views.includes('bars') ? 'bars' : 'line'} hidden={hidden} onToggle={(i) => setHidden((prev) => flip(prev, i, chart.series.length))} label={label} small />
        )}
      </div>
      {bare && !notes.length ? null : <OriginLine className="mt-1.5" origin={bare ? undefined : data.source} bare={bare} notes={notes} />}
    </LinkGroup>
  );
};

