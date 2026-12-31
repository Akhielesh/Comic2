import React from 'react';
import type { HomeYear } from '../../../../shared/homes/rentOrBuy';
import { money, yearsWords } from '../../../../shared/homes/words';
import { cn } from '../../../../lib/utils';
import { FOCUS_RING, WIDGET_BODY, WIDGET_LABEL, WIDGET_MEASURE, WIDGET_VALUE } from '../../studioDesign';
import { LinkGroup, PeekLine, usePeek } from '../kit';

// Where the money of the chosen years goes. Each part starts where the one before it ended, and what the home gained goes
// back the other way, so the last line is what is left: the same sum the picture above draws.

interface Part {
  id: string;
  label: string;
  amount: number;
  from: number;
  to: number;
  back?: boolean;
  sum?: boolean;
  about: string;
}

/** The parts of one year's sum, laid end to end. */
export const partsOf = (y: HomeYear): Part[] => {
  const b = y.buy;
  let at = 0;
  const step = (id: string, label: string, amount: number, about: string): Part => {
    const from = at;
    at += amount;
    return { id, label, amount, from: Math.min(from, at), to: Math.max(from, at), about, ...(amount < 0 ? { back: true } : {}) };
  };
  const list = [
    step('interest', 'Loan interest', b.interest, 'What the lender keeps. Paying the loan down is not counted: it stays yours.'),
    step('running', 'Tax, insurance and upkeep', b.running, 'Every bill that comes with owning the home.'),
    step('fees', 'Fees to buy and sell', b.fees, 'Paid once each. The fees to sell count because you would leave then.'),
    step('missed', b.missed < 0 ? 'Saved by paying less a month' : 'What the deposit could have earned', b.missed, 'The deposit, the fees and anything paid over the rent, had it been saved instead.'),
    ...(b.taxSaved > 0 ? [step('tax', 'Income tax saved', -b.taxSaved, 'Only the part above the standard deduction.')] : []),
    step('gain', b.gain < 0 ? 'The home lost value' : 'The home gained value', -b.gain, 'What it would sell for, less what it cost.')
  ];
  return [
    { id: 'rent', label: 'Rent paid', amount: y.rent, from: 0, to: y.rent, sum: true, about: 'Everything paid in rent, with the rises.' },
    ...list,
    { id: 'buy', label: 'Buying in all', amount: b.total, from: Math.min(0, b.total), to: Math.max(0, b.total), sum: true, about: 'What buying has cost by then, if you sold the home.' }
  ];
};

const Row: React.FC<{ part: Part; scale: (v: number) => number; currency: string }> = ({ part, scale, currency }) => {
  const peek = usePeek(part.id, part.about);
  const amount = money(part.amount, currency);
  return (
    <div className="home-part" data-sum={part.sum || undefined} data-on={peek.on || undefined} {...peek.bind}>
      <dt className={cn('min-w-0', part.sum ? WIDGET_BODY : WIDGET_LABEL)}>
        <button {...peek.button} className={cn('rounded-[var(--ds-radius-sm)] py-1 text-start coarse:min-h-9', part.sum && 'font-semibold', FOCUS_RING)}>
          {part.label}
          <span className="sr-only">. {part.about}</span>
        </button>
      </dt>
      <span aria-hidden="true" className="home-bar">
        <i data-back={part.back || undefined} style={{ '--from': scale(part.from), '--to': scale(part.to) } as React.CSSProperties} />
      </span>
      <dd className={cn('m-0 text-end', part.sum ? WIDGET_VALUE : cn(WIDGET_BODY, 'tabular-nums'))}>{amount}</dd>
    </div>
  );
};

export const Breakdown: React.FC<{ year: HomeYear; currency: string }> = ({ year, currency }) => {
  const parts = partsOf(year);
  const lo = Math.min(0, ...parts.map((p) => p.from));
  const hi = Math.max(1, ...parts.map((p) => p.to));
  const scale = (v: number): number => (v - lo) / (hi - lo);
  return (
    <LinkGroup>
      <h4 className={cn('m-0', WIDGET_VALUE)}>What {yearsWords(year.year)} cost</h4>
      <PeekLine className={cn('mt-0.5', WIDGET_LABEL, WIDGET_MEASURE)}>Money that does not come back. Point at a line, or press it, to see what is in it.</PeekLine>
      <dl className="home-parts mt-2">{parts.map((p) => <Row key={p.id} part={p} scale={scale} currency={currency} />)}</dl>
    </LinkGroup>
  );
};
