import React, { useMemo, useState } from 'react';
import type { PortfolioArtifact, PortfolioPosition, StockRange } from '../../../apiTypes';
import { cn } from '../../../lib/utils';
import { Icon } from '../../icons';
import { Segmented } from '../../ds/Segmented';
import { FOCUS_RING_FLUSH, MUTED, TRANSITION, WIDGET_BODY, WIDGET_CAPTION, WIDGET_FIGURE, WIDGET_FIGURE_LG, WIDGET_LABEL, WIDGET_VALUE } from '../studioDesign';
import { FactList, Glance, GlanceMeta, LinkGroup, NumberRoll, PeekLine, Surface, SurfaceBody, SurfaceTitle, SymbolLogo, formatPercent, timeLabel, useCompact, useLinked, useLiveData, useWidgetView } from './kit';
import { MissingLine, Move, useStamp } from './MarketParts';
import { dayText, namesText, quoteText, whenText } from './marketWords';
import { daySentence, holdingsOf, kindOf, leanOf, leanSentence, type Holding } from './markets/holdings';
import { LINE_COLORS, alignByDay, percentFrom, shortPercent } from './markets/model';
import { MoveRows, NextSteps, Part, RangeMoves, finite } from './markets/parts';
import { TrailChart } from './markets/TrailChart';

// Holdings at today's prices. A holding is the same thing wherever it stands: pointing at its row lights its piece of the
// bar and its part of the day.
//  - compact: the total, the day in money, who made it, how the whole is split and the largest holdings.
//  - detailed: the same shares over the past year against an index, what moved today in money on one scale, where the whole
//    leans, what it paid, and each holding, which opens.
// A position is written in its own currency; the total is in one, with the rates it was added up at. What had no rate or no
// price is named, never counted as nothing. The card says what is. It never says what to buy or sell.

type Order = 'value' | 'day' | 'return';
type Lean = 'kind' | 'currency' | 'holding';
type Span = '1M' | '6M' | '1Y';

/** Pieces past this many are one: thin slivers cannot be told apart. */
const MAX_PIECES = 6;
const GLANCE_HOLDINGS = 4;
const SPAN_DAYS: Record<Span, number> = { '1M': 31, '6M': 184, '1Y': 372 };
const SPAN_NAME: Record<Span, string> = { '1M': 'past month', '6M': 'past 6 months', '1Y': 'past year' };

const Piece: React.FC<{ keys: string[]; share: number; color: string; faint?: boolean }> = ({ keys, share, color, faint }) => {
  const link = useLinked(keys[0]);
  return <span {...link.bind} data-piece={keys[0]} style={{ flexGrow: share, flexBasis: 0, background: color, opacity: link.dim || faint ? 0.3 : 1 }} />;
};

const usePieces = (list: readonly Holding[]) =>
  useMemo(() => {
    const weighed = list.filter((h) => (h.weight ?? 0) > 0);
    const own = weighed.length > MAX_PIECES ? weighed.slice(0, MAX_PIECES - 1) : weighed;
    const rest = weighed.slice(own.length);
    return [
      ...own.map((h, i) => ({ keys: [h.key], name: h.name, share: h.weight!, color: LINE_COLORS[i] })),
      ...(rest.length ? [{ keys: rest.map((h) => h.key), name: `${rest.length} others`, share: rest.reduce((s, h) => s + h.weight!, 0), color: 'var(--ds-chart-3)' }] : [])
    ];
  }, [list]);

const WeightBar: React.FC<{ pieces: ReturnType<typeof usePieces>; picked?: string | null }> = ({ pieces, picked }) => (
  <div role="img" aria-label={`Shares of the whole: ${pieces.map((s) => `${s.name} ${s.share.toFixed(0)}%`).join(', ')}`} className="mk-parts">
    {pieces.map((s) => <Piece key={s.keys[0]} keys={s.keys} share={s.share} color={s.color} faint={Boolean(picked && !s.keys.includes(picked))} />)}
  </div>
);

const Swatch: React.FC<{ color?: string }> = ({ color }) => <span aria-hidden="true" className="size-2 shrink-0 rounded-full" style={{ background: color ?? 'var(--ds-hairline)' }} />;

