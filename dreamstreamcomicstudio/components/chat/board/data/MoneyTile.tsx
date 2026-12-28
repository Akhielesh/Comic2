// What was spent, on what, and what is coming. Records only: nothing here pays, moves or advises.
import React, { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Search, SlidersHorizontal, Wallet } from 'lucide-react';
import { cn } from '../../../../lib/utils';
import { Button, Checkbox, IconButton, SearchField } from '../../../ds';
import { CLIP_TEXT, INK, MUTED } from '../../studioDesign';
import { TOTAL_BUDGET, type LedgerData, type MoneyTx } from '../../../../shared/board/data/types';
import { addMonths, dayWords, daysInMonth, monthName, monthOf, monthYear, relativeDay, shortDay } from '../../../../shared/board/data/dates';
import { CADENCE_WORDS, CATEGORIES, money, monthView, parseAmount, parseQuickBill, parseQuickMoney, payeeKey, recurringCharges, upcomingCharges, type MonthView, type Recurring } from '../../../../shared/board/data/money';
import { newRowId } from '../../../../services/board/datasets';
import type { PersonalTileProps } from '../slots';
import { AddBar, DayColumns, EditableRow, Figure, FormButton, HeadWithAdd, Meter, MoreRows, Quiet, RowForm, SplitBar, Swatch, TileCard, TileEmpty, TileHead, TileLoading, TileScroll, isTall, markOf, usePaged, usePersonalData, type AddSpec, type FormValues, type PersonalData } from './parts';

export type MoneyView = 'month' | 'categories' | 'recurring' | 'upcoming' | 'activity';
type Money = PersonalData<'ledger'> & { data: LedgerData };
const CURRENCIES = ['USD', 'EUR', 'GBP', 'CAD', 'AUD', 'NZD', 'INR', 'JPY', 'CHF', 'SEK', 'NOK', 'DKK', 'PLN', 'BRL', 'MXN', 'SGD', 'ZAR', 'KRW', 'AED'];

const setLimit = (d: LedgerData, category: string, limit: number): LedgerData => ({
  ...d, budgets: limit > 0 ? [...d.budgets.filter((b) => b.category !== category), { id: category, category, limit }] : d.budgets.filter((b) => b.category !== category)
});

const spendAdd = (m: PersonalData<'ledger'>): AddSpec => ({
  label: 'Add spending', placeholder: '12.50 coffee', hint: 'Start with an amount, like 12.50 coffee', onMany: m.openImport,
  preview: (text) => {
    const q = parseQuickMoney(text, { today: m.today, rules: m.data?.rules });
    return q && `${q.category}, ${money(Math.abs(q.amount), m.data?.currency ?? 'USD', { sign: q.amount > 0 })}${q.date === m.today ? '' : `, ${dayWords(q.date, m.today)}`}`;
  },
  add: (text) => {
    const q = parseQuickMoney(text, { today: m.today, rules: m.data?.rules });
    if (!q) return;
    m.edit((d) => ({ ...d, tx: [{ id: newRowId('t'), date: q.date, amount: q.amount, payee: q.payee, category: q.category }, ...d.tx] }), `Added ${q.payee}`, { say: `Added ${q.payee} to ${q.category}` });
  }
});
const billAdd = (m: PersonalData<'ledger'>): AddSpec => ({
  label: 'Add a bill', placeholder: 'Rent 1450 on the 1st', hint: 'Name it and give the amount, like Rent 1450 on the 1st', onMany: m.openImport,
  preview: (text) => {
    const b = parseQuickBill(text, m.today);
    return b && `${money(b.amount, m.data?.currency ?? 'USD')} ${CADENCE_WORDS[b.every]}, next ${shortDay(b.next)}`;
  },
  add: (text) => {
    const b = parseQuickBill(text, m.today);
    if (b) m.edit((d) => ({ ...d, bills: [...d.bills, { id: newRowId('b'), ...b }] }), `Added ${b.payee}`, { say: `Added ${b.payee}` });
  }
});

