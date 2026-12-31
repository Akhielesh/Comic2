import React, { useEffect, useId, useRef, useState } from 'react';
import type { HomeFigureSource } from '../../../../apiTypes';
import { FIELD_WORDS, fieldValue, percent } from '../../../../shared/homes/words';
import { LIMITS, within, type HomeField } from '../../../../shared/homes/rentOrBuy';
import { figuresIn } from '../../../../shared/homes/said';
import { cn } from '../../../../lib/utils';
import { Input } from '../../../ds/Input';
import { WIDGET_CAPTION, WIDGET_LABEL } from '../../studioDesign';
import { Lever, moneyReach, type LeverMark, type Reach } from '../MarkedSlider';
import { QuietLink } from '../MarketParts';
import type { HomePlan } from './usePlan';

// The figures of a rent or buy card: typed exactly, or dragged. Each says where it came from.

/** Where a figure came from, in a few words. What past years did is no official word on the next ones. */
export const sourceWord = (s: HomeFigureSource): string =>
  s.from === 'person' ? 'Yours' : s.past ? 'Past average, a guess for the years ahead' : s.from === 'table' ? `Official figure, ${s.asOf ?? ''}`.replace(/, $/, '') : s.filled ? 'Filled in for you, check it' : 'A guess to change';

/** What a figure's slider covers: narrower than what the figure may be, so a finger can hit it. */
export const reach = (field: HomeField, v: number, base = v): Reach => {
  const wide = (min: number, max: number, step: number) => ({ min: Math.min(min, v), max: Math.max(max, v), step });
  switch (field) {
    case 'priceGrowth': return wide(-3, 9, 0.1);
    case 'rentGrowth': return wide(-2, 9, 0.1);
    case 'costGrowth': return wide(0, 8, 0.1);
    case 'earn': return wide(0, 12, 0.1);
    case 'rate': return wide(0, 12, 0.05);
    case 'depositPct': return wide(0, 100, 1);
    case 'taxPct': return wide(0, 4, 0.05);
    case 'upkeepPct': return wide(0, 4, 0.1);
    case 'loanCoverPct': return wide(0, 2, 0.05);
    case 'buyPct':
    case 'sellPct': return wide(0, 12, 0.1);
    case 'years': return wide(5, 40, 1);
    case 'stay': return { min: 1, max: 30, step: 1 };
    default: return moneyReach(base, v);
  }
};

/** A typed figure: "480k", "480,000", "480.000", "6,5", "50 lakh", "400 mil". */
export const typedFigure = (text: string, money: boolean): number => {
  const m = /-?\d[\d\s.,]*/.exec(text);
  if (!m) return NaN;
  const raw = m[0].replace(/\s/g, '').replace(/[.,]+$/, '');
  const grouped = /^-?\d{1,3}(?:[.,]\d{3})+$/.test(raw);
  const n = Number(money && grouped ? raw.replace(/[.,]/g, '') : /,\d{1,2}$/.test(raw) ? raw.replace(/\./g, '').replace(',', '.') : raw.replace(/,/g, ''));
  if (!money) return n;
  if (/\d\s*k\b/i.test(text)) return n * 1_000;
  if (/\d\s*m\b/i.test(text)) return n * 1_000_000;
  // A unit of another language. "400 mil" can be thousands or millions: for a home it is the smaller one.
  const more = figuresIn(text).filter((f) => f !== n && f > Math.abs(n));
  return more.length ? Math.min(...more) : n;
};

