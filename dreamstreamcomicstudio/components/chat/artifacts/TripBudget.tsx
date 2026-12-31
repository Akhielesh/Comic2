import React, { useCallback, useMemo, useState } from 'react';
import type { BudgetExpense, TripBudgetArtifact } from '../../../apiTypes';
import { cn } from '../../../lib/utils';
import { addDays, dayPart } from '../../../shared/clocks/trip';
import { money as moneyText } from '../../../shared/board/data/money';
import { Button, Field, IconButton, Input, Segmented, Select, announce } from '../../ds';
import { Icon } from '../../icons';
import { FOCUS_RING, RADIUS_CONTROL, WIDGET_BODY, WIDGET_FIGURE, WIDGET_FIGURE_LG, WIDGET_LABEL, WIDGET_LABEL_SIZE, WIDGET_MEASURE, WIDGET_VALUE } from '../studioDesign';
import { BudgetChart } from './budget/BudgetChart';
import { leadOf, lineOf, readBudget, runsOut, todayHere, type BudgetView, type KindRow } from './budget/model';
import { readAmount } from './currency/model';
import { Glance, GlanceMeta, LinkGroup, LongBody, Surface, SurfaceBody, SurfaceTitle, safeHref, useCompact, useLinked, useWidgetView } from './kit';
import { useNow } from './liveWords';
import { keptName, useKept } from './road/useKept';
import { useShareText } from './road/useShareText';
import { WordButton } from './road/WordButton';
import './budget/budget.css';

// What a trip costs against its days (docs/design/widgets.md).
//  - A glance: what each day left may cost, one bar with today's place on it, and where it ends at this pace.
//  - The full card: spending by day, planned and spent by kind on one scale, both currencies, the list, and a line to
//    add something. Things paid once are kept out of the daily pace, and a press turns that around.
// Every amount is one somebody gave. What is added here stays in this browser.

const isExpense = (e: unknown): e is BudgetExpense => typeof (e as BudgetExpense)?.label === 'string' && Number.isFinite((e as BudgetExpense)?.amount);
const parseOwn = (raw: unknown): BudgetExpense[] | undefined => (Array.isArray(raw) ? raw.filter(isExpense).slice(0, 500) : undefined);
const parseTurned = (raw: unknown): Record<string, boolean> | undefined =>
  raw && typeof raw === 'object' ? Object.fromEntries(Object.entries(raw).filter((e): e is [string, boolean] => typeof e[1] === 'boolean')) : undefined;

const dayText = (iso: string, weekday = false): string => new Date(`${iso}T12:00:00Z`).toLocaleDateString(undefined, { ...(weekday ? { weekday: 'short' } : {}), month: 'short', day: 'numeric', timeZone: 'UTC' });

/** The money of the whole trip as one bar, with a mark for how far the days are. */
const Bar: React.FC<{ v: BudgetView }> = ({ v }) => {
  const most = Math.max(v.total, v.spent);
  const spent = (Math.max(0, v.spent) / most) * 100;
  return (
    <div className="bg-bar" aria-hidden="true">
      {v.onceToCome > 0 && v.left > 0 ? <i data-kept="" style={{ insetInlineStart: `${spent}%`, width: `${Math.min(100 - spent, (v.onceToCome / most) * 100)}%` }} /> : null}
      <i style={{ width: `${spent}%` }} />
      {v.left < 0 ? <b data-limit="" style={{ insetInlineStart: `${(v.total / most) * 100}%` }} /> : v.phase === 'during' ? <b style={{ insetInlineStart: `${Math.min(99.5, (v.dayN / v.days) * (v.total / most) * 100)}%` }} /> : null}
    </div>
  );
};

