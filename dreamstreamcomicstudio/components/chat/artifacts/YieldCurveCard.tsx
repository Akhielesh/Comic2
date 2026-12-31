import React, { useCallback, useMemo, useState } from 'react';
import type { YieldCurveArtifact, YieldCurvePoint, YieldCurveSnapshot } from '../../../apiTypes';
import { cn } from '../../../lib/utils';
import { Segmented } from '../../ds/Segmented';
import { WIDGET_BODY, WIDGET_CAPTION, WIDGET_FIGURE, WIDGET_FIGURE_LG } from '../studioDesign';
import { Glance, GlanceMeta, Surface, SurfaceBody, SurfaceTitle, formatSigned, useCompact, useWidgetView } from './kit';
import { labelWidth } from './kit/scale';
import { MissingLine, StampLine, useStamp } from './MarketParts';
import { dayText } from './marketWords';
import { LineKey, NextSteps, Part } from './markets/parts';
import { TrailChart, type TrailLine } from './markets/TrailChart';

// The US Treasury yield curve: a yield for each length of loan. The lengths sit on a log scale, because the distance
// from one month to two years matters as much as the one from two years to thirty. Another day's curve sits behind
// today's as a dashed line.
//  - compact: what ten years pay, how that compares with two, and the curve with its figures written on it.
//  - detailed: the curve against another day, every length on each of the days, and the gap between ten and two years
//    over time, with zero in it.
// A yield that rises is neither good nor bad, so nothing here is green or red.

type Compare = 'none' | 'month' | 'year';

/** Which names stay when two would touch. */
const MATTERS = ['10Y', '2Y', '30Y', '3M', '5Y', '1M', '1Y', '20Y', '6M', '7Y', '3Y'];
const rank = (label: string): number => {
  const i = MATTERS.indexOf(label.toUpperCase());
  return i < 0 ? MATTERS.length : i;
};

/** The names that fit under the axis, the ones people quote first. */
export const tenorMarks = (labels: string[], places: number[], width: number, room = 24): { index: number; label: string }[] => {
  const kept: number[] = [];
  const order = labels.map((_, i) => i).sort((a, b) => rank(labels[a]) - rank(labels[b]));
  for (const i of order) {
    const clear = kept.every((k) => Math.abs(places[k] - places[i]) * width >= Math.max(room, (labelWidth(labels[k]) + labelWidth(labels[i])) / 2 + 6));
    if (clear) kept.push(i);
  }
  return kept.sort((a, b) => a - b).map((index) => ({ index, label: labels[index] }));
};

const byYears = (pts: YieldCurvePoint[] | undefined): YieldCurvePoint[] => (pts ?? []).filter((p) => p.years > 0 && Number.isFinite(p.yieldPct)).sort((a, b) => a.years - b.years);
const percent = (n: number): string => `${n.toFixed(2)}%`;
/** "10Y" is "10 years". */
export const yearsName = (label: string): string => {
  const m = /^(\d+(?:\.\d+)?)\s*([MY])/i.exec(label);
  if (!m) return label;
  const unit = m[2].toUpperCase() === 'Y' ? 'year' : 'month';
  return `${m[1]} ${unit}${m[1] === '1' ? '' : 's'}`;
};
const moved = (by: number): string => (Math.abs(by) < 0.005 ? 'no change' : formatSigned(by, 2));

/** What the curve says, in a sentence: the gap between ten and two years, and what it means. */
export const curveSentence = (spread: number | undefined): string => {
  if (spread === undefined || !Number.isFinite(spread)) return '';
  const by = `${Math.abs(spread).toFixed(2)} points`;
  if (Math.abs(spread) < 0.005) return 'Ten years pay the same as two.';
  return spread > 0 ? `Ten years pay ${by} more than two, the usual shape.` : `Ten years pay ${by} less than two: the curve is inverted.`;
};

/** What the gap did over the days that are known: whether it was under zero, and since when it is on this side of it. */
export const gapSentence = (days: readonly { date: string; value: number }[]): string => {
  if (days.length < 2) return '';
  const now = days[days.length - 1].value;
  const side = Math.sign(now);
  let i = days.length - 1;
  while (i > 0 && Math.sign(days[i - 1].value) === side) i -= 1;
  if (i === 0) return now < 0 ? `Below zero on every day since ${dayText(days[0].date)}.` : `Above zero on every day since ${dayText(days[0].date)}.`;
  return now < 0 ? `Below zero since ${dayText(days[i].date)}.` : `Above zero since ${dayText(days[i].date)}. Before that it was below, which is called inverted.`;
};

