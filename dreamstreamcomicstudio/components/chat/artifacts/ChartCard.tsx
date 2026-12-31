// The chart card (docs/design/widgets.md). It says what the numbers show, draws them in the way that suits them, and lets a
// person look at them another way: as other bars or lines, as change, largest first, as a table, as a picture to take along.
import React, { useMemo, useRef } from 'react';
import type { ChartArtifact, DataTableArtifact } from '../../../apiTypes';
import { cn } from '../../../lib/utils';
import { announce } from '../../ds/announce';
import { Button } from '../../ds/Button';
import { Segmented } from '../../ds/Segmented';
import { Icon } from '../../icons';
import { WIDGET_CAPTION, WIDGET_LABEL, WIDGET_LEAD, WIDGET_MEASURE } from '../studioDesign';
import { GlanceGrid, LinkGroup, resolveTheme, Surface, SurfaceBody, SurfaceTitle, useCompact, useWidgetView, type PaletteName } from './kit';
import { BarRows } from './data/BarRows';
import { ChartGlance, flip, Names, reach, rowsOf } from './data/chart/ChartGlance';
import { Dots } from './data/chart/Dots';
import { alignSeries, bySize, factsOf, gapsOf, placeName, readChart, rebase, tellChart, VIEW_NAME, type ChartModel, type Serie, type View } from './data/chart/model';
import { PartsRing, partsOf } from './data/chart/Parts';
import { Plot } from './data/chart/Plot';
import { rowsSvg } from './data/chart/rowsPicture';
import { formatDatum, percentText } from './data/figures';
import { OriginLine, originWords } from './data/Origin';
import { fileStem } from './data/saveData';
import { TableView } from './data/TableView';
import { TakeAway } from './data/TakeAway';
import { gridOf, readTable, sortLines, type Sort } from './data/tableModel';

export { alignSeries, formatDatum };

const NONE: ReadonlySet<number> = new Set();
const FIRST = 12;

const tableOf = (data: ChartArtifact, chart: ChartModel): DataTableArtifact => ({
  title: data.title,
  columns: [{ label: data.xLabel || (chart.axis === 'names' ? 'Name' : chart.axis === 'numbers' ? 'At' : 'When'), kind: 'text' }, ...chart.series.map((s) => ({ label: chart.unit && !s.name.includes(chart.unit) ? `${s.name} (${chart.unit})` : s.name, kind: 'number' as const }))],
  rows: chart.labels.map((_, i) => [placeName(chart, i), ...chart.series.map((s) => (Number.isFinite(s.values[i]) ? Number(s.values[i].toPrecision(12)) : null))])
});

const Head: React.FC<{ data: ChartArtifact; right?: React.ReactNode }> = ({ data, right }) =>
  data.title || data.subtitle || right ? (
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0">
        {data.title ? <SurfaceTitle>{data.title}</SurfaceTitle> : null}
        {data.subtitle ? <p className={cn('m-0', WIDGET_LABEL)}>{data.subtitle}</p> : null}
      </div>
      {right}
    </div>
  ) : null;

export const ChartCard: React.FC<{ data: ChartArtifact }> = ({ data }) => {
  const compact = useCompact();
  const palette = useMemo(() => resolveTheme({ palette: (data.palette as PaletteName) || 'brand' }).series, [data.palette]);
  const chart = useMemo(() => readChart(data, palette), [data, palette]);
  if (!chart)
    return (
      <Surface tone="plain">
        <SurfaceBody className="pt-[var(--widget-pad)]">
          <Head data={data} />
          <p className={cn('m-0', WIDGET_LABEL)}>No data to chart.</p>
        </SurfaceBody>
      </Surface>
    );
  return compact ? <Glance data={data} chart={chart} palette={palette} /> : <Full data={data} chart={chart} palette={palette} />;
};

interface Drawn {
  data: ChartArtifact;
  chart: ChartModel;
  palette: readonly string[];
}

