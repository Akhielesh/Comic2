import React from 'react';
import { cn } from '../../../../lib/utils';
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
      options={options.map((o) => ({ value: o, label: <span className="text-[11px] font-semibold">{o === 'MAX' ? 'Max' : o}</span> }))}
      fullWidth={fullWidth}
      // Sharing a width already spaces them out, and their own padding would cut the longest name off on a phone. With a
      // width of their own, each takes what its name needs.
      className={cn(fullWidth ? '[&>button]:px-1' : '[&>button]:flex-auto', className)}
    />
  );
}
