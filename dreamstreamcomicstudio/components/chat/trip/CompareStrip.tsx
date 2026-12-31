// Two choices of dates beside each other: the kept ones and the ones on the slider. One sentence says what changes, the
// table under it gives both figures, and a figure that is known in another way on the other side says so.
import React, { useMemo } from 'react';
import { X } from 'lucide-react';
import type { TripBoardData } from '../../../shared/trip/types';
import type { TripView } from '../../../shared/trip/when';
import { cn } from '../../../lib/utils';
import { IconButton } from '../../ds';
import { useMeasure } from '../artifacts/kit';
import { WRAP_TEXT } from '../studioDesign';
import { compareGaps, compareRows, compareSentence, onlyOn } from './compareWords';
import { formatSpan } from './format';
import { BODY, QUIET } from './listParts';
import { sameWhen } from './railModel';
import { useTempUnit } from './temperature';

/** What changes between the pinned dates (`from`) and the ones on the slider (`to`). */
export const CompareStrip: React.FC<{ board: TripBoardData; from: TripView; to: TripView; onClear(): void }> = ({ board, from, to, onClear }) => {
  const [unit] = useTempUnit();
  const [attach, size] = useMeasure<HTMLElement>();
  const wide = size.width >= WIDE;
  // Room for the change in a column of its own.
  const four = size.width >= FOUR;
  const rows = useMemo(() => compareRows(board, from, to, unit), [board, from, to, unit]);
  const same = sameWhen(from.when, to.when);
  const gap = compareGaps(from, to);
  const days = onlyOn(from, to);
  const cautions = [...new Set(rows.map((r) => r.caution).filter((c): c is string => !!c))];
  const cell = 'px-2 py-1.5 align-top text-right tabular-nums last:pr-0';
  const head = 'px-2 pb-1 text-right align-bottom text-[12px] font-normal leading-4 text-[var(--ds-muted)] last:pr-0';

  const notes = !same && (
    <div className={cn(QUIET, WRAP_TEXT, 'mt-1.5 space-y-0.5 empty:hidden')}>
      {(days.kept.length > 0 || days.now.length > 0) && (
        <p className="m-0">
          {[
            days.kept.length ? `Only on the kept dates: ${days.kept.map((e) => e.name).join(', ')}.` : '',
            days.now.length ? `Only on the new dates: ${days.now.map((e) => e.name).join(', ')}.` : ''
          ].filter(Boolean).join(' ')}
        </p>
      )}
      {gap && <p className="m-0">{gap}</p>}
      {cautions.length > 0 && <p className="m-0">{`* Not quite like for like. ${cautions.join('. ')}.`}</p>}
    </div>
  );
  return (
    <section ref={attach} aria-label="Two dates compared" data-trip-compare="" className="min-w-0">
      <div className={cn('grid items-start gap-x-3', wide ? 'grid-cols-[minmax(0,1fr)_minmax(0,1.7fr)_auto] gap-x-8' : 'grid-cols-[minmax(0,1fr)_auto]')}>
        <div className="min-w-0">
          {/* Read out as the slider moves, once it rests. */}
          <p aria-live="polite" className={cn(WRAP_TEXT, 'm-0 max-w-[68ch] text-pretty text-[length:var(--ds-text-base)] font-medium leading-6 tabular-nums text-[var(--ds-ink)]')}>
            {same ? `${formatSpan(from.when.start, from.end)} is kept. Move the slider to see what changes.` : compareSentence(board, from, to, unit)}
          </p>
          {wide && notes}
        </div>
        {!same && rows.length > 0 && (
          <div className={cn('min-w-0', !wide && 'order-last col-span-2 mt-1.5')}>
            <table className={cn(BODY, 'w-full border-collapse')}>
              <caption className="sr-only">What changes between the two dates</caption>
              <thead>
                <tr>
                  <th scope="col" className={cn(head, 'pl-0 text-left')}><span className="sr-only">Figure</span></th>
                  <th scope="col" className={head}>
                    <span className="block">Kept</span>
                    <span className="block text-[13px] font-medium leading-5 text-[var(--ds-ink)]">{formatSpan(from.when.start, from.end)}</span>
                  </th>
                  <th scope="col" className={head}>
                    <span className="block">Now</span>
                    <span className="block text-[13px] font-medium leading-5 text-[var(--ds-ink)]">{formatSpan(to.when.start, to.end)}</span>
                  </th>
                  {four && <th scope="col" className={cn(head, 'leading-5')}>Change</th>}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.key} data-compare={r.key} className="border-t border-[var(--ds-hairline-soft)]">
                    <th scope="row" className={cn('py-1.5 pl-0 pr-2 text-left align-top font-normal text-[var(--ds-muted)]', WRAP_TEXT)}>
                      {r.label}
                      {r.caution && <span className="text-[var(--ds-ink)]"><span aria-hidden="true"> *</span><span className="sr-only">, not quite like for like</span></span>}
                      {/* In a narrow column the change stands under its name, so the two figures keep one line each. */}
                      {!four && <span className="block font-semibold tabular-nums text-[var(--ds-ink)]">{r.change}</span>}
                    </th>
                    <td className={cell}>{r.a}</td>
                    <td className={cell}>{r.b}</td>
                    {four && <td className={cn(cell, 'font-semibold')}>{r.change}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
            {!wide && notes}
          </div>
        )}
        <IconButton label="Stop comparing" title="Stop comparing" className={cn(wide && 'col-start-3', '-mt-1')} onClick={onClear}>
          <X />
        </IconButton>
      </div>
      {!wide && !rows.length && notes}
    </section>
  );
};

/** From this width on the sentence and the table stand side by side. */
const WIDE = 760;
const FOUR = 480;
