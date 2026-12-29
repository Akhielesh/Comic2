import React, { useCallback, useMemo, useState } from 'react';
import { AreaChart, ArrowLeft, CandlestickChart, LineChart } from 'lucide-react';
import type { MarketState, StockPeer, StockQuoteArtifact, StockRange } from '../../../apiTypes';
import { cn } from '../../../lib/utils';
import { IconButton } from '../../ds/IconButton';
import { Menu, MenuContent, MenuRadioGroup, MenuRadioItem, MenuTrigger } from '../../ds/Menu';
import { Segmented } from '../../ds/Segmented';
import { FOCUS_RING, OVERLINE, PRESS, TONE_TEXT, TRANSITION, type StatusTone } from '../studioDesign';
import {
  Surface,
  SurfaceTitle,
  SurfaceSubtitle,
  Expandable,
  Chart,
  NumberRoll,
  Sparkline,
  RangeTabs,
  TrendPill,
  SymbolLogo,
  BULL,
  BEAR,
  NEUTRAL,
  formatPrice,
  formatPercent,
  compactNumber,
  safeHref,
  relativeTime,
  timeLabel,
  timeTicks,
  useCoarsePointer,
  useCompact,
  useLiveData,
  useWidgetView
} from './kit';
import type { ChartReading, ChartVariant } from './kit';
import { RANGE_NAME, candlesFor, quoteRanges, rangeChange } from './marketRanges';

// A quote you can read with a finger. The big number, the change beside it and the colour are always about the same
// thing: the point under the finger while there is one, else the range that is chosen. Two densities: a glance card
// whose line can be read too, and the full card, whose chart takes whatever height the card is given.

const MARKET_STATE: Record<MarketState, { label: string; tone: StatusTone }> = {
  open: { label: 'Market open', tone: 'success' },
  closed: { label: 'Market closed', tone: 'neutral' },
  pre: { label: 'Pre-market', tone: 'neutral' },
  after: { label: 'After hours', tone: 'neutral' }
};

const VARIANTS: { id: ChartVariant; label: string; Icon: typeof AreaChart }[] = [
  { id: 'area', label: 'Area', Icon: AreaChart },
  { id: 'line', label: 'Line', Icon: LineChart },
  { id: 'candlestick', label: 'Candles', Icon: CandlestickChart }
];

const inkOf = (change: number): string => (change > 0 ? BULL : change < 0 ? BEAR : NEUTRAL);

const Stat: React.FC<{ label: string; value?: string }> = ({ label, value }) =>
  value ? (
    <span className="text-[11px] text-[var(--ds-muted)]">
      {label} <span className="font-semibold tabular-nums text-[var(--ds-ink)]">{value}</span>
    </span>
  ) : null;

/** Side by side for a mouse; one 44 px button for a finger, so the ranges keep the width of the row. */
const StylePicker: React.FC<{ value: ChartVariant; onChange: (style: ChartVariant) => void; candles: 'yes' | 'not here' | 'no' }> = ({ value, onChange, candles }) => {
  const coarse = useCoarsePointer();
  const styles = VARIANTS.filter((v) => v.id !== 'candlestick' || candles !== 'no');
  const off = (id: ChartVariant) => id === 'candlestick' && candles === 'not here';
  if (!coarse) {
    return (
      <Segmented<ChartVariant>
        size="sm"
        label="Chart style"
        value={value}
        onChange={onChange}
        className="shrink-0"
        options={styles.map(({ id, label, Icon }) => ({ value: id, label: <Icon aria-label={label} className="size-3.5" />, disabled: off(id), title: off(id) ? 'No candles for this range' : label }))}
      />
    );
  }
  const Current = VARIANTS.find((v) => v.id === value)?.Icon ?? AreaChart;
  return (
    <Menu>
      <MenuTrigger asChild>
        <IconButton label="Chart style" className="shrink-0">
          <Current className="size-4" />
        </IconButton>
      </MenuTrigger>
      <MenuContent align="end">
        <MenuRadioGroup value={value} onValueChange={(v) => onChange(v as ChartVariant)}>
          {styles.map(({ id, label, Icon }) => (
            <MenuRadioItem key={id} value={id} disabled={off(id)}>
              <Icon aria-hidden="true" />
              {off(id) ? 'No candles for this range' : label}
            </MenuRadioItem>
          ))}
        </MenuRadioGroup>
      </MenuContent>
    </Menu>
  );
};