export const YieldCurveCard: React.FC<{ data: YieldCurveArtifact }> = ({ data }) => {
  const compact = useCompact();
  const [chosen, setCompare] = useWidgetView<Compare>('compare', 'month');
  const [at, setAt] = useState<number | null>(null);
  // Cards saved before the stamp existed carry the day of the curve and its one possible source.
  const stamp = useMemo(() => data.stamp ?? (data.latest?.date ? { source: 'US Treasury', at: data.latest.date, timing: 'daily' as const } : undefined), [data.stamp, data.latest?.date]);
  const when = useStamp(stamp);
  const latest = useMemo(() => byYears(data.latest?.points), [data.latest]);
  const labels = useMemo(() => latest.map((p) => p.label), [latest]);
  const places = useMemo(() => {
    const years = latest.map((p) => Math.log(p.years));
    const span = years[years.length - 1] - years[0] || 1;
    return years.map((y) => (y - years[0]) / span);
  }, [latest]);
  const figures = useCallback((width: number) => tenorMarks(labels, places, width, 50).map((m) => m.index), [labels, places]);
  const axis = useCallback((width: number) => tenorMarks(labels, places, width), [labels, places]);
  const has = (s: YieldCurveSnapshot | undefined): s is YieldCurveSnapshot => (s?.points?.length ?? 0) > 1;
  const days = { month: has(data.monthAgo) ? data.monthAgo : undefined, year: has(data.yearAgo) ? data.yearAgo : undefined };
  const compare: Compare = compact ? (days.month ? 'month' : days.year ? 'year' : 'none') : chosen === 'none' || days[chosen] ? chosen : 'none';
  const other = compare === 'none' ? undefined : days[compare];
  const before = useMemo(() => new Map(byYears(other?.points).map((p) => [p.label, p.yieldPct])), [other]);
  const month = useMemo(() => new Map(byYears(data.monthAgo?.points).map((p) => [p.label, p.yieldPct])), [data.monthAgo]);
  const year = useMemo(() => new Map(byYears(data.yearAgo?.points).map((p) => [p.label, p.yieldPct])), [data.yearAgo]);
  if (!latest.length) return null;

  const title = data.title ?? 'US Treasury yields';
  const say = curveSentence(data.spread10y2y);
  const lead = Math.max(0, labels.findIndex((l) => l.toUpperCase() === '10Y'));
  const now = at !== null && at < latest.length ? at : lead;
  const point = latest[now];
  const was = before.get(point.label);
  const lines: TrailLine[] = [
    ...(other ? [{ id: 'then', name: 'Before', color: 'var(--ds-muted)', values: labels.map((l) => before.get(l) ?? NaN), quiet: true, dash: '4 4' }] : []),
    { id: 'now', name: 'Now', color: 'var(--ds-ink)', values: latest.map((p) => p.yieldPct) }
  ];
  const words = (i: number, from?: number): string => {
    if (from !== undefined) return `${yearsName(labels[i])} pay ${formatSigned(latest[i].yieldPct - latest[from].yieldPct, 2)} points against ${yearsName(labels[from])}`;
    const then = before.get(labels[i]);
    return `${yearsName(labels[i])} ${percent(latest[i].yieldPct)}${then === undefined || !other?.date ? '' : `, ${percent(then)} on ${dayText(other.date)}`}`;
  };
  // The figure of the point that is read, and how far it moved. In the glance and in the full card alike.
  const figure = (size: string) => (
    <p className="m-0 flex flex-wrap items-baseline gap-x-2.5">
      <span className={cn(size, 'tabular-nums')}>{percent(point.yieldPct)}</span>
      <span className={WIDGET_BODY}>
        {`for ${yearsName(point.label)}`}
        {was === undefined || !other?.date ? '' : `, ${moved(point.yieldPct - was)} since ${dayText(other.date)}`}
      </span>
    </p>
  );
  const chart = (small: boolean) => (
    <TrailChart
      small={small} height={small ? 116 : 200} aspect={0.36} maxHeight={320}
      name={title} dates={labels} places={places} axis={axis} dots lines={lines} format={percent} formatTick={(n) => `${n.toFixed(1)}%`} words={words}
      figures={figures}
      onRead={(s) => setAt(s.index)}
    />
  );
  const missing = <MissingLine names={data.missing} what="Could not be read this time:" />;

  if (compact) {
    return (
      <Surface tone="plain">
        <SurfaceBody className="pt-[var(--widget-pad)]">
          <Glance>
            <div className="mk-quote">
              <div className="min-w-0">
                <SurfaceTitle>{title}</SurfaceTitle>
                {figure(WIDGET_FIGURE)}
                {say ? <p className={cn('m-0 mt-0.5', WIDGET_BODY)}>{say}</p> : null}
                <GlanceMeta items={when} className="mt-1" />
                {missing}
              </div>
              {latest.length > 1 ? (
                <div className="min-w-0">
                  {chart(true)}
                  {other?.date ? <p className={cn('m-0 flex items-center gap-1.5', WIDGET_CAPTION)}><LineKey color="var(--ds-muted)" dash="3 4" />{dayText(other.date)}</p> : null}
                </div>
              ) : null}
            </div>
          </Glance>
        </SurfaceBody>
      </Surface>
    );
  }

  const gaps = (data.gapHistory ?? []).filter((d) => Number.isFinite(d.value));
  const gapMarks = gapSentence(gaps);
  return (
    <Surface className="flex min-h-full flex-col" header={<SurfaceTitle>{title}</SurfaceTitle>} footer={<><StampLine stamp={stamp} />{missing}</>}>
      <SurfaceBody className="flex flex-col gap-5">
        <div>
          {figure(WIDGET_FIGURE_LG)}
          {say ? <p className={cn('m-0 mt-1', WIDGET_BODY)}>{say}</p> : null}
          {days.month || days.year ? (
            <div className="mt-3">
              <Segmented<Compare>
                size="sm" label="Compare with" value={compare} onChange={setCompare}
                options={[...(days.month ? [{ value: 'month' as const, label: 'A month ago' }] : []), ...(days.year ? [{ value: 'year' as const, label: 'A year ago' }] : []), { value: 'none' as const, label: 'Only now' }]}
              />
            </div>
          ) : null}
          {latest.length > 1 ? chart(false) : null}
          {latest.length > 1 ? (
            <p className={cn('m-0 flex flex-wrap items-center gap-x-4 gap-y-1', WIDGET_CAPTION)}>
              <span>Across: the length of the loan. Up: what it pays a year.</span>
              {other?.date ? <span className="flex items-center gap-1.5"><LineKey color="var(--ds-muted)" dash="3 4" />{dayText(other.date)}</span> : null}
            </p>
          ) : null}
        </div>

        <Glance>
          <div className="mk-split">
            <Part title="Every length">
              <table className={cn('mk-table tabular-nums', WIDGET_BODY)}>
                <thead className={WIDGET_CAPTION}>
                  <tr>
                    <th scope="col">Loan for</th>
                    <th scope="col">Now</th>
                    {month.size ? <th scope="col">{`Since ${data.monthAgo?.date ? dayText(data.monthAgo.date) : 'a month ago'}`}</th> : null}
                    {year.size ? <th scope="col">{`Since ${data.yearAgo?.date ? dayText(data.yearAgo.date) : 'a year ago'}`}</th> : null}
                  </tr>
                </thead>
                <tbody>
                  {latest.map((p, i) => (
                    <tr key={p.label} data-on={at === i || undefined}>
                      <th scope="row">{yearsName(p.label)}</th>
                      <td className="font-semibold">{percent(p.yieldPct)}</td>
                      {month.size ? <td>{month.has(p.label) ? moved(p.yieldPct - month.get(p.label)!) : 'not known'}</td> : null}
                      {year.size ? <td>{year.has(p.label) ? moved(p.yieldPct - year.get(p.label)!) : 'not known'}</td> : null}
                    </tr>
                  ))}
                </tbody>
              </table>
              {month.size || year.size ? <p className={cn('m-0 mt-1', WIDGET_CAPTION)}>Changes are in points of percent.</p> : null}
            </Part>
            {gaps.length > 2 ? (
              <Part title="Ten years less two">
                <p className={cn('m-0', WIDGET_BODY)}>{gapMarks}</p>
                <TrailChart name="Ten years less two, in points" dates={gaps.map((g) => g.date)} range="1Y" baseline={0} zero area lines={[{ id: 'gap', name: 'Gap', color: 'var(--ds-ink)', values: gaps.map((g) => g.value) }]} format={(n) => `${formatSigned(n, 2)} points`} formatTick={(n) => n.toFixed(2)} height={180} aspect={0.4} maxHeight={240} />
              </Part>
            ) : null}
          </div>
        </Glance>
        <NextSteps steps={[{ label: 'What central banks did', icon: 'bank', ask: 'What did the main central banks do with their rates lately?' }, { label: 'Jobs and prices', icon: 'chart-line', ask: 'Show me the latest US inflation and unemployment figures' }]} />
      </SurfaceBody>
    </Surface>
  );
};
