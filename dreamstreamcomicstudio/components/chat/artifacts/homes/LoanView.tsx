import React, { useMemo } from 'react';
import type { RentOrBuyArtifact } from '../../../../apiTypes';
import { loanPlan, type LoanPlan } from '../../../../shared/homes/rentOrBuy';
import { about, money, paymentWords, percent, rateGuessed, short, yearsWords } from '../../../../shared/homes/words';
import { cn } from '../../../../lib/utils';
import { Button } from '../../../ds/Button';
import { WIDGET_CAPTION, WIDGET_LABEL, WIDGET_LEAD, WIDGET_MEASURE, WIDGET_TITLE } from '../../studioDesign';
import { BarPlot } from '../kit';
import { moneyReach } from '../MarkedSlider';
import { QuietLink } from '../MarketParts';
import { PlanLever } from './Figures';
import type { HomePlan } from './usePlan';

// The loan on its own: what each year's payments are made of, and what a little extra every month does.

export const useLoan = (plan: HomePlan): { loan: number; plain: LoanPlan; faster: LoanPlan } =>
  useMemo(() => {
    const f = plan.figures;
    const loan = f.price * (1 - f.depositPct / 100);
    return { loan, plain: loanPlan(loan, f.rate, f.years, 0, plan.rules.compounding), faster: loanPlan(loan, f.rate, f.years, f.extra, plan.rules.compounding) };
  }, [plan.figures, plan.rules.compounding]);

export const monthsWords = (n: number): string => [Math.floor(n / 12) ? yearsWords(Math.floor(n / 12)) : '', n % 12 ? `${n % 12} month${n % 12 === 1 ? '' : 's'}` : ''].filter(Boolean).join(' and ') || 'no time';

export const loanTitle = (l: ReturnType<typeof useLoan>, currency: string): string => paymentWords(l.loan, l.plain.payment, currency);
export const loanSay = (l: ReturnType<typeof useLoan>, plan: HomePlan, currency: string): string => {
  if (!(l.loan > 0)) return 'Lower the deposit to see one.';
  const base = `Over ${yearsWords(plan.figures.years)} that is ${about(l.plain.interest, currency)} of interest on ${money(l.loan, currency)}.${plan.needsRate ? ` ${rateGuessed(plan.figures.rate)}` : ''}`;
  if (!(plan.figures.extra > 0)) return base;
  const sooner = l.plain.months - l.faster.months;
  return `${base} With ${money(plan.figures.extra, currency)} extra a month it is paid off ${monthsWords(sooner)} sooner and costs ${about(l.plain.interest - l.faster.interest, currency)} less interest.`;
};

export const LoanBars: React.FC<{ l: ReturnType<typeof useLoan>; currency: string; height: number }> = ({ l, currency, height }) => {
  // The years an extra payment saves stay on the picture, empty.
  const n = l.plain.years.length;
  const at = (key: 'interest' | 'principal'): number[] => Array.from({ length: n }, (_, i) => l.faster.years[i]?.[key] ?? 0);
  return (
    <BarPlot
      label="What each year pays"
      stacked
      height={height}
      labels={Array.from({ length: n }, (_, i) => String(i + 1))}
      lines={[
        { name: 'Pays off the loan', color: 'var(--ds-chart-5)', values: at('principal') },
        { name: 'Interest', color: 'var(--ds-chart-2)', values: at('interest') }
      ]}
      formatValue={(v) => short(v, currency)}
    />
  );
};

const Key: React.FC<{ ink: string; children: React.ReactNode }> = ({ ink, children }) => (
  <span className="inline-flex items-center gap-1.5"><span aria-hidden="true" className="size-2 rounded-[2px]" style={{ background: ink }} />{children}</span>
);
export const LoanKey: React.FC = () => (
  <div className={cn('flex flex-wrap gap-x-4 gap-y-1', WIDGET_LABEL)}>
    <span>Each year’s payments:</span>
    <Key ink="var(--ds-chart-2)">interest</Key>
    <Key ink="var(--ds-chart-5)">pays off the loan</Key>
  </div>
);

export const extraReach = (l: ReturnType<typeof useLoan>, extra: number) => ({ ...moneyReach(Math.max(200, Math.round(l.plain.payment / 2 / 100) * 100), extra), step: l.plain.payment > 5_000 ? 50 : 25 });

export const LoanView: React.FC<{ d: RentOrBuyArtifact; plan: HomePlan }> = ({ d, plan }) => {
  const l = useLoan(plan);
  // The first year in which more than half of the payments stay with the person.
  const half = l.faster.years.find((y) => y.principal > y.interest)?.year;
  const source = (f: 'price' | 'depositPct' | 'rate' | 'years'): React.ReactNode => (plan.from(f).from === 'person' ? 'Yours' : plan.from(f).note);
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h3 className={WIDGET_TITLE}>{loanTitle(l, d.currency)}</h3>
        <p className={cn(WIDGET_LEAD, WIDGET_MEASURE, 'mt-0.5')} aria-live="polite">{loanSay(l, plan, d.currency)}</p>
      </div>
      <div className="home-halves">
        <div className="flex min-w-0 flex-col gap-5">
          <PlanLever plan={plan} field="price" currency={d.currency} label={d.loanOnly ? 'You borrow' : undefined}>{source('price')}</PlanLever>
          {d.loanOnly ? null : <PlanLever plan={plan} field="depositPct" currency={d.currency}>{money((plan.figures.price * plan.figures.depositPct) / 100, d.currency)} down, {money(l.loan, d.currency)} borrowed</PlanLever>}
          <PlanLever plan={plan} field="rate" currency={d.currency}>{source('rate')}</PlanLever>
          <PlanLever plan={plan} field="years" currency={d.currency}>{source('years')}</PlanLever>
        </div>
        <div className="flex min-w-0 flex-col gap-5">
          {l.loan > 0 ? (
            <div>
              <LoanKey />
              <div className="home-plot mt-2"><LoanBars l={l} currency={d.currency} height={176} /></div>
              {half ? <p className={cn('m-0 mt-1', WIDGET_CAPTION)}>From year {half} more goes into the home than to the lender.</p> : null}
            </div>
          ) : null}
          <PlanLever plan={plan} field="extra" currency={d.currency} range={extraReach(l, plan.figures.extra)}>
            {plan.figures.extra > 0 ? `Paid off in ${monthsWords(l.faster.months)}. Check that the lender takes extra payments without a fee.` : 'Drag it to see what a little more each month does.'}
          </PlanLever>
        </div>
      </div>
      {plan.changed ? <div><Button size="sm" variant="ghost" onClick={plan.reset}>Start over</Button></div> : null}
      <p className={cn('m-0', WIDGET_CAPTION, WIDGET_MEASURE)}>
        A fixed rate of {percent(plan.figures.rate)}, paid every month{d.halfYear ? ', with interest added twice a year as Canadian loans do' : ''}. Tax and insurance come on top.
        {d.country === 'US' ? <> <QuietLink href="https://www.freddiemac.com/pmms">This week’s average US loan rates, at Freddie Mac</QuietLink>.</> : null}
      </p>
    </div>
  );
};