/** Another company, one tap away: this card becomes its quote. */
const Peer: React.FC<{ peer: StockPeer; currency: string; busy: boolean; disabled: boolean; onOpen: () => void }> = ({ peer, currency, busy, disabled, onOpen }) => (
  <button
    type="button"
    onClick={onOpen}
    disabled={disabled}
    aria-busy={busy || undefined}
    aria-label={`Show ${peer.name || peer.symbol}`}
    className={cn(
      'flex min-h-11 w-full items-center justify-between gap-2 rounded-[var(--ds-radius-control)] bg-[var(--ds-well)] px-2 py-1 text-left hover:bg-[var(--ds-hover)] disabled:pointer-events-none',
      TRANSITION,
      PRESS,
      FOCUS_RING
    )}
  >
    <span className="min-w-0">
      <span className={cn('block truncate text-[11px] font-semibold text-[var(--ds-ink)]', busy && 'ds-shimmer-text')}>{peer.name || peer.symbol}</span>
      <span className="block text-[10px] text-[var(--ds-muted)]">{peer.symbol}</span>
    </span>
    <span className="shrink-0 text-right">
      {peer.price != null && <span className="block text-[11px] font-semibold tabular-nums text-[var(--ds-ink)]">{formatPrice(peer.price, peer.currency || currency)}</span>}
      {peer.changePercent != null && (
        <span className={cn('block text-[10px] font-semibold tabular-nums', peer.changePercent > 0 ? TONE_TEXT.success : peer.changePercent < 0 ? TONE_TEXT.danger : TONE_TEXT.neutral)}>
          {formatPercent(peer.changePercent)}
        </span>
      )}
    </span>
  </button>
);

