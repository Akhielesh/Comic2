import React, { useId, useMemo, useState } from 'react';
import type { MetricTile, StockQuoteArtifact, TickerTapeItem } from '../../../../apiTypes';
import { cn } from '../../../../lib/utils';
import { Button } from '../../../ds/Button';
import { Icon } from '../../../icons';
import { FOCUS_RING, FOCUS_RING_FLUSH, MUTED, RADIUS_CONTROL, TRANSITION, WIDGET_BODY, WIDGET_CAPTION, WIDGET_LABEL, WIDGET_VALUE } from '../../studioDesign';
import { Glance, GlanceMeta, Sparkline, SymbolLogo, formatPercent, formatSigned, timeLabel, usePeek } from '../kit';
import { Move } from '../MarketParts';
import { dayMove, isYield, moveInk, quoteText } from '../marketWords';
import { LINE_COLORS, percentFrom, plainName, alignByDay, shortPercent } from './model';
import { compose, finite, sentenceCase } from './parts';
import { TrailChart, type TrailLine } from './TrailChart';
import './markets.css';

// Several quotes as rows: what it is, where it has been, what it costs and how far it moved. The same row in the tape
// and in the dashboard. In a glance a row that is pointed at says its month in the sentence; in the full card a row
// opens its month under it, read day by day.

export interface QuoteLine {
  id: string;
  /** Empty for a figure that is not an instrument. */
  symbol: string;
  name: string;
  /** Beside the symbol: a price from another day says so. */
  small?: string;
  text: string;
  move: string;
  by?: number;
  values: readonly number[];
  dates?: readonly string[];
  period?: string;
  format: (n: number) => string;
}

export const lineOf = (item: TickerTapeItem, i: number, small = ''): QuoteLine => {
  const spark = item.spark ?? [];
  const whole = spark.length > 1 && spark.every(Number.isFinite);
  return {
    id: `${item.symbol}:${i}`,
    symbol: item.symbol,
    name: item.name || item.symbol,
    small,
    text: quoteText(item.price, item.currency, item.symbol),
    move: dayMove(item.symbol, item.change, item.changePercent),
    by: item.changePercent ?? item.change,
    values: whole ? spark : spark.filter(Number.isFinite),
    dates: whole && item.sparkDates?.length === spark.length ? item.sparkDates : undefined,
    period: item.sparkRange,
    format: (n) => quoteText(n, item.currency, item.symbol)
  };
};

/** The tiles of cards saved before the dashboard had quotes. A yield moves by points: a percentage of one tells nobody anything. */
export const lineOfTile = (tile: MetricTile, i: number): QuoteLine => {
  const format = (n: number) => `${n.toLocaleString(undefined, { maximumFractionDigits: 2 })}${tile.unit === '%' ? '%' : tile.unit ? ` ${tile.unit}` : ''}`;
  return {
    id: `${tile.label}:${i}`,
    symbol: '',
    name: tile.label,
    text: typeof tile.value === 'number' ? format(tile.value) : `${tile.value}${tile.unit ?? ''}`,
    move: tile.unit === '%' ? (finite(tile.delta) ? `${formatSigned(tile.delta, 2)} points` : '') : finite(tile.deltaPercent) ? formatPercent(tile.deltaPercent) : '',
    by: tile.deltaPercent ?? tile.delta,
    values: (tile.spark ?? []).filter(Number.isFinite),
    format
  };
};

/** The one asset of a dashboard as a row among the others. */
export const lineOfQuote = (q: StockQuoteArtifact): QuoteLine => {
  const month = q.ranges?.['1M'] ?? q.series?.slice(-22) ?? [];
  return lineOf({ symbol: q.symbol, name: q.name, price: q.price, change: q.change, changePercent: q.changePercent, currency: q.currency, spark: month.map((p) => p.close), sparkDates: month.map((p) => p.date), sparkRange: '1 month' }, 0);
};

