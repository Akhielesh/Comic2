import React, { useId, useRef, useState } from 'react';
import { cn } from '../../../../lib/utils';
import { Slider, snapToStep } from '../../../ds/Slider';
import { FOCUS_RING, MUTED, WIDGET_CAPTION, WIDGET_LABEL_SIZE, WIDGET_VALUE } from '../../studioDesign';
import { useLinked } from '../kit';
import { readNumber, type LeverView } from './levers';
import type { Moved } from '../../../../shared/cars/own';

/** A number that can be typed as well as slid to. It reads as text until it is pointed at. */
export const NumberField: React.FC<{ label: string; value: number | undefined; digits?: number; before?: string; after?: string; placeholder?: string; min?: number; max?: number; onCommit: (n: number | undefined) => void; canClear?: boolean; className?: string }> = ({ label, value, digits = 0, before, after, placeholder, min = 0, max = Infinity, onCommit, canClear = false, className }) => {
  const shown = value === undefined ? '' : value.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: Math.max(digits, 1) });
  const [text, setText] = useState<string | null>(null);
  const commit = () => {
    if (text === null) return;
    const n = readNumber(text);
    setText(null);
    if (n === null) {
      if (canClear && !text.trim() && value !== undefined) onCommit(undefined);
      return;
    }
    const kept = Math.min(max, Math.max(min, n));
    if (kept !== value) onCommit(kept);
  };
  return (
    <label className={cn('car-number', className)}>
      {before ? <span aria-hidden="true">{before}</span> : null}
      <input
        type="text"
        inputMode="decimal"
        aria-label={label}
        placeholder={placeholder}
        value={text ?? shown}
        style={{ width: `calc(${Math.max(3, (text ?? (shown || placeholder || '')).length)}ch + 0.25rem)` }}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
          else if (e.key === 'Escape') { setText(null); e.stopPropagation(); }
        }}
        className={cn(WIDGET_VALUE, FOCUS_RING, 'tabular-nums')}
      />
      {after ? <span aria-hidden="true">{after}</span> : null}
    </label>
  );
};

const Mark: React.FC<{ to: string; at: number }> = ({ to, at }) => {
  const link = useLinked(to);
  return <span {...link.bind} data-on={link.on ? '' : undefined} className="car-mark" style={{ '--at': at } as React.CSSProperties} />;
};

/** One thing to move: its name, a slider with a mark where the cheapest car changes, and its number to type. */
export const LeverRow: React.FC<{ lever: LeverView; onMove: (change: Moved) => void; onHold?: () => void; note?: React.ReactNode; words?: boolean }> = ({ lever: l, onMove, onHold, note, words = true }) => {
  const id = useId();
  const digits = l.step >= 1 || l.max >= 50 ? 0 : 2;
  return (
    <div className="car-lever" onPointerDown={onHold} onFocus={onHold}>
      <span id={id} className={cn(WIDGET_LABEL_SIZE, MUTED)}>{l.label}</span>
      <NumberField label={l.label} value={l.value} digits={digits} before={l.before} after={l.after} placeholder={l.value === undefined ? 'Type it' : undefined} max={l.id === 'miles' ? 200_000 : l.after === '%' ? 100 : l.id === 'keep' ? 30 : 100_000} onCommit={(n) => n !== undefined && onMove(l.change(n))} />
      <span className="car-lever-track">
        <span aria-hidden="true" className="car-marks">{l.marks.map((m) => <Mark key={`${m.to}${m.at}`} to={m.to} at={m.at} />)}</span>
        <Slider
          className="car-range"
          aria-labelledby={id}
          disabled={l.value === undefined}
          min={l.min}
          max={l.max}
          step={l.step}
          value={l.value === undefined ? l.min : l.value}
          valueText={l.say}
          onValueChange={(n) => onMove(l.change(snapToStep(n, l.min, l.max, l.step)))}
        />
      </span>
      {(words && l.marks.length) || note ? (
        <span className={cn('car-lever-note', WIDGET_CAPTION)}>
          {words ? l.marks.map((m) => m.words).join(' ') : ''}
          {words && l.marks.length && note ? ' ' : ''}
          {note}
        </span>
      ) : null}
    </div>
  );
};

/** What a price scale is drawn around: the first price, until one is typed that is far from it. So it stands still under the hand. */
export const useAnchor = (value: number | undefined): number | undefined => {
  const at = useRef(value);
  if (value !== undefined && value > 0 && (!at.current || value < at.current * 0.39 || value > at.current * 2.01)) at.current = value;
  return at.current;
};
