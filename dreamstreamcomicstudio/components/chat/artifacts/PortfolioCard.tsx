import React, { useMemo, useState } from 'react';
import type { PortfolioArtifact, PortfolioPosition } from '../../../apiTypes';
import { cn } from '../../../lib/utils';
import { FOCUS_RING_FLUSH, TRANSITION } from '../studioDesign';
import { Segmented } from '../../ds/Segmented';
import { Surface, SurfaceTitle, NumberRoll, PiePlot, Sparkline, SymbolLogo, TrendPill, formatPrice, formatPercent, formatSigned, relativeTime, useMeasure, useCompact, useLiveData, useWidgetView, BULL, BEAR, NEUTRAL, PALETTES } from './kit';

// Live-priced holdings: what they are worth, what moved, and how much of the whole each one is. A holding and its
// slice are the same thing: pointing at either lights both.
//  - compact: the total, the day, and the three largest holdings.
//  - detailed: the ring beside the list, which can be put in order of value, of the day or of the return.

type Order = 'value' | 'day' | 'return';

const inkOf = (n?: number): string => (typeof n === 'number' && n > 0 ? BULL : typeof n === 'number' && n < 0 ? BEAR : NEUTRAL);
const valueOf = (p: PortfolioPosition): number | undefined => (typeof p.value === 'number' ? p.value : typeof p.shares === 'number' ? p.shares * p.price : undefined);
/** Slices past this many are one, called "Other": thin slivers in repeating colours cannot be told apart. */
const MAX_SLICES = 7;

