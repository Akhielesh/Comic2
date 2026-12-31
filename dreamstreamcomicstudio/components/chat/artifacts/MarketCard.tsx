import React, { useCallback, useMemo, useState } from 'react';
import type { StockPeer, StockQuoteArtifact, StockRange } from '../../../apiTypes';
import { cn } from '../../../lib/utils';
import { IconButton } from '../../ds/IconButton';
import { Segmented } from '../../ds/Segmented';
import { Icon, type IconName } from '../../icons';
import { FOCUS_RING, INK, MUTED, RADIUS_CONTROL, TRANSITION, WIDGET_BODY, WIDGET_CAPTION, WIDGET_CAPTION_SIZE, WIDGET_FIGURE, WIDGET_FIGURE_LG, WIDGET_LABEL } from '../studioDesign';
import {
  FactList, Glance, GlanceMeta, NumberRoll, RangeTrack, Surface, SurfaceBody, SurfaceTitle, SymbolLogo,
  compactNumber, formatPercent, formatSigned, relativeTime, safeHref, timeLabel, useCompact, useLiveData, useWidgetView
} from './kit';
import type { GlanceFact } from './kit';
import { Move, QuietLink, StampLine, useStamp } from './MarketParts';
import { dayMove, dayText, isYield, moveInk, quoteText } from './marketWords';
import { candlesFor, isCoin, quoteRanges, rangeChange, spanName } from './marketRanges';
import { placeOf, usualMove } from './markets/model';
import { MoveRows, NextSteps, Part, RangeMoves, compose, finite, sentenceCase } from './markets/parts';
import { Quarters } from './markets/Quarters';
import { againstWords, eventWords, nextResults, paidLately, resultsWords, yearRange, yearWords } from './markets/quoteWords';
import { TrailChart, type TrailLine, type TrailMark } from './markets/TrailChart';

// A quote: what the price did, and against what. The figure, the move beside it and the colour are always about the same
// thing: the point under the finger while there is one, else the range that is chosen.
//  - compact: the price, the day, one sentence that sets the day beside the market and the sector, and its month.
//  - detailed: ranges that say how far each moved, the line with results, dividends and splits on their own days, the
//    same range for the market and the sector on one scale, the year, results by quarter, headlines and other companies.
// Everything is a figure somebody published. What a source did not give is left out or said in words.

const EVENT_ICON: Record<string, IconName> = { results: 'file-text', dividend: 'coins', split: 'layers' };

/** Another company, one tap away: this card becomes its quote. */
const Peer: React.FC<{ peer: StockPeer; currency: string; busy: boolean; disabled: boolean; onOpen: () => void }> = ({ peer, currency, busy, disabled, onOpen }) => (
  <button
    type="button"
    onClick={onOpen}
    disabled={disabled}
    aria-busy={busy || undefined}
    aria-label={`Show ${peer.name || peer.symbol}`}
    className={cn('-mx-2 flex min-h-11 items-center gap-2 px-2 py-1 text-start can-hover:hover:bg-[var(--ds-hover)] disabled:pointer-events-none', RADIUS_CONTROL, TRANSITION, FOCUS_RING)}
  >
    <SymbolLogo symbol={peer.symbol} name={peer.name} size={24} />
    <span className="min-w-0">
      <span className={cn('block truncate', WIDGET_BODY, busy && 'ds-shimmer-text')}>{peer.name || peer.symbol}</span>
      <span className={cn('block', WIDGET_CAPTION)}>
        {finite(peer.price) ? <>{quoteText(peer.price, peer.currency || currency, peer.symbol)} </> : null}
        <Move percent={peer.changePercent} />
      </span>
    </span>
  </button>
);

