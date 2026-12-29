import React, { useCallback, useMemo } from 'react';
import type { YieldCurveArtifact, YieldCurvePoint, YieldCurveSnapshot } from '../../../apiTypes';
import { cn } from '../../../lib/utils';
import { OVERLINE } from '../studioDesign';
import { Surface, SurfaceTitle, SurfaceSubtitle, Badge, MultiLineChart, RangeTabs, Sparkline, formatSigned, shortDate, useCompact, useWidgetView, BULL, BEAR, NEUTRAL, PALETTES, type PlotLine } from './kit';
import { labelWidth } from './kit/scale';

// The US Treasury yield curve: a yield for each length of loan. The lengths sit on a log scale, because the distance
// from one month to two years matters as much as the one from two years to thirty. Another day's curve sits behind
// today's as a dashed line, and moves from one day to the next when the day is changed.
//  - compact: the gap between ten and two years, and the shape of the curve.
//  - detailed: the chart, the day to compare with, and today's yield for every length.

type Compare = 'Today' | '1M ago' | '1Y ago';

const ACCENT = PALETTES.brand.accent;

/** Which names stay when two would touch. */
const MATTERS = ['10Y', '2Y', '30Y', '3M', '5Y', '1M', '1Y', '20Y', '6M', '7Y', '3Y'];
const rank = (label: string): number => {
  const i = MATTERS.indexOf(label.toUpperCase());
  return i < 0 ? MATTERS.length : i;
};

/** The names that fit under the axis, the ones people quote first. */
export const tenorMarks = (labels: string[], places: number[], width: number): { index: number; label: string }[] => {
  const kept: number[] = [];
  const order = labels.map((_, i) => i).sort((a, b) => rank(labels[a]) - rank(labels[b]));
  for (const i of order) {
    const clear = kept.every((k) => Math.abs(places[k] - places[i]) * width >= Math.max(24, (labelWidth(labels[k]) + labelWidth(labels[i])) / 2 + 6));
    if (clear) kept.push(i);
  }
  return kept.sort((a, b) => a - b).map((index) => ({ index, label: labels[index] }));
};

const byYears = (pts: YieldCurvePoint[] | undefined): YieldCurvePoint[] => (pts ?? []).filter((p) => p.years > 0 && Number.isFinite(p.yieldPct)).sort((a, b) => a.years - b.years);
const percent = (n: number): string => `${n.toFixed(2)}%`;

export const YieldCurveCard: React.FC<{ data: YieldCurveArtifact }> = ({ data }) => {
  const compact = useCompact();
  const [chosen, setCompare] = useWidgetView<Compare>('compare', 'Today');
  const latest = useMemo(() => byYears(data.latest?.points), [data.latest]);
  const snapshots: Partial<Record<Compare, YieldCurveSnapshot>> = { Today: data.latest, '1M ago': data.monthAgo, '1Y ago': data.yearAgo };
  const days = (['Today', '1M ago', '1Y ago'] as const).filter((d) => (snapshots[d]?.points?.length ?? 0) > 1);
  const compare = days.includes(chosen) ? chosen : 'Today';
  const comparing = compare !== 'Today';
  // With nothing to compare, the last chosen day still says where the dashed line fades out from.
  const other = comparing ? snapshots[compare] : data.monthAgo ?? data.yearAgo;

  const { labels, places, lines } = useMemo(() => {
    const labelled = latest.map((p) => p.label);
    const years = latest.map((p) => Math.log(p.years));
    const span = years[years.length - 1] - years[0] || 1;
    const then = new Map(byYears(other?.points).map((p) => [p.label, p.yieldPct]));
    const list: PlotLine[] = [];
    if (other) list.push({ name: other.date ? shortDate(other.date) : 'Before', color: 'var(--ds-muted)', values: labelled.map((l) => then.get(l) ?? NaN), hidden: !comparing, dashed: true });
    list.push({ name: comparing ? 'Today' : 'Yield', color: ACCENT, values: latest.map((p) => p.yieldPct) });
    return { labels: labelled, places: years.map((y) => (y - years[0]) / span), lines: list };
  }, [latest, other, comparing]);
  const axisTicks = useCallback((_slots: number, width: number) => tenorMarks(labels, places, width), [labels, places]);
  const formatTick = useCallback((n: number) => `${n.toFixed(1)}%`, []);
  if (!latest.length) return null;

  const spread = data.spread10y2y;
  const inverted = data.inverted ? <Badge color={BEAR}>Inverted</Badge> : undefined;
  const title = data.title ?? 'US Treasury yield curve';
  const header = (
    <>
      <SurfaceTitle>{title}</SurfaceTitle>
      {data.latest?.date && <SurfaceSubtitle>{shortDate(data.latest.date)}</SurfaceSubtitle>}
    </>
  );
  const gap =
    typeof spread === 'number' ? (
      <span className="text-[11px] text-[var(--ds-muted)]">
        10 years over 2 years{' '}
        <span className="font-semibold tabular-nums" style={{ color: spread < 0 ? BEAR : spread > 0 ? BULL : NEUTRAL }}>
          {formatSigned(spread, 2)} points
        </span>
      </span>
    ) : null;

  if (compact) {
    return (
      <Surface header={header} right={inverted}>
        <div className="flex items-center justify-between gap-3 px-3 pb-2.5">
          <div className="min-w-0">{gap ?? <span className="text-[11px] text-[var(--ds-muted)]">{latest.length} maturities</span>}</div>
          {latest.length > 1 && (
            <div className="w-28 shrink-0">
              <Sparkline values={latest.map((p) => p.yieldPct)} color={data.inverted ? BEAR : ACCENT} width={112} height={32} />
            </div>
          )}
        </div>
      </Surface>
    );
  }

  return (
    <Surface className="flex min-h-[calc(100%-1rem)] flex-col" header={header} right={inverted}>
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 pb-2">
        {gap ?? <span />}
        {days.length > 1 && <RangeTabs<Compare> options={days} value={compare} onChange={setCompare} label="Compare with" />}
      </div>
      <div className="relative grow px-2">
        <MultiLineChart lines={lines} labels={labels} places={places} dots label={title} formatValue={percent} formatTick={formatTick} axisTicks={axisTicks} height={176} aspect={0.36} maxHeight={320} />
      </div>
      <dl className="flex flex-wrap gap-x-4 gap-y-1.5 px-3 pb-3 pt-2">
        {latest.map((p) => (
          <div key={p.label} className="min-w-9">
            <dt className={cn(OVERLINE, 'tracking-normal')}>{p.label}</dt>
            <dd className="text-xs font-semibold tabular-nums text-[var(--ds-ink)]">{percent(p.yieldPct)}</dd>
          </div>
        ))}
      </dl>
    </Surface>
  );
};
