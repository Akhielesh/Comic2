import React, { useId } from 'react';
import { cn } from '../../../lib/utils';
import { Slider } from '../../ds/Slider';
import { WIDGET_BODY, WIDGET_CAPTION, WIDGET_VALUE } from '../studioDesign';
import './moneyRange.css';

// A figure to drag, with its name and value over it and marks for the figures worth knowing. It is ink, never a colour,
// because it stands beside money (RentOrBuyCard, GameDealsCard).

export interface Reach { min: number; max: number; step: number }
/** An amount of money reaches to twice where it started (`base`), so the line does not move under the finger. */
export const moneyReach = (base: number, v = base): Reach => {
  const size = 10 ** Math.max(1, Math.floor(Math.log10(Math.max(100, base))) - 1);
  const max = Math.ceil((base * 2) / size) * size;
  return { min: 0, max: Math.max(max, v), step: size / 2 };
};

export interface LeverMark {
  /** Where the answer turns. */
  turn?: number;
  /** What past years did, one figure for each stretch. */
  past?: readonly number[];
}
interface LeverProps {
  label: string;
  value: number;
  text: string;
  range: Reach;
  onChange: (v: number) => void;
  marks?: LeverMark;
  /** Keeps the line itself in from the sides, to stand exactly under a picture. */
  inset?: { left: number; right: number };
  /** Under the slider: what one step does. */
  children?: React.ReactNode;
}
/** A figure to drag, its value beside its name, and marks for the figures worth knowing. */
export const Lever: React.FC<LeverProps> = ({ label, value, text, range, onChange, marks, inset, children }) => {
  const id = useId();
  const at = (v: number): number => Math.min(1, Math.max(0, (v - range.min) / (range.max - range.min || 1)));
  const turn = marks?.turn !== undefined && marks.turn > range.min && marks.turn < range.max ? marks.turn : undefined;
  return (
    <div className="min-w-0">
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={id} className={WIDGET_BODY}>{label}</label>
        <output htmlFor={id} className={cn('shrink-0', WIDGET_VALUE)}>{text}</output>
      </div>
      {marks ? (
        <span aria-hidden="true" className="lever-marks">
          {marks.past?.filter((v) => v >= range.min && v <= range.max).map((v, i) => <span key={i} data-mark="past" style={{ '--at': at(v) } as React.CSSProperties} />)}
          {turn !== undefined ? <span data-mark="turn" style={{ '--at': at(turn) } as React.CSSProperties} /> : null}
        </span>
      ) : <span className="block h-1.5 coarse:h-0" />}
      <div style={inset ? { marginLeft: inset.left, marginRight: inset.right } : undefined}>
        <Slider id={id} className="money-range" value={value} {...range} onValueChange={onChange} valueText={() => text} />
      </div>
      {children ? <div className={cn('mt-1.5 text-pretty', WIDGET_CAPTION)}>{children}</div> : null}
    </div>
  );
};