/** The figures of the day and the company, only those a source gave, each with what it means. */
const factsOf = (data: StockQuoteArtifact, money: (n: number) => string, usual: number | undefined): GlanceFact[] => {
  const { stats } = data;
  const paid = paidLately(data.events, (data.stamp?.at ?? data.asOf ?? new Date().toISOString()).slice(0, 10));
  const busy = data.volume && stats?.avgVolume ? data.volume / stats.avgVolume : undefined;
  const facts: (GlanceFact | null)[] = [
    finite(data.low) && finite(data.high) ? { label: 'Low to high', value: `${money(data.low)} to ${money(data.high)}`, detail: 'The lowest and highest price of the day.' } : null,
    finite(data.open) ? { label: 'Open', value: money(data.open), detail: 'The first price of the day.' } : null,
    finite(data.previousClose) ? { label: isCoin(data) ? 'A day before' : 'Previous close', value: money(data.previousClose), detail: 'The day’s change is measured from here.' } : null,
    data.volume ? { label: 'Traded', value: `${compactNumber(data.volume)}`, ...(busy ? { note: busy > 1.15 || busy < 0.85 ? `${busy.toFixed(1)} times a usual day` : 'a usual day' } : {}), detail: 'How many shares changed hands on the day.' } : null,
    finite(usual) ? { label: 'A usual day', value: `${usual.toFixed(1)}%`, detail: 'Half of the days of the past year moved less than this, up or down.' } : null,
    finite(stats?.marketCap) ? { label: 'Market value', value: compactNumber(stats.marketCap), detail: 'The price times all shares: what the whole company costs.' } : null,
    finite(stats?.peRatio) ? { label: 'Price to earnings', value: stats.peRatio.toFixed(1), detail: `The price is ${stats.peRatio.toFixed(0)} times what one share earned in a year.` } : null,
    finite(stats?.eps) ? { label: 'Earned per share', value: money(stats.eps), detail: 'Profit over the last four quarters, for one share.' } : null,
    finite(stats?.dividendYield) ? { label: 'Dividend', value: `${stats.dividendYield.toFixed(2)}%`, ...(paid ? { note: `${money(paid.sum)} in ${paid.times} ${paid.times === 1 ? 'payment' : 'payments'}` } : {}), detail: 'What a year of dividends is, as a part of the price.' } : null,
    finite(stats?.beta) ? { label: 'Beta', value: stats.beta.toFixed(2), detail: stats.beta > 1.05 ? 'It moved more than the market did over past years.' : stats.beta < 0.95 ? 'It moved less than the market did over past years.' : 'It moved about as much as the market over past years.' } : null
  ];
  return facts.filter((f): f is GlanceFact => f !== null);
};

const FactHint = <><span className="coarse:hidden">Point at a figure for what it means</span><span className="hidden coarse:inline">Press a figure for what it means</span></>;