export const MarketCard: React.FC<{ data: StockQuoteArtifact }> = ({ data }) => {
  const compact = useCompact();
  const live = useLiveData();
  const coarse = useCoarsePointer();
  const currency = data.currency ?? 'USD';
  const title = data.name || data.symbol;

  const { available, points } = useMemo(() => quoteRanges(data), [data]);
  const fallback: StockRange | undefined = available.includes('1D') ? '1D' : available.includes('1M') ? '1M' : available[available.length - 1];
  const [chosen, setRange] = useWidgetView<StockRange | null>('range', null);
  const range = chosen && available.includes(chosen) ? chosen : fallback;
  const [style, setStyle] = useWidgetView<ChartVariant>('style', 'area');

  const series = useMemo(() => (range ? points[range] ?? [] : []), [points, range]);
  // Labels stay raw dates and are only written out when they are read: five years of them is slow to format.
  const chartPoints = useMemo(() => series.map((p) => ({ label: p.date, value: p.close })), [series]);
  const candles = useMemo(() => candlesFor(data, range)?.map((c) => ({ label: c.date, open: c.open, high: c.high, low: c.low, close: c.close })), [data, range]);
  const hasCandles = useMemo(() => available.some((r) => candlesFor(data, r)), [available, data]);
  const variant: ChartVariant = style === 'candlestick' && !candles ? 'area' : style;

  const over = rangeChange(data, range, series);
  const [reading, setReading] = useState<ChartReading | null>(null);
  const formatValue = useCallback((n: number) => formatPrice(n, currency), [currency]);
  const formatLabel = useCallback((date: string) => timeLabel(date, range), [range]);
  const plotted = variant === 'candlestick' ? candles : chartPoints;
  const axisTicks = useCallback((slots: number) => timeTicks((plotted ?? []).map((p) => p.label), range, slots), [plotted, range]);

  // A reading of the last data must not outlive it.
  const shown = reading && reading.index < (plotted?.length ?? 0) ? reading : null;
  const price = shown ? shown.value : data.price;
  const change = shown ? shown.delta : over.change;
  const changePercent = shown ? shown.deltaPercent : over.changePercent;
  const accent = inkOf(over.change);
  const market = data.marketState ? MARKET_STATE[data.marketState] : null;
  const when = shown ? (shown.from ? `${formatLabel(shown.from.label)} to ${formatLabel(shown.label)}` : formatLabel(shown.label)) : null;
  const span = range ? RANGE_NAME[range] : 'today';

  const place = (
    <SurfaceSubtitle className="tabular-nums">
      {when ? (
        <span className="font-medium text-[var(--ds-ink)]">{when}</span>
      ) : (
        <>
          {data.symbol}
          {/* On a phone the way back takes this room. */}
          {data.exchange && !(coarse && live.back) ? ` · ${data.exchange}` : ''}
          {market && (
            <>
              {' · '}
              <span className={TONE_TEXT[market.tone]}>{market.label}</span>
            </>
          )}
        </>
      )}
    </SurfaceSubtitle>
  );
  const quote = (size: string) => (
    <div className="flex flex-col items-end">
      <NumberRoll
        value={price}
        format={formatValue}
        roll={!shown}
        live={data.price}
        of={data.symbol}
        className={cn('-mx-1 px-1 font-semibold leading-none tracking-tight tabular-nums text-[var(--ds-ink)]', size)}
      />
      <span className="mt-1 flex items-center gap-1.5">
        <TrendPill change={change} changePercent={changePercent} size="sm" decimals={Math.abs(data.price) < 1 ? 4 : 2} />
      </span>
      <span className="mt-0.5 text-[10px] leading-4 text-[var(--ds-muted)]">{shown ? (shown.from ? 'between the two' : range === '1D' ? 'since the last close' : 'since the start') : span}</span>
    </div>
  );

  // ── Compact: a glance card. The line reads under a finger and the price follows it. ──
  if (compact) {
    return (
      <Surface
        header={
          <span className="flex min-w-0 items-center gap-2">
            <SymbolLogo symbol={data.symbol} name={data.name} size={30} />
            <span className="min-w-0">
              <SurfaceTitle>{title}</SurfaceTitle>
              {place}
            </span>
          </span>
        }
        right={quote('text-xl')}
      >
        {series.length > 1 && (
          <div className="px-3 pb-3">
            <Sparkline
              values={series.map((p) => p.close)}
              color={accent}
              height={44}
              direction={over.change >= 0 ? 'up' : 'down'}
              endDot
              interactive
              label={`${title}, ${span}`}
              valueText={(i) => `${formatLabel(series[i].date)}, ${formatValue(series[i].close)}`}
              onScrub={(r) =>
                setReading(
                  r && {
                    index: r.index,
                    label: series[r.index].date,
                    value: r.value,
                    delta: r.value - over.from,
                    deltaPercent: over.from ? ((r.value - over.from) / over.from) * 100 : 0
                  }
                )
              }
            />
          </div>
        )}
      </Surface>
    );
  }

  const openPeer = (symbol: string) => {
    if (live.canRefresh) void live.refresh({ symbol });
    else window.dispatchEvent(new CustomEvent('dreamstream:compose', { detail: { text: `How is ${symbol} doing?` } }));
  };
  const opening = live.refreshing && typeof live.patch?.symbol === 'string' ? live.patch.symbol : null;

  const { stats } = data;
  const week52 = stats && typeof stats.week52Low === 'number' && typeof stats.week52High === 'number' && stats.week52High > stats.week52Low ? { low: stats.week52Low, high: stats.week52High } : null;
  const at52 = week52 ? Math.min(100, Math.max(0, ((data.price - week52.low) / (week52.high - week52.low)) * 100)) : 0;
  const headlines = data.headlines ?? [];
  const related = data.related ?? [];

  return (
    <Surface
      className="flex min-h-[calc(100%-1rem)] flex-col"
      header={
        <div className="flex items-center gap-2">
          {live.back && (
            <IconButton label="Back to the previous company" size="sm" onClick={live.back} className="-ml-1 shrink-0">
              <ArrowLeft className="size-4" />
            </IconButton>
          )}
          <SymbolLogo symbol={data.symbol} name={data.name} size={40} />
          <div className="min-w-0">
            <SurfaceTitle>{title}</SurfaceTitle>
            {place}
          </div>
        </div>
      }
      right={quote('text-2xl')}
      footer={
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          <Stat label="Open" value={data.open != null ? formatValue(data.open) : undefined} />
          <Stat label="High" value={data.high != null ? formatValue(data.high) : undefined} />
          <Stat label="Low" value={data.low != null ? formatValue(data.low) : undefined} />
          <Stat label="Previous close" value={data.previousClose != null ? formatValue(data.previousClose) : undefined} />
          <Stat label="Volume" value={data.volume ? compactNumber(data.volume) : undefined} />
        </div>
      }
    >
      {chartPoints.length > 1 && (
        <>
          <div className="flex items-center justify-between gap-2 px-3 pb-2">
            {available.length > 1 && range ? (
              <div className="min-w-0 max-w-[26rem] grow">
                <RangeTabs<StockRange> options={available} value={range} onChange={setRange} label="Time range" fullWidth />
              </div>
            ) : (
              <span />
            )}
            <StylePicker value={variant} onChange={setStyle} candles={candles ? 'yes' : hasCandles ? 'not here' : 'no'} />
          </div>

          {/* The chart takes the width of the card for its height, and any extra height the card is given. */}
          <div className="relative grow px-2 pb-2">
            <Chart
              points={chartPoints}
              candles={candles}
              variant={variant}
              color={accent}
              baseline={variant === 'candlestick' ? undefined : over.from}
              formatValue={formatValue}
              formatLabel={formatLabel}
              axisTicks={axisTicks}
              onScrub={setReading}
              label={`${title}, ${span}`}
              live={data.marketState === 'open' && range === '1D'}
              asOf={live.asOf}
              height={168}
              aspect={0.34}
              maxHeight={420}
            />
          </div>
        </>
      )}

      {(stats || headlines.length > 0 || related.length > 0) && (
        <Expandable defaultOpen>
          <div className="space-y-3 p-3">
            {stats && (
              <div className="grid grid-cols-2 gap-x-4 gap-y-2 text-[11px] sm:grid-cols-3">
                <Stat label="Market cap" value={stats.marketCap != null ? compactNumber(stats.marketCap) : undefined} />
                <Stat label="P/E" value={stats.peRatio != null ? stats.peRatio.toFixed(1) : undefined} />
                <Stat label="EPS" value={stats.eps != null ? formatValue(stats.eps) : undefined} />
                <Stat label="Dividend" value={stats.dividendYield != null ? `${stats.dividendYield.toFixed(2)}%` : undefined} />
                <Stat label="Average volume" value={stats.avgVolume != null ? compactNumber(stats.avgVolume) : undefined} />
                <Stat label="Beta" value={stats.beta != null ? stats.beta.toFixed(2) : undefined} />
              </div>
            )}

            {week52 && (
              <div>
                <div className="mb-1.5 flex justify-between text-[11px] text-[var(--ds-muted)]">
                  <span>
                    52-week low <span className="font-semibold tabular-nums text-[var(--ds-ink)]">{formatValue(week52.low)}</span>
                  </span>
                  <span>
                    high <span className="font-semibold tabular-nums text-[var(--ds-ink)]">{formatValue(week52.high)}</span>
                  </span>
                </div>
                <div className="relative h-1.5 rounded-full bg-[var(--ds-well-strong)]">
                  <div
                    className={cn('absolute -top-1 h-3.5 w-1.5 -translate-x-1/2 rounded-full border border-[var(--ds-surface)] bg-[var(--ds-ink)]', TRANSITION, 'transition-[left] motion-reduce:transition-none')}
                    style={{ left: `${at52}%` }}
                  />
                </div>
              </div>
            )}

            {headlines.length > 0 && (
              <div>
                <h4 className={cn(OVERLINE, 'mb-1')}>Headlines</h4>
                {headlines.slice(0, 3).map((h) => {
                  const href = safeHref(h.url);
                  const body = (
                    <>
                      {h.title}
                      {(h.source || h.publishedAt) && (
                        <span className="font-normal text-[var(--ds-muted)]">{` · ${[h.source, h.publishedAt && relativeTime(h.publishedAt)].filter(Boolean).join(' · ')}`}</span>
                      )}
                    </>
                  );
                  const look = 'block py-1 text-xs font-medium leading-5 text-[var(--ds-ink)] coarse:py-2.5';
                  return href ? (
                    <a key={h.url} href={href} target="_blank" rel="noopener noreferrer" className={cn(look, 'underline-offset-2 hover:underline', FOCUS_RING)}>
                      {body}
                    </a>
                  ) : (
                    <span key={h.title} className={look}>
                      {body}
                    </span>
                  );
                })}
              </div>
            )}

            {related.length > 0 && (
              <div>
                <h4 className={cn(OVERLINE, 'mb-1.5')}>Related</h4>
                <div className="grid grid-cols-2 gap-1.5">
                  {related.slice(0, 4).map((p) => (
                    <Peer key={p.symbol} peer={p} currency={currency} busy={opening === p.symbol} disabled={live.refreshing} onOpen={() => openPeer(p.symbol)} />
                  ))}
                </div>
              </div>
            )}
          </div>
        </Expandable>
      )}
    </Surface>
  );
};