const Settings: React.FC<{ m: Money }> = ({ m }) => (
  <FormButton label="Limit and currency" icon={<SlidersHorizontal />} form={(close) => (
    <RowForm
      onDone={close}
      fields={[{ key: 'limit', label: 'Monthly limit', type: 'money', optional: true, half: true, placeholder: 'None' }, { key: 'currency', label: 'Currency', type: 'select', options: [...new Set([m.data.currency, ...CURRENCIES])], half: true }]}
      values={{ limit: String(m.data.budgets.find((b) => b.category === TOTAL_BUDGET)?.limit ?? ''), currency: m.data.currency }}
      onSave={(v) => m.edit((d) => ({ ...setLimit(d, TOTAL_BUDGET, parseAmount(v.limit) ?? 0), currency: v.currency }), 'Changed the limit', { say: 'Saved' })}
    />
  )} />
);

/** What is left, in words. */
const leftWords = (v: MonthView, currency: string): string => {
  if (v.limit === undefined || v.left === undefined) return v.lastMonthByNow === undefined ? '' : compare(v, currency);
  return v.left >= 0 ? `${money(v.left, currency, { whole: true })} left of ${money(v.limit, currency, { whole: true })}` : `${money(-v.left, currency, { whole: true })} over ${money(v.limit, currency, { whole: true })}`;
};
const compare = (v: MonthView, currency: string): string => {
  const d = v.spent - (v.lastMonthByNow ?? 0);
  const last = monthName(addMonths(v.month, -1));
  const by = v.day >= v.days ? last : `this point in ${last}`;
  return Math.abs(d) < 1 ? `The same as ${by}` : `${money(Math.abs(d), currency, { whole: true })} ${d > 0 ? 'more' : 'less'} than ${by}`;
};

// ------------------------------------------------------------------ month ------