/** `brief` is the quote inside a dashboard: its price, ranges and chart, and what it did against the rest. */
export const MarketCard: React.FC<{ data: StockQuoteArtifact; brief?: boolean }> = ({ data, brief = false }) => {
  const compact = useCompact();
  const live = useLiveData();
  const currency = data.currency ?? 'USD';
  const title = data.name || data.symbol;
  const stamp = useStamp(data.stamp);

  const { available, points } = useMemo(() => {
    const all = quoteRanges(data);
    // Two closes are a stroke, not a line: such a range is offered only when there is nothing better.
    const full = all.available.filter((r) => (all.points[r]?.length ?? 0) > 2);
    return full.length ? { ...all, available: full } : all;
  }, [data]);
  const fallback: StockRange | undefined = available.includes('1D') ? '1D' : available.includes('1M') ? '1M' : available[available.length - 1];
  const [chosen, setRange] = useWidgetView<StockRange | null>('range', null);
  // The glance already says the day's move in words, so its line shows the month.
  const range = compact ? (available.includes('1M') ? '1M' : fallback) : chosen && available.includes(chosen) ? chosen : fallback;
  const [wantsCandles, setCandles] = useWidgetView('candles', false);
  const [withMarket, setWithMarket] = useWidgetView('market', false);
  const [reading, setReading] = useState<{ index: number; from?: number } | null>(null);

  const series = useMemo(() => (range ? points[range] ?? [] : []), [points, range]);
  const candles = useMemo(() => candlesFor(data, range), [data, range]);
  const asCandles = wantsCandles && Boolean(candles) && !compact;
  const dates = useMemo(() => (asCandles ? candles! : series).map((p) => p.date), [asCandles, candles, series]);
  const closes = useMemo(() => (asCandles ? candles! : series).map((p) => p.close), [asCandles, candles, series]);
  const usual = useMemo(() => usualMove((points['1Y'] ?? []).map((p) => p.close)), [points]);
  const money = useCallback((n: number) => quoteText(n, currency, data.symbol), [currency, data.symbol]);

  const over = rangeChange(data, range, series);
  const day = rangeChange(data, '1D', undefined);
  const market = data.against?.find((a) => a.kind === 'market' && range && (a.ranges?.[range]?.length ?? 0) > 1);
  const lines = useMemo((): TrailLine[] => {
    const own: TrailLine = { id: data.symbol, name: data.symbol, color: moveInk(over.change), values: closes };
    const other = withMarket && !compact && range ? market?.ranges?.[range] : undefined;
    if (!other || asCandles || !closes.length) return [own];
    // Put on the quote's own scale from the same first day, so the space between them is the difference in percent.
    const base = closes[0] / other[0].close;
    // It came with fewer days than the price: only those are drawn, joined by a line, and none is filled in between.
    const values = dates.map(() => NaN);
    for (const p of other) {
      const i = placeOf(dates, p.date);
      if (i >= 0) values[i] = p.close * base;
    }
    values[0] = closes[0];
    return [{ id: market!.symbol, name: market!.name, color: 'var(--ds-muted)', values, quiet: true, dash: '4 4' }, own];
  }, [data.symbol, over.change, closes, dates, withMarket, compact, range, market, asCandles]);
  const marks = useMemo((): TrailMark[] => {
    if (compact || !range || range === '1D' || range === '5D') return [];
    const at = new Map<number, { icon: IconName; labels: string[] }>();
    for (const e of data.events ?? []) {
      const index = placeOf(dates, e.date);
      if (index < 0) continue;
      const have = at.get(index);
      const label = `${eventWords(e, money)}, ${dayText(e.date)}`;
      if (have) have.labels.push(label);
      else at.set(index, { icon: EVENT_ICON[e.kind], labels: [label] });
    }
    return [...at.entries()].sort(([a], [b]) => a - b).map(([index, m]) => ({ index, icon: m.icon, label: m.labels.slice(0, 2).join(', ') }));
  }, [compact, range, data.events, dates, money]);

  if (!finite(data.price)) return null;

  // A reading of the last data must not outlive it.
  const at = reading && reading.index < closes.length ? reading : null;
  const price = at ? closes[at.index] : data.price;
  // Cards saved before the stamp existed still say the day they were read for, and nothing about being live.
  const when = stamp.length ? stamp : data.asOf ? [`Price at ${dayText(data.asOf)}`] : [];
  const venue = data.exchange && data.exchange !== data.stamp?.source ? data.exchange : null;
  const year = yearRange(data);
  const figure = <NumberRoll value={price} format={money} roll={!at} live={data.price} of={data.symbol} className="-mx-1 px-1" />;
  /** The absolute move with the decimals the price has. */
  const moved = (change: number | undefined, percent: number | undefined): string =>
    isYield(data.symbol)
      ? dayMove(data.symbol, change, percent)
      : [finite(change) ? formatSigned(change, Math.abs(data.price) >= 1 ? 2 : Math.min(10, 3 - Math.floor(Math.log10(Math.abs(data.price))))) : '', finite(percent) ? (finite(change) ? `(${formatPercent(percent)})` : formatPercent(percent)) : ''].filter(Boolean).join(' ');
  const name = (size: number) => (
    <>
      <span aria-hidden="true" className="flex"><SymbolLogo symbol={data.symbol} name={data.name} size={size} /></span>
    </>
  );
  const small = [title === data.symbol ? null : data.symbol, venue].filter(Boolean).join(', ');

  if (compact) {
    const words = moved(day.change, day.changePercent);
    const beside = againstWords(day.changePercent, data.against);
    return (
      <Surface tone="plain">
        <SurfaceBody className="pt-[var(--widget-pad)]">
          <Glance>
            <div className="mk-quote">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  {name(20)}
                  <SurfaceTitle>{title}<span className={cn('ms-2 font-normal', WIDGET_LABEL)}>{small}</span></SurfaceTitle>
                </div>
                <p className="m-0 mt-1 flex flex-wrap items-baseline gap-x-3">
                  <span className={WIDGET_FIGURE}>{figure}</span>
                  <span className={WIDGET_BODY}>{words ? <><Move text={words} by={day.changePercent ?? day.change} /> {spanName(data, '1D')}</> : 'The change since the previous close is not known.'}</span>
                </p>
                {beside ? <p className={cn('m-0 mt-0.5', WIDGET_BODY)}>{beside}</p> : null}
                <GlanceMeta items={when} className="mt-1" />
              </div>
              {closes.length > 1 ? (
                <div className="min-w-0">
                  <TrailChart small height={72} name={`${title}, ${spanName(data, range)}`} dates={dates} lines={lines} range={range} format={money} onRead={(s) => setReading(s.index === null ? null : { index: s.index })} />
                  <GlanceMeta
                    items={[
                      <span key="p">{sentenceCase(spanName(data, range))}{range !== '1D' && finite(over.changePercent) ? <> <Move percent={over.changePercent} digits={1} /></> : null}<span className="sr-only">{`, ${money(Math.min(...closes))} to ${money(Math.max(...closes))}`}</span></span>,
                      year ? yearWords(data.price, year) : null
                    ]}
                  />
                </div>
              ) : year ? <GlanceMeta items={[yearWords(data.price, year)]} /> : null}
            </div>
          </Glance>
        </SurfaceBody>
      </Surface>
    );
  }

  const openPeer = (symbol: string) => {
    if (live.canRefresh) void live.refresh({ symbol });
    else compose(`How is ${symbol} doing?`);
  };
  const opening = live.refreshing && typeof live.patch?.symbol === 'string' ? live.patch.symbol : null;
  // What the point says is measured from the start of the range, or from the other end of a drag.
  const from = at ? (at.from !== undefined ? closes[at.from] : (over.from ?? closes[0])) : undefined;
  const change = at && from ? price - from : over.change;
  const percent = at && from ? (price / from - 1) * 100 : over.changePercent;
  const span = spanName(data, range);
  const facts = factsOf(data, money, usual);
  const rows = [
    ...(finite(over.changePercent) ? [{ id: 'own', name: title, value: over.changePercent, text: formatPercent(over.changePercent, 1), strong: true }] : []),
    ...(data.against ?? []).flatMap((a) => {
      const v = range ? (range === '1D' ? a.changePercent : a.moves?.[range]) : undefined;
      return finite(v) ? [{ id: a.symbol, name: a.name, value: v, text: formatPercent(v, 1) }] : [];
    })
  ];
  const quarters = (data.results?.quarters ?? []).slice(-4);
  const told = quarters.length ? resultsWords(quarters) : undefined;
  const next = nextResults(data.results?.next);
  const share = !isCoin(data) && /^[A-Z][A-Z.-]*$/.test(data.symbol);
  const beside = againstWords(over.changePercent, data.against, range);
  // Names its time, so it stays true while a single day is read above it.
  const lead = beside ? (range === '1D' ? beside : `${sentenceCase(span)}: ${beside.charAt(0).toLowerCase()}${beside.slice(1)}`) : year ? `${yearWords(data.price, year)}.` : undefined;

  return (
    <Surface
      className="flex min-h-full flex-col"
      header={
        <div className="flex items-start gap-2.5">
          {live.back ? <IconButton label="Back to the previous company" size="sm" onClick={live.back} className="-ms-1 shrink-0"><Icon name="arrow-left" size={16} /></IconButton> : null}
          <span className="mt-0.5">{name(32)}</span>
          <div className="min-w-0">
            <SurfaceTitle>{title}</SurfaceTitle>
            <GlanceMeta items={[small || null, data.industry ?? data.sector]} />
          </div>
        </div>
      }
      footer={when.length && !brief ? (data.stamp ? <StampLine stamp={data.stamp} more={data.stamp.timing === 'live' ? [] : [null]} /> : <GlanceMeta items={when} />) : undefined}
    >
      <SurfaceBody className="flex flex-col gap-5">
        <div>
          <p className="m-0 flex flex-wrap items-baseline gap-x-3">
            <span className={WIDGET_FIGURE_LG}>{figure}</span>
            <span className={WIDGET_BODY}>
              <Move text={moved(change, percent)} by={percent ?? change} />{' '}
              <span className={MUTED}>
                {at
                  ? at.from !== undefined
                    ? `${timeLabel(dates[at.from], range)} to ${timeLabel(dates[at.index], range)}`
                    : `${range === '1D' && over.from !== undefined && !isCoin(data) ? 'since the last close' : 'since the start'}, ${timeLabel(dates[at.index], range)}`
                  : finite(percent) || finite(change)
                    ? span
                    : 'The change since the previous close is not known.'}
              </span>
            </span>
          </p>
          {lead ? <p className={cn('m-0 mt-1', WIDGET_BODY)}>{lead}</p> : null}
        </div>

        {closes.length > 1 ? (
          <div>
            {available.length > 1 && range ? (
              <RangeMoves<StockRange>
                label="Time range"
                value={range}
                onChange={(r) => { setReading(null); setRange(r); }}
                options={available.map((r) => ({ value: r, label: r === 'MAX' ? 'All' : r, name: r === '1D' ? 'one day' : spanName(data, r), percent: rangeChange(data, r, points[r]).changePercent }))}
              />
            ) : null}
            <TrailChart
              name={`${title}, ${span}`}
              dates={dates}
              lines={lines}
              candles={asCandles ? candles : undefined}
              range={range}
              even={range === '1D' || range === '5D'}
              area
              baseline={asCandles ? undefined : over.from}
              baselineName={range === '1D' && !isCoin(data) && finite(over.from) ? 'Previous close' : undefined}
              marks={marks}
              format={money}
              live={data.stamp?.timing === 'live' && range === '1D'}
              onRead={(s) => setReading(s.index === null ? null : { index: s.index, from: s.range ? (s.range[0] === s.index ? s.range[1] : s.range[0]) : undefined })}
            />
            <div className="mt-1 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
              <p className={cn('m-0 min-w-0 shrink grow basis-64', WIDGET_CAPTION)}>
                {marks.length ? 'Marks under the line are results, dividends and splits. Drag along the line to measure between two days.' : 'Drag along the line to measure between two points.'}
              </p>
              <div className="flex items-center gap-2">
                {market && !asCandles ? (
                  <button type="button" aria-pressed={withMarket} onClick={() => setWithMarket((v) => !v)} className={cn('flex min-h-7 items-center gap-1.5 px-2 coarse:min-h-11 can-hover:hover:bg-[var(--ds-hover)]', WIDGET_CAPTION_SIZE, withMarket ? cn(INK, 'font-semibold') : MUTED, RADIUS_CONTROL, TRANSITION, FOCUS_RING)}>
                    <svg aria-hidden="true" width="16" height="8"><path d="M1 4H15" stroke="currentColor" strokeWidth="1.5" strokeDasharray="4 3" /></svg>
                    {withMarket ? `Hide ${market.name}` : `Add ${market.name}`}
                  </button>
                ) : null}
                {data.candles || data.candleSets ? (
                  <Segmented<'line' | 'candles'>
                    size="sm" label="Chart style" value={asCandles ? 'candles' : 'line'} onChange={(v) => { setReading(null); setCandles(v === 'candles'); }}
                    options={[{ value: 'line', label: <Icon name="chart-line" size={16} title="Line" />, title: 'Line' }, { value: 'candles', label: <Icon name="candlestick" size={16} title="Candles" />, disabled: !candles, title: candles ? 'Candles' : 'No candles for this range' }]}
                  />
                ) : null}
              </div>
            </div>
          </div>
        ) : null}

        <Glance>
          <div className="mk-split">
            {rows.length > 1 ? <Part title={`The same ${range === '1D' ? 'day' : 'time'} elsewhere`}><MoveRows rows={rows} /></Part> : null}
            {year ? (
              <Part title="Its own year" aside={yearWords(data.price, year)}>
                <RangeTrack className="mt-1 h-5" min={year.low} max={year.high} bands={[{ low: year.low, high: year.high, mid: Math.min(year.high, Math.max(year.low, data.price)), className: 'bg-[var(--ds-well-strong)]' }]} />
                <p className={cn('m-0 flex justify-between gap-3', WIDGET_CAPTION)}><span>{`Lowest ${money(year.low)}`}</span><span>{`Highest ${money(year.high)}`}</span></p>
              </Part>
            ) : null}
          </div>
        </Glance>

        {facts.length && !brief ? <Part title={isCoin(data) ? 'The day and the coin' : 'The day and the company'} aside={FactHint}><FactList facts={facts} /></Part> : null}

        {(quarters.length || next) && !brief ? (
          <Part title="Results" aside={data.results ? <QuietLink href={data.results.source.url}>{data.results.source.source}</QuietLink> : null}>
            <p className={cn('m-0', quarters.length ? 'mb-2' : '', WIDGET_BODY)}>{[told, next].filter(Boolean).join(' ')}</p>
            {quarters.some((q) => finite(q.actual) || finite(q.expected)) ? (
              <>
                <Quarters quarters={quarters} money={money} />
                <p className={cn('m-0 mt-1.5 flex flex-wrap gap-x-4', WIDGET_CAPTION)}>
                  <span className="flex items-center gap-1.5"><span aria-hidden="true" className="size-2 rounded-full bg-[var(--ds-ink)]" />Earned per share</span>
                  <span className="flex items-center gap-1.5"><span aria-hidden="true" className="size-2 rounded-full border-2 border-[var(--ds-muted)]" />Expected by analysts</span>
                </p>
              </>
            ) : null}
          </Part>
        ) : null}

        {data.headlines?.length && !brief ? (
          <Part title="Headlines">
            <ul className="m-0 list-none p-0">
              {data.headlines.slice(0, 3).map((h) => {
                const href = safeHref(h.url);
                return (
                  <li key={h.url || h.title} className="py-1 coarse:py-2">
                    {href ? <a href={href} target="_blank" rel="noopener noreferrer" className={cn(WIDGET_BODY, 'underline-offset-2 hover:underline', FOCUS_RING)}>{h.title}</a> : <span className={WIDGET_BODY}>{h.title}</span>}
                    <GlanceMeta items={[h.source, h.publishedAt ? relativeTime(h.publishedAt) : null]} />
                  </li>
                );
              })}
            </ul>
          </Part>
        ) : null}

        {data.related?.length && !brief ? (
          <Part title="Others like it">
            <Glance>
              <div className="glance-grid" style={{ '--cols-2': 2, '--cols-3': 2, '--cols-4': Math.min(4, data.related.length), '--cols-6': Math.min(4, data.related.length), rowGap: 0 } as React.CSSProperties}>
                {data.related.slice(0, 4).map((p) => <Peer key={p.symbol} peer={p} currency={currency} busy={opening === p.symbol} disabled={live.refreshing} onOpen={() => openPeer(p.symbol)} />)}
              </div>
            </Glance>
          </Part>
        ) : null}

        {share && !brief ? (
          <NextSteps
            steps={[
              { label: 'What it reported', icon: 'file-text', ask: `What has ${title} (${data.symbol}) reported to the SEC lately?` },
              { label: 'Next results', icon: 'calendar', ask: `When does ${data.symbol} report earnings next?` },
              data.related?.[0] && { label: 'Compare', icon: 'balance', ask: `Compare ${[data.symbol, ...data.related.slice(0, 2).map((p) => p.symbol)].join(', ')} over the past year` }
            ]}
          />
        ) : null}
      </SurfaceBody>
    </Surface>
  );
};
