import React, { useMemo } from 'react';
import { cn } from '../../../../lib/utils';
import { at as drivingAt, byCost, yearCost, type Lever } from '../../../../shared/cars/cost';
import { dollars, typedDistance, typedFuel } from '../../../../shared/cars/units';
import { CHART_PLOT_BG, FOCUS_RING, RADIUS_CONTROL, WIDGET_CAPTION } from '../../studioDesign';
import { ChartTooltip, useLinked, useMeasure, useScrub } from '../kit';
import { labelWidth as atTen, niceTicks } from '../kit/scale';
import type { Drive } from './useDriving';
import type { LeverView } from './levers';

// What a year costs as one thing changes. Each car is a straight line, so where two cross is where the cheapest one
// changes. Ink only: this is money. Pointing reads it at any place; a press moves the slider there.

const H = 184;
const TOP = 10;
const FOOT = 34;
const LINE_H = 16;
/** Places along the bottom somebody can stop on. */
const STOPS = 80;

/** The kit measures at 10 px; the words here are 12. */
const labelWidth = (text: string): number => Math.ceil(atTen(text) * 1.2);

interface LineOf { id: string; name: string; y0: number; y1: number; now: number }

const Name: React.FC<{ line: LineOf; top: number; x: number; first: boolean }> = ({ line, top, x, first }) => {
  const link = useLinked(line.id);
  return (
    <span {...link.bind} data-dim={link.dim ? '' : undefined} data-first={first ? '' : undefined} className={cn('car-line-name', WIDGET_CAPTION)} style={{ top: `${top}px`, left: `${x}px` }}>
      {line.name}
    </span>
  );
};
const Path: React.FC<{ id: string; d: string; first: boolean }> = ({ id, d, first }) => {
  const link = useLinked(id);
  return <path d={d} data-first={first ? '' : undefined} data-on={link.on ? '' : undefined} data-dim={link.dim ? '' : undefined} className="car-line" />;
};

