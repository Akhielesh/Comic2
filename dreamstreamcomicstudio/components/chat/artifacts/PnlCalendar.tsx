import React, { useMemo, useState } from 'react';
import type { PnlCalendarArtifact } from '../../../apiTypes';
import { cn } from '../../../lib/utils';
import { IconButton } from '../../ds/IconButton';
import { Icon } from '../../icons';
import { FOCUS_RING, WIDGET_BODY, WIDGET_CAPTION, WIDGET_CAPTION_SIZE, WIDGET_FIGURE, WIDGET_FIGURE_LG, WIDGET_VALUE } from '../studioDesign';
import { Glance, GlanceMeta, LinkGroup, PeekLine, Surface, SurfaceBody, SurfaceTitle, formatSigned, timeLabel, useCompact, useWidgetView, BEAR, BULL } from './kit';
import { Move } from './MarketParts';
import { dayText, moveInk, quoteText } from './marketWords';
import { byWeekday, daysOf, monthsOf, recordSentence, runOf, runningOf, sumOf, usualTop, weeksOf, type Day } from './markets/days';
import { MoveRows, NextSteps, Part, RangeMoves } from './markets/parts';
import { TrailChart } from './markets/TrailChart';

// What each day made or lost, as somebody told it in this chat.
//  - compact: the sum, how many days were up, and every day in its week. A day up is filled, a day down is an outline, so
//    the picture reads without its colours.
//  - detailed: the sum as it grew, the months with what each came to, a month with its days written out and its weeks added
//    up, the weekdays, and the largest days, which lead to their place in the calendar.
// A day without a figure stays empty. It is not a day at zero.

const WEEKDAY = (weekday: number, style: 'short' | 'long' = 'short'): string => new Date(Date.UTC(2024, 0, 1 + weekday)).toLocaleDateString(undefined, { weekday: style, timeZone: 'UTC' });
const monthName = (id: string, year: boolean): string => new Date(`${id}-01T00:00:00Z`).toLocaleDateString(undefined, { month: year ? 'long' : 'short', ...(year ? { year: 'numeric' } : {}), timeZone: 'UTC' });
/** Months beside each other before one has to page. */
const MONTHS_SHOWN = 6;

/** Short enough for a day of a calendar: "+$1.2K", "-84.5". */
const shortAmount = (n: number, currency: string, unit?: string): string => {
  const size = Math.abs(n);
  const sign = n > 0 ? '+' : n < 0 ? '-' : '';
  const digits = size >= 1000 ? 1 : size >= 10 || size === 0 ? 0 : 2;
  if (unit) return `${sign}${size.toLocaleString(undefined, { maximumFractionDigits: 1 })}${unit}`;
  try {
    return `${sign}${size.toLocaleString(undefined, { style: 'currency', currency, notation: 'compact', minimumFractionDigits: digits === 2 ? 2 : 0, maximumFractionDigits: digits })}`;
  } catch {
    return `${sign}${size.toLocaleString(undefined, { notation: 'compact', maximumFractionDigits: digits })}`;
  }
};

/** Every week a column, over the whole width. The weekend is there only when something happened on one. */
const YearGrid: React.FC<{ days: readonly Day[]; label: string }> = ({ days, label }) => {
  const top = usualTop(days);
  const byDate = new Map(days.map((d) => [d.date, d]));
  const rows = days.some((d) => d.weekday > 4) ? 7 : 5;
  const at = (iso: string) => Date.parse(`${iso}T00:00:00Z`);
  const [first, last] = [days[0], days[days.length - 1]];
  const start = at(first.date) - first.weekday * 86_400_000;
  const weeks = Math.floor((at(last.date) - start) / (7 * 86_400_000)) + 1;
  // The newest half year: more weeks than that and a day is too small to see.
  const from = Math.max(0, weeks - 27);
  return (
    <div role="img" aria-label={label} className="mk-year" style={{ gridTemplateRows: `repeat(${rows}, auto)`, '--weeks': weeks - from } as React.CSSProperties}>
      {Array.from({ length: (weeks - from) * rows }, (_, i) => {
        const time = start + ((from + Math.floor(i / rows)) * 7 + (i % rows)) * 86_400_000;
        const day = byDate.get(new Date(time).toISOString().slice(0, 10));
        const outside = time < at(first.date) || time > at(last.date);
        const much = day?.value ? `${Math.round(35 + 65 * Math.min(1, Math.abs(day.value) / top))}%` : undefined;
        return <span key={time} data-up={day && day.value > 0 ? '' : undefined} data-down={day && day.value < 0 ? '' : undefined} data-none={outside ? '' : undefined} style={much ? ({ '--much': much } as React.CSSProperties) : undefined} />;
      })}
    </div>
  );
};