const Month: React.FC<{ m: Money }> = ({ m }) => {
  const thisMonth = monthOf(m.today);
  const newest = m.data.tx[0]?.date;
  // An export that ends last month should open on last month, not on zeros.
  const [picked, setPicked] = useState<string | null>(null);
  const month = picked ?? (newest && !m.data.tx.some((t) => t.date.startsWith(thisMonth)) && monthOf(newest) < thisMonth ? monthOf(newest) : thisMonth);
  const v = useMemo(() => monthView(m.data, month, m.today), [m.data, month, m.today]);
  const cur = m.data.currency;
  const left = leftWords(v, cur);
  const over = (v.left ?? 0) < 0;
  const label = month.slice(0, 4) === m.today.slice(0, 4) ? monthName(month) : monthYear(month);
  const share = v.limit ? v.spent / v.limit : 0;

  if (m.size === 's') {
    return (
      <TileCard label={`Spending in ${label}`} unsaved={m.unsaved}>
        <div className="flex flex-1 flex-col justify-between p-3.5">
          <Quiet>{label}</Quiet>
          <div className="min-w-0">
            <Figure className="block truncate">{money(v.spent, cur, { whole: true })}</Figure>
            <Quiet className="line-clamp-2">{left || 'spent'}</Quiet>
          </div>
          {v.limit !== undefined && <Meter share={share} label={`${Math.round(share * 100)}% of the limit used`} />}
        </div>
      </TileCard>
    );
  }
  const columns = <DayColumns values={v.daily} upTo={month === thisMonth ? v.day : v.days} label={`Spending by day in ${label}, ${money(v.spent, cur)} in all`} title={(i) => `${shortDay(`${month}-${String(i + 1).padStart(2, '0')}`)}: ${money(v.daily[i], cur)}`} className={isTall(m.size) ? 'h-16' : 'h-11'} />;
  if (!isTall(m.size)) {
    return (
      <TileCard label={`Spending in ${label}`} unsaved={m.unsaved}>
        <HeadWithAdd title={label} add={spendAdd(m)} />
        <div className="grid min-h-0 flex-1 grid-cols-2 items-end gap-4 px-3.5 pb-3.5">
          <div className="min-w-0">
            <Figure className="block truncate">{money(v.spent, cur, { whole: true })}</Figure>
            <Quiet className="line-clamp-2 min-h-4">{left || 'spent so far'}</Quiet>
            {v.limit !== undefined && <Meter share={share} label={`${Math.round(share * 100)}% of the limit used`} className="mt-2" />}
          </div>
          {columns}
        </div>
      </TileCard>
    );
  }
  const months = [...new Set([...m.data.tx.map((t) => monthOf(t.date)), thisMonth])].sort();
  const top = v.categories.filter((c) => c.spent > 0);
  const named = top.filter((c) => c.category !== 'Other');
  const shown = named.slice(0, 5);
  const folded = named.length - shown.length;
  const rest = top.reduce((s, c) => s + c.spent, 0) - shown.reduce((s, c) => s + c.spent, 0);
  const daysLeft = month === thisMonth ? daysInMonth(month) - v.day + 1 : 0;
  return (
    <TileCard label={`Spending in ${label}`} unsaved={m.unsaved}>
      <TileHead title={label}>
        <IconButton size="sm" label="Earlier month" disabled={month <= months[0]} onClick={() => setPicked(addMonths(month, -1))}><ChevronLeft /></IconButton>
        <IconButton size="sm" label="Later month" disabled={month >= thisMonth} onClick={() => setPicked(addMonths(month, 1))}><ChevronRight /></IconButton>
        <Settings m={m} />
      </TileHead>
      <div className={cn('min-h-0 flex-1', m.size === 'xl' && 'grid [@container(min-width:44rem)]:grid-cols-2')}>
        <TileScroll className="flex h-full flex-col gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-baseline gap-x-2">
              <Figure>{money(v.spent, cur, { whole: true })}</Figure>
              <Quiet className={cn(over && INK, over && 'font-medium')}>{left || 'spent so far'}</Quiet>
            </div>
            <Quiet className="block">
              {[v.limit !== undefined && v.lastMonthByNow !== undefined && compare(v, cur), v.left !== undefined && v.left > 0 && daysLeft > 1 && `${money(v.left / daysLeft, cur, { whole: true })} a day to the end of the month`, v.income > 0 && `${money(v.income, cur, { whole: true })} came in`].filter(Boolean).join('. ')}
            </Quiet>
          </div>
          {columns}
          {top.length > 0 && (
            <div className="flex flex-col gap-2">
              <SplitBar label="Spending by category" parts={[...shown.map((c) => ({ key: c.category, share: c.spent / Math.max(v.spent, 0.01), mark: markOf(c.category) })), ...(rest > 0.005 ? [{ key: 'rest', share: rest / Math.max(v.spent, 0.01), mark: markOf('') }] : [])]} />
              <ul className="m-0 grid list-none grid-cols-2 gap-x-4 gap-y-1 p-0">
                {shown.map((c) => (
                  <li key={c.category} className="flex min-w-0 items-center gap-1.5 text-[12px] leading-4">
                    <Swatch mark={markOf(c.category)} />
                    <span className={cn(INK, CLIP_TEXT)}>{c.category}</span>
                    <span className={cn(MUTED, 'ml-auto shrink-0 tabular-nums')}>{money(c.spent, cur, { whole: true })}</span>
                  </li>
                ))}
                {rest > 0.005 && <li className="flex min-w-0 items-center gap-1.5 text-[12px] leading-4"><Swatch mark={markOf('')} /><span className={cn(INK, CLIP_TEXT)}>{folded > 0 ? `Other and ${folded} more` : 'Other'}</span><span className={cn(MUTED, 'ml-auto shrink-0 tabular-nums')}>{money(rest, cur, { whole: true })}</span></li>}
              </ul>
            </div>
          )}
          {!v.count && <Quiet>Nothing in {label} yet.</Quiet>}
        </TileScroll>
        {m.size === 'xl' && <div className="hidden min-h-0 border-l border-[var(--ds-hairline)] pt-1 [@container(min-width:44rem)]:flex [@container(min-width:44rem)]:flex-col"><Rows m={m} /></div>}
      </div>
      <AddBar spec={spendAdd(m)} onImport={() => m.openImport()} importLabel="Add a bank file" />
    </TileCard>
  );
};

// ------------------------------------------------------------- categories ------