export const PortfolioCard: React.FC<{ data: PortfolioArtifact }> = ({ data }) => {
  const compact = useCompact();
  const live = useLiveData();
  const [order, setOrder] = useWidgetView<Order>('order', 'value');
  const [picked, setPicked] = useWidgetView<string | null>('holding', null);
  const [over, setOver] = useState<string | null>(null);
  const [attach, size] = useMeasure<HTMLDivElement>();
  // By the card's own width, not the window's: a narrow card on a wide screen is still narrow.
  const beside = size.width >= 520;
  const currency = data.currency ?? 'USD';
  const totals = data.totals ?? {};

  const { holdings, totalValue } = useMemo(() => {
    const list = (data.positions ?? []).map((p, i) => ({ p, key: `${p.symbol}:${i}`, value: valueOf(p) }));
    const summed = list.reduce((sum, h) => sum + (h.value ?? 0), 0);
    const total = data.totals?.value ?? (summed > 0 ? summed : undefined);
    const weigh = list.map((h) => ({ ...h, weight: h.p.weightPct ?? (typeof h.value === 'number' && total ? (h.value / total) * 100 : undefined) }));
    weigh.sort((a, b) => (b.value ?? b.weight ?? 0) - (a.value ?? a.weight ?? 0));
    return { holdings: weigh, totalValue: total };
  }, [data.positions, data.totals]);

  const slices = useMemo(() => {
    const colors = PALETTES.brand.series;
    const weighted = holdings.filter((h) => (h.weight ?? 0) > 0);
    const own = weighted.length > MAX_SLICES ? weighted.slice(0, MAX_SLICES - 1) : weighted;
    const rest = weighted.slice(own.length);
    const list = own.map((h, i) => ({ keys: [h.key], name: h.p.symbol, value: h.weight ?? 0, color: colors[i % colors.length] }));
    if (rest.length) list.push({ keys: rest.map((h) => h.key), name: `${rest.length} others`, value: rest.reduce((sum, h) => sum + (h.weight ?? 0), 0), color: 'var(--ds-chart-3)' });
    return list;
  }, [holdings]);

  if (!holdings.length) return null;

  const focused = over ?? picked;
  const focusSlice = slices.findIndex((s) => focused !== null && s.keys.includes(focused));
  const colorOf = (key: string) => slices.find((s) => s.keys.includes(key))?.color;
  const hasReturn = holdings.some((h) => typeof h.p.totalPnlPercent === 'number');
  const by = order === 'return' && !hasReturn ? 'value' : order;
  const moveOf = (p: PortfolioPosition) => (by === 'return' ? p.totalPnlPercent : p.changePercent);
  const ordered = by === 'value' ? holdings : [...holdings].sort((a, b) => (moveOf(b.p) ?? -Infinity) - (moveOf(a.p) ?? -Infinity));

  const header = <SurfaceTitle>{data.title ?? 'Portfolio'}</SurfaceTitle>;
  const hasDay = typeof totals.dayPnl === 'number' || typeof totals.dayPnlPercent === 'number';
  const headerRight = (
    <div className="flex flex-col items-end gap-1">
      {typeof totalValue === 'number' ? (
        <NumberRoll value={totalValue} format={(n) => formatPrice(n, currency)} live={totalValue} of="total" className="-mx-1 px-1 text-xl font-semibold leading-none tracking-tight tabular-nums text-[var(--ds-ink)]" />
      ) : (
        <span className="text-xl font-semibold leading-none text-[var(--ds-muted)]">—</span>
      )}
      {hasDay && <TrendPill change={totals.dayPnl} changePercent={totals.dayPnlPercent} size="sm" />}
      {!compact && typeof totals.totalPnl === 'number' && (
        <span className="text-[11px] text-[var(--ds-muted)]">
          Total return{' '}
          <span className="font-medium tabular-nums" style={{ color: inkOf(totals.totalPnl) }}>
            {formatSigned(totals.totalPnl)}
            {typeof totals.totalPnlPercent === 'number' && ` (${formatPercent(totals.totalPnlPercent)})`}
          </span>
        </span>
      )}
    </div>
  );

  if (compact) {
    return (
      <Surface header={header} right={headerRight}>
        <div className="divide-y divide-[var(--ds-hairline-soft)] border-t border-[var(--ds-hairline-soft)]">
          {holdings.slice(0, 3).map(({ p, key, value }) => (
            <div key={key} className="flex items-center gap-2 px-3 py-1.5">
              <span className="min-w-0 flex-1 truncate text-xs font-semibold text-[var(--ds-ink)]">{p.symbol}</span>
              <span className="w-16 shrink-0 text-right text-[11px] font-semibold tabular-nums" style={{ color: inkOf(p.changePercent) }}>
                {formatPercent(p.changePercent)}
              </span>
              <span className="w-24 shrink-0 text-right text-xs tabular-nums text-[var(--ds-ink)]">{formatPrice(value, currency)}</span>
            </div>
          ))}
        </div>
      </Surface>
    );
  }

  const asOf = live.canRefresh ? undefined : relativeTime(live.asOf ?? data.asOf);
  const pick = (key: string) => setPicked((k) => (k === key ? null : key));
  const count = holdings.length === 1 ? '1 holding' : `${holdings.length} holdings`;

  return (
    <Surface header={header} right={headerRight} footer={asOf ? <div className="text-[11px] text-[var(--ds-muted)]">Updated {asOf}</div> : undefined}>
      <div ref={attach} className={cn(beside && 'flex items-start gap-3')}>
        {slices.length > 1 && (
          <PiePlot
            donut
            slices={slices}
            focus={focusSlice >= 0 ? focusSlice : null}
            onFocus={(i) => setOver(i === null ? null : slices[i].keys[0])}
            onPick={(i) => pick(slices[i].keys[0])}
            formatValue={(n) => `${n.toFixed(1)}%`}
            hub={{ value: String(holdings.length), label: holdings.length === 1 ? 'holding' : 'holdings' }}
            label={`Share of each of ${count}`}
            className={beside ? 'mb-3 ml-3 mt-1 w-44 shrink-0' : 'mx-auto mb-3 w-40'}
          />
        )}
        <div className="min-w-0 flex-1">
          {holdings.length > 1 && (
            <div className={cn('flex px-3 pb-2', beside ? 'justify-end' : 'justify-center')}>
              <Segmented<Order>
                size="sm"
                label="Order"
                value={by}
                onChange={setOrder}
                className="[&>button]:flex-auto"
                options={[
                  { value: 'value' as const, label: <span className="text-[11px] font-semibold">Largest</span> },
                  { value: 'day' as const, label: <span className="text-[11px] font-semibold">Today</span> },
                  ...(hasReturn ? [{ value: 'return' as const, label: <span className="text-[11px] font-semibold">Return</span> }] : [])
                ]}
              />
            </div>
          )}
          <ul className="divide-y divide-[var(--ds-hairline-soft)] border-t border-[var(--ds-hairline-soft)]">
            {ordered.map(({ p, key, value, weight }) => {
              const move = moveOf(p);
              const lit = focused !== null && (focused === key || (focusSlice >= 0 && over !== null && slices[focusSlice].keys.includes(key)));
              return (
                <li key={key}>
                  <button
                    type="button"
                    aria-pressed={picked === key}
                    onClick={() => pick(key)}
                    onPointerEnter={(e) => e.pointerType !== 'touch' && setOver(key)}
                    onPointerLeave={() => setOver(null)}
                    onFocus={() => setOver(key)}
                    onBlur={() => setOver(null)}
                    className={cn('flex min-h-11 w-full items-center gap-2 px-3 py-2 text-left', lit && 'bg-[var(--ds-well)]', TRANSITION, FOCUS_RING_FLUSH)}
                  >
                    <span aria-hidden="true" className="h-6 w-1 shrink-0 rounded-full" style={{ backgroundColor: colorOf(key) ?? 'var(--ds-hairline)' }} />
                    <SymbolLogo symbol={p.symbol} name={p.name} size={26} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-xs font-semibold leading-tight text-[var(--ds-ink)]">{p.symbol}</span>
                      {p.name && <span className="block truncate text-[11px] leading-4 text-[var(--ds-muted)]">{p.name}</span>}
                    </span>
                    {p.spark && p.spark.length > 1 && (
                      <span className={cn('w-16 shrink-0', size.width < 420 && 'hidden')}>
                        <Sparkline values={p.spark} color={inkOf(p.changePercent)} width={64} height={24} fill={false} />
                      </span>
                    )}
                    <span className="shrink-0 text-right">
                      <span className="block text-xs font-semibold leading-tight tabular-nums text-[var(--ds-ink)]">{formatPrice(value, currency)}</span>
                      {typeof weight === 'number' && <span className="block text-[11px] leading-4 tabular-nums text-[var(--ds-muted)]">{weight.toFixed(1)}%</span>}
                    </span>
                    <span className="w-16 shrink-0 text-right text-[11px] font-semibold tabular-nums" style={{ color: inkOf(move) }}>
                      {formatPercent(move)}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      </div>
    </Surface>
  );
};
