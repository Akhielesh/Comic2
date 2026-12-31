// The chart with something along the bottom that has an order: lines, bars side by side, bars stacked, and shares. One plot
// for all, read the same way in each: a mouse, a finger or the arrow keys move a place, and every number follows it.
import React, { useMemo } from 'react';
import { cn } from '../../../../../lib/utils';
import { FOCUS_RING, INK, MUTED, RADIUS_CONTROL, TRANSITION, WIDGET_LABEL_SIZE } from '../../../studioDesign';
import { ScrubTrail, useMeasure } from '../../kit';
import { px } from '../../kit/scale';
import { useScrub } from '../../kit/useScrub';
import { useLinked } from '../../kit/link';
import { changeBetween, formatDatum, isWordUnit, percentText } from '../figures';
import { bottomMarks, fit, HALO, inside, scaleOf, spreadApart, STRONG, TEXT, textWidth } from './axis';
import { figure, placeName, type ChartFact, type ChartModel, type Serie, type View } from './model';

export const serieId = (index: number): string => `serie:${index}`;

interface PlotProps {
  chart: ChartModel;
  view: Extract<View, 'line' | 'bars' | 'stacked' | 'share'>;
  hidden: ReadonlySet<number>;
  onToggle: (index: number) => void;
  label: string;
  small?: boolean;
  facts?: readonly ChartFact[];
  svgRef?: React.Ref<SVGSVGElement>;
}

/** A series by name: hover steps the others back, a press takes it away or brings it back. */
const KeyButton: React.FC<{ serie: Serie; off: boolean; line: boolean; value: string; onToggle: () => void; bare?: boolean; className?: string; style?: React.CSSProperties }> = ({ serie, off, line, value, onToggle, bare, className, style }) => {
  const link = useLinked(serieId(serie.index));
  return (
    <button
      type="button"
      aria-label={serie.name}
      aria-pressed={!off}
      title={off ? `Show ${serie.name}` : `Hide ${serie.name}`}
      {...link.bind}
      onClick={onToggle}
      style={style}
      className={cn('min-w-0 text-start', RADIUS_CONTROL, TRANSITION, FOCUS_RING, bare ? 'can-hover:hover:bg-[var(--ds-hover)]' : cn('-mx-1.5 inline-flex max-w-full items-center gap-1.5 px-1.5 py-0.5 can-hover:hover:bg-[var(--ds-hover)] coarse:min-h-11', WIDGET_LABEL_SIZE, off ? MUTED : INK), className)}
    >
      {bare ? null : (
        <>
          <span aria-hidden="true" className={cn('shrink-0', line ? 'h-[3px] w-3.5 rounded-full' : 'size-2.5 rounded-[2px]')} style={{ background: off ? 'var(--ds-hairline)' : serie.color }} />
          <span className={cn('min-w-0 truncate', off && 'line-through')}>{serie.name}</span>
          {value && !off ? <span dir="ltr" className="shrink-0 font-semibold tabular-nums">{value}</span> : null}
        </>
      )}
    </button>
  );
};

const Dim: React.FC<{ serie: Serie; children: React.ReactNode }> = ({ serie, children }) => {
  const link = useLinked(serieId(serie.index));
  return <g data-serie={serie.index} opacity={link.dim ? 0.25 : 1} style={{ transition: 'opacity 160ms ease-out' }}>{children}</g>;
};

/** Rings the points a fact is about while the fact is pointed at. */
const FactMark: React.FC<{ fact: ChartFact; spot: (serie: number, i: number) => readonly [number, number] | null }> = ({ fact, spot }) => {
  const link = useLinked(fact.id);
  if (!link.on) return null;
  return (
    <g data-fact-mark={fact.id}>
      {fact.at.map(({ serie, i }) => {
        const p = spot(serie, i);
        return p ? <circle key={`${serie}:${i}`} cx={p[0]} cy={p[1]} r="7" fill="none" stroke="var(--ds-ink)" strokeWidth="2" /> : null;
      })}
    </g>
  );
};

const linesOf = (points: readonly (readonly [number, number] | null)[]): string => {
  let d = '';
  let pen = false;
  for (const p of points) {
    if (p) d += `${pen ? 'L' : 'M'}${p[0]},${p[1]}`;
    pen = p !== null;
  }
  return d;
};