/** One holding in the full card. It opens on what it cost, what it earned and what it paid. */
const HoldingRow: React.FC<{ h: Holding; color?: string; most: number; move?: number; home: string; open: boolean; onToggle: () => void }> = ({ h, color, most, move, home, open, onToggle }) => {
  const link = useLinked(h.key);
  const { p } = h;
  const facts = [
    finite(p.shares) && finite(p.costBasis) ? { label: 'Bought at', value: quoteText(p.costBasis, h.currency, p.symbol) } : null,
    finite(p.totalPnl) ? { label: 'Since bought', value: <Move text={`${signed(p.totalPnl, (n) => quoteText(n, h.currency))}${finite(p.totalPnlPercent) ? ` (${formatPercent(p.totalPnlPercent, 1)})` : ''}`} by={p.totalPnl} /> } : null,
    finite(p.dayPnl) ? { label: 'Today, from its price', value: <Move text={signed(p.dayPnl, (n) => quoteText(n, h.currency))} by={p.dayPnl} /> } : null,
    finite(p.dayFx) ? { label: `Today, from ${h.currency}`, value: <Move text={signed(p.dayFx, (n) => quoteText(n, home))} by={p.dayFx} /> } : null,
    finite(p.paidYear) ? { label: 'Dividends in a year', value: quoteText(p.paidYear, h.currency) } : null,
    p.sector ? { label: 'Kind', value: p.sector } : null
  ].filter((f): f is NonNullable<typeof f> => f !== null);
  return (
    <li>
      <button type="button" {...link.bind} aria-expanded={open} onClick={onToggle} className={cn('w-full px-[var(--widget-pad)] py-2 text-start can-hover:hover:bg-[var(--ds-hover)]', link.on && 'bg-[var(--ds-hover)]', TRANSITION, FOCUS_RING_FLUSH)}>
        <span className="mk-held">
          <span className="flex min-w-0 items-center gap-2.5">
            <Swatch color={color} />
            <SymbolLogo symbol={p.symbol} name={p.name} size={24} />
            <span className="min-w-0">
              <span className={cn('flex items-center gap-1', WIDGET_VALUE)}><span className="truncate">{h.name}</span><Icon name="chevron-down" size={12} className={cn('shrink-0', MUTED, TRANSITION, open && 'rotate-180')} /></span>
              <span className={cn('block', WIDGET_CAPTION)}>{finite(p.shares) ? `${p.shares.toLocaleString()} at ${quoteText(p.price, h.currency, p.symbol)}` : quoteText(p.price, h.currency, p.symbol)}</span>
            </span>
          </span>
          <span data-bar="" aria-hidden="true">{finite(h.weight) ? <span className="block h-2 rounded-sm" style={{ width: `max(3px, ${(h.weight / most) * 100}%)`, background: color ?? 'var(--ds-chart-3)' }} /> : null}</span>
          <span className="text-end tabular-nums">
            <span className={cn('block', WIDGET_VALUE)}>{finite(h.value) ? quoteText(h.value, h.currency) : ''}</span>
            <span className={cn('block', WIDGET_LABEL)}>{finite(h.weight) ? `${h.weight.toFixed(1)}%` : 'not in the total'}{', '}{finite(move) ? <Move percent={move} /> : 'move not known'}</span>
          </span>
        </span>
      </button>
      {open ? (
        <div className="mk-open flex flex-col gap-3 px-[var(--widget-pad)] pb-4 pt-1">
          <FactList facts={facts} />
          <NextSteps steps={[{ label: `Open ${h.name}`, icon: 'chart-line', ask: `How is ${h.name} (${p.symbol}) doing?` }, { label: 'What moved it', icon: 'calendar', ask: `What is behind the latest move of ${h.name} (${p.symbol})?` }]} />
        </div>
      ) : null}
    </li>
  );
};

const signed = (n: number, format: (n: number) => string): string => `${n > 0 ? '+' : n < 0 ? '-' : ''}${format(Math.abs(n))}`;

