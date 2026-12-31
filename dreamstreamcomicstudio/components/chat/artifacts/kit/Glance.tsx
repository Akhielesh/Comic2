import React, { useMemo } from 'react';
import { cn } from '../../../../lib/utils';
import {
  FOCUS_RING, INK, MUTED, RADIUS_CONTROL, STATUS_INK, TRANSITION, WIDGET_BODY, WIDGET_CAPTION, WIDGET_CAPTION_SIZE, WIDGET_FIGURE, WIDGET_LABEL, WIDGET_LEAD, WIDGET_TITLE, WIDGET_VALUE,
  type StatusState
} from '../../studioDesign';
import { useSharedScale } from './flow';
import { LinkGroup, PeekLine, useDescribed, useLinkPointer, usePeek, type LinkId } from './link';
import { ScrubTrail } from './life';
import { useMeasure } from './measure';
import { useScrub } from './useScrub';
import './glance.css';

// What a glance is made of (docs/design/widgets.md). The most useful sentence comes first; the rest fills the width it is
// given and never leaves a hole in the middle; nothing is under 12 px; and a fact shows its detail in the sentence's
// place when it is pointed at.

/** The room a glance measures itself by. Every part below brings its own; use it for a layout of your own. */
export const Glance: React.FC<{ className?: string; children: React.ReactNode }> = ({ className, children }) => <div className={cn('glance', className)}>{children}</div>;

/** When it was true, how long it is, who said so: small facts in one quiet line. A line that breaks never ends or starts on a dot. */
export const GlanceMeta: React.FC<{ items: ReadonlyArray<React.ReactNode>; className?: string }> = ({ items, className }) => {
  const shown = items.filter((item) => item !== null && item !== undefined && item !== false && item !== '');
  if (!shown.length) return null;
  return (
    <div className={cn(WIDGET_CAPTION, className)}>
      <div className="glance-meta">
        <div>{shown.map((item, i) => <span key={i}>{item}</span>)}</div>
      </div>
    </div>
  );
};

interface GlanceRowProps {
  /** The one figure the card leads with ("72°", "10 min"). */
  figure?: React.ReactNode;
  /** A small picture or icon instead of a figure. */
  lead?: React.ReactNode;
  /** The card's name, when the sentence does not already say it. */
  title?: React.ReactNode;
  /** The meaning in words. */
  say?: React.ReactNode;
  /** A small chart, a bar, a face. Up to a third of the width. */
  visual?: React.ReactNode;
  /** When it was true and who said so, on one line. Empty items are dropped. */
  meta?: ReadonlyArray<React.ReactNode>;
  /** One control. */
  action?: React.ReactNode;
  className?: string;
}

/** The lead, the meaning, a small picture, then the time and the source: one row where there is room, three short ones where there is not. */
export const GlanceRow: React.FC<GlanceRowProps> = ({ figure, lead, title, say, visual, meta, action, className }) => (
  <Glance className={className}>
    <div className="glance-row">
      {figure !== undefined ? <div data-part="lead" data-figure="" className={WIDGET_FIGURE}>{figure}</div> : lead ? <div data-part="lead">{lead}</div> : null}
      <div data-part="words">
        {title ? <h3 className={WIDGET_TITLE}>{title}</h3> : null}
        {typeof say === 'string' ? <p className={title ? cn('m-0', WIDGET_BODY) : WIDGET_LEAD}>{say}</p> : say}
        {meta ? <GlanceMeta items={meta} className="mt-0.5" /> : null}
      </div>
      {visual ? <div data-part="visual">{visual}</div> : null}
      {action ? <div data-part="action">{action}</div> : null}
    </div>
  </Glance>
);

export interface GlanceFact {
  /** Stable name, also what a chart in the same LinkGroup points at. The label when left out. */
  id?: LinkId;
  label: string;
  value: React.ReactNode;
  /** A few words under the value: a unit, a direction, what it means. */
  note?: React.ReactNode;
  /** Shown in the sentence's place when the fact is pointed at, focused or tapped. One short line. */
  detail?: string;
  icon?: React.ReactNode;
  /** 0 to 1: a thin bar under the value, for a part of a whole. */
  share?: number;
  /** Inks the note, which must say the state in words. */
  state?: StatusState;
}