/** "Gold, 1 month: $3,120.00 to $3,290.00." */
export const rangeOfLine = (l: QuoteLine): string | undefined =>
  l.values.length > 1 ? `${plainName(l.name)}, ${l.period ?? 'lately'}: ${l.format(Math.min(...l.values))} to ${l.format(Math.max(...l.values))}.` : undefined;

const MoveCell: React.FC<{ line: QuoteLine }> = ({ line }) =>
  line.move ? <Move text={line.move} by={line.by} /> : <span className={cn(WIDGET_CAPTION)}><span className="sr-only">change </span>not known</span>;

const GlanceLine: React.FC<{ line: QuoteLine }> = ({ line }) => {
  const peek = usePeek(line.id, rangeOfLine(line));
  const inside = (
    <>
      <span className={cn('line-clamp-2 min-w-0 text-start', WIDGET_BODY)}>{plainName(line.name)}</span>
      <span aria-hidden="true">{line.values.length > 1 ? <Sparkline values={[...line.values]} color={moveInk(line.values[line.values.length - 1] - line.values[0])} height={20} fill={false} /> : null}</span>
      <span className={cn('text-end tabular-nums', WIDGET_VALUE)}>{line.text}</span>
      <span className={cn('text-end', WIDGET_BODY)}><MoveCell line={line} /></span>
    </>
  );
  // The ground of a row that is pointed at reaches past its words by a shadow, which takes no room at the edge.
  const look = cn(RADIUS_CONTROL, TRANSITION, peek.dim && 'opacity-55');
  return peek.can ? <button {...peek.button} className={cn(look, 'can-hover:hover:bg-[var(--ds-hover)] can-hover:hover:shadow-[-6px_0_0_var(--ds-hover),6px_0_0_var(--ds-hover)]', FOCUS_RING)}>{inside}</button> : <div {...peek.bind} className={look}>{inside}</div>;
};

/** The rows of a glance. Two sets side by side from 36rem when there are four or more. */
export const GlanceQuotes: React.FC<{ lines: readonly QuoteLine[]; className?: string }> = ({ lines, className }) => (
  <div className={cn('mk-quotes', className)} data-two={lines.length > 3 || undefined}>
    {lines.map((l) => <GlanceLine key={l.id} line={l} />)}
  </div>
);

const Month: React.FC<{ line: QuoteLine }> = ({ line }) => {
  const [at, setAt] = useState<number | null>(null);
  const { values } = line;
  const first = values[0];
  const now = at !== null && at < values.length ? at : values.length - 1;
  const points = isYield(line.symbol) || !line.symbol;
  const moved = points ? `${formatSigned(values[now] - first, 2)}${isYield(line.symbol) ? ' points' : ''}` : formatPercent((values[now] / first - 1) * 100, 1);
  const period = line.period ? `past ${line.period.replace(/^1 /, '')}` : 'the time shown';
  return (
    <>
      <p className={cn('m-0', WIDGET_LABEL)}>
        {at !== null && line.dates ? `Until ${timeLabel(line.dates[now], '1M')} ` : `${sentenceCase(period)} `}
        <Move text={moved} by={values[now] - first} />
        {`, ${line.format(Math.min(...values))} to ${line.format(Math.max(...values))}`}
      </p>
      {line.dates ? (
        <TrailChart small height={96} name={`${line.name}, ${period}`} dates={line.dates} range="1M" lines={[{ id: line.id, name: line.name, color: moveInk(values[values.length - 1] - first), values }]} format={line.format} onRead={(s) => setAt(s.index)} />
      ) : <Sparkline values={[...values]} color={moveInk(values[values.length - 1] - first)} height={64} interactive label={`${line.name}, ${period}`} valueText={(i) => line.format(values[i])} />}
    </>
  );
};