const Glance: React.FC<Drawn> = ({ data, chart, palette }) => (
  <Surface tone="plain">
    <SurfaceBody className="pt-[var(--widget-pad)]">
      {data.title ? <SurfaceTitle>{data.title}</SurfaceTitle> : null}
      <ChartGlance data={data} chart={chart} palette={palette} />
    </SurfaceBody>
  </Surface>
);

const Full: React.FC<Drawn> = ({ data, chart: given, palette }) => {
  const [view, setView] = useWidgetView<View>('view', given.first);
  const [hidden, setHidden] = useWidgetView<ReadonlySet<number>>('hidden', NONE);
  const [change, setChange] = useWidgetView('change', false);
  const [large, setLarge] = useWidgetView('large', false);
  const [base, setBase] = useWidgetView<string | null>('base', null);
  const [part, setPart] = useWidgetView<string | null>('part', null);
  const [all, setAll] = useWidgetView('all', false);
  const [sort, setSort] = useWidgetView<Sort | null>('sort', null);
  const svg = useRef<SVGSVGElement>(null);
  const root = useRef<HTMLDivElement>(null);

  const moved = useMemo(() => rebase(given), [given]);
  const changing = change && view === 'line' && moved !== null;
  const chart = changing ? moved : given;
  const shown = useMemo(() => chart.series.filter((s) => !hidden.has(s.index)), [chart, hidden]);
  const names = chart.axis === 'names';
  const label = data.title || 'Chart';
  const toggle = (i: number) => setHidden((prev) => flip(prev, i, chart.series.length));

  const say = tellChart(given, given.series.filter((s) => !hidden.has(s.index)), view);
  const facts = useMemo(() => factsOf(chart, shown), [chart, shown]);
  const table = useMemo(() => readTable(tableOf(data, given)), [data, given]);
  const lines = useMemo(() => sortLines(table, table.lines, sort), [table, sort]);
  const parts = useMemo(() => (given.parts ? partsOf(given, palette) : []), [given, palette]);

  const order = large ? bySize(chart, shown) : chart.labels.map((_, i) => i);
  const kept = all || order.length <= FIRST + 2 ? order : order.slice(0, FIRST);
  const baseAt = base === null ? null : Number(base.replace('place:', ''));
  const rows = names && view !== 'ring' && view !== 'table' ? rowsOf(chart, shown, kept, view, shown.length === 1 && baseAt !== null && Number.isFinite(shown[0].values[baseAt]) ? baseAt : null) : [];
  const [low, high] = view === 'share' ? [0, 100] : reach(names ? rowsOf(chart, shown, order, view, null) : []);
  const single = names && shown.length === 1 && view === 'bars';

  const plotted = view === 'line' || view === 'bars' || view === 'stacked' || view === 'share';
  // A line that does not stand on zero says so: its slope is true, its height is not.
  const cutScale = view === 'line' && !chart.fromZero && !changing ? floorOf(shown) : null;
  const notes = [
    changing && `Change since ${placeName(chart, chart.labels.findIndex((_, i) => chart.series.every((s) => Number.isFinite(s.values[i]))))}, in per cent`,
    cutScale !== null && `The scale starts above zero, so small moves look large`,
    gapsOf(chart, shown)
  ];

  const picture = () => {
    let drawing: SVGSVGElement | null = svg.current;
    if (rows.length && root.current) {
      drawing = rowsSvg(rows, low, high, Math.max(420, root.current.clientWidth));
      root.current.append(drawing);
      window.setTimeout(() => drawing?.remove(), 1000);
    }
    const keys = given.parts ? parts.map((p) => ({ name: `${p.name} ${percentText(p.share * 100)}`, color: p.color })) : shown.length > 1 ? shown.map((s) => ({ name: s.name, color: s.color })) : undefined;
    return { svg: drawing, words: { title: data.title, say, keys, caption: originWords(data.source, [...notes, data.subtitle].filter(Boolean).join('. ')) } };
  };

  return (
    <Surface tone="plain">
      <SurfaceBody className="pt-[var(--widget-pad)]">
        <div ref={root} className="relative min-w-0">
          <LinkGroup>
            <Head data={data} right={<TakeAway grid={() => gridOf(table, lines)} stem={fileStem(data.title, 'chart')} picture={view === 'table' ? undefined : picture} />} />
            {say ? <p className={cn(data.title && 'mt-1', WIDGET_LEAD, WIDGET_MEASURE)}>{say}</p> : null}
            <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
              <Segmented<View> size="sm" label="Show it as" value={view} onChange={setView} options={given.views.map((v) => ({ value: v, label: VIEW_NAME[v] }))} />
              {view === 'line' && moved ? (
                <Segmented size="sm" label="What the line shows" value={change ? 'change' : 'figures'} onChange={(v) => setChange(v === 'change')} options={[{ value: 'figures', label: 'Figures' }, { value: 'change', label: 'Change' }]} />
              ) : null}
              {names && plotted ? (
                <Button size="sm" variant={large ? 'secondary' : 'ghost'} aria-pressed={large} onClick={() => { setLarge(!large); announce(large ? 'In the first order' : 'Largest first'); }}>
                  <Icon name="sort" size={16} />
                  Largest first
                </Button>
              ) : null}
            </div>

            <div className="mt-3 min-w-0">
              {view === 'table' ? (
                <TableView table={table} lines={lines} sort={sort} bars={sort && sort.column > 0 ? sort.column : table.cols.length === 2 ? 1 : null} label={label} onSort={(column) => setSort(sort?.column !== column ? { column, dir: column ? 'desc' : 'asc' } : sort.dir === (column ? 'desc' : 'asc') ? { column, dir: column ? 'asc' : 'desc' } : null)} />
              ) : view === 'ring' ? (
                <PartsRing parts={parts} unit={given.unit} label={say || label} press={(id) => setPart(part === id ? null : id)} held={part} svgRef={svg} />
              ) : view === 'dots' ? (
                <>
                  {chart.series.length > 1 ? <Names chart={chart} /> : null}
                  <Dots chart={chart} hidden={hidden} label={label} xLabel={data.xLabel} yLabel={data.yLabel} svgRef={svg} />
                </>
              ) : names ? (
                <>
                  {chart.series.length > 1 ? <Names chart={{ ...chart, series: [...shown] }} /> : null}
                  {single && rows.length > 2 ? <p className={cn('m-0 mb-1', WIDGET_CAPTION)}>{base === null ? 'Press a row to hold the others against it' : `Held against ${placeName(chart, baseAt!)}`}</p> : null}
                  <BarRows rows={rows} label={label} low={low} high={high} thick={shown.length > 1 && view === 'bars' ? 8 : 12} onPress={single && rows.length > 2 ? (id) => setBase(base === id ? null : String(id)) : undefined} pressed={base} />
                  {kept.length < order.length ? (
                    <Button size="sm" variant="ghost" className="-ms-3 mt-1" onClick={() => setAll(true)}>
                      Show all {order.length.toLocaleString()}
                      <Icon name="chevron-down" size={16} />
                    </Button>
                  ) : null}
                </>
              ) : (
                <Plot chart={chart} view={view} hidden={hidden} onToggle={toggle} label={label} facts={facts} svgRef={svg} />
              )}
            </div>

            {facts.length && plotted && !changing ? <GlanceGrid className="mt-4" facts={facts.map((f) => ({ id: f.id, label: f.label, value: <bdi dir="ltr">{f.value}</bdi>, note: f.note }))} /> : null}
            <OriginLine className="mt-3" origin={data.source} notes={notes} />
          </LinkGroup>
        </div>
      </SurfaceBody>
    </Surface>
  );
};

/** The bottom of a line's scale when it is well above zero, else null. */
const floorOf = (series: readonly Serie[]): number | null => {
  const values = series.flatMap((s) => s.values).filter(Number.isFinite);
  const [min, max] = [Math.min(...values), Math.max(...values)];
  return min > 0 && min >= max * 0.35 && max > min ? min : null;
};