const FactCell: React.FC<{ fact: GlanceFact }> = ({ fact }) => {
  const peek = usePeek(fact.id ?? fact.label, fact.detail);
  const inside = (
    <>
      <span className={cn('flex items-center gap-1.5', WIDGET_LABEL)}>
        {fact.icon ? <span aria-hidden="true" className="flex shrink-0 [&_svg]:size-4">{fact.icon}</span> : null}
        <span className="min-w-0 truncate">{fact.label}</span>
      </span>
      <span className={cn('block', WIDGET_VALUE)}>{fact.value}</span>
      {fact.share !== undefined ? (
        <span aria-hidden="true" className="mt-1 block h-1 overflow-hidden rounded-full bg-[var(--ds-well-strong)]">
          <span className={cn('block h-full rounded-full bg-[var(--ds-ink)]', TRANSITION)} style={{ width: `${Math.round(Math.min(1, Math.max(0, fact.share)) * 100)}%` }} />
        </span>
      ) : null}
      {fact.note ? <span className={cn('block', WIDGET_CAPTION_SIZE, fact.state ? STATUS_INK[fact.state] : MUTED)}>{fact.note}</span> : null}
    </>
  );
  if (!peek.can) return <div {...peek.bind} className="min-w-0">{inside}</div>;
  return (
    <button
      {...peek.button}
      data-on={peek.on || undefined}
      className={cn('-mx-2 -my-1 flex min-w-0 flex-col justify-start px-2 py-1 text-left can-hover:hover:bg-[var(--ds-hover)] data-[on]:bg-[var(--ds-hover)] coarse:min-h-11', RADIUS_CONTROL, TRANSITION, FOCUS_RING)}
    >
      {inside}
      <span className="sr-only">. {fact.detail}</span>
    </button>
  );
};

/** How many columns `count` facts take when at most `max` fit: the fullest last row wins, then the most columns. Where two fit, never one: a single column of short figures is mostly empty. */
export const glanceColumns = (count: number, max: number): number => {
  if (count <= max) return Math.max(1, count);
  let best = max;
  let bestEmpty = Infinity;
  for (let c = max; c >= Math.max(Math.min(2, max), Math.ceil(max / 2)); c -= 1) {
    const empty = (c - (count % c)) % c;
    if (empty < bestEmpty) {
      best = c;
      bestEmpty = empty;
    }
  }
  return best;
};

/** Facts that reflow from two columns to six and always fill the width. */
export const GlanceGrid: React.FC<{
  facts: readonly GlanceFact[];
  /** The most useful sentence, above the facts. Facts with a `detail` show it here. */
  say?: React.ReactNode;
  /** The values are words, not figures: fewer, wider columns. */
  words?: boolean;
  /** Never more columns than this, for labels too long for a sixth of the width. */
  most?: number;
  className?: string;
}> = ({ facts, say, words = false, most = Infinity, className }) => {
  const n = facts.length;
  const cols = (max: number) => glanceColumns(n, Math.min(most, words ? Math.max(1, Math.ceil(max / 2)) : max));
  if (!n && !say) return null;
  return (
    <LinkGroup className={className}>
      <Glance>
        {say ? <PeekLine className={n ? 'mb-2.5' : undefined}>{say}</PeekLine> : null}
        {n ? (
          <div className="glance-grid" style={{ '--cols-2': cols(2), '--cols-3': cols(3), '--cols-4': cols(4), '--cols-6': cols(6) } as React.CSSProperties}>
            {facts.map((fact) => <FactCell key={fact.id ?? fact.label} fact={fact} />)}
          </div>
        ) : null}
      </Glance>
    </LinkGroup>
  );
};

const FactRow: React.FC<{ fact: GlanceFact }> = ({ fact }) => {
  const peek = usePeek(fact.id ?? fact.label, fact.detail);
  return (
    <div {...peek.bind} className={cn('min-w-0', TRANSITION, peek.dim && 'opacity-60')}>
      <dt className={cn('flex min-w-0 items-baseline gap-1.5', WIDGET_LABEL)}>
        {fact.icon ? <span aria-hidden="true" className="flex shrink-0 self-center [&_svg]:size-4">{fact.icon}</span> : null}
        {fact.label}
      </dt>
      <dd className={cn('m-0', WIDGET_BODY)}>
        {peek.can ? (
          <button {...peek.button} className={cn('text-start underline decoration-[color:var(--ds-faint)] decoration-dotted underline-offset-4 can-hover:hover:decoration-[color:var(--ds-ink)] coarse:min-h-11', RADIUS_CONTROL, FOCUS_RING)}>
            {fact.value}
            <span className="sr-only">. {fact.detail}</span>
          </button>
        ) : fact.value}
        {fact.note ? <span className={cn('ms-2', WIDGET_CAPTION_SIZE, fact.state ? STATUS_INK[fact.state] : MUTED)}>{fact.note}</span> : null}
      </dd>
    </div>
  );
};

