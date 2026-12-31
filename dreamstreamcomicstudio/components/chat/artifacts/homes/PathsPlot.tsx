import React, { useCallback, useEffect, useId, useMemo } from 'react';
import type { HomeRun } from '../../../../shared/homes/rentOrBuy';
import { money, short, yearsWords } from '../../../../shared/homes/words';
import { ChartTooltip, useScrub } from '../kit';
import { Grid, gridSignature, PLOT_FOCUS, usePlotBox } from '../kit/plot';
import { px } from '../kit/scale';
import { cn } from '../../../../lib/utils';

// Both paths on one picture: what renting and buying cost a month, on average, if you leave after each year. The average
// keeps both lines on a scale a person knows (their rent), so the place where they cross can be seen, which the totals
// over thirty years would hide. Where buying costs less the space between the lines is filled.

interface PathsPlotProps {
  run: HomeRun;
  stay: number;
  currency: string;
  height: number;
  /** The year under the finger, or nothing. */
  onRead?: (year: number | null) => void;
  /** What stands under the picture, told how far in from each side a slider has to start to match the years. */
  children?: (inset: { left: number; right: number }) => React.ReactNode;
}

/** What each has cost a month on average by the end of the year. */
export const averages = (run: HomeRun): { rent: number; buy: number }[] => run.years.map((y) => ({ rent: y.rent / (y.year * 12), buy: y.buy.total / (y.year * 12) }));

