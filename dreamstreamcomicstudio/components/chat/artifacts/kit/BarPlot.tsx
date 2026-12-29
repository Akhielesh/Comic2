import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { ChartTooltip, type TooltipRow } from './ChartTooltip';
import { prefersReducedMotion } from './measure';
import { Grid, PLOT_FOCUS, gridSignature, seriesKey, spreadMarks, usePlotBox, type PlotSize } from './plot';
import type { PlotLine } from './MultiLineChart';
import { domainOf, px } from './scale';
import { useScrub } from './useScrub';

// Bars, side by side or stacked. They stand on zero, always. A change moves each bar from where it was to where it
// goes (a transform, so nothing is laid out again), the first time up from the baseline.

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const MOVE_MS = 280;
const STAGGER_MS = 24;

export const BarPlot: React.FC<
  {
    lines: PlotLine[];
    labels: string[];
    label: string;
    stacked?: boolean;
    formatValue: (n: number) => string;
    className?: string;
  } & PlotSize
> = ({ lines, labels, label, stacked = false, formatValue, className = '', ...size }) => {
  const n = labels.length;
  const shown = useMemo(() => lines.map((l, k) => ({ l, k })).filter(({ l }) => !l.hidden), [lines]);
  const [min, max] = useMemo(() => {
    const totals = stacked
      ? labels.flatMap((_, i) => {
          const at = shown.map(({ l }) => (Number.isFinite(l.values[i]) ? l.values[i] : 0));
          return [at.filter((v) => v > 0).reduce((a, b) => a + b, 0), at.filter((v) => v < 0).reduce((a, b) => a + b, 0)];
        })
      : shown.flatMap(({ l }) => l.values);
    return domainOf(totals, { includeZero: true });
  }, [shown, labels, stacked]);
  const { attach, box, minH, labelled, ticks, ready } = usePlotBox(size, min, max, formatValue);
  const { W, H } = box;
  const bottom = useMemo(() => (labelled ? spreadMarks(labels, box.innerW, true) : []), [labelled, labels, box.innerW]);

  const y = useCallback((v: number) => box.padTop + box.innerH * (1 - (v - min) / (max - min || 1)), [box, min, max]);
  const slot = box.innerW / Math.max(1, n);
  const zero = y(0);
  const bars = useMemo(() => {
    const out: { key: string; line: number; cat: number; rect: Rect }[] = [];
    const inner = Math.min(slot * 0.72, stacked ? 56 : 56 * Math.max(1, shown.length));
    labels.forEach((_, i) => {
      const left = box.padL + slot * i + (slot - inner) / 2;
      let up = 0;
      let down = 0;
      shown.forEach(({ l, k }, at) => {
        const v = l.values[i];
        if (!Number.isFinite(v)) return;
        if (stacked) {
          const from = v >= 0 ? up : down;
          if (v >= 0) up += v;
          else down += v;
          const top = y(Math.max(from, from + v));
          out.push({ key: `${k}:${i}`, line: k, cat: i, rect: { x: left, y: top, w: inner, h: y(Math.min(from, from + v)) - top } });
        } else {
          const w = inner / shown.length;
          const top = Math.min(y(v), zero);
          out.push({ key: `${k}:${i}`, line: k, cat: i, rect: { x: left + w * at, y: top, w: Math.max(1, w - (shown.length > 1 ? 1.5 : 0)), h: Math.max(v === 0 ? 0 : 1, Math.abs(y(v) - zero)) } });
        }
      });
    });
    return out;
  }, [labels, shown, stacked, slot, box, y, zero]);

  const refs = useRef(new Map<string, SVGRectElement>());
  const before = useRef<Map<string, Rect> | null>(null);
  const frame = useRef('');
  const key = useMemo(() => `${lines.map((l) => `${l.hidden ? 0 : 1}${seriesKey(l.values)}`).join('|')}|${stacked}`, [lines, stacked]);
  const last = useRef('');
  useLayoutEffect(() => {
    if (!ready) return;
    const at = `${W}x${H}`;
    // The same bars in a new size (a rotated phone, a dragged frame) are just drawn.
    const moved = last.current !== key && (before.current === null || frame.current === at);
    const old = before.current;
    before.current = new Map(bars.map((b) => [b.key, b.rect]));
    last.current = key;
    frame.current = at;
    if (!moved || prefersReducedMotion()) return;
    for (const { key: id, cat, rect } of bars) {
      const el = refs.current.get(id);
      if (!el?.animate || rect.h <= 0) continue;
      const from = old?.get(id) ?? { x: rect.x, y: zero, w: rect.w, h: 0 };
      el.style.transformOrigin = `${px(rect.x)}px ${px(rect.y)}px`;
      el.animate([{ transform: `translate(${px(from.x - rect.x)}px, ${px(from.y - rect.y)}px) scale(${(from.w / rect.w).toFixed(4)}, ${(from.h / rect.h).toFixed(4)})` }, { transform: 'none' }], {
        duration: MOVE_MS,
        delay: old ? 0 : Math.min(cat, 8) * STAGGER_MS,
        easing: 'cubic-bezier(0.2, 0.7, 0.2, 1)',
        fill: 'backwards'
      });
    }
  }, [bars, key, ready, W, H, zero]);

  const valueText = useCallback(
    (i: number) => `${labels[i] ?? ''}. ${shown.filter(({ l }) => Number.isFinite(l.values[i])).map(({ l }) => `${l.name} ${formatValue(l.values[i])}`).join(', ')}`,
    [labels, shown, formatValue]
  );
  const scrub = useScrub({ count: n, width: W, padL: box.padL, padR: box.padR, mode: 'band', label, valueText });
  const { clear } = scrub;
  useEffect(() => clear(), [key, clear]);
  const rowsAt = (i: number): TooltipRow[] => {
    const here = shown.filter(({ l }) => Number.isFinite(l.values[i]));
    const rows: TooltipRow[] = here.map(({ l }) => ({ label: lines.length > 1 ? l.name : undefined, color: lines.length > 1 ? l.color : undefined, value: formatValue(l.values[i]) }));
    if (stacked && here.length > 1) rows.push({ label: 'Total', value: formatValue(here.reduce((sum, { l }) => sum + l.values[i], 0)) });
    return rows;
  };
  // Two bars are read one at a time: a change between "Food" and "Rent" means nothing.
  const read = scrub.index !== null && scrub.index < n ? scrub.index : null;

  return (
    <div className={`relative h-full w-full ${className}`} style={{ minHeight: minH }}>
      <div {...scrub.bind} ref={attach} data-chart="" className={`absolute inset-0 ${PLOT_FOCUS}`}>
        {ready && (
          <>
            <Grid box={box} min={min} max={max} ticks={ticks} bottom={bottom} formatTick={formatValue} signature={gridSignature(box, min, max, bottom)} />
            <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="absolute inset-0 block" aria-hidden="true">
              {read !== null && <rect x={px(box.padL + slot * read)} y={box.padTop} width={px(slot)} height={px(box.innerH)} fill="var(--ds-ink)" fillOpacity="0.05" rx="3" />}
              {bars.map((b) => (
                <rect
                  key={b.key}
                  data-bar=""
                  ref={(el) => {
                    if (el) refs.current.set(b.key, el);
                    else refs.current.delete(b.key);
                  }}
                  x={px(b.rect.x)}
                  y={px(b.rect.y)}
                  width={px(b.rect.w)}
                  height={px(b.rect.h)}
                  rx={stacked ? 0 : Math.min(3, b.rect.w / 3)}
                  fill={lines[b.line].color}
                />
              ))}
              {min < 0 && <line x1={box.padL} x2={W - box.padR} y1={px(zero)} y2={px(zero)} stroke="var(--ds-muted)" strokeWidth="1" />}
            </svg>
            {read !== null && (
              <ChartTooltip
                x={box.padL + slot * (read + 0.5)}
                y={Math.min(...bars.filter((b) => b.cat === read).map((b) => b.rect.y), zero)}
                bounds={{ width: W, height: H }}
                heading={labels[read]}
                rows={rowsAt(read)}
                placement={scrub.touching ? 'top' : 'point'}
                beside={shown.length > 1}
              />
            )}
          </>
        )}
      </div>
      <p className="sr-only">{`${label}. ${labels.slice(0, 24).map((_, i) => valueText(i)).join('; ')}.`}</p>
    </div>
  );
};