const Kind: React.FC<{ k: KindRow; most: number; money(n: number): string; onTurn(): void }> = ({ k, most, money, onTurn }) => {
  const { dim, bind } = useLinked(`kind:${k.label}`);
  const over = k.budget !== undefined && k.spent > k.budget ? k.spent - k.budget : 0;
  return (
    <li {...bind} className="bg-kind" data-dim={dim || undefined}>
      <span className={cn('min-w-0', WIDGET_BODY, '[overflow-wrap:anywhere]')}>
        {k.label}{' '}
        <WordButton onClick={onTurn} className="font-normal text-[var(--ds-muted)]" aria-label={k.once ? `${k.label} is counted as paid once. Count it by day` : `${k.label} is counted by day. Count it as paid once`}>{k.once ? 'once' : 'by day'}</WordButton>
      </span>
      <span className="bg-line" aria-hidden="true">
        {k.budget ? <u style={{ width: `${(k.budget / most) * 100}%` }} /> : null}
        <i style={{ width: `${(Math.max(0, k.spent) / most) * 100}%` }} />
        {over ? <b style={{ insetInlineStart: `${(k.budget! / most) * 100}%` }} /> : null}
      </span>
      <span className={cn('min-w-0 text-end', WIDGET_LABEL_SIZE, 'tabular-nums')}>
        <span className="font-semibold">{money(k.spent)}</span>
        <span className="text-[var(--ds-muted)]">{k.budget === undefined ? ', no plan' : over ? ` of ${money(k.budget)}, over by ${money(over)}` : ` of ${money(k.budget)}`}</span>
      </span>
    </li>
  );
};

