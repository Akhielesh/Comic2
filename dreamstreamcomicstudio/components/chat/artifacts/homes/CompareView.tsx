import React, { useCallback, useDeferredValue, useId, useMemo, useRef, useState } from 'react';
import type { HomeFigureSource, RentOrBuyArtifact } from '../../../../apiTypes';
import { pastRates, pulls, runHome, STANDARD_2027, STANDARD_URL, tippingPoint, type HomeField, type HomeRun, type HomeTax, type Pull } from '../../../../shared/homes/rentOrBuy';
import { about, answerWords, fieldValue, money, pastWords, percent, pullShort, RATE_FIRST, rateGuessed, rateWords, stayWords, TIPPING_RANGE, tippingWords, yearsWords } from '../../../../shared/homes/words';
import { cn } from '../../../../lib/utils';
import { Button } from '../../../ds/Button';
import { Checkbox } from '../../../ds/Checkbox';
import { Collapse } from '../../../ds/Collapse';
import { Select } from '../../../ds/Select';
import { WIDGET_BODY, WIDGET_CAPTION, WIDGET_LABEL, WIDGET_LEAD, WIDGET_MEASURE, WIDGET_TITLE, WIDGET_VALUE } from '../../studioDesign';
import { GlanceMeta, useWidgetView } from '../kit';
import { Lever, type LeverMark } from '../MarkedSlider';
import { QuietLink } from '../MarketParts';
import { Breakdown } from './Breakdown';
import { NumberField, PlanField, PlanLever } from './Figures';
import { PathsPlot } from './PathsPlot';
import { MOST_KEPT, type HomePlan } from './usePlan';

// Renting against buying: the answer, both paths, where the money goes, and the three assumptions that decide it.

export const useRun = (plan: HomePlan): HomeRun => useMemo(() => runHome(plan.figures, plan.rules), [plan.figures, plan.rules]);

interface Deciding {
  pull: Pull;
  marks: LeverMark;
  /** What past years did against what buying needs. */
  past: string | null;
}
/** The assumptions that move the answer most. The order holds still while one of them is being dragged. */
export const useDeciding = (d: RentOrBuyArtifact, plan: HomePlan, most: number): { list: Deciding[]; hold: React.HTMLAttributes<HTMLDivElement> } => {
  const figures = useDeferredValue(plan.figures);
  const rules = useDeferredValue(plan.rules);
  const held = useRef(false);
  const order = useRef<HomeField[]>([]);
  const list = useMemo(() => {
    // What they told us is a fact, not an assumption.
    const all = pulls(figures, rules).filter((p) => d.from?.[p.field]?.from !== 'person');
    if (!held.current || !order.current.length) order.current = all.map((p) => p.field);
    const stay = Math.round(figures.stay);
    return order.current.slice(0, most).flatMap((field): Deciding[] => {
      const pull = all.find((p) => p.field === field);
      if (!pull) return [];
      const turn = tippingPoint(figures, rules, field, TIPPING_RANGE[field]);
      const rates = field === 'priceGrowth' && d.past ? pastRates(d.past, stay) : [];
      return [{
        pull,
        marks: { ...(turn ? { turn: turn.at } : {}), ...(rates.length ? { past: rates.map((r) => r.rate) } : {}) },
        past: turn && turn.buyAbove && d.past ? pastWords(rates, turn.at, stay, d.past.area) : null
      }];
    });
  }, [figures, rules, d, most]);
  return {
    list,
    hold: {
      onFocus: () => {
        held.current = true;
      },
      onBlur: () => {
        held.current = false;
      }
    }
  };
};

/** Nothing is theirs until the price and the rent are. */
export const exampleWords = (plan: HomePlan): string | null => {
  const names = { price: 'the price', rent: 'your rent' } as const;
  const said = (which: (s: HomeFigureSource) => boolean): string => (['price', 'rent'] as const).filter((f) => which(plan.from(f))).map((f) => names[f]).join(' and ');
  const missing = said((s) => s.from === 'guess' && !s.filled);
  if (missing) return `An example so far. Put in ${missing} to make it yours.`;
  const filled = said((s) => s.filled === true);
  return filled ? `Check ${filled}: filled in for you.` : null;
};

/** The answer and what stands under it. Without a loan rate that means anything here, the rate at which it turns. */
export const useAnswer = (plan: HomePlan, run: HomeRun, currency: string): { title: string; say: string } =>
  useMemo(
    () =>
      plan.needsRate
        ? { title: RATE_FIRST, say: `${rateWords(plan.figures, plan.rules)} ${rateGuessed(plan.figures.rate)}` }
        : { title: answerWords(run), say: stayWords(run, plan.figures.stay, currency) },
    [plan.needsRate, plan.figures, plan.rules, run, currency]
  );