const Categories: React.FC<{ m: Money }> = ({ m }) => {
  const v = useMemo(() => monthView(m.data, monthOf(m.today), m.today), [m.data, m.today]);
  const cur = m.data.currency;
  const label = monthName(monthOf(m.today));
  const top = v.categories[0];
  if (m.size === 's') {
    return <Glance m={m} label={`Categories in ${label}`} over={label} figure={top?.category ?? 'Nothing yet'} line={top ? `${money(top.spent, cur, { whole: true })}, the most this month` : 'No spending this month'} />;
  }
  const list = isTall(m.size) ? v.categories : v.categories.slice(0, 3);
  return (
    <TileCard label={`Categories in ${label}`} unsaved={m.unsaved}>
      <HeadWithAdd title={`${label} by category`} add={isTall(m.size) ? undefined : spendAdd(m)} />
      <TileScroll className={isTall(m.size) ? '' : 'pb-2'}>
        {!list.length && <Quiet>Nothing in {label} yet.</Quiet>}
        <ul className="m-0 list-none p-0">
          {list.map((c) => (
            <li key={c.category}>
              <EditableRow
                label={`${c.category}, ${money(c.spent, cur)}${c.limit ? ` of ${money(c.limit, cur)}` : ''}. Set a limit`} className={isTall(m.size) ? 'py-1.5' : 'py-1'}
                form={(close) => (
                  <RowForm onDone={close} fields={[{ key: 'limit', label: `Monthly limit for ${c.category}`, type: 'money', optional: true, placeholder: 'None' }]} values={{ limit: String(c.limit ?? '') }}
                    onSave={(x) => m.edit((d) => setLimit(d, c.category, parseAmount(x.limit) ?? 0), `Changed the ${c.category} limit`, { say: `${c.category} limit saved` })} />
                )}
              >
                <span className="flex items-baseline gap-2 text-[13px] leading-5">
                  <span className={cn(INK, CLIP_TEXT)}>{c.category}</span>
                  <span className={cn(MUTED, 'ml-auto shrink-0 text-[12px] tabular-nums')}>
                    <span className={INK}>{money(c.spent, cur, { whole: true })}</span>{c.limit ? ` of ${money(c.limit, cur, { whole: true })}` : ''}
                  </span>
                </span>
                <Meter share={c.limit ? c.spent / c.limit : c.share} mark={markOf(c.category)} className="mt-1 h-1" />
              </EditableRow>
            </li>
          ))}
        </ul>
        {isTall(m.size) && <Quiet className="mt-2 block">With a limit, the bar shows how much of it is used. Without one, its share of the month.</Quiet>}
      </TileScroll>
      {isTall(m.size) && <AddBar spec={spendAdd(m)} onImport={() => m.openImport()} importLabel="Add a bank file" />}
    </TileCard>
  );
};

const Glance: React.FC<{ m: Money; label: string; over: string; figure: string; line: string }> = ({ m, label, over, figure, line }) => (
  <TileCard label={label} unsaved={m.unsaved}>
    <div className="flex flex-1 flex-col justify-between p-3.5">
      <Quiet>{over}</Quiet>
      <div className="min-w-0"><Figure className="block truncate">{figure}</Figure><Quiet className="line-clamp-2">{line}</Quiet></div>
    </div>
  </TileCard>
);

// --------------------------------------------------- recurring and upcoming ------