/** Names and their values, the value right beside its name. Four or more take two columns where there is room. */
export const FactList: React.FC<{ facts: readonly GlanceFact[]; say?: React.ReactNode; className?: string }> = ({ facts, say, className }) => {
  if (!facts.length && !say) return null;
  return (
    <LinkGroup className={className}>
      <Glance>
        {say ? <PeekLine className={facts.length ? 'mb-2' : undefined}>{say}</PeekLine> : null}
        {facts.length ? (
          <dl className="glance-facts" data-pairs={facts.length >= 4 || undefined}>
            {facts.map((fact) => <FactRow key={fact.id ?? fact.label} fact={fact} />)}
          </dl>
        ) : null}
      </Glance>
    </LinkGroup>
  );
};

/** Groups of rows: one column, or two where there is room. A group is never split between them. */
export const GlanceColumns: React.FC<{ className?: string; children: React.ReactNode }> = ({ className, children }) => (
  <Glance className={className}>
    <div className="glance-columns">{children}</div>
  </Glance>
);

export interface GlanceStop {
  id?: LinkId;
  /** Under the mark: "3 PM", "Sat", "Porto". */
  label: string;
  /** Where the mark stands on the scale. A stop with none keeps its place and draws nothing. */
  value?: number | null;
  /** The other end of a range: a day's low, under its high in `value`. */
  low?: number | null;
  icon?: React.ReactNode;
  /** What it says in the sentence's place when it is read. The label and the value when left out. */
  detail?: string;
  /** Now, today, the one that is meant. */
  strong?: boolean;
  /** Behind us, beside what is still to come: its bar steps back. */
  quiet?: boolean;
}

interface GlanceStripProps {
  /** What the strip shows, for a screen reader: "Temperature by the hour". */
  label: string;
  stops: readonly GlanceStop[];
  format?: (n: number) => string;
  /** The most useful sentence, above the strip. The stop being read shows its words here. */
  say?: React.ReactNode;
  /** Fixed ends of the scale. Otherwise the data's own lowest and highest. */
  scale?: readonly [number, number];
  /** Bars that stand on zero, for amounts. A line (or ranges, when stops have a `low`) otherwise. */
  bars?: boolean;
  /** Share the scale with the other cards of the set that use the same name ("temperature"). */
  shared?: string;
  color?: string;
  className?: string;
}

/** Every how many stops a word this long can be written without touching its neighbour. */
export const labelStep = (longest: number, count: number, width: number): number => {
  if (width <= 0 || count === 0) return 1;
  const step = Math.ceil((longest * 6.8 + 8) / (width / count));
  return [1, 2, 3, 4, 6, 8, 12].find((s) => s >= step) ?? step;
};

const PLOT = 40;