interface NumberFieldProps {
  label: string;
  value: number;
  unit: 'money' | 'percent' | 'years';
  currency: string;
  onCommit: (v: number) => void;
  source?: React.ReactNode;
  min?: number;
  max?: number;
  /** Nobody has given this figure yet: typing the one that stands there makes it theirs. */
  open?: boolean;
  className?: string;
}
/** One figure to type. It takes effect on Enter or when the field is left, so a half typed number never counts. */
export const NumberField: React.FC<NumberFieldProps> = ({ label, value, unit, currency, onCommit, source, min = 0, max = 1e10, open, className }) => {
  const id = useId();
  const written = unit === 'money' ? fieldValue('price', value, currency) : unit === 'percent' ? percent(value) : String(value);
  const [text, setText] = useState(written);
  const [typing, setTyping] = useState(false);
  const typed = useRef(false);
  useEffect(() => {
    if (!typing) setText(written);
  }, [written, typing]);
  const commit = () => {
    setTyping(false);
    const n = typedFigure(text, unit === 'money');
    const own = Math.min(max, Math.max(min, n));
    if (Number.isFinite(n) && (own !== value || (open && typed.current))) onCommit(own);
    else setText(written);
    typed.current = false;
  };
  return (
    <div className={cn('min-w-0', className)}>
      <label htmlFor={id} className={cn('block', WIDGET_LABEL)}>{label}</label>
      <Input
        id={id}
        inputMode="decimal"
        autoComplete="off"
        className="mt-1 h-9 px-2.5 tabular-nums"
        value={text}
        aria-describedby={source ? `${id}-from` : undefined}
        onFocus={(e) => {
          setTyping(true);
          typed.current = false;
          e.currentTarget.select();
        }}
        onChange={(e) => {
          setTyping(true);
          typed.current = true;
          setText(e.target.value);
        }}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit();
          if (e.key === 'Escape') {
            typed.current = false;
            setText(written);
            setTyping(false);
          }
        }}
      />
      {source ? <div id={`${id}-from`} className={cn('mt-1', WIDGET_CAPTION)}>{source}</div> : null}
    </div>
  );
};

const unitOf = (field: HomeField): NumberFieldProps['unit'] => {
  const unit = FIELD_WORDS[field].unit;
  return unit === 'years' ? 'years' : unit === 'percent' || unit === 'yearly' ? 'percent' : 'money';
};
const SUFFIX: Partial<Record<(typeof FIELD_WORDS)[HomeField]['unit'], string>> = { month: ' a month', year: ' a year', yearly: ' a year', years: ', years' };
/** Names that say how often on their own, or need other words for it. */
const OWN_SUFFIX: Partial<Record<HomeField, string>> = { rate: '', extra: '', priceGrowth: ' each year', rentGrowth: ' each year', costGrowth: ' each year', earn: ' each year' };

/** A field of the plan with where it came from under it. `note`: say what it covers and what to look up. */
export const PlanField: React.FC<{ plan: HomePlan; field: HomeField; currency: string; note?: boolean; label?: string }> = ({ plan, field, currency, note = false, label }) => {
  const from = plan.from(field);
  const words = FIELD_WORDS[field];
  return (
    <NumberField
      label={`${label ?? words.label}${OWN_SUFFIX[field] ?? SUFFIX[words.unit] ?? ''}`}
      value={plan.figures[field]}
      unit={unitOf(field)}
      currency={currency}
      min={LIMITS[field][0]}
      max={LIMITS[field][1]}
      open={from.from !== 'person'}
      onCommit={(v) => plan.set(field, within(field, v))}
      source={
        <>
          {from.from === 'table' && from.url ? <QuietLink href={from.url}>{sourceWord(from)}</QuietLink> : sourceWord(from)}
          {note && from.from !== 'person' && !from.filled ? `. ${from.note ?? words.about}` : ''}
        </>
      }
    />
  );
};

/** A lever for a field of the plan. */
export const PlanLever: React.FC<{ plan: HomePlan; field: HomeField; currency: string; label?: string; range?: Reach; marks?: LeverMark; children?: React.ReactNode }> = ({ plan, field, currency, label, range, marks, children }) => (
  <Lever
    label={label ?? FIELD_WORDS[field].label}
    value={plan.figures[field]}
    text={fieldValue(field, plan.figures[field], currency)}
    range={range ?? reach(field, plan.figures[field], plan.start[field])}
    onChange={(v) => plan.set(field, v)}
    marks={marks}
  >
    {children}
  </Lever>
);
