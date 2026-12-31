import React from 'react';
import type { RentOrBuyArtifact } from '../../../apiTypes';
import { needsRate, yearsWords } from '../../../shared/homes/words';
import { cn } from '../../../lib/utils';
import { Button } from '../../ds/Button';
import { Segmented } from '../../ds/Segmented';
import { WIDGET_CAPTION, WIDGET_LABEL, WIDGET_LEAD, WIDGET_TITLE } from '../studioDesign';
import { GlanceMeta, Surface, SurfaceBody, useCardFrame, useCompact } from './kit';
import { AffordView, affordSay, affordTitle, MoneyLever, MonthBar, useAffordable } from './homes/AffordView';
import { CompareView, exampleWords, LeverRow, StaySlider, useAnswer, useDeciding, useRun } from './homes/CompareView';
import { PlanLever } from './homes/Figures';
import { extraReach, LoanBars, LoanKey, loanSay, loanTitle, LoanView, useLoan } from './homes/LoanView';
import { PathsPlot } from './homes/PathsPlot';
import { usePlan, type HomePlan, type HomeView } from './homes/usePlan';
import './homes/homes.css';

// Rent or buy, what a monthly figure pays for, and the loan on its own: three questions on one set of figures.
//  - compact: the answer in a sentence, the picture, how long you stay and the one assumption that matters most.
//  - detailed: every year in parts, the three assumptions that decide it with the point where the answer turns, and
//    every figure to type.
// The sums are shared/homes/rentOrBuy.ts, run again in the page for every move, with nothing asked of a server.

const VIEWS: { value: HomeView; label: string }[] = [
  { value: 'compare', label: 'Rent or buy' },
  { value: 'afford', label: 'What I can afford' },
  { value: 'loan', label: 'The loan' }
];

export const RentOrBuyCard: React.FC<{ data: RentOrBuyArtifact }> = ({ data: d }) => {
  const compact = useCompact();
  const plan = usePlan(d);
  const view = d.loanOnly ? 'loan' : plan.view;
  if (compact) {
    const Glance = view === 'afford' ? AffordGlance : view === 'loan' ? LoanGlance : CompareGlance;
    return (
      <Surface tone="plain">
        <SurfaceBody className="pt-[var(--widget-pad)]"><div className="glance"><Glance d={d} plan={plan} /></div></SurfaceBody>
      </Surface>
    );
  }
  return (
    <Surface>
      <SurfaceBody className="pt-[var(--widget-pad)]">
        <div className="glance">
          {d.loanOnly ? null : (
            <div className="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
              <Segmented size="sm" label="What to work out" value={view} onChange={plan.setView} options={VIEWS} />
              {d.place ?? d.countryName ? <span className={WIDGET_LABEL}>{d.place ?? d.countryName}, {d.currency}</span> : null}
            </div>
          )}
          {view === 'afford' ? <AffordView d={d} plan={plan} /> : view === 'loan' ? <LoanView d={d} plan={plan} /> : <CompareView d={d} plan={plan} />}
        </div>
      </SurfaceBody>
    </Surface>
  );
};

type GlanceProps = { d: RentOrBuyArtifact; plan: HomePlan };

/** The last line of a glance: whose figures these are, and the way to the rest. */
const Foot: React.FC<{ items: React.ReactNode[]; more: string }> = ({ items, more }) => {
  const { showAll } = useCardFrame();
  return (
    <div className="mt-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
      <GlanceMeta items={items} />
      {showAll ? <Button size="sm" variant="ghost" className="-mx-3" onClick={showAll}>{more}</Button> : null}
    </div>
  );
};

const guesses = (d: RentOrBuyArtifact, plan: HomePlan): string => {
  const theirs = (['price', 'rent', 'depositPct', 'rate', 'stay'] as const).filter((f) => plan.from(f).from === 'person').length;
  return theirs === 5 ? 'Your figures' : theirs ? 'Your figures, and guesses to change' : 'Starting guesses to change';
};

const CompareGlance: React.FC<GlanceProps> = ({ d, plan }) => {
  const run = useRun(plan);
  const { list, hold } = useDeciding(d, plan, 1);
  const stay = plan.figures.stay;
  const answer = useAnswer(plan, run, d.currency);
  // Until the price, the rent and a rate that means something are theirs, those come before any guess about the years ahead.
  const yours = [...(['price', 'rent'] as const).filter((f) => d.from?.[f]?.from === 'guess'), ...(needsRate(d.country, d.from?.rate) ? (['rate'] as const) : [])];
  return (
    <>
      <div className="home-glance">
        <div className="min-w-0">
          <h3 className={WIDGET_TITLE}>{answer.title}</h3>
          <p className={cn(WIDGET_LEAD, 'mt-0.5')} aria-live="polite">{exampleWords(plan) ?? answer.say}</p>
        </div>
        <div data-part="plot" className="min-w-0">
          <p className={cn('m-0 mb-0.5', WIDGET_CAPTION)}>Cost a month on average, by the year you leave</p>
          <PathsPlot run={run} stay={stay} currency={d.currency} height={128}>{(inset) => <StaySlider plan={plan} inset={inset} />}</PathsPlot>
        </div>
        {yours.length ? (
          <div className="flex min-w-0 flex-col gap-3">{yours.map((f) => <PlanLever key={f} plan={plan} field={f} currency={d.currency} />)}</div>
        ) : (
          <div className="min-w-0" {...hold}>{list.map((item) => <LeverRow key={item.pull.field} plan={plan} item={item} run={run} currency={d.currency} brief />)}</div>
        )}
      </div>
      <Foot items={[guesses(d, plan), 'An estimate, not advice']} more="Every year and figure" />
    </>
  );
};

const AffordGlance: React.FC<GlanceProps> = ({ d, plan }) => {
  const a = useAffordable(plan);
  return (
    <>
      <div className="home-glance">
        <div className="min-w-0">
          <h3 className={WIDGET_TITLE}>{affordTitle(a, plan, d.currency)}</h3>
          <p className={cn(WIDGET_LEAD, 'mt-0.5')} aria-live="polite">{affordSay(a, plan, d.currency)}</p>
        </div>
        <div data-part="plot" className="flex min-w-0 flex-col gap-3">
          <MoneyLever plan={plan} field="monthly" start={d.monthly} currency={d.currency} />
          <MoneyLever plan={plan} field="cash" start={d.cash} currency={d.currency} />
          <PlanLever plan={plan} field="rate" currency={d.currency} />
        </div>
        {a ? <MonthBar a={a} currency={d.currency} /> : null}
      </div>
      <Foot items={[`Over ${yearsWords(plan.figures.years)}`, 'An estimate, not an offer']} more="Other rates, lengths and costs" />
    </>
  );
};

const LoanGlance: React.FC<GlanceProps> = ({ d, plan }) => {
  const l = useLoan(plan);
  return (
    <>
      <div className="home-glance">
        <div className="min-w-0">
          <h3 className={WIDGET_TITLE}>{loanTitle(l, d.currency)}</h3>
          <p className={cn(WIDGET_LEAD, 'mt-0.5')} aria-live="polite">{loanSay(l, plan, d.currency)}</p>
        </div>
        {l.loan > 0 ? <div data-part="plot" className="min-w-0"><LoanKey /><div className="home-plot mt-1"><LoanBars l={l} currency={d.currency} height={112} /></div></div> : null}
        <PlanLever plan={plan} field="extra" currency={d.currency} range={extraReach(l, plan.figures.extra)} />
      </div>
      <Foot items={[`Fixed at ${plan.figures.rate}%`, 'Tax and insurance come on top']} more="Rate, length and every year" />
    </>
  );
};
