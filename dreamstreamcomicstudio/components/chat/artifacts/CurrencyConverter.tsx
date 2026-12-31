import React, { useCallback, useMemo, useRef, useState } from 'react';
import type { CurrencyConverterArtifact } from '../../../apiTypes';
import { cn } from '../../../lib/utils';
import { Button, IconButton, Segmented, Slider, storedNumberIn, useStoredState } from '../../ds';
import { Icon } from '../../icons';
import { FOCUS_RING, INK, WIDGET_BODY, WIDGET_CAPTION, WIDGET_FIGURE, WIDGET_FIGURE_LG, WIDGET_LABEL, WIDGET_MEASURE, WIDGET_VALUE } from '../studioDesign';
import { fieldText, headWords, pointsOf, readAmount, roundAmounts, standingOf, weekly, withFee, yearWords } from './currency/model';
import { keepTable } from './currency/tablePicture';
import './currency/currency.css';
import { Chart, Glance, GlanceColumns, GlanceMeta, Surface, SurfaceBody, timeLabel, timeTicks, useCompact, useWidgetView } from './kit';
import { RangeSpark, StampLine, useStamp } from './MarketParts';
import { dayText, stampWords } from './marketWords';

// An amount in another currency, from a published daily rate (docs/design/widgets.md).
//  - A glance: both amounts, either of which can be typed over, where today stands in its year, and the year as a line.
//  - The full card: the same pair larger, what the person's own card or bank adds, the month or the year with its
//    average, and a small table to keep as a picture for a phone without a network.
// Everything after the rate is arithmetic, so it is done here at once and asks nobody.

const LINE = 'var(--ds-chart-1)';
/** What the person's card or bank adds, in percent. Theirs, so it stays in this browser and is never guessed. */
const FEE_KEY = 'ds.fx.fee';
const FEE_MOST = 8;

const finite = (n: number | undefined): n is number => typeof n === 'number' && Number.isFinite(n);

/** A rate with the digits that matter: 157.42, 1.0834, 0.006352. */
export const rateText = (n: number): string => {
  const digits = n >= 10_000 ? 0 : n >= 100 ? 2 : n >= 1 ? 4 : Math.min(10, 3 - Math.floor(Math.log10(n)));
  return n.toLocaleString(undefined, { minimumFractionDigits: Math.min(2, digits), maximumFractionDigits: digits });
};

/** An amount of money in a currency, in that currency's own decimals. A whole amount in a table needs none. */
export const amountText = (n: number, currency: string, whole = false): string => {
  if (n !== 0 && Math.abs(n) < 0.01) return `${rateText(Math.abs(n))} ${currency}`;
  try {
    return n.toLocaleString(undefined, { style: 'currency', currency, ...(whole && Number.isInteger(n) ? { minimumFractionDigits: 0, maximumFractionDigits: 0 } : {}) });
  } catch {
    return `${n.toLocaleString(undefined, { maximumFractionDigits: 2 })} ${currency}`;
  }
};

/** "Japanese yen", or the code when the browser does not know it. English writes the coin itself with a small letter. */
const currencyName = (code: string): string => {
  try {
    const names = new Intl.DisplayNames(undefined, { type: 'currency' });
    const name = names.of(code);
    if (!name || name === code) return code;
    return names.resolvedOptions().locale.startsWith('en') ? name.replace(/ ([A-Z])([a-z]+)$/, (_, a: string, b: string) => ` ${a.toLowerCase()}${b}`) : name;
  } catch {
    return code;
  }
};

/** "1 USD buys 1.2% more JPY than on average over the past month." */
export const versusMonth = (from: string, to: string, vsAvg: number | undefined): string => {
  if (!finite(vsAvg)) return '';
  if (Math.abs(vsAvg) < 0.1) return `1 ${from} buys about as much ${to} as on average over the past month.`;
  return `1 ${from} buys ${Math.abs(vsAvg).toFixed(1)}% ${vsAvg > 0 ? 'more' : 'less'} ${to} than on average over the past month.`;
};