export const CostLines: React.FC<{ drive: Drive; lever: LeverView; onMove: (n: number) => void }> = ({ drive, lever, onMove }) => {
  const [attach, { width: W }] = useMeasure<HTMLDivElement>();
  const { u, setup, runners, names } = drive;
  const { driving, lead } = setup;
  const id = lever.id as Lever;
  const now = lever.value ?? lever.min;

  const lines = useMemo(() => {
    const model = (n: number) => (id === 'miles' ? typedDistance(n, u) : id === 'fuel' ? typedFuel(n, u) : id === 'city' ? n / 100 : n);
    return runners.flatMap((r): LineOf[] => {
      const y = (n: number) => yearCost(r.use, drivingAt(driving, id, model(n), lead), r.typed);
      const [y0, y1, mid] = [y(lever.min), y(lever.max), y(now)];
      return y0 === null || y1 === null || mid === null ? [] : [{ id: r.id, name: names[r.id], y0, y1, now: mid }];
    });
  }, [runners, driving, id, lead, lever.min, lever.max, now, names, u]);

  const padR = Math.min(W * 0.36, Math.max(0, ...lines.map((l) => labelWidth(l.name))) + 14);
  const top = Math.max(1, ...lines.flatMap((l) => [l.y0, l.y1]));
  const ticks = niceTicks(0, top, 3).filter((t) => t > 0);
  const padL = Math.max(0, ...ticks.map((t) => labelWidth(dollars(t, u)))) + 10;
  const inner = Math.max(1, W - padL - padR);
  const x = (n: number) => padL + ((n - lever.min) / (lever.max - lever.min)) * inner;
  const y = (v: number) => TOP + (1 - v / top) * (H - TOP - FOOT);
  const first = byCost(runners, driving)[0]?.id;

  // Names at the ends of their lines, moved apart when two would sit on each other.
  const labels = [...lines].sort((a, b) => b.y1 - a.y1).map((l) => ({ line: l, top: y(l.y1) - LINE_H / 2 }));
  for (let i = 1; i < labels.length; i += 1) labels[i].top = Math.max(labels[i].top, labels[i - 1].top + LINE_H);
  const over = labels.length ? labels[labels.length - 1].top - (H - FOOT - LINE_H / 2) : 0;
  if (over > 0) for (let i = labels.length - 1; i >= 0; i -= 1) labels[i].top = Math.min(labels[i].top, H - FOOT - LINE_H / 2 - (labels.length - 1 - i) * LINE_H);

  const stopAt = (i: number) => Number((Math.round((lever.min + (i / STOPS) * (lever.max - lever.min)) / lever.step) * lever.step).toFixed(4));
  const costAt = (l: LineOf, n: number) => l.y0 + ((n - lever.min) / (lever.max - lever.min)) * (l.y1 - l.y0);
  const read = (n: number) => [...lines].map((l) => ({ name: l.name, cost: costAt(l, n) })).sort((p, q) => p.cost - q.cost);
  const scrub = useScrub({
    count: STOPS + 1, width: W, padL, padR, label: `Cost a year by ${lever.label.toLowerCase()}`,
    valueText: (i) => `${lever.say(stopAt(i))}: ${read(stopAt(i)).map((r) => `${r.name} ${dollars(r.cost, u)}`).join(', ')}`
  });
  const reading = scrub.index === null ? null : stopAt(scrub.index);
  const use = () => { if (reading !== null) onMove(reading); };

  if (lines.length < 2) return null;
  const ends = [lever.min, lever.max];
  const nowX = x(Math.min(lever.max, Math.max(lever.min, now)));
  const nowWords = lever.say(now);
  const half = labelWidth(nowWords) / 2 + 2;
  const nowLabel = Math.min(W - half, Math.max(half, nowX));
  return (
    <div ref={attach} className={cn('car-lines', CHART_PLOT_BG)} style={{ height: `${H}px` }}>
      {W > 0 ? (
        <>
          <svg width={W} height={H} aria-hidden="true" className="block">
            {ticks.map((t) => <line key={t} x1={padL} x2={W - padR} y1={y(t)} y2={y(t)} className="stroke-[var(--ds-hairline-soft)]" />)}
            <line x1={padL} x2={W - padR} y1={y(0)} y2={y(0)} className="stroke-[var(--ds-hairline)]" />
            {lines.map((l) => <Path key={l.id} id={l.id} first={l.id === first} d={`M${x(lever.min)} ${y(l.y0)}L${x(lever.max)} ${y(l.y1)}`} />)}
            {lever.marks.map((m) => <line key={m.at} x1={padL + m.at * inner} x2={padL + m.at * inner} y1={y(0) - 5} y2={y(0) + 5} className="stroke-[var(--ds-ink)]" strokeWidth={1.5} />)}
            <line x1={nowX} x2={nowX} y1={TOP - 4} y2={y(0)} className="stroke-[var(--ds-muted)]" strokeDasharray="2 3" />
            {lines.map((l) => <circle key={l.id} cx={nowX} cy={y(l.now)} r={l.id === first ? 4.5 : 3.5} className={cn('stroke-[var(--ds-surface)]', l.id === first ? 'fill-[var(--ds-ink)]' : 'fill-[var(--ds-muted)]')} strokeWidth={1.5} />)}
          </svg>
          {ticks.map((t) => <span key={t} aria-hidden="true" className={cn('car-line-tick', WIDGET_CAPTION)} style={{ top: `${y(t) - 8}px`, width: `${padL - 8}px` }}>{dollars(t, u)}</span>)}
          {labels.map((l) => <Name key={l.line.id} line={l.line} top={l.top} x={W - padR + 8} first={l.line.id === first} />)}
          {ends.map((n, i) => {
            const w = labelWidth(lever.say(n));
            const left = i ? W - padR - w : padL;
            const hit = Math.abs(left + w / 2 - nowLabel) < (w + half * 2) / 2 + 14;
            return hit ? null : <span key={n} aria-hidden="true" className={cn('car-line-end', WIDGET_CAPTION)} style={{ left: `${left}px` }}>{lever.say(n)}</span>;
          })}
          <span aria-hidden="true" className={cn('car-line-now', WIDGET_CAPTION)} style={{ left: `${nowLabel}px` }}>{nowWords}</span>
          {reading !== null ? (
            <>
              <span aria-hidden="true" className="car-line-read" style={{ left: `${x(reading)}px`, top: `${TOP - 4}px`, height: `${H - FOOT - TOP + 4}px` }} />
              <ChartTooltip x={x(reading)} bounds={{ width: W, height: H }} heading={lever.say(reading)} rows={read(reading).map((r) => ({ label: r.name, value: dollars(r.cost, u) }))} beside className="text-xs" />
            </>
          ) : null}
          {/* The plot's own pixels: the reading is measured over the whole width, and the names stay out of its way. */}
          <div {...scrub.bind} onClick={use} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); use(); } else scrub.bind.onKeyDown?.(e); }} className={cn('car-line-hit', RADIUS_CONTROL, FOCUS_RING)} style={{ ...scrub.bind.style, clipPath: `inset(0 ${Math.max(0, padR - 8)}px 0 0)` }} />
        </>
      ) : null}
    </div>
  );
};