export const PathsPlot: React.FC<PathsPlotProps> = ({ run, stay, currency, height, onRead, children }) => {
  const clip = useId().replace(/:/g, '');
  const list = useMemo(() => averages(run), [run]);
  const [lo, hi] = useMemo(() => {
    const rents = list.map((p) => p.rent);
    const buys = list.map((p) => p.buy);
    // The first years of buying carry all the fees and would flatten the rest: they enter from above the picture.
    const top = Math.max(1, ...rents, ...buys.slice(3));
    const least = Math.min(...rents, ...buys);
    const low = least < 0 ? least * 1.1 : least * 0.9;
    // Room over the highest line for its name.
    return [low, low + (top - low) / (1 - 20 / Math.max(80, height - 30))];
  }, [list, height]);
  const formatTick = useCallback((n: number) => short(n, currency), [currency]);
  const { attach, box, minH, ticks, ready } = usePlotBox({ height }, lo, hi, formatTick);
  const n = list.length;
  // The first year stands where the thumb of the slider under it stands: half a thumb in from its own left end.
  const left = Math.max(box.padL, 8);
  const wide = box.W - box.padR - left;
  const xOf = (year: number): number => left + ((year - 1) / (n - 1)) * wide;
  const yOf = (v: number): number => box.padTop + (1 - (v - lo) / (hi - lo)) * box.innerH;
  const marks = useMemo(() => (wide < 280 ? [1, 10, 20, 30] : [1, 5, 10, 15, 20, 25, 30]).filter((y) => y <= n).map((y) => ({ at: (left - box.padL + ((y - 1) / (n - 1)) * wide) / box.innerW, label: y === 1 ? 'Year 1' : String(y) })), [box.innerW, box.padL, left, wide, n]);
  const words = (i: number): string => `After ${yearsWords(i + 1)}: renting ${money(list[i].rent, currency)} a month, buying ${money(list[i].buy, currency)} a month`;
  const { index, bind, touching } = useScrub({ count: n, width: box.W, padL: left, padR: box.padR, label: 'What renting and buying cost a month, by the year you leave', valueText: words });
  useEffect(() => onRead?.(index === null ? null : index + 1), [index, onRead]);

  const line = (key: 'rent' | 'buy'): string => list.map((p, i) => `${i ? 'L' : 'M'}${px(xOf(i + 1))},${px(yOf(p[key]))}`).join('');
  // Only where buying costs less, from the crossing itself, not from the next whole year.
  const cheaper = useMemo(() => {
    const parts: string[] = [];
    let open: { top: string[]; low: string[] } | null = null;
    const cross = (i: number): [number, number] => {
      const [a, b] = [list[i - 1], list[i]];
      const t = (a.buy - a.rent) / (a.buy - a.rent - (b.buy - b.rent));
      return [xOf(i + t), yOf(a.rent + (b.rent - a.rent) * t)];
    };
    const close = (): void => {
      if (open) parts.push(`M${[...open.top, ...open.low.reverse()].join('L')}Z`);
      open = null;
    };
    list.forEach((p, i) => {
      const under = p.buy <= p.rent;
      if (under && !open) {
        open = { top: [], low: [] };
        if (i > 0) open.top.push(cross(i).map(px).join());
      }
      if (under && open) {
        open.top.push(`${px(xOf(i + 1))},${px(yOf(p.rent))}`);
        open.low.push(`${px(xOf(i + 1))},${px(yOf(p.buy))}`);
      } else if (!under && open) {
        open.top.push(cross(i).map(px).join());
        close();
      }
    });
    close();
    return parts.join('');
  }, [list, box, lo, hi]); // eslint-disable-line react-hooks/exhaustive-deps

  const at = index !== null ? index + 1 : null;
  const last = list[n - 1];
  const buyOver = last.buy >= last.rent;
  // The names stand at the end of each line, on its free side.
  const gapAtEnd = Math.abs(yOf(last.buy) - yOf(last.rent));
  const floor = box.padTop + box.innerH - 3;
  const nameY = (v: number, over: boolean): number => {
    const y = yOf(v);
    if (over) return y > 20 ? y - 8 : gapAtEnd > 36 ? y + 16 : 12;
    return y + 16 <= floor ? y + 16 : gapAtEnd > 36 ? y - 8 : floor;
  };
  const cross = run.ahead;
  const crossX = cross ? xOf(cross) : 0;
  const crossY = cross ? yOf(list[cross - 1].buy) : 0;
  // Its name keeps clear of the line that marks the stay.
  const near = cross ? stay - cross : 99;
  const crossAnchor = Math.abs(xOf(stay) - crossX) > 26 ? 'middle' : near > 0 ? 'end' : 'start';
  const crossName = crossAnchor === 'middle' ? Math.max(crossX, 30) : crossAnchor === 'end' ? crossX + 4 : crossX + (near === 0 ? 9 : -4);

  return (
    <div className="home-plot">
      <div ref={attach} className="relative min-w-0" style={{ height: minH }}>
        {ready ? (
          <>
            <Grid box={box} min={lo} max={hi} ticks={ticks} bottom={marks} formatTick={formatTick} signature={gridSignature(box, lo, hi, marks)} />
            <svg width={box.W} height={box.H} className="absolute inset-0 block" aria-hidden="true">
              <defs>
                <clipPath id={clip}><rect x={0} y={0} width={box.W - box.padR + 6} height={box.padTop + box.innerH + 2} /></clipPath>
              </defs>
              <g clipPath={`url(#${clip})`}>
                <path d={cheaper} fill="var(--ds-well-strong)" opacity={0.75} />
                <line x1={xOf(stay)} x2={xOf(stay)} y1={2} y2={box.padTop + box.innerH} stroke="var(--ds-ink)" strokeWidth={1} strokeDasharray="2 3" opacity={at === null ? 1 : 0.4} />
                {at !== null ? <line x1={xOf(at)} x2={xOf(at)} y1={2} y2={box.padTop + box.innerH} stroke="var(--ds-muted)" strokeWidth={1} /> : null}
                <path d={line('rent')} fill="none" stroke="var(--ds-chart-3)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
                <path d={line('buy')} fill="none" stroke="var(--ds-ink)" strokeWidth={2.25} strokeLinejoin="round" strokeLinecap="round" />
                {[at ?? stay].map((y) => (
                  <g key="read">
                    <circle cx={xOf(y)} cy={yOf(list[y - 1].rent)} r={3.5} fill="var(--ds-surface)" stroke="var(--ds-chart-3)" strokeWidth={2} />
                    <circle cx={xOf(y)} cy={yOf(list[y - 1].buy)} r={3.5} fill="var(--ds-surface)" stroke="var(--ds-ink)" strokeWidth={2} />
                  </g>
                ))}
                {cross ? <circle data-crossing="" cx={crossX} cy={crossY} r={5.5} fill="var(--ds-ink)" stroke="var(--ds-surface)" strokeWidth={2} /> : null}
              </g>
              <g fontSize={12} textAnchor="end" className="select-none" style={{ paintOrder: 'stroke' }} stroke="var(--ds-surface)" strokeWidth={3} strokeLinejoin="round">
                <text x={box.W - box.padR - 2} y={nameY(last.rent, !buyOver)} fill="var(--ds-muted)">Renting</text>
                <text x={box.W - box.padR - 2} y={nameY(last.buy, buyOver)} fill="var(--ds-ink)" fontWeight={600}>Buying</text>
                {cross && cross <= n - 5 ? (
                  <text x={crossName} y={crossY + 21 > box.padTop + box.innerH - 2 ? crossY - 12 : crossY + 21} textAnchor={crossAnchor} fill="var(--ds-ink)" fontWeight={600}>Year {cross}</text>
                ) : null}
              </g>
            </svg>
            <div {...bind} className={cn('absolute inset-0', PLOT_FOCUS)} />
            {at !== null ? (
              <ChartTooltip
                x={xOf(at)}
                y={Math.min(yOf(list[at - 1].rent), yOf(list[at - 1].buy))}
                bounds={{ width: box.W, height: box.H }}
                heading={`Leave after ${yearsWords(at)}`}
                beside
                placement={touching ? 'top' : 'point'}
                className="text-xs"
                rows={[
                  { label: 'Renting', value: `${money(list[at - 1].rent, currency)} a month`, color: 'var(--ds-chart-3)' },
                  { label: 'Buying', value: `${money(list[at - 1].buy, currency)} a month`, color: 'var(--ds-ink)' }
                ]}
              />
            ) : null}
          </>
        ) : null}
      </div>
      {/* A thumb is 16 px wide and travels half of it less at each end. */}
      {children ? <div className="pt-1.5">{children({ left: Math.max(0, box.padL - 8), right: Math.max(0, box.padR - 8) })}</div> : null}
    </div>
  );
};
