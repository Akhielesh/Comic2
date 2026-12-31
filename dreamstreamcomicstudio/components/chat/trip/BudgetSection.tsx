// What the trip comes to on the chosen dates: every line with how it was worked out and what moves it, what is not in it
// yet, and the total against what the person wants to spend. Words carry the verdict: money has no colour.
import React from 'react';
import type { TripBudgetLine } from '../../../shared/trip/types';
import type { BudgetLineView, BudgetPick } from '../../../shared/trip/when';
import { cn } from '../../../lib/utils';
import { NumberRoll, RangeTrack, useMeasure } from '../artifacts/kit';
import { WRAP_TEXT } from '../studioDesign';
import { ChildAges } from './ChildAges';
import type { TripSectionProps } from './contract';
import { BASIS_WORDS, formatDay, formatMoney, formatMonth, NOT_YOUR_DATES } from './format';
import { BODY, Fact, QUIET, quietNote, Section } from './listParts';
import { budgetLineOf, inWords, limitWords, partInLine, partyWords } from './priceModel';
import { nightsWords } from './railModel';

/** What makes a line go up or down when the slider moves. */
const MOVES: Record<TripBudgetLine['scales'], string> = {
  fixed: 'Same on any date',
  nights: 'Changes with the nights',
  'month-flight': 'Changes with the month',
  'month-stay': 'Changes with the month and the nights'
};

const dayOrMonth = (when: string): string => (when.length > 7 ? formatDay(when) : formatMonth(when));
/** What a pick did to its line: its name first, then why the range is still there when it is. */
const pickedWords = ({ names, kept, seenFor, part, added }: BudgetPick): [string, string] => [
  `${added ? 'With your' : 'Your'} ${names.length > 1 ? 'picks' : 'pick'}: ${inWords(names)}.`,
  kept === 'dates' ? `The price was seen for ${seenFor ? dayOrMonth(seenFor) : 'other dates'}, ${NOT_YOUR_DATES}, so this is still the range.`
    : kept === 'one way' ? 'Its price is one way, so this is still the range for both ways.'
      : kept === 'no price' ? 'No price was found for it, so this is still the range.'
        : kept === 'no night' ? 'There is no night there on these dates, so this is still the range.'
          : part ? 'The other nights are still a range.' : ''
];