const BillRow: React.FC<{ m: Money; r: Recurring; when: boolean }> = ({ m, r, when }) => {
  const cur = m.data.currency;
  const bill = m.data.bills.find((b) => b.id === r.billId);
  return (
    <EditableRow
      label={`${r.payee}, ${money(r.amount, cur)} ${CADENCE_WORDS[r.every]}, next ${shortDay(r.next)}`} className="flex items-baseline gap-2 py-1 text-[13px] leading-5"
      form={(close) => bill ? (
        <RowForm onDone={close}
          fields={[{ key: 'payee', label: 'Name' }, { key: 'amount', label: 'Amount', type: 'money', half: true }, { key: 'every', label: 'Comes', type: 'select', half: true, options: [{ value: 'week', label: 'Every week' }, { value: 'month', label: 'Monthly' }, { value: 'year', label: 'Yearly' }] }, { key: 'next', label: 'Next one', type: 'date' }]}
          values={{ payee: bill.payee, amount: String(bill.amount), every: bill.every, next: r.next }}
          onSave={(v) => m.edit((d) => ({ ...d, bills: d.bills.map((b) => (b.id === bill.id ? { ...b, payee: v.payee.trim(), amount: Math.abs(parseAmount(v.amount) ?? b.amount), every: v.every as typeof b.every, next: v.next } : b)) }), `Changed ${bill.payee}`)}
          onRemove={() => m.edit((d) => ({ ...d, bills: d.bills.filter((b) => b.id !== bill.id) }), `Removed ${bill.payee}`, { say: `Removed ${bill.payee}` })} />
      ) : (
        <div className="flex flex-col gap-2 text-[13px] leading-5">
          <p className={cn(INK, 'm-0 font-medium')}>{r.payee}</p>
          <p className={cn(MUTED, 'm-0')}>
            Found in your rows: {money(r.amount, cur)} {CADENCE_WORDS[r.every]}{r.last ? `, last on ${shortDay(r.last)}` : ''}.{r.was !== undefined ? ` It was ${money(r.was, cur)} before.` : ''}
          </p>
          <Button size="sm" variant="outline" onClick={() => { m.edit((d) => ({ ...d, notBills: [...d.notBills, { id: `nb${r.key}`, match: r.key }] }), `Hid ${r.payee}`, { say: `${r.payee} is no longer listed as a bill` }); close(); }}>This is not a bill</Button>
        </div>
      )}
    >
      {when && <span className={cn(MUTED, 'w-[4.5rem] shrink-0 text-[12px]')}>{r.next < m.today ? 'Expected' : relativeDay(r.next, m.today)}</span>}
      <span className={cn(INK, CLIP_TEXT)}>{r.payee}</span>
      {!when && <Quiet className="hidden shrink-0 [@container(min-width:26rem)]:inline">{r.was !== undefined ? `was ${money(r.was, cur)}` : CADENCE_WORDS[r.every]}</Quiet>}
      <span className={cn(INK, 'ml-auto shrink-0 tabular-nums')}>{money(r.amount, cur)}</span>
    </EditableRow>
  );
};

const Bills: React.FC<{ m: Money; view: 'recurring' | 'upcoming' }> = ({ m, view }) => {
  const list = useMemo(() => (view === 'recurring' ? recurringCharges(m.data, m.today) : upcomingCharges(m.data, m.today, 30)), [m.data, m.today, view]);
  const cur = m.data.currency;
  const total = list.reduce((s, r) => s + (view === 'recurring' ? r.perMonth : r.amount), 0);
  const title = view === 'recurring' ? 'Bills and subscriptions' : 'Coming up';
  const first = list[0];
  if (m.size === 's') {
    return view === 'recurring'
      ? <Glance m={m} label={title} over="Every month" figure={list.length ? money(total, cur, { whole: true }) : 'None yet'} line={list.length ? `${list.length} ${list.length === 1 ? 'bill' : 'bills'} and subscriptions` : 'Bills show here once they repeat'} />
      : <Glance m={m} label={title} over="Next bill" figure={first ? money(first.amount, cur) : 'None'} line={first ? `${first.payee}, ${dayWords(first.next, m.today)}` : 'Nothing in the next 30 days'} />;
  }
  const tall = isTall(m.size);
  return (
    <TileCard label={title} unsaved={m.unsaved}>
      <HeadWithAdd title={title} meta={list.length ? (view === 'recurring' ? `${money(total, cur, { whole: true })} a month` : `${money(total, cur, { whole: true })} in 30 days`) : undefined} add={tall ? undefined : billAdd(m)} />
      <TileScroll className={tall ? '' : 'pb-2'}>
        {list.length ? (
          <ul className="m-0 list-none p-0">{(tall ? list : list.slice(0, 3)).map((r, i) => <li key={`${r.key}${r.next}${i}`}><BillRow m={m} r={r} when={view === 'upcoming'} /></li>)}</ul>
        ) : (
          <Quiet className="block leading-5">{view === 'recurring' ? 'A charge that comes back at the same amount shows here by itself. You can also add one.' : 'Nothing expected in the next 30 days. Add a bill, or a few months of bank rows.'}</Quiet>
        )}
      </TileScroll>
      {tall && <AddBar spec={billAdd(m)} />}
    </TileCard>
  );
};

