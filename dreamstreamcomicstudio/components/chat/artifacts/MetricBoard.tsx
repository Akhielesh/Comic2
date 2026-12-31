// A board of numbers (docs/design/widgets.md). In a glance: what moved and what needs a look, then the numbers. In full:
// one row a number, all trails on one width, so they read like a page of a report; a row opens its own chart, and the
// changes can be laid side by side on one scale.
import React, { useMemo } from 'react';
import type { MetricBoardArtifact } from '../../../apiTypes';
import { cn } from '../../../lib/utils';
import { Segmented } from '../../ds/Segmented';
import { Icon } from '../../icons';
import { FOCUS_RING, MUTED, RADIUS_CONTROL, TRANSITION, WIDGET_BODY, WIDGET_CAPTION, WIDGET_LABEL, WIDGET_LEAD, WIDGET_MEASURE, WIDGET_VALUE, WRAP_TEXT } from '../studioDesign';
import { FactList, GlanceGrid, LinkGroup, Sparkline, Surface, SurfaceBody, SurfaceTitle, useCompact, useWidgetView } from './kit';
import { ChartCard } from './ChartCard';
import { BarRows } from './data/BarRows';
import { Change } from './data/Change';
import { TrailPlot } from './data/chart/TrailPlot';
import { percentText } from './data/figures';
import { readMetrics, tellMetrics, trailChart, VERDICT_STATE, VERDICT_WORDS, type Metric } from './data/metricModel';
import { OriginLine } from './data/Origin';
import { fileStem } from './data/saveData';
import { TakeAway } from './data/TakeAway';

const lineInk = (m: Metric): string => (m.verdict === 'good' ? 'var(--ds-success)' : m.verdict === 'bad' ? 'var(--ds-danger-mark)' : 'var(--ds-muted)');

const Goal: React.FC<{ metric: Metric }> = ({ metric: { progress } }) => {
  const share = progress!.value / progress!.max;
  return (
    <span className="flex min-w-0 items-center gap-2">
      <span aria-hidden="true" className="block h-1.5 min-w-8 flex-1 overflow-hidden rounded-full bg-[var(--ds-well-strong)]">
        <span className={cn('block h-full rounded-full bg-[var(--ds-ink)]', TRANSITION)} style={{ width: `${Math.min(1, Math.max(0, share)) * 100}%` }} />
      </span>
      <span className={cn('shrink-0', WIDGET_CAPTION)}>{percentText(share * 100)}</span>
    </span>
  );
};

const MetricRow: React.FC<{ metric: Metric; open: boolean; onOpen?: () => void }> = ({ metric: m, open, onOpen }) => {
  const inside = (
    <>
      <span data-part="name" className={cn('min-w-0', WIDGET_BODY, WRAP_TEXT)}>{m.label}</span>
      <span data-part="trail" className="min-w-0">
        {m.spark.length > 1 ? <span aria-hidden="true" className="block"><Sparkline values={m.spark} color={lineInk(m)} height={28} fill={false} endDot /></span> : m.progress ? <Goal metric={m} /> : null}
      </span>
      <span data-part="value" className={cn('text-end', m.missing ? WIDGET_CAPTION : WIDGET_VALUE)}><bdi>{m.value}</bdi>{m.progress && m.spark.length < 2 ? <span className={cn('font-normal', WIDGET_CAPTION)}>{` of ${m.progress.max.toLocaleString()}`}</span> : null}</span>
      <span data-part="change" className="text-end"><Change metric={m} /></span>
      <span data-part="more" aria-hidden="true" className={cn('flex w-4 justify-end', MUTED)}>{onOpen ? <Icon name="chevron-down" size={16} className={cn(TRANSITION, open && 'rotate-180')} /> : null}</span>
    </>
  );
  const line = 'metric-row border-0 border-t border-solid border-[var(--ds-hairline-soft)] py-2';
  if (!onOpen) return <div className={line}>{inside}</div>;
  return (
    <button type="button" aria-expanded={open} onClick={onOpen} className={cn(line, 'text-start coarse:min-h-11 can-hover:hover:bg-[var(--ds-hover)]', FOCUS_RING, TRANSITION, RADIUS_CONTROL, 'rounded-none')}>
      {inside}
    </button>
  );
};

/** Words for the caption: what a change is measured against, or that nobody said. */
const againstOf = (data: MetricBoardArtifact, metrics: readonly Metric[]): string | false =>
  !metrics.some((m) => m.moved) ? false : data.comparedWith?.trim() ? `Changes are against ${data.comparedWith.trim()}` : 'What the changes are measured against was not said';

export const MetricBoard: React.FC<{ data: MetricBoardArtifact }> = ({ data }) => {
  const compact = useCompact();
  const metrics = useMemo(() => readMetrics(data), [data]);
  if (!metrics.length) return null;
  return compact ? <Glance data={data} metrics={metrics} /> : <Full data={data} metrics={metrics} />;
};