const WIDE = 640;
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export const BudgetSection: React.FC<TripSectionProps> = ({ board, view, focused }) => {
  const [attach, size] = useMeasure<HTMLDivElement>();
  const wide = size.width >= WIDE;
  const { budget, when } = view;
  if (!budget) {
    // The note of that work is about exchange rates. It is the answer here only when they could not be read.
    const failed = board.status.find((s) => s.key === 'money')?.state === 'none';
    const none = 'There are not enough prices yet to add up a budget.';
    const said = quietNote({ board }, 'money', none);
    const note = said && (failed ? said : none);
    return note ? <Section name="budget" title="Budget" said={note} /> : null;
  }
  const { currency, lines, low, high, missing, limit } = budget;
  const people = board.brief.adults + (board.brief.children ?? 0);
  const max = Math.max(high, limit?.amount ?? 0) * 1.04 || 1;
  const words = limitWords(budget);
  // What is pointed at in a list, in the day plan or on the map lights the line it is counted in.
  const lit = budgetLineOf(board, focused);
  const money = (n: number) => formatMoney(Math.round(n), currency);
  // Every bar lies on the table's own column, so they all have one scale.
  const row = cn('grid gap-y-1 border-t border-[var(--ds-hairline-soft)] py-2', wide ? 'col-span-full grid-cols-subgrid items-center' : 'grid-cols-[minmax(0,1fr)_auto] gap-x-5');

  const scaled = (line: BudgetLineView): string => {
    if (line.notForMonth) return `No price was found for ${formatMonth(view.month)}. This figure is from another month.`;
    if (line.seenFor) return `These prices were seen for ${dayOrMonth(line.seenFor)}, ${NOT_YOUR_DATES}.`;
    const byNights = line.scales === 'nights' || line.scales === 'month-stay';
    return byNights && when.nights !== board.brief.nights ? `Worked out again for ${nightsWords(when.nights)}.` : `${MOVES[line.scales]}.`;
  };

  return (
    <Section name="budget" title="Budget" said={words ?? `For ${partyWords(board.brief)}, ${nightsWords(when.nights)}.`}>
      <div ref={attach} role="table" aria-label="What the trip comes to" className={cn(wide && 'grid gap-x-8 grid-cols-[minmax(11rem,1fr)_minmax(8rem,1.4fr)_auto]')}>
        {lines.map((line) => {
          return (
            <div role="row" key={line.key} data-budget-line={line.key} data-lit={line.key === lit || undefined} className={cn(row, 'transition-colors duration-[var(--ds-motion-medium)] motion-reduce:transition-none', line.key === lit && 'bg-[var(--ds-hover)] shadow-[-0.5rem_0_0_0_var(--ds-hover),0.5rem_0_0_0_var(--ds-hover)]')}>
              <span role="rowheader" className={cn('min-w-0', WRAP_TEXT)}>
                <span className={cn(BODY, 'font-medium')}>{line.label}</span>
                <span className={cn(QUIET, 'block')}>
                  <Fact src={line.src} sources={board.sources} fact={`${line.label}: ${line.how}`}>{cap(line.how)}</Fact>{line.seenFor ? '.' : `. ${cap(BASIS_WORDS[line.basis])}.`}
                </span>
              </span>
              <span role="cell" className={cn('min-w-0', !wide && 'order-last col-span-2')}>
                <Bar low={line.low} high={line.high} max={max} />
                {line.pick ? <span data-budget-pick="" className={cn(QUIET, WRAP_TEXT, 'block')}><span className="font-medium text-[var(--ds-ink)]">{pickedWords(line.pick)[0]}</span> {pickedWords(line.pick)[1]}</span> : null}
                {line.pick && !line.pick.kept && !line.pick.part && !line.pick.added ? null : <span className={cn(QUIET, 'block')}>{scaled(line)}</span>}
              </span>
              {line.uncounted ? <span role="cell" className={cn(QUIET, 'text-right')}>Not counted</span> : <Amount low={line.low} high={line.high} money={money} />}
            </div>
          );
        })}
        <div role="row" data-budget-total="" className={cn(row, 'border-[var(--ds-ink)]')}>
          <span role="rowheader" className="min-w-0">
            <span className={cn(BODY, 'font-semibold')}>{missing.length ? 'So far' : 'In all'}</span>
            <span className={cn(QUIET, 'block tabular-nums')}>
              {`${partyWords(board.brief)}, ${nightsWords(when.nights)}`}
              {people > 1 && `. ${low === high ? money(low / people) : `${money(low / people)} to ${money(high / people)}`} each`}
            </span>
          </span>
          <span role="cell" className={cn('min-w-0', !wide && 'order-last col-span-2')}>
            <Bar low={low} high={high} max={max} limit={limit?.amount} strong />
            {budget.picked ? <span data-budget-change="" className={cn(BODY, 'block font-medium tabular-nums')}>{`${money(Math.abs(budget.picked))} ${budget.picked > 0 ? 'more' : 'less'} with what you picked.`}</span> : null}
            {limit && <span className={cn(QUIET, 'block tabular-nums')}>{`The dashed line is your ${money(limit.amount)}.`}</span>}
          </span>
          <Amount low={low} high={high} money={money} strong />
        </div>
        {missing.length > 0 && (
          <p className={cn(BODY, WRAP_TEXT, 'm-0 border-t border-[var(--ds-hairline-soft)] pt-2', wide && 'col-span-full')}>
            <span className="font-medium">Not counted yet: </span>
            {inWords(missing.map((m, i) => (i ? partInLine(m) : m)))}.
          </p>
        )}
      </div>
      <ChildAges board={board} className="mt-2" />
    </Section>
  );
};

/** Solid to the low amount, lighter up to the high one, all on the scale of the whole trip. */
const Bar: React.FC<{ low: number; high: number; max: number; limit?: number; strong?: boolean }> = ({ low, high, max, limit, strong = false }) => (
  <RangeTrack
    min={0}
    max={max}
    limit={limit}
    className="h-4"
    bands={[
      { low: 0, high: low, className: strong ? 'bg-[var(--ds-chart-1)] rounded-r-none' : 'bg-[var(--ds-chart-3)] rounded-r-none' },
      ...(high > low ? [{ low, high, className: cn('rounded-l-none', strong ? 'bg-[var(--ds-chart-4)]' : 'bg-[var(--ds-chart-5)]') }] : [])
    ]}
  />
);

const Amount: React.FC<{ low: number; high: number; money(n: number): string; strong?: boolean }> = ({ low, high, money, strong = false }) => (
  <span role="cell" className={cn(BODY, 'text-right tabular-nums', strong ? 'text-[length:var(--ds-text-base)] font-semibold' : 'font-medium')}>
    <NumberRoll value={low} format={money} />
    {money(high) !== money(low) && (
      <>
        {' '}to <NumberRoll value={high} format={money} />
      </>
    )}
  </span>
);