export const Plot: React.FC<PlotProps> = ({ chart, view, hidden, onToggle, label, small = false, facts = [], svgRef }) => {
  const [attach, size] = useMeasure<HTMLDivElement>();
  const W = size.width || 640;
  const { labels, unit } = chart;
  const n = labels.length;
  const isLine = view === 'line';
  const piled = view === 'stacked' || view === 'share';
  const shown = useMemo(() => chart.series.filter((s) => !hidden.has(s.index)), [chart, hidden]);
  const many = chart.series.length > 1;
  const names = useMemo(() => labels.map((_, i) => placeName(chart, i, true)), [chart, labels]);
  const sums = useMemo(() => labels.map((_, i) => shown.reduce((a, s) => a + (Number.isFinite(s.values[i]) ? s.values[i] : 0), 0)), [labels, shown]);
  const say = (v: number) => figure(chart, v);

  // ---- room ----
  const beside = isLine && many && !small && W >= 460 && chart.series.length <= 6;
  const nameRoom = beside ? Math.min(150, Math.max(...chart.series.map((s) => textWidth(s.name) * 1.06), 64) + 14) : 0;
  const H = small ? (isLine && many ? 108 : 118) : Math.round(Math.min(320, Math.max(200, W * 0.4)));
  // Room above for the figure on the highest point, where one is written.
  const top = small && isLine && many ? 8 : small ? 20 : 18;
  const base = H - 22;
  const { min, max, ticks } = useMemo(() => {
    if (view === 'share') return { min: 0, max: 100, ticks: small ? [0] : [0, 25, 50, 75, 100] };
    const values = piled ? sums : shown.flatMap((s) => s.values);
    return scaleOf(values, !isLine || chart.fromZero, Math.max(2, Math.min(5, Math.round((base - top) / 52))), { tight: small });
  }, [view, piled, sums, shown, isLine, chart.fromZero, small, base, top]);
  const word = isWordUnit(unit);
  const plain = (v: number) => (word ? formatDatum(v) : say(v));
  const tickText = (v: number) => (view === 'share' ? `${v}%` : v === max ? say(v) : plain(v));
  const left = small ? 0 : Math.ceil(Math.max(...ticks.map((t) => textWidth(tickText(t))), 0)) + 10;
  const right = beside ? nameRoom : small && isLine ? 5 : isLine ? 6 : 0;
  const wide = Math.max(40, W - left - right);
  const Y = (v: number) => px(top + (base - top) * (1 - (v - min) / (max - min || 1)));
  const band = wide / n;
  const X = (i: number) => px(left + (isLine ? chart.at[i] * (n > 1 ? wide : 0) + (n > 1 ? 0 : wide / 2) : (i + 0.5) * band));

  const nearest = (x: number): number => {
    let best = 0;
    for (let i = 1; i < n; i += 1) if (Math.abs(X(i) - x) < Math.abs(X(best) - x)) best = i;
    return best;
  };
  const read = (s: Serie, i: number): string => {
    const v = s.values[i];
    if (!Number.isFinite(v)) return 'no figure';
    return view === 'share' && sums[i] > 0 ? percentText((v / sums[i]) * 100) : say(v);
  };
  const { index, range, bind } = useScrub({
    count: n, width: W, padL: left, padR: right, mode: isLine ? 'point' : 'band', indexAt: isLine ? nearest : undefined, label,
    valueText: (i) => `${placeName(chart, i)}. ${shown.map((s) => `${many ? `${s.name} ` : ''}${read(s, i)}`).join(', ')}`
  });

  const lastOf = (s: Serie): number => {
    let i = n - 1;
    while (i > 0 && !Number.isFinite(s.values[i])) i -= 1;
    return i;
  };
  /** What a series' name says beside it: where it ends, the place being read, or the way between two places. */
  const noteOf = (s: Serie): string => {
    if (range) return Number.isFinite(s.values[range[0]]) && Number.isFinite(s.values[range[1]]) ? changeBetween(s.values[range[0]], s.values[range[1]], unit).words : 'no figure';
    if (index !== null) return read(s, index);
    return isLine ? read(s, lastOf(s)) : '';
  };

  const xs = labels.map((_, i) => X(i) - left);
  const marks = bottomMarks(xs, names, wide);
  const cursor = index === null ? null : { x: X(index), text: range ? `${placeName(chart, range[0], true)} to ${placeName(chart, range[1], true)}` : placeName(chart, index, true) };
  const cursorAt = cursor ? inside((range ? (X(range[0]) + X(range[1])) / 2 : cursor.x) - left, cursor.text, wide) : null;
  const cursorSpan = cursor && cursorAt ? [cursorAt.textAnchor === 'start' ? 0 : cursorAt.textAnchor === 'end' ? wide - textWidth(cursor.text) : cursorAt.x - textWidth(cursor.text) / 2, 0] : null;
  if (cursorSpan && cursor) cursorSpan[1] = cursorSpan[0] + textWidth(cursor.text);
  const freeOf = (m: { x: number; text: string }) => !cursorSpan || m.x + textWidth(m.text) / 2 < cursorSpan[0] - 8 || m.x - textWidth(m.text) / 2 > cursorSpan[1] + 8;

  // ---- lines ----
  const only = shown.length === 1 ? shown[0] : null;
  const pointsOf = (s: Serie) => s.values.map((v, i) => (Number.isFinite(v) ? ([X(i), Y(v)] as const) : null));
  const endY = beside ? spreadApart(chart.series.map((s) => Math.min(base - 6, Math.max(top, Y(s.values[lastOf(s)])))), 34, top + 4, base - 14) : [];
  const highest = only ? only.values.reduce((b, v, i) => (Number.isFinite(v) && (!Number.isFinite(only.values[b]) || v > only.values[b]) ? i : b), 0) : -1;

  // ---- bars ----
  const groups = piled ? 1 : Math.max(1, shown.length);
  const room = Math.min(band * 0.78, groups * 46 + (groups - 1) * 2);
  const bar = Math.max(1, (room - (groups - 1) * 2) / groups);
  const barX = (i: number, k: number) => px(X(i) - room / 2 + k * (bar + 2));
  const round = Math.min(4, bar / 3);
  const widest = Math.max(...labels.map((_, i) => textWidth(piled ? plain(sums[i]) : shown.length ? plain(shown[0].values[i]) : '')), 0);
  const labelled = view !== 'share' && (piled || groups === 1) && band >= widest + 6;
  const upright = (x: number, y0: number, y1: number, w: number) => {
    // Rounded where the figure is, square where it stands on zero.
    const r = Math.min(round, Math.abs(y1 - y0));
    const s = y1 < y0 ? 1 : -1;
    return `M${px(x)},${y0}V${px(y1 + r * s)}Q${px(x)},${y1} ${px(x + r)},${y1}H${px(x + w - r)}Q${px(x + w)},${y1} ${px(x + w)},${px(y1 + r * s)}V${y0}Z`;
  };
  const spot = (serie: number, i: number): readonly [number, number] | null => {
    const s = shown.find((x) => x.index === serie);
    if (!s || !Number.isFinite(s.values[i])) return null;
    if (isLine) return [X(i), Y(s.values[i])];
    if (!piled) return [barX(i, shown.indexOf(s)) + bar / 2, Y(s.values[i])];
    const under = shown.slice(0, shown.indexOf(s) + 1).reduce((a, x) => a + (Number.isFinite(x.values[i]) ? x.values[i] : 0), 0);
    return [X(i), Y(view === 'share' ? (under / (sums[i] || 1)) * 100 : under)];
  };

  return (
    <div className="min-w-0">
      {many && !beside ? (
        <div className={cn('flex flex-wrap gap-x-4', small ? 'mb-1' : 'mb-2 gap-y-0.5')}>
          {chart.series.map((s) => <KeyButton key={s.index} serie={s} off={hidden.has(s.index)} line={isLine} value={noteOf(s)} onToggle={() => onToggle(s.index)} />)}
        </div>
      ) : null}
      <div ref={attach} dir="ltr" data-reading={index ?? undefined} className="relative w-full" style={{ height: H }}>
        <svg ref={svgRef} aria-hidden="true" width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="block max-w-full overflow-visible">
          {index !== null && !isLine ? <rect x={px(X(index) - band / 2)} y={top - 14} width={px(band)} height={base - top + 14} rx="6" fill="var(--ds-hover)" /> : null}
          {range && isLine ? <rect x={X(range[0])} y={top} width={X(range[1]) - X(range[0])} height={base - top} fill="var(--ds-hover)" /> : null}
          {ticks.map((t) => (
            <g key={t}>
              <line x1={left} x2={left + wide} y1={Math.round(Y(t)) + 0.5} y2={Math.round(Y(t)) + 0.5} stroke={t === 0 || (t === min && isLine && !small) ? 'var(--ds-hairline)' : 'var(--ds-hairline-soft)'} shapeRendering="crispEdges" />
              {small ? null : <text x="0" y={Y(t) + 4} className={TEXT}>{tickText(t)}</text>}
            </g>
          ))}

          {isLine
            ? shown.map((s) => {
                const points = pointsOf(s);
                const d = linesOf(points);
                const alone = points.flatMap((p, i) => (p && !points[i - 1] && !points[i + 1] ? [p] : []));
                const e = lastOf(s);
                return (
                  <Dim key={s.index} serie={s}>
                    {chart.shade ? points.reduce<(readonly [number, number])[][]>((runs, p) => (p ? (runs[runs.length - 1].push(p), runs) : (runs.push([]), runs)), [[]]).filter((run) => run.length > 1).map((run, k) => (
                      <path key={k} d={`M${run[0][0]},${Y(Math.max(0, min))}${run.map((p) => `L${p[0]},${p[1]}`).join('')}L${run[run.length - 1][0]},${Y(Math.max(0, min))}Z`} fill={s.color} opacity="0.12" />
                    )) : null}
                    <ScrubTrail d={d} x={cursor && !range ? cursor.x : null} box={{ x: 0, y: 0, width: W, height: H }} color={s.color} strokeWidth={2.25} />
                    {alone.map((p) => <circle key={p[0]} cx={p[0]} cy={p[1]} r="3" fill={s.color} />)}
                    {(range ?? [index ?? e]).map((i) => (Number.isFinite(s.values[i]) ? <circle key={i} cx={X(i)} cy={Y(s.values[i])} r="4" fill={s.color} stroke="var(--ds-canvas)" strokeWidth="2" /> : null))}
                  </Dim>
                );
              })
            : shown.map((s, k) => (
                <Dim key={s.index} serie={s}>
                  {labels.map((_, i) => {
                    const v = s.values[i];
                    if (!Number.isFinite(v) || (piled && v === 0)) return null;
                    const faint = index !== null && index !== i ? 0.45 : 1;
                    if (!piled) return <path key={i} d={upright(barX(i, k), Y(0), Y(v), bar)} fill={s.color} opacity={faint} />;
                    const under = shown.slice(0, k).reduce((a, x) => a + (Number.isFinite(x.values[i]) ? x.values[i] : 0), 0);
                    const whole = view === 'share' ? sums[i] / 100 || 1 : 1;
                    const [y0, y1] = [Y(under / whole), Y((under + v) / whole)];
                    const last = k === shown.length - 1;
                    return last ? <path key={i} d={upright(barX(i, 0), y0, y1, bar)} fill={s.color} opacity={faint} /> : <rect key={i} x={barX(i, 0)} y={px(y1 + 1)} width={px(bar)} height={Math.max(0.5, px(y0 - y1 - 1))} fill={s.color} opacity={faint} />;
                  })}
                </Dim>
              ))}
          {!isLine && min < 0 ? <line x1={left} x2={left + wide} y1={Math.round(Y(0)) + 0.5} y2={Math.round(Y(0)) + 0.5} stroke="var(--ds-muted)" shapeRendering="crispEdges" /> : null}

          {/* Figures on the drawing itself: every bar that has room for its own, else the one being read. */}
          {!isLine && labelled ? labels.map((_, i) => {
            const v = piled ? sums[i] : shown[0]?.values[i];
            if (v === undefined || !Number.isFinite(v)) return band > 60 ? <text key={i} x={X(i)} y={Y(0) - 6} textAnchor="middle" className={TEXT}>no figure</text> : null;
            return <text key={i} x={X(i)} y={v < 0 ? Y(v) + 14 : Y(v) - 6} textAnchor="middle" className={index === i || small ? STRONG : TEXT}>{plain(v)}</text>;
          }) : null}
          {!isLine && !labelled && index !== null && view !== 'share' && (piled || only) && Number.isFinite(piled ? sums[index] : only!.values[index]) ? (
            <text {...inside(X(index), say(piled ? sums[index] : only!.values[index]), W)} y={Math.min(Y(piled ? sums[index] : only!.values[index]), Y(0)) - 6} className={STRONG} {...HALO}>{say(piled ? sums[index] : only!.values[index])}</text>
          ) : null}
          {isLine && only ? (index !== null && !range ? (
            Number.isFinite(only.values[index]) ? <text {...inside(X(index), say(only.values[index]), W)} y={Y(only.values[index]) - 10} className={STRONG} {...HALO}>{say(only.values[index])}</text> : <text {...inside(X(index), 'no figure', W)} y={(top + base) / 2} className={TEXT} {...HALO}>no figure</text>
          ) : range ? (
            <text {...inside((X(range[0]) + X(range[1])) / 2, noteOf(only), W)} y={top - 5} className={STRONG}>{noteOf(only)}</text>
          ) : (
            [...new Set([highest, lastOf(only)])].map((i, k, both) => (k === 1 && Math.abs(X(i) - X(both[0])) < textWidth(say(only.values[i])) + 10 ? null : <text key={i} {...inside(X(i), say(only.values[i]), W)} y={Y(only.values[i]) - 9} className={STRONG} {...HALO}>{say(only.values[i])}</text>))
          )) : null}
          {facts.map((f) => <FactMark key={f.id} fact={f} spot={spot} />)}

          {marks.filter(freeOf).map((m) => <text key={m.i} {...(() => { const at = inside(m.x, m.text, wide); return { ...at, x: at.x + left }; })()} y={H - 4} className={TEXT}>{m.text}</text>)}
          {cursor && cursorAt ? (
            <>
              {isLine && !range ? <line x1={cursor.x} x2={cursor.x} y1={top - 4} y2={base} stroke="var(--ds-ink)" strokeOpacity="0.5" shapeRendering="crispEdges" /> : null}
              <text x={cursorAt.x + left} textAnchor={cursorAt.textAnchor} y={H - 4} className={STRONG} data-chart-reading="">{cursor.text}</text>
            </>
          ) : null}

          {beside ? chart.series.map((s, k) => {
            const off = hidden.has(s.index);
            const y = endY[k];
            const at = Y(s.values[lastOf(s)]);
            return (
              <g key={s.index} opacity={off ? 0.6 : 1}>
                {!off && Math.abs(at - y) > 3 ? <path d={`M${px(X(lastOf(s)) + 7)},${at}L${W - nameRoom + 11},${px(y)}`} stroke={s.color} strokeOpacity="0.5" fill="none" /> : null}
                <text x={W - nameRoom + 14} y={y + 1} className={off ? TEXT : STRONG} style={off ? { textDecoration: 'line-through' } : undefined}>{fit(s.name, nameRoom - 14)}</text>
                <text x={W - nameRoom + 14} y={y + 16} className={TEXT}>{off ? 'hidden' : noteOf(s)}</text>
              </g>
            );
          }) : null}
        </svg>
        <div {...bind} data-plot="" className={cn('absolute inset-y-0 cursor-crosshair', RADIUS_CONTROL, FOCUS_RING)} style={{ ...bind.style, left: 0, width: W - (beside ? nameRoom : 0) }} />
        {beside ? chart.series.map((s, k) => (
          <KeyButton key={s.index} bare serie={s} off={hidden.has(s.index)} line value="" onToggle={() => onToggle(s.index)} className="absolute" style={{ insetInlineStart: undefined, left: W - nameRoom + 8, top: endY[k] - 13, width: nameRoom - 6, height: 33 }} />
        )) : null}
      </div>
    </div>
  );
};

