import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { cn } from '../../../../lib/utils';
import { ChartTooltip } from './ChartTooltip';
import { prefersReducedMotion, useMeasure } from './measure';
import { PLOT_FOCUS } from './plot';
import { labelWidth, niceTicks, px } from './scale';
import { useScrub } from './useScrub';

// One bar per slot (a month), standing on zero: solid up to the low price, then a lighter step up to the high one. A slot
// with nothing known is an open gap that says so, never a bar borrowed from its neighbours. Ink only: this is the chart
// for money, and nothing coloured sits beside a price.

export interface RangeBarItem {
  key: string;
  /** Under the bar: "May". */
  label: string;
  /** The same in full, for the reading: "May 2027". */
  title?: string;
  low?: number;
  high?: number;
  /** What the reading adds under the figure: "reported". */
  note?: string;
}

export interface RangeBarsProps {
  items: readonly RangeBarItem[];
  /** The key of the slot in question (the chosen month): drawn in full ink, its figure written on it. */
  current?: string;
  label: string;
  /** The words of an open gap: "no fare found". */
  gap: string;
  /** An amount, and a low to high one. */
  formatValue: (n: number) => string;
  formatSpan: (low: number, high?: number) => string;
  height?: number;
  className?: string;
}

const PAD_TOP = 24;
const PAD_BOTTOM = 26;
const MOVE_MS = 280;
const INK_MOVES = 'transition-[fill] duration-[var(--ds-motion-medium)] ease-[var(--ds-ease)] motion-reduce:transition-none';
const wide = (text: string) => labelWidth(text) * 1.2;
const known = (i: RangeBarItem): i is RangeBarItem & { low: number } => typeof i.low === 'number' && Number.isFinite(i.low);