export const StaySlider: React.FC<{ plan: HomePlan; inset?: { left: number; right: number } }> = ({ plan, inset }) => (
  <Lever inset={inset} label="You stay" value={plan.figures.stay} text={yearsWords(plan.figures.stay)} range={{ min: 1, max: 30, step: 1 }} onChange={(v) => plan.set('stay', v)}>
    {plan.from('stay').from === 'person' ? plan.from('stay').note : null}
  </Lever>
);

/** One assumption to drag. `brief`: only where the answer turns, or what a step does when nothing turns it. */
export const LeverRow: React.FC<{ plan: HomePlan; item: Deciding; run: HomeRun; currency: string; brief?: boolean }> = ({ plan, item, run, currency, brief }) => {
  const { field } = item.pull;
  const step = pullShort(item.pull, { ahead: run.years[plan.figures.stay - 1].ahead, year: run.ahead }, plan.figures[field], currency);
  const { turn } = item.marks;
  return (
    <PlanLever plan={plan} field={field} currency={currency} marks={brief ? (turn === undefined ? undefined : { turn }) : item.marks}>
      {brief ? tippingWords(plan.figures, plan.rules, field) ?? step : <>{step} {turn !== undefined ? `The answer turns at ${percent(field === 'depositPct' ? Math.round(turn) : Math.round(turn * 10) / 10)}.` : 'No figure here turns the answer.'}</>}
    </PlanLever>
  );
};

const STATUS: { value: HomeTax['status']; label: string }[] = [
  { value: 'single', label: 'Single' },
  { value: 'joint', label: 'Married, filing jointly' },
  { value: 'head', label: 'Head of household' }
];
const RATES = [10, 12, 22, 24, 32, 35, 37].map((r) => ({ value: String(r), label: `${r}%` }));

const TaxFields: React.FC<{ plan: HomePlan; currency: string }> = ({ plan, currency }) => {
  const id = useId();
  const tax = plan.tax;
  if (!tax) return null;
  return (
    <div>
      <Checkbox checked={tax.on} onCheckedChange={(on) => plan.setTax({ on })} label="Count US income tax" description="Loan interest and property tax only help above the standard deduction, and for many homes they never get there." />
      <Collapse open={tax.on}>
        <div className="home-figures pt-3">
          <div>
            <label htmlFor={`${id}-status`} className={cn('block', WIDGET_LABEL)}>How you file</label>
            <Select id={`${id}-status`} wrapperClassName="mt-1" options={STATUS} value={tax.status} onChange={(e) => plan.setTax({ status: e.target.value as HomeTax['status'] })} />
            <div className={cn('mt-1', WIDGET_CAPTION)}><QuietLink href={STANDARD_URL}>Standard deduction for 2027</QuietLink>: {money(STANDARD_2027[tax.status], currency)}</div>
          </div>
          <div>
            <label htmlFor={`${id}-rate`} className={cn('block', WIDGET_LABEL)}>Your top federal rate</label>
            <Select id={`${id}-rate`} wrapperClassName="mt-1" options={RATES} value={String(tax.topRate)} onChange={(e) => plan.setTax({ topRate: Number(e.target.value) })} />
            <div className={cn('mt-1', WIDGET_CAPTION)}>Interest counts on up to $750,000 of the loan.</div>
          </div>
          <NumberField label="State income tax a year" value={tax.stateTax} unit="money" currency={currency} onCommit={(stateTax) => plan.setTax({ stateTax })} source="Counts together with property tax, up to a yearly limit. It is lower for incomes above about $510,000." />
          <NumberField label="Other deductions a year" value={tax.other} unit="money" currency={currency} onCommit={(other) => plan.setTax({ other })} source="Gifts to charity and the like." />
        </div>
      </Collapse>
    </div>
  );
};

const GROUPS: { title: string; fields: HomeField[] }[] = [
  { title: 'The loan', fields: ['years', 'extra', 'loanCoverPct'] },
  { title: 'Owning the home', fields: ['taxPct', 'insurance', 'upkeepPct', 'dues'] },
  { title: 'Moving in and out', fields: ['buyPct', 'sellPct'] },
  { title: 'The years ahead', fields: ['priceGrowth', 'rentGrowth', 'earn', 'costGrowth'] }
];