const OpenRow: React.FC<{ line: QuoteLine; open: boolean; onToggle: () => void }> = ({ line, open, onToggle }) => {
  const id = useId();
  const more = line.values.length > 1 || line.symbol;
  return (
    <li>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        disabled={!more}
        onClick={onToggle}
        className={cn('mk-openrow -mx-2 flex min-h-12 w-[calc(100%+1rem)] items-center gap-3 px-2 py-1.5 text-start can-hover:hover:bg-[var(--ds-hover)]', RADIUS_CONTROL, TRANSITION, FOCUS_RING_FLUSH)}
      >
        {line.symbol ? <span aria-hidden="true" data-logo="" className="flex"><SymbolLogo symbol={line.symbol} name={line.name} size={28} /></span> : null}
        <span className="min-w-0 flex-1">
          <span className={cn('block', WIDGET_VALUE)}>{plainName(line.name)}</span>
          <GlanceMeta items={[line.symbol && line.name !== line.symbol ? line.symbol : null, line.small || null]} />
        </span>
        {line.values.length > 1 ? (
          <span aria-hidden="true" data-line="" className={cn('w-1/4 max-w-40 shrink-0', TRANSITION, open && 'opacity-0')}>
            <Sparkline values={[...line.values]} color={moveInk(line.values[line.values.length - 1] - line.values[0])} height={28} fill={false} />
          </span>
        ) : null}
        <span className="shrink-0 text-end">
          <span className={cn('block tabular-nums', WIDGET_VALUE)}>{line.text}</span>
          <span className={cn('block', WIDGET_LABEL)}><MoveCell line={line} /></span>
        </span>
        <Icon name="chevron-down" size={16} className={cn('shrink-0', MUTED, TRANSITION, open && 'rotate-180')} />
      </button>
      {open ? (
        <div id={id} className="mk-open pb-3 pt-1">
          {line.values.length > 1 ? <Month line={line} /> : null}
          {line.symbol ? (
            <Button size="sm" variant="outline" className="mt-2" onClick={() => compose(`What is moving ${line.name}${line.name === line.symbol ? '' : ` (${line.symbol})`}?`)}>
              <Icon name="trend-up" size={16} />
              What moved it
            </Button>
          ) : null}
        </div>
      ) : null}
    </li>
  );
};

/** Rows that open one at a time. */
export const OpenQuotes: React.FC<{ lines: readonly QuoteLine[]; open: string | null; onOpen: (id: string | null) => void; className?: string }> = ({ lines, open, onOpen, className }) => (
  <Glance className={className}>
    <ul className="m-0 list-none divide-y divide-[var(--ds-hairline-soft)] p-0">
      {lines.map((l) => <OpenRow key={l.id} line={l} open={open === l.id} onToggle={() => onOpen(open === l.id ? null : l.id)} />)}
    </ul>
  </Glance>
);

/**
 * The same time for all of them on one scale: percent from the first day they share. Yields are left out, since they
 * move in points, and so is a line whose days are not known.
 */
export const useTogether = (lines: readonly QuoteLine[]): { dates: string[]; lines: TrailLine[]; left: string[] } =>
  useMemo(() => {
    const fit = lines.filter((l) => l.symbol && !isYield(l.symbol) && l.dates && l.values.length > 1).slice(0, 6);
    const lined = alignByDay(fit.map((l) => ({ id: l.id, points: l.values.map((close, i) => ({ date: l.dates![i], close })) })));
    if (fit.length < 2 || lined.dates.length < 2) return { dates: [], lines: [], left: [] };
    return {
      dates: lined.dates,
      left: lines.filter((l) => !fit.includes(l)).map((l) => plainName(l.name)),
      lines: fit.map((l, i): TrailLine => {
        const values = percentFrom(lined.values[i]);
        const name = plainName(l.name);
        return { id: l.id, name: name.length <= 12 ? name : /^[\^]|[=]/.test(l.symbol) ? `${name.slice(0, 9).trim()}…` : l.symbol.replace(/-USD$/, ''), tag: shortPercent(values[values.length - 1]), color: LINE_COLORS[i], values };
      })
    };
  }, [lines]);
