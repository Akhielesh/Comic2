import React, { useMemo } from 'react';
import type { RentOrBuyArtifact } from '../../../../apiTypes';
import { affordable, type Affordable } from '../../../../shared/homes/rentOrBuy';
import { about, affordWords, money, percent, rateGuessed, yearsWords } from '../../../../shared/homes/words';
import { cn } from '../../../../lib/utils';
import { Button } from '../../../ds/Button';
import { FOCUS_RING, RADIUS_CONTROL, TRANSITION, WIDGET_BODY, WIDGET_CAPTION, WIDGET_LABEL, WIDGET_LEAD, WIDGET_MEASURE, WIDGET_TITLE, WIDGET_VALUE } from '../../studioDesign';
import { GlanceMeta, LinkGroup, PeekLine, usePeek } from '../kit';
import { Lever, moneyReach } from '../MarkedSlider';
import { QuietLink } from '../MarketParts';
import { PlanField, PlanLever } from './Figures';
import type { HomePlan } from './usePlan';

// What a monthly figure can pay for: the same sums as the comparison, asked the other way round.

export const useAffordable = (plan: HomePlan): Affordable | null => useMemo(() => affordable(plan.monthly, plan.cash, plan.figures, plan.rules), [plan.monthly, plan.cash, plan.figures, plan.rules]);

export const affordTitle = (a: Affordable | null, plan: HomePlan, currency: string): string =>
  affordWords(a?.price, plan.monthly, currency);
export const affordSay = (a: Affordable | null, plan: HomePlan, currency: string): string =>
  a
    ? `That is a loan of ${about(a.loan, currency)}, after ${about(a.deposit, currency)} down and ${about(a.fees, currency)} of fees from your savings.${plan.needsRate ? ` ${rateGuessed(plan.figures.rate)}` : ''}`
    : 'The running costs take all of it, or the savings do not cover the fees to buy.';

interface Slice { id: string; label: string; amount: number; ink: string }
export const slicesOf = (a: Affordable): Slice[] =>
  [
    { id: 'payment', label: 'Loan payment', amount: a.first.payment, ink: 'var(--ds-chart-1)' },
    { id: 'tax', label: 'Property tax', amount: a.first.tax, ink: 'var(--ds-chart-2)' },
    { id: 'insurance', label: 'Insurance', amount: a.first.insurance + a.first.loanCover, ink: 'var(--ds-chart-3)' },
    { id: 'upkeep', label: 'Upkeep', amount: a.first.upkeep, ink: 'var(--ds-chart-4)' },
    { id: 'dues', label: 'Building fees', amount: a.first.dues, ink: 'var(--ds-chart-5)' }
  ].filter((s) => s.amount >= 0.5);

const MonthSlice: React.FC<{ s: Slice; total: number }> = ({ s, total }) => {
  const peek = usePeek(s.id, undefined);
  return <span {...peek.bind} data-dim={peek.dim || undefined} style={{ flexGrow: s.amount / total, flexBasis: 0, '--home-ink': s.ink } as React.CSSProperties} />;
};
const MonthName: React.FC<{ s: Slice; currency: string; total: number }> = ({ s, currency, total }) => {
  const peek = usePeek(s.id, `${s.label}: ${money(s.amount, currency)}, ${Math.round((s.amount / total) * 100)}% of the month.`);
  return (
    <div {...peek.bind} className={cn('flex min-w-0 items-baseline gap-1.5', TRANSITION, peek.dim && 'opacity-60')}>
      <span aria-hidden="true" className="size-2 shrink-0 self-center rounded-[2px]" style={{ background: s.ink }} />
      <span className={WIDGET_LABEL}>{s.label}</span>
      <span className={cn(WIDGET_BODY, 'tabular-nums')}>{money(s.amount, currency)}</span>
    </div>
  );
};
/** The month, in parts. */
export const MonthBar: React.FC<{ a: Affordable; currency: string; say?: React.ReactNode }> = ({ a, currency, say }) => {
  const slices = slicesOf(a);
  return (
    <LinkGroup>
      {say ? <PeekLine className={cn(WIDGET_LABEL, 'mb-1.5')}>{say}</PeekLine> : null}
      <div aria-hidden="true" className="home-month">{slices.map((s) => <MonthSlice key={s.id} s={s} total={a.first.total} />)}</div>
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1">{slices.map((s) => <MonthName key={s.id} s={s} currency={currency} total={a.first.total} />)}</div>
    </LinkGroup>
  );
};

/** The monthly figure and the savings, with their own reach. */
export const MoneyLever: React.FC<{ plan: HomePlan; field: 'monthly' | 'cash'; start: number; currency: string; children?: React.ReactNode }> = ({ plan, field, start, currency, children }) => (
  <Lever
    label={field === 'monthly' ? 'You can pay each month' : 'You have saved'}
    value={plan[field]}
    text={money(plan[field], currency)}
    range={moneyReach(Math.max(start, field === 'monthly' ? 1_000 : 20_000), plan[field])}
    onChange={(v) => plan.set(field, v)}
  >
    {children}
  </Lever>
);