export const TripBudget: React.FC<{ data: TripBudgetArtifact }> = ({ data }) => {
  const compact = useCompact();
  const today = todayHere(useNow(60_000));
  const name = keptName('budget', data.title, data.startDate, data.total);
  const [own, setOwn] = useKept<BudgetExpense[]>(name, [], parseOwn);
  const [turned, setTurned] = useKept<Record<string, boolean>>(`${name}-kinds`, {}, parseTurned);
  const base = (data.currency ?? 'USD').toUpperCase();
  const other = data.other && Number.isFinite(data.other.rate) && data.other.rate > 0 ? data.other : undefined;
  const [shown, setShown] = useWidgetView<string>('money', base);
  const [read, setRead] = useState<number | null>(null);
  const [what, setWhat] = useState('');
  const [amount, setAmount] = useState('');
  const [kind, setKind] = useState('');
  const [when, setWhen] = useState('');
  const [wrong, setWrong] = useState<{ what?: string; amount?: string }>({});
  const { share, said } = useShareText();

  const inOther = other !== undefined && shown === other.currency;
  const rate = inOther ? other.rate : 1;
  const currency = inOther ? other.currency : base;
  const money = useCallback((n: number): string => moneyText(n * rate, currency, { whole: Math.abs(n * rate) >= 100 || Number.isInteger(n * rate) }), [rate, currency]);
  const v = useMemo(() => readBudget(data, today, own, turned), [data, today, own, turned]);
  if (!v) return null;

  const title = data.title ?? 'Trip budget';
  const lead = leadOf(v, money);
  const line = lineOf(v, money);
  const gone = runsOut(v);
  const left = data.notCounted?.filter(Boolean) ?? [];
  const position = v.phase === 'during' ? `Day ${v.dayN} of ${v.days}` : v.phase === 'before' ? `Starts ${dayText(v.start!)}` : v.phase === 'after' ? `Ended ${dayText(v.end!)}` : null;

  if (compact) {
    return (
      <Surface tone="plain">
        <SurfaceBody>
          <Glance>
            <SurfaceTitle>{title}</SurfaceTitle>
            <p className={cn('m-0 mt-0.5', WIDGET_FIGURE)}>{lead}</p>
            <p className={cn('m-0', WIDGET_LABEL)}>{line}</p>
            <div className="mb-2 mt-3"><Bar v={v} /></div>
            <GlanceMeta items={[v.phase === 'during' && v.left >= 0 ? `${money(v.spent)} of ${money(v.total)} spent` : null, position, left.length ? `without ${left.join(', ')}` : null]} />
          </Glance>
        </SurfaceBody>
      </Surface>
    );
  }

  const words = (i: number): string => {
    const iso = addDays(v.start!, i);
    const head = `${dayText(iso, true)}, day ${i + 1}`;
    const day = v.byDay[i];
    if (!day) return `${head}: ${i + 1 > v.dayN ? 'still to come' : 'nothing written down'}.`;
    const list = day.expenses.map((e) => `${e.label} ${money(e.amount)}`);
    return `${head}: ${day.spent ? money(day.spent) : 'nothing written down'}${list.length > 1 ? ` (${list.slice(0, 3).join(', ')}${list.length > 3 ? ` and ${list.length - 3} more` : ''})` : list.length ? ` for ${day.expenses[0].label}` : ''}. ${money(day.total)} by then.`;
  };
  const most = Math.max(...v.kinds.map((k) => Math.max(k.spent, k.budget ?? 0)), v.unsorted, 1);
  const list = v.expenses.map((e, i) => ({ e, mine: i >= v.expenses.length - own.length ? i - (v.expenses.length - own.length) : null })).sort((a, b) => (dayPart(b.e.date) ?? '').localeCompare(dayPart(a.e.date) ?? ''));
  const hasDays = v.byDay.length > 0;
  const kinds = [...new Set([...v.kinds.map((k) => k.label), 'Other'])];

  const add = (event: React.FormEvent) => {
    event.preventDefault();
    const n = readAmount(amount);
    const bad = { ...(what.trim() ? {} : { what: 'Say what it was' }), ...(Number.isFinite(n) && n > 0 ? {} : { amount: 'Type an amount' }) };
    setWrong(bad);
    if (bad.what || bad.amount) return;
    const places = 10 ** 2;
    const picked = kind || v.kinds.find((k) => !k.once)?.label || 'Other';
    setOwn([...own, { label: what.trim().slice(0, 80), amount: Math.round((n / rate) * places) / places, kind: picked, date: when || (v.phase === 'before' ? undefined : today) }]);
    announce(`${what.trim()} added`);
    setWhat('');
    setAmount('');
  };
  const asText = (): string =>
    [`${title}: ${lead}. ${line}`, ...v.kinds.map((k) => `${k.label}: ${money(k.spent)}${k.budget ? ` of ${money(k.budget)}` : ''}`), ...list.map(({ e }) => `${e.date ? `${e.date}  ` : ''}${e.label}  ${money(e.amount)}`)].join('\n');

  return (
    <Surface tone="plain">
      <SurfaceBody>
        <Glance>
          <div className="grid min-w-0 gap-6">
            <header className="min-w-0">
              <div className="flex min-w-0 flex-wrap items-start justify-between gap-x-4 gap-y-2">
                <SurfaceTitle>{title}</SurfaceTitle>
                {other ? <Segmented<string> size="sm" label="Currency" value={inOther ? other.currency : base} onChange={setShown} options={[{ value: base, label: base }, { value: other.currency, label: other.currency }]} /> : null}
              </div>
              <p className={cn('m-0 mt-1', WIDGET_FIGURE_LG)}>{lead}</p>
              <p className={cn('m-0', WIDGET_BODY, WIDGET_MEASURE)}>{line}{gone ? ` The money would be gone on day ${gone} of ${v.days}.` : ''}</p>
              <div className="mb-1.5 mt-3.5"><Bar v={v} /></div>
              <GlanceMeta items={[`${money(v.spent)} of ${money(v.total)} spent`, position, v.soFar !== null ? `${money(v.soFar)} a day so far${v.onceSpent ? ', without what is paid once' : ''}` : null]} />
            </header>

            <LinkGroup>
              <div className="grid min-w-0 gap-6">
                {v.days ? (
                  <section className="min-w-0" aria-label="By day">
                    <h4 className={cn('m-0', WIDGET_VALUE)}>By day</h4>
                    <p className={cn('m-0 mb-2 min-h-10', WIDGET_LABEL)} aria-live="off">
                      {read !== null ? words(read) : `${hasDays ? 'The stair is what is spent' : 'It is not known what was spent on which day, so only the total is drawn'}, the thin line is an even pace${v.ends !== null && v.dayN >= 2 && v.dayN < v.days ? ', the dots are where it goes from here' : ''}.${hasDays && v.undated > 0 ? ` ${money(v.undated)} has no day and stands at the start.` : ''}`}
                    </p>
                    <BudgetChart v={v} money={money} rate={rate} day={dayText} read={read} onRead={setRead} words={words} />
                  </section>
                ) : null}
                {v.kinds.length ? (
                  <section className="min-w-0" aria-label="By kind">
                    <h4 className={cn('m-0', WIDGET_VALUE)}>By kind</h4>
                    <p className={cn('m-0 mb-1.5', WIDGET_LABEL)}>Spent on what was planned. What is paid once stays out of the daily pace: press the word to change it.</p>
                    <ul className="m-0 list-none p-0">
                      {v.kinds.map((k) => <Kind key={k.label} k={k} most={most} money={money} onTurn={() => setTurned({ ...turned, [k.label]: !k.once })} />)}
                    </ul>
                    {v.unsorted ? <p className={cn('m-0 mt-1', WIDGET_LABEL)}>{v.unsorted > 0 ? `${money(v.unsorted)} more is spent under no kind.` : `The kinds add up to ${money(-v.unsorted)} more than the total that was given.`}</p> : null}
                  </section>
                ) : null}
              </div>
            </LinkGroup>

            <form onSubmit={add} className="min-w-0" aria-label="Add an expense" noValidate>
              <h4 className={cn('m-0 mb-2', WIDGET_VALUE)}>Add an expense</h4>
              <div className="bg-form">
                <Field label="What" error={wrong.what}><Input value={what} maxLength={80} onChange={(e) => setWhat(e.target.value)} placeholder="Lunch" /></Field>
                <Field label={`Amount in ${currency}`} error={wrong.amount}><Input value={amount} inputMode="decimal" onChange={(e) => setAmount(e.target.value)} /></Field>
                <Field label="Kind"><Select className="h-10" value={kind || v.kinds.find((k) => !k.once)?.label || 'Other'} onChange={(e) => setKind(e.target.value)} options={kinds.map((k) => ({ value: k, label: k }))} /></Field>
                <Field label="Day"><Input type="date" value={when || (v.phase === 'before' ? '' : today)} max={v.end ?? undefined} onChange={(e) => setWhen(e.target.value)} /></Field>
                <Button type="submit" variant="outline"><Icon name="plus" size={16} />Add</Button>
              </div>
              <p className={cn('m-0 mt-1.5', WIDGET_LABEL)}>What you add stays in this browser and counts at once.</p>
            </form>

            {list.length ? (
              <section className="min-w-0">
                <div className="mb-1 flex min-w-0 items-baseline justify-between gap-4">
                  <h4 className={cn('m-0', WIDGET_VALUE)}>{list.length === 1 ? 'One expense' : `${list.length} expenses`}</h4>
                  <WordButton onClick={() => void share(asText(), title)}><Icon name="share" size={14} />Share the list</WordButton>
                </div>
                <div className="-mx-[var(--widget-pad)]"><LongBody limit={300} more={`Show all ${list.length} expenses`} className="px-[var(--widget-pad)]">
                  <ul className="m-0 list-none divide-y divide-[var(--ds-hairline-soft)] p-0">
                    {list.map(({ e, mine }, i) => (
                      <li key={`${e.label}-${i}`} className="flex min-w-0 items-center gap-3 py-1.5">
                        <span className={cn('w-14 shrink-0', WIDGET_LABEL, 'tabular-nums')}>{dayPart(e.date) ? dayText(dayPart(e.date)!) : 'No day'}</span>
                        <span className={cn('min-w-0 flex-1 [overflow-wrap:anywhere]', WIDGET_BODY)}>{e.label}{e.kind ? <span className="text-[var(--ds-muted)]">{`, ${e.kind.toLowerCase()}`}</span> : null}</span>
                        <span className={cn('shrink-0', WIDGET_VALUE, 'tabular-nums')}>{money(e.amount)}</span>
                        {mine !== null ? <IconButton label={`Remove ${e.label}`} size="sm" className="-me-1.5" onClick={() => { setOwn(own.filter((_, n) => n !== mine)); announce(`${e.label} removed`); }}><Icon name="close" size={16} /></IconButton> : null}
                      </li>
                    ))}
                  </ul>
                </LongBody></div>
                {said ? <p role="status" className={cn('m-0', WIDGET_LABEL)}>{said}</p> : null}
              </section>
            ) : null}

            <p className={cn('m-0', WIDGET_LABEL, WIDGET_MEASURE)}>
              {left.length ? `Not counted: ${left.join(', ')}. ` : ''}Only what was written in this chat or added here is counted.
              {other ? <>{` 1 ${base} is ${other.rate.toLocaleString(undefined, { maximumSignificantDigits: 5 })} ${other.currency}, `}{safeHref(other.source.url) ? <a href={safeHref(other.source.url)} target="_blank" rel="noopener noreferrer" className={cn('underline decoration-[color:var(--ds-faint)] underline-offset-4', RADIUS_CONTROL, FOCUS_RING)}>{other.source.name}</a> : other.source.name}{other.date && dayPart(other.date) ? `, ${dayText(dayPart(other.date)!)}` : ''}. A card or cash costs a little more.</> : null}
            </p>
          </div>
        </Glance>
      </SurfaceBody>
    </Surface>
  );
};