/** What these shares were worth over the year, as a move, beside a broad index. */
const PastPart: React.FC<{ past: NonNullable<PortfolioArtifact['past']>; currency: string }> = ({ past, currency }) => {
  const [chosen, setSpan] = useWidgetView<Span>('span', '1Y');
  const lined = useMemo(
    () => alignByDay([{ id: 'held', points: past.points }, ...(past.index?.points.length ? [{ id: 'index', points: past.index.points }] : [])]),
    [past]
  );
  const last = Date.parse(lined.dates[lined.dates.length - 1] ?? '');
  const startOf = (s: Span): number => lined.dates.findIndex((d) => (last - Date.parse(d)) / 86_400_000 <= SPAN_DAYS[s]);
  const spans = (['1M', '6M', '1Y'] as const).filter((s, i, all) => lined.dates.length - startOf(s) > 3 && (i === 0 || startOf(s) < startOf(all[i - 1])));
  if (!spans.length) return null;
  const span = spans.includes(chosen) ? chosen : spans[spans.length - 1];
  const from = startOf(span);
  const dates = lined.dates.slice(from);
  const [held, index] = lined.values.map((v) => percentFrom(v.slice(from)));
  const worth = lined.values[0].slice(from);
  const end = dates.length - 1;
  const range = span as StockRange;
  return (
    <Part title="These shares over time">
      <p className={cn('m-0', WIDGET_BODY)}>
        {`Over the ${SPAN_NAME[span]} what you hold now went ${held[end] < 0 ? 'down' : 'up'} ${shortPercent(Math.abs(held[end])).replace('+', '')}`}
        {index && past.index ? `. The ${past.index.name} went ${index[end] < 0 ? 'down' : 'up'} ${shortPercent(Math.abs(index[end])).replace('+', '')}.` : '.'}
      </p>
      <div className="mt-2">
        {spans.length > 1 ? <RangeMoves<Span> label="Time range" value={span} onChange={setSpan} options={spans.map((s) => ({ value: s, label: s, name: SPAN_NAME[s], percent: percentFrom(lined.values[0].slice(startOf(s))).at(-1) }))} /> : null}
        <TrailChart
          name="What you hold now, over time" dates={dates} range={range} zero baseline={0} format={shortPercent}
          lines={[{ id: 'held', name: 'Yours', tag: shortPercent(held[end]), color: LINE_COLORS[0], values: held }, ...(index && past.index ? [{ id: 'index', name: past.index.name, tag: shortPercent(index[end]), color: LINE_COLORS[1], values: index }] : [])]}
          words={(i, since) => (since === undefined ? `${timeLabel(dates[i], range)}, ${quoteText(worth[i], currency)}` : `${timeLabel(dates[since], range)} to ${timeLabel(dates[i], range)}, ${shortPercent((worth[i] / worth[since] - 1) * 100)}`)}
        />
      </div>
      <p className={cn('m-0', WIDGET_CAPTION)}>Today's shares all the way back. It is not your own history: it does not know when you bought or sold.</p>
    </Part>
  );
};

