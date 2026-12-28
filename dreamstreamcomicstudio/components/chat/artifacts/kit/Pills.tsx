import React from 'react';
import { TrendingUp, TrendingDown, Minus } from 'lucide-react';
import { BULL, BEAR, NEUTRAL, withAlpha } from './theme';
import { formatSigned, formatPercent } from './format';

// Small shared status atoms: a trend pill (signed change + arrow), a generic badge,
// and a selectable chip. Used across finance/news/data cards.

export const TrendPill: React.FC<{
  change?: number;
  changePercent?: number;
  size?: 'sm' | 'md';
  decimals?: number;
  /** Which way is good news. A price that rises is; errors that rise are not, and 'neutral' takes no side. */
  goodWhen?: 'up' | 'down' | 'neutral';
}> = ({ change, changePercent, size = 'md', decimals = 2, goodWhen = 'up' }) => {
  // Direction is driven by the absolute change when present, otherwise by the percent —
  // so a tile that supplies only `changePercent` still renders a correct up/down pill
  // instead of vanishing.
  const basis = typeof change === 'number' ? change : changePercent ?? 0;
  const up = basis > 0;
  const down = basis < 0;
  const color = (!up && !down) || goodWhen === 'neutral' ? NEUTRAL : up === (goodWhen === 'up') ? BULL : BEAR;
  const Icon = up ? TrendingUp : down ? TrendingDown : Minus;
  const hasChange = typeof change === 'number';
  const hasPercent = typeof changePercent === 'number';
  return (
    <span
      className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 font-semibold tabular-nums ${size === 'sm' ? 'text-[11px] leading-4' : 'text-xs'}`}
      style={{ color, backgroundColor: withAlpha(color, 0.1) }}
    >
      <Icon aria-hidden="true" className={size === 'sm' ? 'size-3' : 'size-3.5'} />
      {hasChange ? formatSigned(change, decimals) : hasPercent ? formatPercent(changePercent) : ''}
      {hasChange && hasPercent && <span className="font-medium">({formatPercent(changePercent)})</span>}
    </span>
  );
};

export const Badge: React.FC<{ children: React.ReactNode; color?: string; title?: string }> = ({
  children,
  color = NEUTRAL,
  title
}) => (
  // A 10 % tint of its own colour: a hex as rgba, a token (var(--ds-muted)) through color-mix.
  <span
    title={title}
    className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide"
    style={{ color, backgroundColor: withAlpha(color, 0.1) }}
  >
    {children}
  </span>
);

export const Chip: React.FC<{
  label: string;
  active?: boolean;
  accent?: string;
  onClick?: () => void;
}> = ({ label, active = false, onClick }) => (
  <button
    onClick={onClick}
    aria-pressed={active}
    className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold transition-colors duration-[var(--ds-motion-medium)] ${
      active ? 'border-transparent bg-[var(--ds-accent)] text-[var(--ds-on-accent)]' : 'border-[var(--ds-hairline)] bg-[var(--ds-surface-soft)] text-[var(--ds-muted)] hover:bg-[var(--ds-hover)]'
    }`}
  >
    {label}
  </button>
);