const MOST = 8;
const Glance: React.FC<{ data: MetricBoardArtifact; metrics: Metric[] }> = ({ data, metrics }) => {
  const own = metrics.filter((m) => !m.chart);
  // A board of nothing but charts answers with its first one, which has a glance of its own.
  if (!own.length) return <ChartCard data={{ title: data.title, ...metrics[0].chart! }} />;
  const say = tellMetrics(own);
  const shown = own.slice(0, MOST);
  const more = metrics.length - shown.length;
  const words = shown.some((m) => !m.counts && m.value.length > 12);
  return (
    <Surface tone="plain">
      <SurfaceBody className="pt-[var(--widget-pad)]">
        {data.title ? <SurfaceTitle>{data.title}</SurfaceTitle> : null}
        {say ? <p className={cn(data.title ? cn('m-0', WIDGET_BODY) : WIDGET_LEAD, WIDGET_MEASURE)}>{say}</p> : null}
        <GlanceGrid
          className="mt-2"
          words={words}
          most={4}
          facts={shown.map((m) => ({
            id: m.id,
            label: m.label,
            value: <bdi>{m.value}</bdi>,
            note: m.moved || m.verdict !== 'none' ? <Change metric={m} text={m.short} /> : m.progress ? `of ${m.progress.max.toLocaleString()}` : undefined,
            share: m.progress && !m.moved ? m.progress.value / m.progress.max : undefined
          }))}
        />
        <OriginLine className="mt-1.5" origin={data.source} notes={[againstOf(data, own), more > 0 && `${more} more in the full view`]} />
      </SurfaceBody>
    </Surface>
  );
};

const Full: React.FC<{ data: MetricBoardArtifact; metrics: Metric[] }> = ({ data, metrics }) => {
  const [view, setView] = useWidgetView<'figures' | 'changes'>('view', 'figures');
  const [open, setOpen] = useWidgetView<string | null>('open', null);
  const say = tellMetrics(metrics.filter((m) => !m.chart));
  // Names, versions and dates are read, not compared: they stand under the figures as facts.
  const rows = metrics.filter((m) => !m.chart && (m.counts || m.moved || m.progress || m.spark.length > 1));
  const facts = metrics.filter((m) => !m.chart && !rows.includes(m));
  const charts = metrics.filter((m) => m.chart);
  const percents = rows.filter((m) => m.percent !== null);
  const reach = Math.max(...percents.map((m) => Math.abs(m.percent!)), 1);
  const low = percents.some((m) => m.percent! < 0) ? -reach : 0;
  const changing = view === 'changes' && percents.length > 1;
  const units = data.tiles.map((t) => t.unit);

  return (
    <Surface tone="plain">
      <SurfaceBody className="pt-[var(--widget-pad)]">
        <LinkGroup>
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">{data.title ? <SurfaceTitle>{data.title}</SurfaceTitle> : null}</div>
            {rows.length ? <TakeAway stem={fileStem(data.title, 'numbers')} grid={() => [['Name', 'Value', 'Change'], ...metrics.filter((m) => !m.chart).map((m) => [m.label, m.value, m.change])]} /> : null}
          </div>
          {say ? <p className={cn('m-0', WIDGET_LEAD, WIDGET_MEASURE)}>{say}</p> : null}
          {percents.length > 1 ? (
            <Segmented<'figures' | 'changes'> className="mt-3" size="sm" label="Show" value={view} onChange={setView} options={[{ value: 'figures', label: 'Figures' }, { value: 'changes', label: 'Changes' }]} />
          ) : null}
          {changing ? (
            <BarRows
              className="mt-3"
              label="Changes, largest first"
              low={low}
              high={low < 0 || percents.some((m) => m.percent! > 0) ? reach : 0}
              thick={12}
              rows={[...percents].sort((a, b) => Math.abs(b.percent!) - Math.abs(a.percent!)).map((m) => ({ id: m.id, name: m.label, value: m.percent, text: m.short, color: m.verdict === 'none' ? 'var(--ds-chart-2)' : lineInk(m), note: m.verdict === 'bad' ? 'The wrong way' : m.verdict === 'good' ? 'The right way' : undefined }))}
            />
          ) : rows.length ? (
            <div className="data-box mt-2">
              <div className="metric-rows">
                {rows.map((m) => {
                  const can = m.spark.length > 2;
                  return (
                    <React.Fragment key={m.id}>
                      <MetricRow metric={m} open={open === m.id} onOpen={can ? () => setOpen(open === m.id ? null : m.id) : undefined} />
                      {open === m.id && can ? (
                        <div className="metric-open ds-fade-in">
                          <TrailOf metric={m} unit={units[Number(m.id.slice(7))]} />
                        </div>
                      ) : null}
                    </React.Fragment>
                  );
                })}
              </div>
            </div>
          ) : null}
          {facts.length ? <FactList className={rows.length ? 'mt-3' : 'mt-1.5'} facts={facts.map((m) => ({ id: m.id, label: m.label, value: m.value, note: m.verdict === 'none' ? undefined : VERDICT_WORDS[m.verdict], state: VERDICT_STATE[m.verdict] }))} /> : null}
          {charts.map((m) => <div key={m.id} className="mt-4"><ChartCard data={{ title: m.label, ...m.chart! }} /></div>)}
          <OriginLine className="mt-3" origin={data.source} notes={[againstOf(data, metrics)]} />
        </LinkGroup>
      </SurfaceBody>
    </Surface>
  );
};

/** One number's own trail, large enough to read values from. */
const TrailOf: React.FC<{ metric: Metric; unit?: string }> = ({ metric, unit }) => {
  const [low, high] = [Math.min(...metric.spark), Math.max(...metric.spark)];
  const chart = trailChart(metric, unit);
  return (
    <div className="pb-3 pt-1">
      <TrailPlot chart={chart} label={metric.label} />
      <p className={cn('m-0 mt-1', WIDGET_LABEL)}>{`The last ${metric.spark.length} readings, oldest first. Between ${low.toLocaleString()} and ${high.toLocaleString()}. No dates came with them.`}</p>
    </div>
  );
};
