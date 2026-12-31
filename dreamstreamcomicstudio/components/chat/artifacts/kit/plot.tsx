import React, { memo, useMemo } from 'react';
import { useMeasure } from './measure';
import { labelWidth, niceTicks, px } from './scale';
import type { ChartLine } from './useChartMorph';

// What every plot in the kit is made of: a box measured in real pixels, gridlines with their values in a gutter of
// their own on the right (never on the data), and marks along the bottom.

/** Axis words are 12 px, the smallest there is; labelWidth measures 10 px ones. */
const wide = (text: string): number => labelWidth(text) * 1.2;

export interface Box {
  W: number;
  H: number;
  padL: number;
  padR: number;
  padTop: number;
  innerW: number;
  innerH: number;
}

export interface PlotSize {
  /** Minimum / fallback height (px) when the container doesn't impose one. */
  height?: number;
  /** Optional width-proportional height: h ≈ width × aspect, clamped to [height, maxHeight]. */
  aspect?: number;
  maxHeight?: number;
  /** Hairline gridlines and labels (hidden by themselves when the plot is tiny). */
  showAxis?: boolean;
}

/** Measures the plot and lays it out for a value range. */
export const usePlotBox = ({ height = 120, aspect, maxHeight = 460, showAxis = true }: PlotSize, min: number, max: number, formatTick: (n: number) => string) => {
  const [attach, size] = useMeasure<HTMLDivElement>();
  // The plot fills a parent with a height of its own (a resized frame, the expanded view); this is what it asks for
  // everywhere else.
  const minH = aspect && size.width > 0 ? Math.max(height, Math.min(Math.round(size.width * aspect), maxHeight)) : height;
  const W = size.width;
  const H = Math.max(size.height, minH);
  const labelled = showAxis && W >= 200 && H >= 80;
  const ticks = useMemo(() => (labelled ? niceTicks(min, max, Math.max(2, Math.min(5, Math.floor(H / 60)))) : []), [labelled, min, max, H]);
  const gutter = useMemo(() => (ticks.length ? Math.min(84, Math.max(34, Math.ceil(Math.max(...ticks.map((t) => wide(formatTick(t))))) + 11)) : 6), [ticks, formatTick]);
  const box = useMemo<Box>(() => {
    const padL = 4;
    const padTop = 8;
    const padBottom = labelled ? 20 : 8;
    return { W, H, padL, padR: gutter, padTop, innerW: Math.max(1, W - padL - gutter), innerH: Math.max(1, H - padTop - padBottom) };
  }, [W, H, gutter, labelled]);
  /** How many bottom marks fit. */
  const slots = Math.max(2, Math.min(7, Math.floor(box.innerW / 72)));
  return { attach, box, minH, labelled, ticks, slots, ready: W > 10 };
};

/** A mark along the bottom, `at` from 0 (left) to 1 (right). */
export interface BottomMark {
  at: number;
  label: string;
}

/** Drawn again only when the scale, the marks or the size change, not while a finger moves. */
export const Grid = memo<{ box: Box; min: number; max: number; ticks: number[]; bottom: BottomMark[]; formatTick: (n: number) => string; signature: string }>(
  function Grid({ box, min, max, ticks, bottom, formatTick }) {
    const { W, H, padL, padR, padTop, innerW, innerH } = box;
    return (
      <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="absolute inset-0 block" aria-hidden="true">
        {ticks.map((v) => {
          const y = Math.round(padTop + innerH * (1 - (v - min) / (max - min || 1))) + 0.5;
          if (y < padTop - 1 || y > padTop + innerH + 1) return null;
          return (
            <g key={v} className="ds-fade-in">
              <line x1={padL} x2={W - padR} y1={y} y2={y} stroke="var(--ds-hairline-soft)" strokeWidth="1" shapeRendering="crispEdges" />
              <text x={W - padR + 7} y={y + 4} fontSize="12" fill="var(--ds-muted)" className="tabular-nums">
                {formatTick(v)}
              </text>
            </g>
          );
        })}
        {bottom.map((t) => {
          const half = wide(t.label) / 2;
          return (
            <text key={`${t.at}:${t.label}`} className="ds-fade-in tabular-nums" x={Math.min(W - half - 1, Math.max(half + 1, padL + innerW * t.at))} y={H - 4} textAnchor="middle" fontSize="12" fill="var(--ds-muted)">
              {t.label}
            </text>
          );
        })}
      </svg>
    );
  },
  (a, b) => a.signature === b.signature && a.formatTick === b.formatTick
);

export const gridSignature = (box: Box, min: number, max: number, bottom: BottomMark[]): string => `${box.W}x${box.H}:${box.padR}:${min}:${max}:${bottom.map((b) => `${b.at.toFixed(3)}${b.label}`).join()}`;

/** The path of a line of unit points, broken where there is no value. */
export const linePath = (line: ChartLine, box: Pick<Box, 'padL' | 'padTop' | 'innerW' | 'innerH'>): string => {
  let d = '';
  let pen = false;
  for (let i = 0; i < line.xs.length; i += 1) {
    const y = line.ys[i];
    if (!Number.isFinite(y)) {
      pen = false;
      continue;
    }
    d += `${pen ? 'L' : 'M'}${px(box.padL + line.xs[i] * box.innerW)},${px(box.padTop + (1 - y) * box.innerH)}`;
    pen = true;
  }
  return d;
};

/** Says what the data is, so an equal copy of it does not move the chart. */
export const seriesKey = (values: readonly number[]): string => {
  let h = 7;
  for (const v of values) h = (Math.imul(h, 31) + (Number.isFinite(v) ? Math.round(v * 1e4) : 13)) | 0;
  return `${values.length}:${h}`;
};

/** Evenly spread bottom marks for labels with no calendar in them; a label that would touch the last one is left out. */
export const spreadMarks = (labels: readonly string[], innerW: number, band = false): BottomMark[] => {
  const n = labels.length;
  if (!n) return [];
  const atOf = (i: number) => (band ? (i + 0.5) / n : n > 1 ? i / (n - 1) : 0);
  const out: BottomMark[] = [];
  let edge = -Infinity;
  for (let i = 0; i < n; i += 1) {
    const label = labels[i].length > 12 ? `${labels[i].slice(0, 11)}…` : labels[i];
    const half = wide(label) / 2;
    const x = atOf(i) * innerW;
    if (x - half < edge + 10) continue;
    out.push({ at: atOf(i), label });
    edge = x + half;
  }
  // Every second (third, fourth) mark, not whichever happened to fit: an uneven axis looks broken.
  if (out.length < n) {
    const step = Math.ceil(n / Math.max(1, out.length));
    return labels.map((l, i) => ({ at: atOf(i), label: l.length > 12 ? `${l.slice(0, 11)}…` : l })).filter((_, i) => i % step === 0);
  }
  return out;
};

export const PLOT_FOCUS = 'rounded-[var(--ds-radius-sm)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--ds-focus)]';
