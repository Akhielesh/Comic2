import React from 'react';
import { Segmented } from '../../../ds/Segmented';

// The timeline selector for finance and data ranges: the ds segmented control (the gliding pill, arrow keys, 44 px
// under a finger). Renders only the options it's given, so callers hide ranges that have no data.

interface RangeTabsProps<T extends string> {
  options: readonly T[];
  value: T;
  /** Kept for callers that still pass one. The chosen range is marked by the pill, not by a colour. */
  accent?: string;
  onChange: (value: T) => void;
  /** The group's name for assistive tech. */
  label?: string;
  /** Share the container's width between the options (phones). */
  fullWidth?: boolean;
  className?: string;
}

export function RangeTabs<T extends string>({ options, value, onChange, label = 'Range', fullWidth, className }: RangeTabsProps<T>) {
  return (
    <Segmented<T>
      size="sm"
      label={label}
      value={value}
      onChange={onChange}
      options={options.map((o) => ({ value: o, label: <span className="text-[11px] font-semibold">{o}</span> }))}
      fullWidth={fullWidth}
      className={className}
    />
  );
}