export const RangeBars: React.FC<RangeBarsProps> = ({ items, current, label, gap, formatValue, formatSpan, height = 176, className = '' }) => {
  const [attach, size] = useMeasure<HTMLDivElement>();
  const W = size.width;
  const n = items.length;
  const top = useMemo(() => Math.max(1, ...items.filter(known).map((i) => Math.max(i.low, i.high ?? i.low))), [items]);
  const ticks = useMemo(() => niceTicks(0, top, Math.max(2, Math.floor(height / 60))), [top, height]);
  const showAxis = W >= 260;
  const padR = showAxis && ticks.length ? Math.max(...ticks.map((t) => wide(formatValue(t)))) + 10 : 0;
  const innerW = Math.max(1, W - padR);
  const innerH = height - PAD_TOP - PAD_BOTTOM;
  const y = useCallback((v: number) => PAD_TOP + innerH * (1 - v / top), [innerH, top]);
  const slot = innerW / Math.max(1, n);
  const barW = Math.min(36, Math.max(6, slot * 0.62));
  const x = (i: number) => slot * i + (slot - barW) / 2;

  // New figures grow from zero once; choosing another slot only changes which bar is dark.
  const group = useRef<SVGGElement>(null);
  const key = items.map((i) => `${i.key}:${i.low ?? ''}:${i.high ?? ''}`).join('|');
  const seen = useRef('');
  useLayoutEffect(() => {
    if (W <= 10 || seen.current === key) return;
    seen.current = key;
    if (prefersReducedMotion()) return;
    group.current?.animate?.([{ transform: 'scaleY(0)' }, { transform: 'none' }], { duration: MOVE_MS, easing: 'cubic-bezier(0.2, 0.7, 0.2, 1)' });
  }, [key, W]);

  const said = useCallback(
    (i: number) => {
      const item = items[i];
      if (!item) return '';
      const name = item.title ?? item.label;
      return known(item) ? `${name}. ${formatSpan(item.low, item.high)}${item.note ? `, ${item.note}` : ''}` : `${name}. ${gap}`;
    },
    [items, formatSpan, gap]
  );
  const scrub = useScrub({ count: n, width: W, padL: 0, padR, mode: 'band', label, valueText: said });
  const { clear } = scrub;
  useEffect(() => clear(), [key, clear]);
  const read = scrub.index !== null && scrub.index < n ? scrub.index : null;
  const step = Math.ceil(Math.max(...items.map((i) => wide(i.label) + 6), 1) / slot);

  // Slots in a row with nothing known are one gap, so its words have room.
  const gaps: { from: number; to: number }[] = [];
  items.forEach((item, i) => {
    if (known(item)) return;
    const last = gaps[gaps.length - 1];
    if (last && last.to === i - 1) last.to = i;
    else gaps.push({ from: i, to: i });
  });

  return (
    <div className={cn('relative w-full', className)} style={{ height }}>
      <div {...scrub.bind} ref={attach} data-chart="" className={`absolute inset-0 ${PLOT_FOCUS}`}>
        {W > 10 && (
          <>
            <svg width={W} height={height} viewBox={`0 0 ${W} ${height}`} className="absolute inset-0 block" aria-hidden="true">
              {showAxis &&
                ticks.map((v) => (
                  <g key={v}>
                    <line x1="0" x2={innerW} y1={Math.round(y(v)) + 0.5} y2={Math.round(y(v)) + 0.5} stroke={v === 0 ? 'var(--ds-hairline)' : 'var(--ds-hairline-soft)'} shapeRendering="crispEdges" />
                    <text x={innerW + 8} y={y(v) + 4} fontSize="12" fill="var(--ds-muted)" className="tabular-nums">
                      {formatValue(v)}
                    </text>
                  </g>
                ))}
              {read !== null && <rect x={px(slot * read)} y={PAD_TOP} width={px(slot)} height={innerH} fill="var(--ds-ink)" fillOpacity="0.05" rx="3" />}
              <g ref={group} style={{ transformOrigin: `0 ${y(0)}px` }}>
                {items.map((item, i) => {
                  if (!known(item)) return null;
                  const here = item.key === current;
                  const more = typeof item.high === 'number' && item.high > item.low;
                  return (
                    <g key={item.key} data-range-bar={item.key} data-current={here || undefined}>
                      {more && <rect x={px(x(i))} y={px(y(item.high!))} width={px(barW)} height={px(Math.max(1, y(item.low) - y(item.high!) - 1.5))} rx="3" fill={here ? 'var(--ds-chart-3)' : 'var(--ds-chart-5)'} className={INK_MOVES} />}
                      <path d={standing(px(x(i)), px(y(item.low)), px(barW), px(y(0) - y(item.low)), more ? 0 : 3)} fill={here ? 'var(--ds-chart-1)' : 'var(--ds-chart-4)'} className={INK_MOVES} />
                    </g>
                  );
                })}
              </g>
              {gaps.map((g) => {
                const from = slot * g.from + 3;
                const w = slot * (g.to - g.from + 1) - 6;
                const lines = wide(gap) + 8 <= w ? [gap] : gap.split(' ').every((word) => wide(word) + 4 <= w) ? gap.split(' ') : [];
                return (
                  <g key={g.from} data-range-gap="">
                    <rect x={px(from)} y={px(y(0) - 52)} width={px(Math.max(4, w))} height="52" rx="4" fill="none" stroke="var(--ds-faint)" strokeDasharray="3 3" />
                    {lines.map((l, k) => (
                      <text key={l} x={px(from + w / 2)} y={px(y(0) - 26 + 4 + (k - (lines.length - 1) / 2) * 14)} textAnchor="middle" fontSize="12" fill="var(--ds-muted)">
                        {l}
                      </text>
                    ))}
                  </g>
                );
              })}
              {items.map((item, i) => {
                const here = item.key === current;
                const on = here || i % step === 0;
                if (!on || (!here && items.some((o, k) => o.key === current && Math.abs(k - i) < step && k !== i))) return null;
                const half = wide(item.label) / 2;
                return (
                  <text key={item.key} x={px(Math.min(innerW - half, Math.max(half, slot * (i + 0.5))))} y={height - 8} textAnchor="middle" fontSize="12" fontWeight={here ? 600 : 400} fill={here ? 'var(--ds-ink)' : 'var(--ds-muted)'}>
                    {item.label}
                  </text>
                );
              })}
              {items.map((item, i) => {
                if (item.key !== current || !known(item)) return null;
                const text = formatSpan(item.low, item.high);
                const top = y(Math.max(item.low, item.high ?? item.low));
                // Wider than its slot it may only stand over neighbours that end below it. Else it goes above them all, on a line
                // down to its own bar.
                const reach = wide(text) / 2 / slot + 0.5;
                const clear = items.every((o, k) => k === i || Math.abs(k - i) >= reach || !known(o) || y(Math.max(o.low, o.high ?? o.low)) > top - 4);
                const at = clear ? top - 7 : PAD_TOP - 9;
                const half = wide(text) / 2;
                const middle = slot * (i + 0.5);
                return (
                  <g key="figure">
                    {!clear && top - 3 > at + 5 && <line x1={px(middle)} x2={px(middle)} y1={px(at + 4)} y2={px(top - 3)} stroke="var(--ds-muted)" />}
                    <text x={px(Math.min(innerW - half - 1, Math.max(half + 1, middle)))} y={px(at)} textAnchor="middle" fontSize="12" fontWeight="600" fill="var(--ds-ink)" stroke="var(--ds-surface)" strokeWidth="3" paintOrder="stroke" className="tabular-nums">
                      {text}
                    </text>
                  </g>
                );
              })}
            </svg>
            {read !== null && (
              <ChartTooltip
                x={slot * (read + 0.5)}
                y={known(items[read]) ? y(Math.max(items[read].low!, items[read].high ?? 0)) : y(0) - 52}
                bounds={{ width: W, height }}
                heading={items[read].title ?? items[read].label}
                rows={known(items[read]) ? [{ value: formatSpan(items[read].low!, items[read].high) }, ...(items[read].note ? [{ value: items[read].note! }] : [])] : [{ value: gap }]}
                placement={scrub.touching ? 'top' : 'point'}
                className="text-[12px]"
              />
            )}
          </>
        )}
      </div>
    </div>
  );
};

/** A bar with a round top that stands square on the axis. */
export const standing = (x: number, y: number, w: number, h: number, r: number): string => {
  const c = Math.min(r, w / 2, h);
  return c > 0 ? `M${x},${px(y + h)}V${px(y + c)}Q${x},${y} ${px(x + c)},${y}H${px(x + w - c)}Q${px(x + w)},${y} ${px(x + w)},${px(y + c)}V${px(y + h)}Z` : `M${x},${px(y + h)}V${y}H${px(x + w)}V${px(y + h)}Z`;
};