export const PortfolioCard: React.FC<{ data: PortfolioArtifact }> = ({ data }) => {
  const compact = useCompact();
  const live = useLiveData();
  const [order, setOrder] = useWidgetView<Order>('order', 'value');
  const [lean, setLean] = useWidgetView<Lean>('lean', 'kind');
  const [picked, setPicked] = useState<string | null>(null);
  const stamp = useStamp(data.stamp);
  const { list, total: worth, currency } = useMemo(() => holdingsOf(data), [data]);
  const pieces = usePieces(list);
  if (!list.length) return null;

  const totals = data.totals ?? {};
  const title = data.title ?? 'What you hold';
  const money = (n: number) => quoteText(n, currency);
  const inFull = (n: number) => signed(n, money);
  const readAt = live.asOf ?? data.asOf;
  const when = stamp.length ? stamp : readAt ? [`Prices at ${whenText(readAt)}`] : [];
  const rates = (data.rates ?? []).map((r) => `1 ${r.from} = ${r.rate.toLocaleString(undefined, { maximumFractionDigits: 4 })} ${currency}${r.date ? ` (${dayText(r.date)})` : ''}`);
  const count = list.length === 1 ? '1 holding' : `${list.length} holdings`;
  const colorOf = (key: string) => pieces.find((s) => s.keys.includes(key))?.color;
  const total = (size: string) => (finite(worth) ? <span className={cn(size, 'tabular-nums')}><NumberRoll value={worth} format={money} live={worth} of="total" /></span> : <span className={WIDGET_LABEL}>No total</span>);
  const moveWords = (by: number | undefined, percent: number | undefined): string => {
    const amount = finite(by) ? inFull(by) : '';
    const share = finite(percent) ? formatPercent(percent) : '';
    return amount && share ? `${amount} (${share})` : amount || share;
  };
  const dayMove = moveWords(totals.dayPnl, totals.dayPnlPercent);
  const returnMove = moveWords(totals.totalPnl, totals.totalPnlPercent);
  const who = daySentence(list, inFull);
  // The exchange rate's part is not in the day's figure: that one is prices alone.
  const fx = list.reduce((s, h) => s + (finite(h.p.dayFx) ? h.p.dayFx : 0), 0);
  const fxNames = [...new Set(list.filter((h) => finite(h.p.dayFx)).map((h) => h.currency))];
  const gaps = (
    <>
      <MissingLine names={data.missing} className="mt-0.5" />
      {data.notInTotals?.length ? <p className={cn('m-0 mt-0.5', WIDGET_CAPTION)}>{`Holdings in ${namesText(data.notInTotals)} are not in the total: no exchange rate was found.`}</p> : null}
    </>
  );

  if (compact) {
    const shown = list.slice(0, GLANCE_HOLDINGS);
    const more = list.length - shown.length;
    return (
      <Surface tone="plain">
        <SurfaceBody className="pt-[var(--widget-pad)]">
          <LinkGroup>
            <Glance>
              <div className="mk-quote">
                <div className="min-w-0">
                  <SurfaceTitle>{title}</SurfaceTitle>
                  <p className="m-0 flex flex-wrap items-baseline gap-x-2.5">
                    {total(WIDGET_FIGURE)}
                    {dayMove ? <span className={WIDGET_BODY}><Move text={dayMove} by={totals.dayPnl ?? totals.dayPnlPercent} /> on the day</span> : null}
                  </p>
                  <PeekLine className={cn('mt-0.5', WIDGET_BODY)}>{who || leanSentence(list, currency) || count}</PeekLine>
                  <GlanceMeta items={when} className="mt-1" />
                  {gaps}
                </div>
                <div className="min-w-0">
                  {pieces.length > 1 ? <WeightBar pieces={pieces} /> : null}
                  <MoveRows
                    className="mk-weights mt-1.5"
                    rows={shown.map((h) => ({
                      id: h.key, name: h.name, value: 0, plain: true, mark: <Swatch color={colorOf(h.key)} />,
                      text: finite(h.value) ? quoteText(h.value, h.currency) : quoteText(h.p.price, h.currency, h.p.symbol),
                      share: finite(h.weight) && pieces.length > 1 ? `${h.weight.toFixed(0)}%` : '',
                      extra: finite(h.p.changePercent) ? <Move percent={h.p.changePercent} /> : 'not known',
                      detail: [finite(h.p.shares) ? `${h.name}: ${h.p.shares.toLocaleString()} at ${quoteText(h.p.price, h.currency, h.p.symbol)}` : '', finite(h.p.totalPnlPercent) ? `${formatPercent(h.p.totalPnlPercent, 1)} since bought` : ''].filter(Boolean).join(', ')
                    }))}
                  />
                  {more > 0 ? <p className={cn('m-0', WIDGET_CAPTION)}>{more === 1 ? 'and 1 more' : `and ${more} more`}</p> : null}
                </div>
              </div>
            </Glance>
          </LinkGroup>
        </SurfaceBody>
      </Surface>
    );
  }

  const hasReturn = list.some((h) => finite(h.p.totalPnlPercent));
  const by = order === 'return' && !hasReturn ? 'value' : order;
  const moveOf = (p: PortfolioPosition) => (by === 'return' ? p.totalPnlPercent : p.changePercent);
  const ordered = by === 'value' ? list : [...list].sort((a, b) => (moveOf(b.p) ?? -Infinity) - (moveOf(a.p) ?? -Infinity));
  const most = Math.max(1, ...list.map((h) => h.weight ?? 0));
  const today = list.filter((h) => finite(h.day)).sort((a, b) => b.day! - a.day!);
  const kinds = leanOf(list, (h) => kindOf(h.p));
  const known = list.some((h) => h.p.sector);
  const currencies = leanOf(list, (h) => h.currency);
  const leans = [...(known ? ['kind' as const] : []), ...(currencies.length > 1 ? ['currency' as const] : []), 'holding' as const];
  const way = leans.includes(lean) ? lean : leans[0];
  const parts = way === 'kind' ? kinds : way === 'currency' ? currencies : leanOf(list, (h) => h.name);
  const paid = data.income?.year;

  return (
    <Surface
      header={<><SurfaceTitle>{title}</SurfaceTitle><GlanceMeta items={[count, `added up in ${currency}`]} /></>}
      footer={<><GlanceMeta items={[...when, rates.length ? `Added up at ${rates.join(', ')}` : null]} />{gaps}</>}
    >
      <LinkGroup>
        <SurfaceBody className="flex flex-col gap-6">
          <div>
            <p className="m-0">{total(WIDGET_FIGURE_LG)}</p>
            {dayMove || returnMove ? (
              <p className={cn('m-0', WIDGET_BODY)}>
                {dayMove ? <><Move text={dayMove} by={totals.dayPnl ?? totals.dayPnlPercent} /> on the day. </> : null}
                {returnMove ? <><Move text={returnMove} by={totals.totalPnl ?? totals.totalPnlPercent} /> since bought.</> : null}
              </p>
            ) : null}
            {pieces.length > 1 ? <div className="mt-3"><WeightBar pieces={pieces} picked={picked} /></div> : null}
          </div>

          {data.past && data.past.points.length > 3 ? <PastPart past={data.past} currency={currency} /> : null}

          {today.length > 1 || list.length > 1 ? (
            <Glance>
              <div className="mk-split">
                {today.length > 1 ? (
                  <Part title="What moved it on the day">
                    <MoveRows rows={today.map((h) => ({ id: h.key, name: h.name, value: h.day!, text: inFull(h.day!), detail: [finite(h.p.changePercent) ? `${formatPercent(h.p.changePercent)} on ${finite(h.weight) ? `${h.weight.toFixed(0)}% of the whole` : quoteText(h.value ?? 0, h.currency)}` : ''].join('') }))} />
                    {fxNames.length && fx ? <p className={cn('m-0 mt-1.5', WIDGET_LABEL)}>{`Exchange rates come on top: `}<Move text={inFull(fx)} by={fx} />{` from ${namesText(fxNames)}.`}</p> : null}
                  </Part>
                ) : null}
                {parts.length > 1 || leans.length > 1 ? (
                  <Part title="Where it leans">
                    <p className={cn('m-0 mb-2', WIDGET_BODY)}>{leanSentence(list, currency)}</p>
                    {leans.length > 1 ? <Segmented<Lean> size="sm" label="Split by" value={way} onChange={setLean} options={leans.map((l) => ({ value: l, label: l === 'kind' ? 'Kind' : l === 'currency' ? 'Currency' : 'Holding' }))} /> : null}
                    <MoveRows className="mt-1.5" rows={parts.map((g) => ({ id: g.keys[0], name: g.name, value: g.share, plain: true, text: `${g.share < 1 ? 'under 1' : g.share.toFixed(0)}%`, detail: g.keys.length > 1 ? namesText(g.keys.map((k) => list.find((h) => h.key === k)!.name)).slice(0, 88) : undefined }))} />
                  </Part>
                ) : null}
              </div>
            </Glance>
          ) : null}

          {paid ? (
            <p className={cn('m-0', WIDGET_BODY)}>
              {`These shares paid ${money(paid)} in dividends over the past year${finite(worth) && worth > 0 ? `, ${((paid / worth) * 100).toFixed(1)}% of what they are worth` : ''}.`}
              {data.income!.of < list.length ? ` Read for ${data.income!.of} of ${list.length} holdings.` : ''}
            </p>
          ) : null}
        </SurfaceBody>

        <div className="border-t border-[var(--ds-hairline-soft)]">
          {list.length > 1 ? (
            <div className="flex flex-wrap items-center justify-between gap-2 px-[var(--widget-pad)] py-3">
              <h4 className={cn('m-0', WIDGET_VALUE)}>Each holding</h4>
              <Segmented<Order>
                size="sm" label="Order" value={by} onChange={setOrder}
                options={[{ value: 'value' as const, label: 'Largest' }, { value: 'day' as const, label: 'Today' }, ...(hasReturn ? [{ value: 'return' as const, label: 'Since bought' }] : [])]}
              />
            </div>
          ) : null}
          <Glance>
            <ul className="m-0 list-none divide-y divide-[var(--ds-hairline-soft)] p-0">
              {ordered.map((h) => <HoldingRow key={h.key} h={h} color={colorOf(h.key)} most={most} move={moveOf(h.p)} home={currency} open={picked === h.key} onToggle={() => setPicked((k) => (k === h.key ? null : h.key))} />)}
            </ul>
          </Glance>
        </div>
        <SurfaceBody className="pt-3">
          <NextSteps steps={[{ label: 'News on these holdings', icon: 'file-text', ask: `What is the latest news on ${namesText(list.slice(0, 5).map((h) => h.name))}?` }, { label: 'When do they report', icon: 'calendar', ask: `When do ${namesText(list.slice(0, 5).map((h) => h.name))} report results next?` }]} />
        </SurfaceBody>
      </LinkGroup>
    </Surface>
  );
};