type Side = 'from' | 'to';
interface Typed {
  side: Side;
  text: string;
}

/** One of the two amounts: a figure that can be typed over. */
const AmountField: React.FC<{ code: string; text: string; bad: boolean; large: boolean; onType(text: string): void }> = ({ code, text, bad, large, onType }) => {
  const name = currencyName(code);
  return (
    <label className="fx-field">
      <span className={cn('flex min-w-0 gap-1.5', WIDGET_LABEL)}>
        <span className={cn('shrink-0 font-semibold', INK)}>{code}</span>
        {name !== code ? <span className="min-w-0 truncate">{name}</span> : null}
      </span>
      <input
        inputMode="decimal"
        autoComplete="off"
        enterKeyHint="done"
        value={text}
        maxLength={18}
        onChange={(e) => onType(e.target.value)}
        onFocus={(e) => e.currentTarget.select()}
        aria-label={`Amount in ${code}`}
        aria-invalid={bad || undefined}
        data-long={text.length > 14 ? 'very' : text.length > (large ? 9 : 8) ? '' : undefined}
        className={cn('fx-input', large ? WIDGET_FIGURE_LG : WIDGET_FIGURE, FOCUS_RING)}
      />
    </label>
  );
};

export const CurrencyConverter: React.FC<{ data: CurrencyConverterArtifact }> = ({ data }) => {
  const compact = useCompact();
  const [turned, setTurned] = useWidgetView<boolean>('turned', false);
  const [typed, setTyped] = useWidgetView<Typed>('typed', { side: 'from', text: fieldText(data.amount ?? 1, data.from) });
  const [span, setSpan] = useWidgetView<'month' | 'year'>('span', data.year?.length ? 'year' : 'month');
  const [fee, setFee] = useStoredState(FEE_KEY, 0, { parse: storedNumberIn(0, FEE_MOST) });
  const [kept, setKept] = useState('');
  const spun = useRef(0);
  // Cards saved before the stamp existed carry the day of the rate, and the kind of rate it was.
  const stamp = useMemo(() => data.stamp ?? (data.date ? { source: 'Central bank reference rate', at: data.date, timing: 'daily' as const } : undefined), [data.stamp, data.date]);
  const when = useStamp(stamp);

  const view = useMemo(() => {
    const month = pointsOf(data.series, turned);
    const year = pointsOf(data.year, turned);
    const rate = turned ? 1 / data.rate : data.rate;
    const own = standingOf(month, rate);
    const average = own?.average ?? (finite(data.avg30d) && data.avg30d > 0 ? (turned ? 1 / data.avg30d : data.avg30d) : undefined);
    return {
      from: turned ? data.to : data.from,
      to: turned ? data.from : data.to,
      rate,
      month,
      year,
      weeks: standingOf(weekly(year), rate),
      vsAvg: !turned && finite(data.vsAvgPct) ? data.vsAvgPct : average ? ((rate - average) / average) * 100 : undefined
    };
  }, [data, turned]);

  const line = span === 'year' && view.year.length > 1 ? view.year : view.month;
  const period = line === view.year ? 'year' : 'month';
  const range = period === 'year' ? '1Y' : '1M';
  const standing = useMemo(() => standingOf(line, view.rate), [line, view.rate]);
  const points = useMemo(() => line.map((p) => ({ label: p.date, value: p.rate })), [line]);
  const dates = useMemo(() => line.map((p) => p.date), [line]);
  const axisTicks = useCallback((slots: number) => timeTicks(dates, range, slots), [dates, range]);
  const dayAt = useCallback((date: string) => timeLabel(date, range), [range]);

  if (!finite(data.rate) || data.rate <= 0) return null;

  const { from, to, rate } = view;
  const amount = readAmount(typed.text);
  const valid = Number.isFinite(amount);
  const home = typed.side === 'from' ? amount : amount / rate;
  const shown = (side: Side): string => (side === typed.side ? typed.text : valid ? fieldText(side === 'to' ? amount * rate : amount / rate, side === 'to' ? to : from) : '');
  const rateLine = `1 ${from} = ${rateText(rate)} ${to}`;
  const say = yearWords(from, to, view.weeks) || versusMonth(from, to, view.vsAvg);
  const turn = () => {
    spun.current += 1;
    setTurned(!turned);
  };

  const pair = (
    <div className="fx-pair" role="group" aria-label={`${currencyName(from)} and ${currencyName(to)}`}>
      <AmountField code={from} text={shown('from')} bad={!valid && typed.side === 'from'} large={!compact} onType={(text) => setTyped({ side: 'from', text })} />
      <IconButton size={compact ? 'sm' : undefined} variant="ghost" label={`Turn around: ${to} to ${from}`} onClick={turn} className="fx-turn">
        <span className="fx-turn-mark" style={{ transform: `rotate(${spun.current * 180}deg)` }}><Icon name="swap" size={18} /></span>
      </IconButton>
      <AmountField code={to} text={shown('to')} bad={!valid && typed.side === 'to'} large={!compact} onType={(text) => setTyped({ side: 'to', text })} />
    </div>
  );
  const words = valid ? `${rateLine}. ${say}` : 'Type an amount, for example 250.';

  if (compact) {
    const spark = view.year.length > 1 ? view.year : view.month;
    const year = spark === view.year;
    return (
      <Surface tone="plain">
        <SurfaceBody>
          <Glance>
            <h3 className="sr-only">{`${from} to ${to}`}</h3>
            <div className="fx-glance" data-bare={spark.length < 2 || undefined}>
              <div data-part="pair">{pair}</div>
              {spark.length > 1 ? (
                <div data-part="line">
                  <RangeSpark values={spark.map((p) => p.rate)} period={year ? 'Past year' : 'Past month'} format={rateText} labelAt={(i) => timeLabel(spark[i].date, year ? '1Y' : '1M')} name={`${from} to ${to}`} color={LINE} height={36} />
                </div>
              ) : null}
              <div data-part="words">
                <p role={valid ? undefined : 'alert'} className={cn('m-0', WIDGET_BODY)}>{words}</p>
                <GlanceMeta items={when} className="mt-0.5" />
              </div>
            </div>
          </Glance>
        </SurfaceBody>
      </Surface>
    );
  }

  const spent = valid ? home : 100;
  const cost = withFee(spent, rate, fee);
  const factor = 1 + fee / 100;
  const feeText = `${fee.toLocaleString(undefined, { maximumFractionDigits: 2 })}%`;
  const columns = [
    { a: from, b: to, r: rate / factor, title: `${from} you change` },
    { a: to, b: from, r: factor / rate, title: `${to} prices in ${from}` }
  ].map(({ a, b, r, title }) => ({ title, rows: roundAmounts(r).map((n) => [amountText(n, a, true), amountText(n * r, b)] as const) }));
  const keep = async () => {
    const how = await keepTable(
      {
        title: `${from} and ${to}`,
        columns,
        notes: [`${rateLine}${fee ? `, with ${feeText} added` : ', nothing added'}`, [stampWords(stamp), stamp?.source].filter(Boolean).join(', ')]
      },
      `${from}-${to}-${data.date ?? 'rate'}.png`
    ).catch(() => null);
    setKept(how === 'saved' ? 'Saved with your downloads.' : how === 'shared' ? 'Done.' : how === null ? 'This browser could not make the picture. Take a screenshot instead.' : '');
  };

  return (
    <Surface tone="plain">
      <SurfaceBody>
        <Glance>
          <div className="grid min-w-0 gap-6">
            <header className="min-w-0">
              <h3 className="sr-only">{`${currencyName(from)} to ${currencyName(to)}`}</h3>
              {pair}
              <p role={valid ? undefined : 'alert'} className={cn('m-0 mt-3', WIDGET_BODY, WIDGET_MEASURE)}>{words}</p>
            </header>

            <section className="min-w-0">
              <div className="flex flex-wrap items-baseline justify-between gap-x-4">
                <h4 className={cn('m-0', WIDGET_VALUE)}>Your card or bank adds</h4>
                <span className={WIDGET_VALUE}>{feeText}</span>
              </div>
              <Slider value={fee} min={0} max={FEE_MOST} step={0.25} onValueChange={setFee} aria-label="What your card or bank adds" valueText={(v) => `${v}%`} className="mt-2" />
              <p aria-live="polite" className={cn('m-0 mt-2', WIDGET_BODY, WIDGET_MEASURE)}>
                {fee
                  ? `Something for ${amountText(spent * rate, to)} then costs you ${amountText(cost.pay, from)}, ${amountText(cost.extra, from)} more. ${amountText(spent, from)} changed into cash gives you ${amountText(cost.get, to)}.`
                  : 'Set it to what yours charges: it is in its price list. The amounts above are the published rate with nothing added.'}
              </p>
            </section>

            {points.length > 1 && standing ? (
              <section className="min-w-0">
                <div className="mb-1 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                  <h4 className={cn('m-0', WIDGET_VALUE)}>{period === 'year' ? 'The past year' : 'The past month'}</h4>
                  {view.year.length > 1 && view.month.length > 1 ? <Segmented<'month' | 'year'> size="sm" label="Period" value={period} onChange={(v) => setSpan(v)} options={[{ value: 'month', label: 'Month' }, { value: 'year', label: 'Year' }]} /> : null}
                </div>
                {/* In a box of its own height: a plot fills a parent that has one. */}
                <div><Chart points={points} color={LINE} baseline={standing.average} formatValue={rateText} formatLabel={dayAt} axisTicks={axisTicks} label={`${from} to ${to}, past ${period}`} height={150} aspect={0.26} maxHeight={260} /></div>
                <p className={cn('m-0 mt-1', WIDGET_LABEL)}>
                  {`Lowest ${rateText(standing.low.rate)} on ${dayText(standing.low.date)}, highest ${rateText(standing.high.rate)} on ${dayText(standing.high.date)}. The dotted line is the average, ${rateText(standing.average)}.`}
                </p>
              </section>
            ) : null}

            <section className="min-w-0">
              <div className="mb-1 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                <h4 className={cn('m-0', WIDGET_VALUE)}>{fee ? `Round amounts, with your ${feeText}` : 'Round amounts'}</h4>
                <Button size="sm" variant="outline" onClick={() => void keep()}><Icon name="download" size={16} />Keep as a picture</Button>
              </div>
              <GlanceColumns>
                {columns.map((c) => (
                  <table key={c.title} className={cn('w-full border-collapse', WIDGET_BODY)}>
                    <caption className={cn('pb-1 text-start', WIDGET_LABEL)}>{c.title}</caption>
                    <tbody>
                      {c.rows.map(([a, b]) => (
                        <tr key={a} className="border-t border-[var(--ds-hairline-soft)]">
                          <th scope="row" className="px-0 py-1 text-start font-normal tabular-nums text-[var(--ds-muted)]">{a}</th>
                          <td className="px-0 py-1 text-end font-semibold tabular-nums">{b}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ))}
              </GlanceColumns>
              <p className={cn('m-0 mt-3', WIDGET_BODY, WIDGET_MEASURE)}>{headWords(1 / rate, to, from)}</p>
              <p role="status" className={cn('m-0 mt-1', WIDGET_CAPTION)}>{kept || 'The picture works on a phone without a network.'}</p>
            </section>

            <StampLine stamp={stamp} />
          </div>
        </Glance>
      </SurfaceBody>
    </Surface>
  );
};
