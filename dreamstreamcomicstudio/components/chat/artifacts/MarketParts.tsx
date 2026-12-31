import React, { useEffect, useState } from 'react';
import type { DataStamp } from '../../../apiTypes';
import { cn } from '../../../lib/utils';
import { Button } from '../../ds/Button';
import { COARSE_HIT_AREA } from '../../ds/layout';
import { FOCUS_RING, WIDGET_BODY, WIDGET_CAPTION } from '../studioDesign';
import { GlanceMeta, Sparkline, Surface, SurfaceBody, SurfaceTitle, formatPercent, safeHref, useLiveData } from './kit';
import { moveInk, namesText, staleAt, stampWords } from './marketWords';

// What every finance card is made of besides the kit: the stamp, the small line with its period and range, the move with
// its sign, and what is missing.
//
// The quiet line under every market figure: its time and whether it is live, late or from a closed market, and the
// source, linked. "Live" is only true for a few minutes, so the line looks once more when that is over. It asks nobody.

/** A link inside a caption: underlined, so it reads as one without colour. A finger gets a bigger target than the words. */
export const QuietLink: React.FC<{ href?: string; children: React.ReactNode; className?: string; label?: string }> = ({ href, children, className, label }) => {
  const url = safeHref(href);
  if (!url) return <>{children}</>;
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={label}
      className={cn('rounded-[var(--ds-radius-sm)] underline decoration-[color:var(--ds-faint)] underline-offset-2 can-hover:hover:text-[var(--ds-ink)] can-hover:hover:decoration-current', COARSE_HIT_AREA, FOCUS_RING, className)}
    >
      {children}
    </a>
  );
};

/** The stamp as parts for a GlanceMeta: when, who, and what kind of figure it is. */
export const useStamp = (stamp: DataStamp | undefined): React.ReactNode[] => {
  const [, look] = useState(0);
  const stale = staleAt(stamp);
  useEffect(() => {
    if (stale === null) return;
    const wait = stale - Date.now();
    // Past, or so far off that the clock is wrong: nothing to wait for.
    if (wait <= 0 || wait > 86_400_000) return;
    const timer = setTimeout(() => look((n) => n + 1), wait + 50);
    return () => clearTimeout(timer);
  }, [stale]);
  if (!stamp) return [];
  return [stampWords(stamp), <QuietLink key="who" href={stamp.url}>{stamp.source}</QuietLink>, stamp.note];
};

export const StampLine: React.FC<{ stamp?: DataStamp; more?: ReadonlyArray<React.ReactNode>; className?: string }> = ({ stamp, more = [], className }) => (
  <GlanceMeta items={[...useStamp(stamp), ...more]} className={className} />
);

/** What was asked for and could not be read, by name. Never a dash in a row that looks like data. */
export const MissingLine: React.FC<{ names?: readonly string[]; what?: string; className?: string }> = ({ names, what = 'No price was found for', className }) =>
  names?.length ? <p className={cn('m-0', WIDGET_CAPTION, className)}>{`${what} ${namesText(names)}.`}</p> : null;

/**
 * A card saved when the assistant still filled in figures from memory. Those are not data, so they are not drawn: the
 * card says what it was about and how to get figures that are.
 */
export const UnsourcedCard: React.FC<{ title: string; about: readonly string[] }> = ({ title, about }) => {
  const live = useLiveData();
  const again = () => {
    if (live.canRefresh) void live.refresh();
    else window.dispatchEvent(new CustomEvent('dreamstream:compose', { detail: { text: `Show me ${title.charAt(0).toLowerCase()}${title.slice(1)} with current figures` } }));
  };
  return (
    <Surface tone="plain">
      <SurfaceBody className="pt-[var(--widget-pad)]">
        <SurfaceTitle>{title}</SurfaceTitle>
        <p className={cn('m-0 mt-1', WIDGET_BODY)}>
          {`${about.length ? `${namesText(about.slice(0, 8))}. ` : ''}The figures on this card did not come from a source, so they are not shown.`}
        </p>
        <Button size="sm" variant="outline" className="mt-2" onClick={again} loading={live.refreshing}>
          Get current figures
        </Button>
      </SurfaceBody>
    </Surface>
  );
};

/** A move: always with its sign, and inked. `text` says it another way ("+0.1 points"). */
export const Move: React.FC<{ percent?: number; text?: string; by?: number; digits?: number; className?: string }> = ({ percent, text, by, digits = 2, className }) => {
  const words = text ?? (typeof percent === 'number' && Number.isFinite(percent) ? formatPercent(percent, digits) : '');
  return words ? <span className={cn('font-semibold tabular-nums', className)} style={{ color: moveInk(by ?? percent) }}>{words}</span> : null;
};

/** A figure in a glance with its small line beside it. The figure never breaks; the line takes the room that is left. */
export const FigureLine: React.FC<{ text: string; values?: readonly number[]; color: string }> = ({ text, values, color }) => (
  <span className="flex items-center gap-2">
    <span className="max-w-full shrink-0 truncate">{text}</span>
    {values && values.length > 1 ? (
      <span aria-hidden="true" className="min-w-0 max-w-10 flex-1">
        <Sparkline values={[...values]} color={color} height={16} fill={false} />
      </span>
    ) : null}
  </span>
);

const ends = (values: readonly number[]): [number, number] => values.reduce<[number, number]>(([lo, hi], v) => (Number.isFinite(v) ? [Math.min(lo, v), Math.max(hi, v)] : [lo, hi]), [Infinity, -Infinity]);

interface RangeSparkProps {
  values: number[];
  /** What the line covers: "Past month". */
  period: string;
  format: (n: number) => string;
  /** What a point is called when it is read: "Fri, Dec 5". */
  labelAt?: (index: number) => string;
  /** What the line shows, for a screen reader. */
  name: string;
  color: string;
  height?: number;
  /** The change over the period, before the range. */
  move?: number;
  onRead?: (reading: { index: number; value: number } | null) => void;
  className?: string;
}

/** A small line that says what it covers and from how low to how high it went. Read it with a mouse, a finger or the arrow keys: the words under it follow. */
export const RangeSpark: React.FC<RangeSparkProps> = ({ values, period, format, labelAt, name, color, height = 40, move, onRead, className }) => {
  const [reading, setReading] = useState<{ index: number; value: number } | null>(null);
  if (values.length < 2) return null;
  const [lo, hi] = ends(values);
  const now = reading && reading.index < values.length ? reading : null;
  const words = (i: number, v: number) => [labelAt?.(i), format(v)].filter(Boolean).join(', ');
  return (
    <div className={cn('min-w-0', className)}>
      <Sparkline
        values={values}
        color={color}
        height={height}
        endDot
        interactive
        label={`${name}, ${period.toLowerCase()}`}
        valueText={(i) => words(i, values[i])}
        onScrub={(r) => {
          setReading(r);
          onRead?.(r);
        }}
      />
      {/* The words of a point take the place of the range, in its room: nothing moves under the pointer. */}
      <p data-range-words="" className={cn('relative m-0', WIDGET_CAPTION)}>
        <span className={now ? 'invisible' : undefined}>
          {period}
          {typeof move === 'number' ? <> <Move percent={move} digits={1} /></> : null}
          {`, ${format(lo)} to ${format(hi)}`}
        </span>
        {now ? <span aria-hidden="true" className="absolute inset-x-0 top-0 truncate font-semibold text-[var(--ds-ink)]">{words(now.index, now.value)}</span> : null}
      </p>
    </div>
  );
};