/** The price at other rates and lengths: press one to use it. */
const PriceGrid: React.FC<{ plan: HomePlan; currency: string }> = ({ plan, currency }) => {
  const { rate, years } = plan.figures;
  const rates = [Math.max(0, rate - 1), rate, rate + 1];
  const lengths = [...new Set([15, 20, 30, years])].sort((a, b) => a - b).slice(-4);
  return (
    <div>
      <h4 className={cn('m-0', WIDGET_VALUE)}>At another rate or length</h4>
      <p className={cn('m-0 mt-0.5', WIDGET_LABEL)}>The price the same month pays for. Press one to use it.</p>
      <table className="home-grid mt-2">
        <thead>
          <tr className={WIDGET_LABEL}>
            <th className="w-16">Rate</th>
            {lengths.map((l) => <th key={l}>{yearsWords(l)}</th>)}
          </tr>
        </thead>
        <tbody>
          {rates.map((r) => (
            <tr key={r}>
              <th scope="row" className={cn(WIDGET_BODY, 'tabular-nums')}>{percent(r)}</th>
              {lengths.map((l) => {
                const a = affordable(plan.monthly, plan.cash, { ...plan.figures, rate: r, years: l }, plan.rules);
                const now = r === rate && l === years;
                return (
                  <td key={l}>
                    <button
                      type="button"
                      aria-pressed={now}
                      onClick={() => {
                        plan.set('rate', r);
                        plan.set('years', l);
                      }}
                      className={cn(WIDGET_BODY, 'tabular-nums can-hover:hover:bg-[var(--ds-hover)]', now && 'bg-[var(--ds-well)] font-semibold', RADIUS_CONTROL, TRANSITION, FOCUS_RING)}
                    >
                      {a ? about(a.price, currency) : 'None'}
                    </button>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};

export const AffordView: React.FC<{ d: RentOrBuyArtifact; plan: HomePlan }> = ({ d, plan }) => {
  const a = useAffordable(plan);
  const monthly = plan.from('monthly');
  const cash = plan.from('cash');
  const under20 = a && a.price > 0 && a.deposit / a.price < 0.1995;
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h3 className={WIDGET_TITLE}>{affordTitle(a, plan, d.currency)}</h3>
        <p className={cn(WIDGET_LEAD, WIDGET_MEASURE, 'mt-0.5')} aria-live="polite">{affordSay(a, plan, d.currency)}</p>
      </div>
      <div className="home-halves">
        <div className="flex min-w-0 flex-col gap-5">
          <MoneyLever plan={plan} field="monthly" start={d.monthly} currency={d.currency}>{monthly.from === 'person' ? 'Yours' : monthly.note}</MoneyLever>
          <MoneyLever plan={plan} field="cash" start={d.cash} currency={d.currency}>{cash.from === 'person' ? 'Yours. It pays the fees first, and the rest goes into the home.' : cash.note}</MoneyLever>
          <PlanLever plan={plan} field="rate" currency={d.currency}>{plan.from('rate').from === 'person' ? 'Yours' : plan.from('rate').note}</PlanLever>
        </div>
        <div className="flex min-w-0 flex-col gap-5">
          {a ? <MonthBar a={a} currency={d.currency} say={under20 && a.first.loanCover > 0 ? 'Where the month goes. Under 20% down, so the loan is insured too.' : 'Where the month goes.'} /> : null}
          <PriceGrid plan={plan} currency={d.currency} />
        </div>
      </div>
      <div className="home-figures">
        {(['taxPct', 'insurance', 'upkeepPct', 'dues'] as const).map((f) => <PlanField key={f} plan={plan} field={f} currency={d.currency} note />)}
      </div>
      {a ? (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              const price = Math.round(a.price / 1000) * 1000;
              if (price <= 0) return;
              plan.set('price', price);
              plan.set('depositPct', Math.round((a.deposit / price) * 1000) / 10);
              plan.set('insurance', Math.round((plan.figures.insurance / plan.figures.price) * price));
              plan.setView('compare');
            }}
          >
            Compare this home with renting
          </Button>
          {plan.changed ? <Button size="sm" variant="ghost" onClick={plan.reset}>Start over</Button> : null}
        </div>
      ) : null}
      <div className={cn('flex flex-col gap-1', WIDGET_CAPTION, WIDGET_MEASURE)}>
        <p className="m-0">An estimate from these figures, not an offer: a lender also looks at income, debts and credit. Insurance is counted at the same share of the price.</p>
        {d.country === 'US' ? <GlanceMeta items={[<QuietLink key="rate" href="https://www.freddiemac.com/pmms">This week’s average US loan rates, at Freddie Mac</QuietLink>]} /> : null}
      </div>
    </div>
  );
};