// --------------------------------------------------------------- activity ------

const TxForm: React.FC<{ m: Money; tx: MoneyTx; close: () => void }> = ({ m, tx, close }) => {
  const [always, setAlways] = useState(true);
  const key = payeeKey(tx.payee);
  const same = useMemo(() => m.data.tx.filter((t) => t.id !== tx.id && payeeKey(t.payee) === key).length, [m.data.tx, tx.id, key]);
  const save = (v: FormValues) => {
    const typed = parseAmount(v.amount) ?? tx.amount;
    const amount = /^[+-]/.test(v.amount.trim()) || typed < 0 ? typed : tx.amount < 0 ? -typed : typed;
    const moved = v.category !== tx.category;
    const rule = moved && always && key;
    m.edit((d) => ({
      ...d,
      tx: d.tx.map((t) => (t.id === tx.id ? { ...t, payee: v.payee.trim(), amount, date: v.date, category: v.category, ...(v.note.trim() ? { note: v.note.trim() } : { note: undefined }) } : rule && payeeKey(t.payee) === key && t.category === tx.category ? { ...t, category: v.category } : t)),
      rules: rule ? [...d.rules.filter((r) => r.match !== key), { id: `r${key}`, match: key, category: v.category }] : d.rules
    }), `Changed ${tx.payee}`, { say: moved ? `Moved to ${v.category}` : 'Saved' });
  };
  return (
    <RowForm
      onDone={close} onSave={save} onRemove={() => m.edit((d) => ({ ...d, tx: d.tx.filter((t) => t.id !== tx.id) }), `Removed ${tx.payee}`, { say: `Removed ${tx.payee}` })}
      fields={[{ key: 'category', label: 'Category', type: 'select', options: [...CATEGORIES] }, { key: 'payee', label: 'Name' }, { key: 'amount', label: 'Amount (minus is money out)', type: 'money' }, { key: 'date', label: 'Date', type: 'date', half: true }, { key: 'note', label: 'Note', optional: true, half: true }]}
      values={{ payee: tx.payee, amount: String(tx.amount), category: tx.category, date: tx.date, note: tx.note ?? '' }}
      extra={(v) => v.category !== tx.category && <Checkbox checked={always} onCheckedChange={setAlways} label={`Always for ${tx.payee}`} description={same ? `Changes ${same} other ${same === 1 ? 'row' : 'rows'} too` : undefined} />}
    />
  );
};
const TxRow: React.FC<{ m: Money; tx: MoneyTx; dated?: boolean }> = ({ m, tx, dated }) => (
  <EditableRow label={`${tx.payee}, ${money(tx.amount, m.data.currency)}, ${tx.category}, ${shortDay(tx.date)}`} className="flex items-center gap-2 py-1 text-[13px] leading-5" form={(close) => <TxForm m={m} tx={tx} close={close} />}>
    <Swatch mark={markOf(tx.category)} />
    <span className={cn(INK, CLIP_TEXT)}>{tx.payee}</span>
    <Quiet className="shrink-0">{dated ? relativeDay(tx.date, m.today) : tx.category}</Quiet>
    <span className={cn(INK, 'ml-auto shrink-0 tabular-nums', tx.amount > 0 && 'font-medium')}>{money(tx.amount > 0 ? tx.amount : -tx.amount, m.data.currency, { sign: tx.amount > 0 })}</span>
  </EditableRow>
);