const StripPlot: React.FC<Omit<GlanceStripProps, 'say' | 'className'>> = ({ label, stops, format = String, scale, bars = false, shared, color = 'var(--ds-chart-2)' }) => {
  const [attach, size] = useMeasure<HTMLDivElement>();
  const point = useLinkPointer();
  const n = stops.length;
  const idOf = (i: number): LinkId => stops[i].id ?? `${i}:${stops[i].label}`;
  const textOf = (s: GlanceStop): string => (typeof s.value === 'number' ? (typeof s.low === 'number' ? `${format(s.value)} to ${format(s.low)}` : format(s.value)) : '');
  const wordsOf = (s: GlanceStop): string => s.detail ?? [s.label, textOf(s)].filter(Boolean).join(', ');
  const described = useMemo(() => stops.map((s, i) => ({ id: idOf(i), words: wordsOf(s) })), [stops, format]); // eslint-disable-line react-hooks/exhaustive-deps
  useDescribed(described);

  const ranged = stops.some((s) => typeof s.low === 'number');
  const all = stops.flatMap((s) => [s.value, s.low]).filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  const own: readonly [number, number] = scale ?? (all.length ? [bars ? Math.min(0, ...all) : Math.min(...all), Math.max(...all)] : [0, 1]);
  const [lo, hi] = useSharedScale(shared, own);
  /** 0 at the foot of the plot, 1 at its top; a flat strip runs through the middle. */
  const at = (v: number): number => (hi > lo ? (v - lo) / (hi - lo) : 0.5);

  const { index, bind } = useScrub({
    count: n,
    width: size.width,
    padL: 0,
    padR: 0,
    mode: 'band',
    label,
    valueText: (i) => wordsOf(stops[i]),
    onChange: (s) => point?.(s.index === null ? null : idOf(s.index))
  });

  const texts = stops.map((s) => (typeof s.value === 'number' ? format(s.value) : ''));
  const lows = stops.map((s) => (typeof s.low === 'number' ? format(s.low) : ''));
  const longest = (list: string[]) => Math.max(0, ...list.map((t) => t.length));
  const step = labelStep(Math.max(longest(texts), longest(lows), longest(stops.map((s) => s.label)), stops.some((s) => s.icon) ? 2 : 0), n, size.width);
  // Count from the one that is meant, so "now" always has its words.
  const from = Math.max(0, stops.findIndex((s) => s.strong));
  const marked = (i: number) => (i - from) % step === 0;
  const end = (i: number) => (i === 0 ? 'first' : i === n - 1 ? 'last' : undefined);

  let d = '';
  if (!bars && !ranged) {
    let pen = 'M';
    stops.forEach((s, i) => {
      if (typeof s.value !== 'number') {
        pen = 'M';
        return;
      }
      d += `${pen}${i + 0.5} ${PLOT * (1 - at(s.value))}`;
      pen = 'L';
    });
  }

  return (
    <div {...bind} ref={attach} data-glance-strip="" className={cn('relative cursor-default select-none', RADIUS_CONTROL, FOCUS_RING, 'focus-visible:outline-offset-4')}>
      <div className="relative" style={{ height: PLOT, marginTop: 20, marginBottom: ranged ? 20 : 6 }}>
        {d ? (
          <svg aria-hidden="true" viewBox={`0 0 ${n} ${PLOT}`} preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible">
            <ScrubTrail d={d} x={index === null ? null : index + 0.5} box={{ x: 0, y: -4, width: n, height: PLOT + 8 }} color={color} />
          </svg>
        ) : null}
        <div aria-hidden="true" data-thinned={step > 1 || undefined} className="absolute inset-0 grid" style={{ gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` }}>
          {stops.map((s, i) => {
            const on = index === i;
            const top = typeof s.value === 'number' ? at(s.value) : null;
            const foot = typeof s.low === 'number' ? at(s.low) : 0;
            return (
              <div key={idOf(i)} data-end={end(i)} className="relative min-w-0">
                {top !== null && (bars || ranged) ? (
                  <span
                    className={cn('absolute inset-x-0 mx-auto w-[min(60%,0.875rem)] rounded-[var(--ds-radius-sm)] transition-opacity duration-[var(--ds-motion-fast)] motion-reduce:transition-none', index !== null && !on && 'opacity-40')}
                    style={{ bottom: `${foot * 100}%`, height: `max(3px, ${(top - foot) * 100}%)`, backgroundColor: s.quiet ? 'var(--ds-faint)' : color }}
                  />
                ) : null}
                {top !== null && !bars && !ranged && (on || (index === null && s.strong)) ? (
                  <span className="absolute left-1/2 size-2 -translate-x-1/2 translate-y-1/2 rounded-full ring-2 ring-[var(--ds-canvas)]" style={{ bottom: `${top * 100}%`, backgroundColor: color }} />
                ) : null}
                {top !== null && marked(i) ? (
                  <span data-over-line={d ? '' : undefined} className={cn('glance-mark pb-1', WIDGET_CAPTION_SIZE, INK, (on || s.strong) && 'font-semibold')} style={{ bottom: `${top * 100}%` }}>
                    {texts[i]}
                  </span>
                ) : null}
                {ranged && lows[i] && marked(i) ? (
                  <span className={cn('glance-mark pt-1', WIDGET_CAPTION)} style={{ top: `${(1 - foot) * 100}%` }}>
                    {lows[i]}
                  </span>
                ) : null}
              </div>
            );
          })}
        </div>
      </div>
      <div aria-hidden="true" data-thinned={step > 1 || undefined} className="grid" style={{ gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` }}>
        {stops.map((s, i) => (
          <span key={idOf(i)} data-end={end(i)} className={cn('glance-label', WIDGET_CAPTION_SIZE, index === i || (index === null && s.strong) ? cn(INK, 'font-semibold') : MUTED)}>
            {s.icon ? <span className={cn('flex h-5 items-center', !marked(i) && 'invisible')}>{s.icon}</span> : null}
            <span className={marked(i) ? undefined : 'invisible'}>{s.label}</span>
          </span>
        ))}
      </div>
    </div>
  );
};

/** Hours, days or stops: an even strip whose marks stand on one real scale. Read it with a mouse, a finger or the arrow keys. */
export const GlanceStrip: React.FC<GlanceStripProps> = ({ say, className, ...plot }) => {
  if (!plot.stops.length) return null;
  return (
    <LinkGroup className={className}>
      {say ? <PeekLine>{say}</PeekLine> : null}
      <StripPlot {...plot} />
    </LinkGroup>
  );
};
