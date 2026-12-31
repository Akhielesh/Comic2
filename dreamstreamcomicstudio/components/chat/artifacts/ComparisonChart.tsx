import React, { useCallback, useMemo, useState } from 'react';
import type { StockComparisonArtifact, StockComparisonSeries, StockPoint, StockRange } from '../../../apiTypes';
import { cn } from '../../../lib/utils';
import { Segmented } from '../../ds/Segmented';
import { WIDGET_BODY, WIDGET_CAPTION } from '../studioDesign';
import { Glance, GlanceMeta, LinkGroup, PeekLine, Surface, SurfaceBody, SurfaceTitle, formatPercent, timeLabel, useCompact, useWidgetView } from './kit';
import { MissingLine, useStamp } from './MarketParts';
import { dayText, namesText, quoteText } from './marketWords';
import { RANGE_NAME, RANGE_ORDER } from './marketRanges';
import { LINE_COLORS, alignByDay, correlation, percentFrom, plainName, shortPercent, stretches, togetherWords, usualMove } from './markets/model';
import { LineKey, MoveRows, NextSteps, Part, RangeMoves } from './markets/parts';
import { TrailChart, type TrailLine } from './markets/TrailChart';

// Two to six assets beside each other. What is compared is the change since the same day, because a share at 200 and an
// ounce of gold at 3,200 have no other scale in common. The lines are matched by day: a coin trades on Sunday, a share
// does not, and matching them by position would set one's March against the other's February.
//  - compact: which did best and which worst, and the lines with their names and moves at their ends.
//  - detailed: ranges, the lines read along a trail, a drag that measures between two days, each one's best and worst
//    stretch shown on the line, and how alike they moved, in words.

// Trailing sessions each range approximates when derived from a flat `series`.
const DERIVE: Record<StockRange, number> = { '1D': 2, '5D': 5, '1M': 22, '6M': 126, '1Y': 252, '5Y': 1260, MAX: Infinity };

/** Closing prices for a series in a given range: from the ranges that were sent, otherwise cut off the flat `series`. */
export const pointsForRange = (s: StockComparisonSeries, range: StockRange): StockPoint[] => {
  const bucket = s.ranges?.[range];
  if (bucket && bucket.length >= 2) return bucket;
  const flat = s.series ?? [];
  if (flat.length < 2) return [];
  const n = DERIVE[range] === Infinity ? flat.length : Math.min(flat.length, DERIVE[range]);
  return flat.slice(-n);
};

/** Ranges that at least two series can draw, so a choice never shows an empty chart. */
export const sharedRanges = (series: StockComparisonSeries[]): StockRange[] =>
  RANGE_ORDER.filter((r) => series.filter((s) => pointsForRange(s, r).length >= 2).length >= 2);

interface Compared {
  symbol: string;
  /** As people say it. */
  name: string;
  /** At the end of its line. */
  short: string;
  color: string;
  currency: string;
  prices: number[];
  moves: number[];
  percent: number;
}

const DAYS: Partial<Record<StockRange, number>> = { '5D': 5, '1M': 30, '6M': 182, '1Y': 365, '5Y': 1826 };
/** The time in words. When one of them began later, the lines do too, and the words say since when. */
export const spanWords = (range: StockRange, dates: readonly string[]): string => {
  if (range === '1D') return 'on the day';
  const days = (Date.parse(dates[dates.length - 1]) - Date.parse(dates[0])) / 86_400_000;
  return range === 'MAX' || days < (DAYS[range] ?? 0) * 0.8 ? `since ${dayText(dates[0])}` : `over the ${RANGE_NAME[range]}`;
};

/** "Gold did best over the past year, +24%. Tesla did worst, -8.1%." */
export const comparisonSentence = (rows: readonly { name: string; percent: number }[], over: string): string => {
  if (rows.length < 2) return '';
  const order = [...rows].sort((a, b) => b.percent - a.percent);
  const [first, last] = [order[0], order[order.length - 1]];
  if (first.percent - last.percent < 0.1) return `${namesText(order.map((r) => r.name))} moved the same ${over}, ${shortPercent(first.percent)}.`;
  if (rows.length === 2) return `${first.name} did better than ${last.name} ${over}: ${shortPercent(first.percent)} against ${shortPercent(last.percent)}.`;
  return `${first.name} did best ${over}, ${shortPercent(first.percent)}. ${last.name} did worst, ${shortPercent(last.percent)}.`;
};