const Rows: React.FC<{ m: Money; q?: string; category?: string }> = ({ m, q = '', category = '' }) => {
  const list = useMemo(() => {
    const words = q.toLowerCase().trim();
    return m.data.tx.filter((t) => (!category || t.category === category) && (!words || `${t.payee} ${t.category} ${t.note ?? ''} ${Math.abs(t.amount)}`.toLowerCase().includes(words))).sort((a, b) => b.date.localeCompare(a.date));
  }, [m.data.tx, q, category]);
  const { shown, more, showMore } = usePaged(list);
  const filtered = !!(q || category);
  const sum = filtered ? list.reduce((s, t) => s + t.amount, 0) : 0;
  let day = '';
  return (
    <TileScroll>
      {filtered && <Quiet className="block pb-1">{list.length ? `${list.length} ${list.length === 1 ? 'row' : 'rows'}, ${money(Math.abs(sum), m.data.currency)} ${sum < 0 ? 'out' : 'in'}` : 'No rows match'}</Quiet>}
      <ul className="m-0 list-none p-0">
        {shown.map((t) => {
          const head = t.date !== day;
          day = t.date;
          return (
            <li key={t.id}>
              {head && <Quiet className="block pb-0.5 pt-2">{relativeDay(t.date, m.today)}</Quiet>}
              <TxRow m={m} tx={t} />
            </li>
          );
        })}
      </ul>
      <MoreRows more={more} onMore={showMore} />
    </TileScroll>
  );
};

const Activity: React.FC<{ m: Money }> = ({ m }) => {
  const [q, setQ] = useState('');
  const [find, setFind] = useState(false);
  const newest = useMemo(() => [...m.data.tx].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 3), [m.data.tx]);
  const last = newest[0];
  if (m.size === 's') return <Glance m={m} label="Latest spending" over={last ? relativeDay(last.date, m.today) : 'Latest'} figure={last ? money(Math.abs(last.amount), m.data.currency) : 'None'} line={last ? `${last.payee}, ${last.category}` : ''} />;
  if (!isTall(m.size)) {
    return (
      <TileCard label="Latest rows" unsaved={m.unsaved}>
        <HeadWithAdd title="Latest" add={spendAdd(m)} />
        <TileScroll className="pb-2"><ul className="m-0 list-none p-0">{newest.map((t) => <li key={t.id}><TxRow m={m} tx={t} dated /></li>)}</ul></TileScroll>
      </TileCard>
    );
  }
  return (
    <TileCard label="All rows" unsaved={m.unsaved}>
      <TileHead title="All rows" meta={`${m.data.tx.length}`}>
        <IconButton size="sm" label={find ? 'Close search' : 'Search rows'} aria-expanded={find} onClick={() => { setFind(!find); setQ(''); }}><Search /></IconButton>
        <Settings m={m} />
      </TileHead>
      {find && <div className="shrink-0 px-2.5 pb-1"><SearchField value={q} onChange={setQ} label="Search rows" placeholder="Name, category or amount" /></div>}
      <Rows m={m} q={q} />
      <AddBar spec={spendAdd(m)} onImport={() => m.openImport()} importLabel="Add a bank file" />
    </TileCard>
  );
};

// ------------------------------------------------------------------- tile ------

export const MoneyTile: React.FC<PersonalTileProps & { view: string }> = (props) => {
  const m = usePersonalData('ledger', props);
  if (m.status === 'loading') return <TileLoading size={m.size} label="Money" />;
  if (m.empty || !m.data) {
    const bills = props.view === 'recurring' || props.view === 'upcoming';
    return (
      <TileEmpty
        size={m.size} label="Money" icon={<Wallet />} waiting={m.waiting} unsaved={m.unsaved}
        title={bills ? 'See every bill before it lands' : 'See where your money goes'}
        line={bills ? 'Type a bill, or add a bank file and the ones that repeat are found for you.' : 'Type what you spend, or add a file from your bank. The file is read on this device.'}
        add={bills ? billAdd(m) : spendAdd(m)} onImport={() => m.openImport()} importLabel="Add a bank file"
      />
    );
  }
  const money = m as Money;
  if (props.view === 'categories') return <Categories m={money} />;
  if (props.view === 'recurring' || props.view === 'upcoming') return <Bills m={money} view={props.view} />;
  if (props.view === 'activity') return <Activity m={money} />;
  return <Month m={money} />;
};