/** Every figure in the sum, to type exactly. */
const AllFigures: React.FC<{ d: RentOrBuyArtifact; plan: HomePlan }> = ({ d, plan }) => (
  <div className="flex flex-col gap-5 pt-4">
    {GROUPS.map((g) => (
      <section key={g.title} aria-label={g.title}>
        <h4 className={cn('m-0 mb-2', WIDGET_VALUE)}>{g.title}</h4>
        <div className="home-figures">{g.fields.map((f) => <PlanField key={f} plan={plan} field={f} currency={d.currency} note />)}</div>
      </section>
    ))}
    <TaxFields plan={plan} currency={d.currency} />
  </div>
);

/** Sets of figures side by side: another home, another rate, a longer stay. */
const Kept: React.FC<{ d: RentOrBuyArtifact; plan: HomePlan; run: HomeRun }> = ({ d, plan, run }) => {
  const rows = useMemo(() => plan.kept.map((k) => ({ k, run: runHome(k.figures, { compounding: plan.rules.compounding, ...(k.tax && d.tax ? { tax: { ...d.tax, ...plan.tax } } : {}) }) })), [plan.kept, plan.rules.compounding, plan.tax, d.tax]);
  if (!rows.length) return null;
  const stay = plan.figures.stay;
  const say = (r: HomeRun): string => {
    const { ahead } = r.years[stay - 1];
    return `${ahead >= 0 ? 'Buying' : 'Renting'} ${about(Math.abs(ahead), d.currency)} less`;
  };
  const line = (f: HomePlan['figures']): string => `${money(f.price, d.currency)}, ${percent(f.depositPct)} down at ${percent(f.rate)}`;
  return (
    <section aria-label="Kept to compare" className="min-w-0 overflow-x-auto">
      <table className="w-full border-separate border-spacing-0 text-start">
        <thead>
          <tr className={WIDGET_LABEL}>
            <th className="py-1 ps-0 pe-4 text-start font-normal">Kept to compare</th>
            <th className="py-1 pe-4 text-start font-normal">Ahead from</th>
            <th className="py-1 pe-4 text-start font-normal">After {yearsWords(stay)}</th>
            <th className="py-1 text-start font-normal"><span className="sr-only">Change</span></th>
          </tr>
        </thead>
        <tbody className={WIDGET_BODY}>
          <tr>
            <td className="border-t border-[var(--ds-hairline-soft)] py-2 ps-0 pe-4"><strong className="font-semibold">{line(plan.figures)}</strong><span className={cn('block', WIDGET_CAPTION)}>On the card now</span></td>
            <td className="border-t border-[var(--ds-hairline-soft)] py-2 pe-4 tabular-nums">{run.ahead ? `Year ${run.ahead}` : 'Never'}</td>
            <td className="border-t border-[var(--ds-hairline-soft)] py-2 pe-4 tabular-nums">{say(run)}</td>
            <td className="border-t border-[var(--ds-hairline-soft)]" />
          </tr>
          {rows.map(({ k, run: r }) => (
            <tr key={k.id}>
              <td className="border-t border-[var(--ds-hairline-soft)] py-2 ps-0 pe-4">{line(k.figures)}<span className={cn('block', WIDGET_CAPTION)}>Rent {fieldValue('rent', k.figures.rent, d.currency)}</span></td>
              <td className="border-t border-[var(--ds-hairline-soft)] py-2 pe-4 tabular-nums">{r.ahead ? `Year ${r.ahead}` : 'Never'}</td>
              <td className="border-t border-[var(--ds-hairline-soft)] py-2 pe-4 tabular-nums">{say(r)}</td>
              <td className="border-t border-[var(--ds-hairline-soft)] py-1">
                <span className="flex justify-end">
                  <Button size="sm" variant="ghost" onClick={() => plan.use(k)}>Use</Button>
                  <Button size="sm" variant="ghost" aria-label={`Remove ${line(k.figures)}`} onClick={() => plan.drop(k.id)}>Remove</Button>
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
};

/** Who published what, and what the sum leaves out. */
export const HomeNotes: React.FC<{ d: RentOrBuyArtifact; plan: HomePlan }> = ({ d, plan }) => (
  <div className={cn('flex flex-col gap-1', WIDGET_CAPTION, WIDGET_MEASURE)}>
    {d.missed?.map((m) => <p key={m.what} className="m-0">{m.what.charAt(0).toUpperCase()}{m.what.slice(1)} could not be read just now ({m.why}), so that figure is a guess.</p>)}
    <p className="m-0">
      An estimate from these figures, not advice. The loan rate is taken as fixed. {plan.tax ? `Income tax ${plan.tax.on ? 'is counted' : 'is not counted'}, and a gain above $250,000, or $500,000 for a couple, may be taxed on top.` : 'Income tax and any tax on a gain are not counted.'} Buying costs include leaving at the end.
    </p>
    <GlanceMeta
      items={[
        d.example ? 'Made-up sample figures' : null,
        d.past && !d.example ? <>Past prices: <QuietLink href={d.past.url}>Federal Housing Finance Agency, House Price Index</QuietLink>, {d.past.asOf}</> : null,
        d.rents && !d.example ? <>Rent benchmark: <QuietLink href={d.rents.url}>HUD USER, Fair Market Rents {d.rents.year}</QuietLink>. This product uses the HUD User Data API but is not endorsed or certified by HUD User</> : null,
        d.country === 'US' ? <QuietLink href="https://www.freddiemac.com/pmms">This week’s average US loan rates, at Freddie Mac</QuietLink> : null
      ]}
    />
  </div>
);

export const CompareView: React.FC<{ d: RentOrBuyArtifact; plan: HomePlan }> = ({ d, plan }) => {
  const run = useRun(plan);
  const { list, hold } = useDeciding(d, plan, 3);
  const [reading, setReading] = useState<number | null>(null);
  const read = useCallback((year: number | null) => setReading(year), []);
  const [all, setAll] = useWidgetView(`homes-all-${d.id}`, false);
  const allId = useId();
  const stay = plan.figures.stay;
  const example = exampleWords(plan);
  const answer = useAnswer(plan, run, d.currency);
  const top = list[0];
  const turns = top && !plan.needsRate ? tippingWords(plan.figures, plan.rules, top.pull.field) : null;
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h3 className={WIDGET_TITLE}>{answer.title}</h3>
        <p className={cn(WIDGET_LEAD, WIDGET_MEASURE, 'mt-0.5')} aria-live="polite">{answer.say} {example ?? turns}</p>
      </div>
      <div className="home-main">
        {(['price', 'rent', 'depositPct', 'rate'] as const).map((f) => <PlanField key={f} plan={plan} field={f} currency={d.currency} />)}
      </div>
      <figure className="m-0">
        <figcaption className={cn('mb-1', WIDGET_LABEL)}>What each costs a month on average, by the year you leave{d.currency === 'USD' ? '' : `, in ${d.currency}`}. Shaded: buying costs less.</figcaption>
        <PathsPlot run={run} stay={stay} currency={d.currency} height={216} onRead={read}>
          {(inset) => <StaySlider plan={plan} inset={inset} />}
        </PathsPlot>
      </figure>
      <div className="home-halves">
        <div className="min-w-0">
          <Breakdown year={run.years[(reading ?? stay) - 1]} currency={d.currency} />
          <p className={cn('m-0 mt-3', WIDGET_CAPTION)}>
            On the day you need {money(run.upfront, d.currency)}: {money(run.deposit, d.currency)} down and {money(run.upfront - run.deposit, d.currency)} of fees. Then {money(run.first.total, d.currency)} a month at first, of which {money(run.first.payment, d.currency)} is the loan.
          </p>
        </div>
        <div className="min-w-0" {...hold}>
          <h4 className={cn('m-0', WIDGET_VALUE)}>What decides it</h4>
          <p className={cn('m-0 mt-0.5', WIDGET_LABEL)}>The three guesses that move the answer most. A mark shows where it turns.</p>
          <div className="mt-3 flex flex-col gap-5">
            {list.map((item) => (
              <div key={item.pull.field}>
                <LeverRow plan={plan} item={item} run={run} currency={d.currency} />
                {item.past ? <p className={cn('m-0 mt-1', WIDGET_CAPTION)}>{item.past} Each is a tick over the line.</p> : null}
              </div>
            ))}
          </div>
        </div>
      </div>
      <Kept d={d} plan={plan} run={run} />
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="outline" aria-expanded={all} aria-controls={allId} onClick={() => setAll(!all)}>{all ? 'Hide the other figures' : 'Change every figure'}</Button>
          {plan.kept.length < MOST_KEPT ? <Button size="sm" variant="ghost" onClick={plan.keep}>Keep these to compare</Button> : null}
          {plan.changed ? <Button size="sm" variant="ghost" onClick={plan.reset}>Start over</Button> : null}
        </div>
        <Collapse open={all} id={allId}><AllFigures d={d} plan={plan} /></Collapse>
      </div>
      <HomeNotes d={d} plan={plan} />
    </div>
  );
};