/** Each pair in words, the most alike first. Pairs with too few days are left out. */
export const pairsOf = (rows: readonly { name: string; prices: readonly number[] }[]): { id: string; text: string; r: number }[] =>
  rows
    .flatMap((a, i) => rows.slice(i + 1).flatMap((b) => {
      const r = correlation(a.prices, b.prices);
      return r === undefined ? [] : [{ id: `${a.name}/${b.name}`, r, text: `${a.name} and ${b.name} ${togetherWords(r)}.` }];
    }))
    .sort((a, b) => b.r - a.r);

export const ComparisonChart: React.FC<{ data: StockComparisonArtifact }> = ({ data }) => {
  const compact = useCompact();
  const stamp = useStamp(data.stamp);
  const series = useMemo(() => (data.series ?? []).filter((s) => s && s.symbol).slice(0, 6), [data.series]);

  const available = useMemo(() => {
    // A longer range that begins on the same day shows the same lines again: the shorter one stays.
    const starts = new Set<string>();
    const shared = sharedRanges(series).filter((r) => {
      const from = alignByDay(series.map((s) => ({ id: s.symbol, points: pointsForRange(s, r) })).filter((l) => l.points.length >= 2)).dates[0];
      return from !== undefined && !starts.has(from) && Boolean(starts.add(from));
    });
    const asked = (data.ranges ?? []).filter((r) => shared.includes(r));
    return asked.length ? RANGE_ORDER.filter((r) => asked.includes(r)) : shared;
  }, [data.ranges, series]);
  // The one asked for, else the longest that is not longer: a year that would only repeat three months is not offered.
  const asked = data.defaultRange ?? '1Y';
  const fallback: StockRange = available.filter((r) => RANGE_ORDER.indexOf(r) <= RANGE_ORDER.indexOf(asked)).pop() ?? available[0] ?? 'MAX';
  const [chosen, setRange] = useWidgetView<StockRange | null>('range', null);
  const range = chosen && available.includes(chosen) ? chosen : fallback;
  const [wanted, setMode] = useWidgetView<'percent' | 'price'>('mode', data.mode === 'price' ? 'price' : 'percent');
  const [picked, setPicked] = useWidgetView<string | null>('picked', null);
  const [stretch, setStretch] = useState<'best' | 'worst' | null>(null);
  const [reading, setReading] = useState<{ index: number; from?: number } | null>(null);

  const { dates, rows, without } = useMemo(() => {
    const drawn = series.filter((s) => pointsForRange(s, range).length >= 2);
    const lined = alignByDay(drawn.map((s) => ({ id: s.symbol, points: pointsForRange(s, range) })));
    return {
      dates: lined.dates,
      without: series.filter((s) => !drawn.includes(s)).map((s) => s.name || s.symbol),
      rows: lined.dates.length < 2 ? [] : drawn.map((s, i): Compared => {
        const prices = lined.values[i];
        const moves = percentFrom(prices);
        const name = s.name ? plainName(s.name) : s.symbol;
        return {
          symbol: s.symbol,
          name,
          // A name people know where the symbol is a code: "Gold", not "GC=F".
          short: /[=^-]/.test(s.symbol) && name.length <= 14 ? name : s.symbol,
          color: LINE_COLORS[i % LINE_COLORS.length],
          currency: s.currency ?? 'USD',
          prices,
          moves,
          percent: moves[moves.length - 1]
        };
      })
    };
  }, [series, range]);

  const oneCurrency = rows.every((r) => r.currency === rows[0]?.currency);
  const last = rows.map((r) => r.prices[r.prices.length - 1]);
  // Prices share an axis only when they are in one currency and of one size.
  const canPrice = rows.length > 1 && oneCurrency && Math.min(...last) > 0 && Math.max(...last) / Math.min(...last) < 6;
  const mode = canPrice && !compact ? wanted : 'percent';

  const at = reading && reading.index < dates.length ? reading : null;
  const moveAt = useCallback(
    (r: Compared) => (at ? (at.from !== undefined ? (r.prices[at.index] / r.prices[at.from] - 1) * 100 : r.moves[at.index]) : r.percent),
    [at]
  );
  const lines = rows.map((r): TrailLine => ({ id: r.symbol, name: r.short, tag: mode === 'price' ? undefined : shortPercent(moveAt(r)), color: r.color, values: mode === 'price' ? r.prices : r.moves, faint: Boolean(picked) && !compact && rows.some((x) => x.symbol === picked) && r.symbol !== picked }));
  const read = (s: { index: number | null; range: [number, number] | null }) => setReading(s.index === null ? null : { index: s.index, from: s.range ? (s.range[0] === s.index ? s.range[1] : s.range[0]) : undefined });
  const dayName = (i: number) => timeLabel(dates[i], range);

  const title = data.title || namesText(rows.map((r) => r.name)) || 'Comparison';
  const span = dates.length ? spanWords(range, dates) : '';
  const say = comparisonSentence(rows, span);
  const currencies = oneCurrency ? null : `Each in its own currency: ${namesText(rows.map((r) => `${r.name} in ${r.currency}`))}. Exchange rates are not in the moves.`;
  const missing = (
    <>
      <MissingLine names={data.missing} what="No price history was found for" />
      <MissingLine names={without} what="Not enough days for" />
    </>
  );

  if (!rows.length) {
    return (
      <Surface tone="plain">
        <SurfaceBody className="pt-[var(--widget-pad)]">
          <SurfaceTitle>{data.title || namesText(series.map((s) => s.name || s.symbol)) || 'Comparison'}</SurfaceTitle>
          <p className={cn('m-0 mt-0.5', WIDGET_BODY)}>There are no days all of them have a price for, so there is nothing to compare yet.</p>
          <MissingLine names={data.missing} what="No price history was found for" />
          <GlanceMeta items={stamp} />
        </SurfaceBody>
      </Surface>
    );
  }

  if (compact) {
    return (
      <Surface tone="plain">
        <SurfaceBody className="pt-[var(--widget-pad)]">
          <SurfaceTitle>{title}</SurfaceTitle>
          <p className={cn('m-0 mt-0.5', WIDGET_BODY)}>{say}</p>
          <TrailChart className="mt-1" small height={96 + Math.max(0, rows.length - 3) * 14} name={`${title}, change ${span}`} dates={dates} lines={lines} range={range} baseline={0} format={formatPercent} words={(i, from) => (from === undefined ? dayName(i) : `${dayName(from)} to ${dayName(i)}`)} onRead={read} />
          {missing}
          <GlanceMeta items={[`Change since ${dayText(dates[0])}`, ...stamp, currencies ? 'Each in its own currency' : null]} className="mt-0.5" />
        </SurfaceBody>
      </Surface>
    );
  }

  const chosenRow = rows.find((r) => r.symbol === picked) ?? [...rows].sort((a, b) => b.percent - a.percent)[0];
  const spans = stretches(chosenRow.prices);
  const shown = stretch ? spans[stretch] : undefined;
  const usual = usualMove(chosenRow.prices);
  const pairs = pairsOf(rows);
  const worth = (percent: number) => Math.round(1000 * (1 + percent / 100)).toLocaleString();
  const longest = rows.length === 1 ? '' : data.stamp || dates.length ? `Every line starts at zero on ${dayText(dates[0])}, the first day all of them have a price.` : '';

  return (
    <Surface
      className="flex min-h-full flex-col"
      header={<SurfaceTitle>{title}</SurfaceTitle>}
      footer={data.missing?.length || without.length || stamp.some(Boolean) || currencies ? <>{missing}<GlanceMeta items={stamp} />{currencies ? <p className={cn('m-0', WIDGET_CAPTION)}>{currencies}</p> : null}</> : undefined}
    >
      <SurfaceBody className="flex flex-col gap-5">
        <div>
          <p className={cn('m-0 mb-3', WIDGET_BODY)}>{say}</p>
          {available.length > 1 ? (
            <RangeMoves<StockRange> label="Time range" value={range} onChange={(r) => { setReading(null); setStretch(null); setRange(r); }} options={available.map((r) => ({ value: r, label: r === 'MAX' ? 'All' : r, name: r === '1D' ? 'one day' : RANGE_NAME[r] }))} />
          ) : null}
          <TrailChart
            name={`${title}, ${mode === 'price' ? 'price' : 'change'} ${span}`}
            dates={dates}
            lines={lines}
            range={range}
            even={range === '1D' || range === '5D'}
            baseline={mode === 'percent' ? 0 : undefined}
            shade={shown ? [shown.from, shown.to] : null}
            format={mode === 'price' ? (n) => quoteText(n, rows[0].currency) : formatPercent}
            formatTick={mode === 'price' ? (n) => quoteText(n, rows[0].currency) : (n) => `${n > 0 ? '+' : ''}${Number(n.toFixed(2))}%`}
            words={(i, from) => (from === undefined ? dayName(i) : `${dayName(from)} to ${dayName(i)}`)}
            height={220}
            aspect={0.36}
            maxHeight={340}
            onRead={read}
          />
          <div className="mt-1 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
            <p className={cn('m-0 min-w-0 shrink grow basis-64', WIDGET_CAPTION)}>{`${mode === 'percent' ? longest : 'Prices, so a higher line is a dearer share, not a better one.'} Drag to measure between two days.`}</p>
            {canPrice ? <Segmented<'percent' | 'price'> size="sm" label="Show" value={mode} onChange={setMode} options={[{ value: 'percent', label: 'Change' }, { value: 'price', label: 'Price' }]} /> : null}
          </div>
        </div>

        <Glance>
          <div className="mk-split">
            <LinkGroup>
              <Part title={at ? (at.from === undefined ? `Until ${dayName(at.index)}` : `${dayName(Math.min(at.from, at.index))} to ${dayName(Math.max(at.from, at.index))}`) : 'Side by side'} aside="Press one to look at it">
                <MoveRows
                  onPick={(id) => { setStretch(null); setPicked(picked === id ? null : id); }}
                  rows={rows.map((r) => ({ id: r.symbol, name: r.name, mark: <LineKey color={r.color} />, value: moveAt(r), on: r.symbol === picked, detail: `1,000 on ${dayText(dates[0])} was worth ${worth(r.percent)} at the end, without dividends or costs.` }))}
                />
                <PeekLine className={cn('m-0 mt-1 min-h-8', WIDGET_CAPTION)}>
                  {`Last: ${rows.map((r) => `${r.short} ${quoteText(r.prices[r.prices.length - 1], r.currency, r.symbol)}`).join(', ')}`}
                </PeekLine>
              </Part>
            </LinkGroup>
            <LinkGroup>
              <Part title={`${chosenRow.name} on its own`} aside={usual === undefined || range === '1D' || range === '5D' ? null : `Usual step ${usual.toFixed(1)}%`}>
                {spans.best || spans.worst ? (
                  <MoveRows
                    onPick={(id) => setStretch(stretch === id ? null : (id as 'best' | 'worst'))}
                    rows={([['best', 'Best stretch', spans.best], ['worst', 'Worst stretch', spans.worst]] as const).flatMap(([id, name, s]) => (s ? [{ id, name, value: s.percent, on: stretch === id }] : []))}
                  />
                ) : <p className={cn('m-0', WIDGET_BODY)}>It did not move.</p>}
                <p className={cn('m-0 mt-1 min-h-8', WIDGET_CAPTION)}>
                  {[spans.best ? `Best from ${dayName(spans.best.from)} to ${dayName(spans.best.to)}` : '', spans.worst ? `${spans.best ? 'worst' : 'Worst'} from ${dayName(spans.worst.from)} to ${dayName(spans.worst.to)}` : ''].filter(Boolean).join(', ')}
                  {spans.best || spans.worst ? '. Press one to see it on the line.' : ''}
                </p>
              </Part>
            </LinkGroup>
          </div>
        </Glance>

        {pairs.length ? (
          <Part title="How alike they moved" aside="Left: opposite ways. Right: together.">
            <ul className="m-0 grid list-none gap-1 p-0">
              {pairs.slice(0, 4).map((p) => (
                <li key={p.id} className={cn('flex items-center justify-between gap-4', WIDGET_BODY)}>
                  <span className="min-w-0">{p.text}</span>
                  <span aria-hidden="true" title={p.r.toFixed(2)} className="relative h-2 w-28 shrink-0 rounded-full bg-[var(--ds-well-strong)]">
                    <span className="absolute inset-y-0 left-1/2 w-px bg-[var(--ds-faint)]" />
                    <span className="absolute top-1/2 size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[var(--ds-ink)]" style={{ left: `${((p.r + 1) / 2) * 100}%` }} />
                  </span>
                </li>
              ))}
            </ul>
          </Part>
        ) : null}

        <NextSteps
          steps={[
            { label: `More about ${chosenRow.name}`, icon: 'trend-up', ask: `How is ${chosenRow.name} (${chosenRow.symbol}) doing?` },
            series.length < 6 && { label: 'Add one more', icon: 'balance', ask: `Compare ${rows.map((r) => r.symbol).join(', ')} and ` }
          ]}
        />
      </SurfaceBody>
    </Surface>
  );
};