const Key: React.FC = () => (
  <span className="inline-flex items-center gap-1.5">
    <span aria-hidden="true" className="size-2.5 rounded-[3px]" style={{ background: BULL }} />made
    <span aria-hidden="true" className="ms-1.5 size-2.5 rounded-[3px]" style={{ boxShadow: `inset 0 0 0 2px ${BEAR}` }} />lost
  </span>
);

export const PnlCalendar: React.FC<{ data: PnlCalendarArtifact }> = ({ data }) => {
  const compact = useCompact();
  const days = useMemo(() => daysOf(data.days), [data.days]);
  const months = useMemo(() => monthsOf(days), [days]);
  const [chosen, setMonth] = useWidgetView<string | null>('month', null);
  const [picked, setPicked] = useState<string | null>(null);
  if (!days.length) return null;

  const currency = data.currency ?? 'USD';
  const plain = (n: number): string => (data.unit ? `${Math.abs(n).toLocaleString(undefined, { maximumFractionDigits: 2 })}${data.unit}` : quoteText(Math.abs(n), currency));
  const money = (n: number): string => (data.unit ? `${formatSigned(n, 2)}${data.unit}` : `${n > 0 ? '+' : n < 0 ? '-' : ''}${plain(n)}`);
  const short = (n: number): string => shortAmount(n, currency, data.unit);
  const title = data.title ?? 'Day by day';
  const total = sumOf(days);
  const running = runningOf(days);
  const [first, last] = [days[0], days[days.length - 1]];
  const run = runOf(days);
  const say = `${recordSentence(days, plain)}${run && run.days > 2 ? ` The last ${run.days} were all ${run.side}.` : ''}`;
  const span = days.length > 1 ? `${dayText(first.date)} to ${dayText(last.date)}` : dayText(first.date);
  // Whose figures these are: nobody published them.
  const source = 'Figures from this chat';
  const sum = (size: string) => <Move text={money(total)} by={total} className={cn(size, 'tabular-nums')} />;

  if (compact) {
    return (
      <Surface tone="plain">
        <SurfaceBody className="pt-[var(--widget-pad)]">
          <LinkGroup><Glance>
            <div className="mk-quote">
              <div className="min-w-0">
                <SurfaceTitle>{title}</SurfaceTitle>
                <p className="m-0">{sum(WIDGET_FIGURE)}</p>
                <PeekLine className={cn('mt-0.5', WIDGET_BODY)}>{say}</PeekLine>
                <GlanceMeta items={[span, source]} className="mt-1" />
              </div>
              <div className="min-w-0">
                {days.length > 4 ? <YearGrid days={days} label={`Each day from ${span}`} /> : <MoveRows rows={days.map((d) => ({ id: d.date, name: dayText(d.date), value: d.value, text: money(d.value), detail: d.note }))} className="mk-inside" />}
                {days.length > 4 ? <p className={cn('m-0 mt-1.5', WIDGET_CAPTION)}><Key /></p> : null}
              </div>
            </div>
          </Glance></LinkGroup>
        </SurfaceBody>
      </Surface>
    );
  }

  const at = Math.max(0, months.findIndex((m) => m.id === chosen) >= 0 ? months.findIndex((m) => m.id === chosen) : months.length - 1);
  const month = months[at];
  const to = Math.min(months.length, Math.max(MONTHS_SHOWN, at + 1 + (at < months.length - 1 ? 1 : 0)));
  const shown = months.slice(Math.max(0, to - MONTHS_SHOWN), to);
  const byDate = new Map(month.days.map((d) => [d.date, d]));
  const weekend = days.some((d) => d.weekday > 4);
  const columns = weekend ? 7 : 5;
  const top = usualTop(days);
  const weeks = weeksOf(month.id).filter((w) => w.slice(0, columns).some(Boolean) && w.some((d) => d && d >= first.date) && w.some((d) => d && d <= last.date));
  const day = days.find((d) => d.date === picked);
  const order = [...days].sort((a, b) => b.value - a.value);
  const largest = days.length > 6 ? [...order.slice(0, 3).filter((d) => d.value > 0), ...order.slice(-3).filter((d) => d.value < 0)] : [];
  const weekdays = byWeekday(days);
  const go = (date: string) => { setMonth(date.slice(0, 7)); setPicked(date); };
  const choose = (id: string) => { setMonth(id); setPicked(null); };
  const inMonth = [days.findIndex((d) => d.date === month.days[0].date), days.findIndex((d) => d.date === month.days[month.days.length - 1].date)] as const;
  const readAs = (i: number, from?: number): string =>
    from === undefined ? `${dayText(days[i].date)}, ${money(days[i].value)}, ${money(running[i])} in all` : `${dayText(days[from].date)} to ${dayText(days[i].date)}, ${money(running[i] - running[from])}`;

  return (
    <Surface
      header={<><SurfaceTitle>{title}</SurfaceTitle><GlanceMeta items={[days.length === 1 ? '1 day' : `${days.length} days`, span]} /></>}
      footer={<p className={cn('m-0', WIDGET_CAPTION)}>{`${source}. A day without a figure is left out, not counted as zero.${data.unit === '%' ? ' Percentages are added up, not compounded.' : ''}`}</p>}
    >
      <SurfaceBody className="flex flex-col gap-6">
        <div>
          <p className="m-0">{sum(WIDGET_FIGURE_LG)}</p>
          <p className={cn('m-0 mt-0.5', WIDGET_BODY)}>{say}</p>
          {days.length > 3 ? (
            <TrailChart
              name="The sum, day by day" dates={days.map((d) => d.date)} range={months.length > 7 ? '1Y' : months.length > 1 ? '6M' : '1M'} zero area shade={months.length > 1 ? inMonth : null}
              lines={[{ id: 'sum', name: 'Sum', color: 'var(--ds-ink)', values: running }]} format={money} formatTick={(n) => (n === 0 ? (data.unit ? `0${data.unit}` : plain(0).replace(/[.,]00$/, '')) : short(n))} words={readAs} height={180} aspect={0.28} maxHeight={260}
            />
          ) : null}
        </div>

        <Part title={monthName(month.id, true)} aside={<span className="tabular-nums">{`${month.days.length === 1 ? '1 day' : `${month.days.length} days`}, `}<Move text={money(month.total)} by={month.total} /></span>}>
          {months.length > 1 ? (
            <div className="flex items-center gap-1">
              {months.length > MONTHS_SHOWN ? <IconButton size="sm" label="The month before" disabled={at === 0} onClick={() => choose(months[at - 1].id)}><Icon name="chevron-left" size={16} className="rtl:rotate-180" /></IconButton> : null}
              <div className="min-w-0 flex-1"><RangeMoves<string> label="Month" value={month.id} onChange={choose} options={shown.map((m) => ({ value: m.id, label: monthName(m.id, false), name: monthName(m.id, true), text: short(m.total), percent: m.total }))} /></div>
              {months.length > MONTHS_SHOWN ? <IconButton size="sm" label="The month after" disabled={at === months.length - 1} onClick={() => choose(months[at + 1].id)}><Icon name="chevron-right" size={16} className="rtl:rotate-180" /></IconButton> : null}
            </div>
          ) : null}
          <table className="mk-month mt-1.5">
            <thead className={WIDGET_CAPTION}>
              <tr>
                {Array.from({ length: columns }, (_, i) => <th key={i} scope="col"><abbr title={WEEKDAY(i, 'long')} className="no-underline">{WEEKDAY(i)}</abbr></th>)}
                <th scope="col" className="!text-end">Week</th>
              </tr>
            </thead>
            <tbody>
              {weeks.map((week) => {
                const had = week.map((d) => (d ? byDate.get(d) : undefined)).filter((d): d is Day => Boolean(d));
                const made = sumOf(had);
                return (
                  <tr key={week.find(Boolean)}>
                    {week.slice(0, columns).map((date, i) => {
                      const d = date ? byDate.get(date) : undefined;
                      const number = date ? Number(date.slice(8)) : '';
                      return (
                        <td key={i}>
                          {d ? (
                            <button
                              type="button" data-day="" aria-pressed={picked === d.date} aria-label={`${dayText(d.date)}, ${money(d.value)}${d.note ? `, ${d.note}` : ''}`} onClick={() => setPicked((p) => (p === d.date ? null : d.date))}
                              className={FOCUS_RING} style={{ '--tone': d.value ? moveInk(d.value) : 'var(--ds-ink)', '--much': `${d.value ? Math.round(6 + 16 * Math.min(1, Math.abs(d.value) / top)) : 5}%` } as React.CSSProperties}
                            >
                              <span className={cn('flex w-full items-center justify-between text-[var(--ds-ink)]', WIDGET_CAPTION_SIZE)}>{number}{d.note ? <Icon name="file-text" size={12} /> : null}</span>
                              <span className={cn('truncate font-semibold tabular-nums', WIDGET_CAPTION_SIZE)} style={{ color: moveInk(d.value) }}>{short(d.value)}</span>
                            </button>
                          ) : <span className={WIDGET_CAPTION}>{number}</span>}
                        </td>
                      );
                    })}
                    <td><span className={cn('!items-end justify-end tabular-nums', WIDGET_CAPTION_SIZE)} style={{ color: moveInk(made) }}>{had.length ? short(made) : ''}</span></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p aria-live="polite" className={cn('m-0 mt-1 min-h-5', WIDGET_BODY)}>
            {day && day.date.startsWith(month.id) ? <><span className={WIDGET_VALUE}>{timeLabel(day.date, '1Y')}</span>{', '}<Move text={money(day.value)} by={day.value} />{day.note ? `. ${day.note}` : ''}</> : <span className={WIDGET_CAPTION}>Press a day to read it in full.</span>}
          </p>
        </Part>

        {weekdays.length > 1 && days.length > 9 ? (
          <Glance>
            <div className="mk-split">
              <Part title="By weekday, on average">
                <MoveRows rows={weekdays.map((w) => ({ id: String(w.weekday), name: WEEKDAY(w.weekday, 'long'), value: w.mean, text: money(Number(w.mean.toFixed(2))), detail: `${w.count === 1 ? '1 day' : `${w.count} days`}` }))} />
              </Part>
              {largest.length ? (
                <Part title="Largest days">
                  <MoveRows onPick={go} rows={largest.map((d) => ({ id: d.date, name: dayText(d.date), value: d.value, text: money(d.value), detail: d.note, on: picked === d.date }))} />
                </Part>
              ) : null}
            </div>
          </Glance>
        ) : null}
        <NextSteps steps={[{ label: 'What the bad days share', icon: 'table', ask: 'Look at my losing days on the calendar. What do they have in common?' }, { label: 'Add more days', icon: 'plus', ask: 'Add these days to my calendar: ' }]} />
      </SurfaceBody>
    </Surface>
  );
};
