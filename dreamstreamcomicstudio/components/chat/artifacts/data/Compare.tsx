import React from 'react';
import { cn } from '../../../../lib/utils';
import { INK, WIDGET_BODY, WIDGET_CAPTION, WIDGET_LABEL, WIDGET_VALUE, WRAP_TEXT } from '../../studioDesign';
import { LinkGroup, useLinked } from '../kit/link';
import type { Compared } from './generativeModel';
import './data.css';

const Cell: React.FC<{ value: string | null; number: number | null; most: number; column: string }> = ({ value, number, most, column }) => {
  const link = useLinked(column);
  return (
    <td {...link.bind} className={cn('align-top', link.dim && 'opacity-60')}>
      <span className={cn('block', value === null ? WIDGET_CAPTION : number === null ? WIDGET_BODY : WIDGET_VALUE, WRAP_TEXT)}><bdi>{value ?? 'Not given'}</bdi></span>
      {number !== null && most > 0 ? (
        <span aria-hidden="true" className="mt-1 block h-1.5">
          <span className="data-bar block h-full min-w-0.5 rounded-e-[2px]" style={{ width: `${(number / most) * 100}%`, background: 'var(--ds-chart-2)' }} />
        </span>
      ) : null}
    </td>
  );
};

/** Two to four things side by side: one row a fact, and a bar from zero under figures that measure the same. */
export const Compare: React.FC<{ data: Compared; label: string; most?: number; head?: (i: number) => React.ReactNode; className?: string }> = ({ data, label, most = Infinity, head, className }) => (
  <LinkGroup className={cn('data-box', className)}>
    <table className="compare-table" aria-label={label} style={{ '--compared': data.names.length } as React.CSSProperties}>
      <thead>
        <tr>
          <td />
          {data.names.map((name, i) => (
            <th key={name} scope="col" className="text-start align-bottom">
              <span className={cn('block font-semibold', WIDGET_BODY, INK, WRAP_TEXT)}>{name}</span>
              {head?.(i)}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {data.rows.slice(0, most).map((row) => {
          const top = row.numbers ? Math.max(...row.numbers.map((n) => n ?? 0)) : 0;
          return (
            <tr key={row.label}>
              <th scope="row" className={cn('text-start align-top font-normal', WIDGET_LABEL, WRAP_TEXT)}>{row.label}</th>
              {row.values.map((v, i) => <Cell key={i} value={v} number={row.numbers?.[i] ?? null} most={top} column={`compare:${i}`} />)}
            </tr>
          );
        })}
      </tbody>
    </table>
  </LinkGroup>
);
