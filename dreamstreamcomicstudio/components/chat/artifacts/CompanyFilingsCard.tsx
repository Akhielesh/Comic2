import React, { useMemo, useState } from 'react';
import type { CompanyFact, CompanyFactPoint, CompanyFiling, CompanyFilingsArtifact } from '../../../apiTypes';
import { cn } from '../../../lib/utils';
import { yearChange } from '../../../shared/companyFigures';
import { Segmented } from '../../ds/Segmented';
import { FOCUS_RING, RADIUS_CONTROL, TRANSITION, WIDGET_BODY, WIDGET_CAPTION, WIDGET_FIGURE_LG, WIDGET_LABEL, WIDGET_VALUE, WRAP_TEXT } from '../studioDesign';
import { Glance, GlanceMeta, Sparkline, Surface, SurfaceBody, SurfaceTitle, SymbolLogo, compactNumber, formatPercent, parseDate, useCompact, useWidgetView } from './kit';
import { QuietLink, StampLine, useStamp } from './MarketParts';
import { dayText, quoteText } from './marketWords';
import { NextSteps, Part } from './markets/parts';
import { PeriodBars } from './markets/PeriodBars';

// What a company itself reported to the SEC: its figures over the years and quarters, and the filings they are in.
//  - compact: sales and what is left of them in a sentence, the years as columns with the profit filled in, and the
//    latest filing.
//  - detailed: one figure at a time as columns, by year or by quarter. A column says which filing it comes from. The other
//    figures stand beside it as rows, one press away, with every period in a table, then the filings by day.
// Every number links to its filing. Nothing here is an estimate. How far a figure moved in a year is worked out by the
// same code as the answer's own words (shared/companyFigures.ts); figures per share come here in today's shares already.

type Every = 'year' | 'quarter';

const finite = (n: number | undefined): n is number => typeof n === 'number' && Number.isFinite(n);

/** "$416.16B", "$6.43", "14.94B shares". */
export const factText = (value: number, unit: string): string => {
  if (unit === 'shares') return `${compactNumber(value)} shares`;
  const money = /^([A-Z]{3})(\/shares)?$/.exec(unit);
  if (!money) return compactNumber(value);
  if (money[2]) return quoteText(value, money[1]);
  if (Math.abs(value) < 1000) return quoteText(value, money[1]);
  // "$262M", not "$262.0M", and "$436.5B", not "$436.50B".
  const size = compactNumber(Math.abs(value)).replace(/(\.\d*?)0+(?=[A-Z]$)/, '$1').replace(/\.(?=[A-Z]$)/, '');
  const sign = quoteText(0, money[1]).replace(/[\d.,\s\u00A0]/g, '');
  return `${value < 0 ? '-' : ''}${sign}${sign.length > 2 ? ' ' : ''}${size}`;
};

const linesOf = (fact: CompanyFact, every: Every): CompanyFactPoint[] => (every === 'quarter' && fact.quarterly.length > 1 ? fact.quarterly : fact.annual).filter((p) => finite(p.value));
const shortLabel = (label: string): string => label.replace(/^(Year|Quarter) to /, '');
const factOf = (facts: readonly CompanyFact[], key: CompanyFact['key']): CompanyFact | undefined => facts.find((f) => f.key === key);
const lastOf = (fact: CompanyFact | undefined): CompanyFactPoint | undefined => (fact ? linesOf(fact, 'year').at(-1) : undefined);

/** "Sales were $416.16B in the year to Sep 2026, up 6.4%. Of every dollar, 27 cents were profit." */
export const reportSentence = (facts: readonly CompanyFact[]): string => {
  const sales = factOf(facts, 'revenue');
  const point = lastOf(sales);
  if (!sales || !point) return '';
  const points = linesOf(sales, 'year');
  const by = yearChange(points, points.length - 1);
  const moved = by === undefined ? '' : Math.abs(by) < 0.05 ? ', the same as the year before' : `, ${by > 0 ? 'up' : 'down'} ${Math.abs(by).toFixed(1)}%`;
  const profit = lastOf(factOf(facts, 'net_income'));
  const kept = profit && profit.end === point.end && point.value > 0 ? (profit.value < 0 ? ` It lost ${factText(-profit.value, sales.unit)}.` : ` ${Math.round((profit.value / point.value) * 100)}% of that was profit.`) : '';
  return `Sales were ${factText(point.value, sales.unit)} in the ${point.label.charAt(0).toLowerCase()}${point.label.slice(1)}${moved}.${kept}`;
};

/** "2026" for a year, "Jun 2026" for a quarter. */
const under = (p: CompanyFactPoint, every: Every): string => (every === 'year' ? p.end.slice(0, 4) : parseDate(p.end).toLocaleDateString(undefined, { month: 'short', year: '2-digit' }));
const shortFact = (value: number, unit: string): string => factText(value, unit).replace(' shares', '');

const FilingLine: React.FC<{ filing: CompanyFiling }> = ({ filing }) => (
  <>
    <QuietLink href={filing.url} className="text-[var(--ds-ink)]">{filing.what}</QuietLink>
    {filing.about?.length ? `: ${filing.about.join(', ')}` : ''}
  </>
);

/** Another figure of the same company, one press away. */
const FigureRow: React.FC<{ fact: CompanyFact; every: Every; on: boolean; onPick: () => void }> = ({ fact, every, on, onPick }) => {
  const points = linesOf(fact, every);
  const last = points[points.length - 1];
  const change = last ? yearChange(points, points.length - 1) : undefined;
  if (!last) return null;
  return (
    <button type="button" aria-pressed={on} onClick={onPick} className={cn(RADIUS_CONTROL, TRANSITION, 'can-hover:hover:bg-[var(--ds-hover)] can-hover:hover:shadow-[-6px_0_0_var(--ds-hover),6px_0_0_var(--ds-hover)]', FOCUS_RING, on && 'bg-[var(--ds-hover)] shadow-[-6px_0_0_var(--ds-hover),6px_0_0_var(--ds-hover)]')}>
      <span className="min-w-0 text-start">
        <span className={cn('block', WIDGET_BODY, on && 'font-semibold')}>{fact.label}</span>
        <span className={cn('block', WIDGET_CAPTION)}>{shortLabel(last.label)}</span>
      </span>
      <span aria-hidden="true">{points.length > 1 ? <Sparkline values={points.map((p) => p.value)} color="var(--ds-ink)" height={24} fill={false} endDot /> : null}</span>
      <span className="text-end tabular-nums">
        <span className={cn('block', WIDGET_VALUE)}>{shortFact(last.value, fact.unit)}</span>
        {/* A rise in debt or in shares is not good news, so the change has a sign and no colour. */}
        <span className={cn('block', WIDGET_CAPTION)}>{change === undefined ? '' : formatPercent(change, 1)}</span>
      </span>
    </button>
  );
};

export const CompanyFilingsCard: React.FC<{ data: CompanyFilingsArtifact }> = ({ data }) => {
  const compact = useCompact();
  const stamp = useStamp(data.stamp);
  const [key, setKey] = useWidgetView<string>('figure', 'revenue');
  const [every, setEvery] = useWidgetView<Every>('every', 'year');
  const [picked, setPicked] = useState<string | null>(null);
  const facts = useMemo(() => (data.facts ?? []).filter((f) => linesOf(f, 'year').length || linesOf(f, 'quarter').length), [data.facts]);
  const filings = data.filings ?? [];
  if (!facts.length && !filings.length) return null;

  const say = reportSentence(facts);
  const latest = filings[0];
  const sales = factOf(facts, 'revenue');
  const profit = factOf(facts, 'net_income');
  const profitAt = (p: CompanyFactPoint, by: Every): number | undefined => (profit ? linesOf(profit, by).find((x) => x.end === p.end)?.value : undefined);
  const head = (
    <span className="flex items-center gap-2">
      {data.symbol ? <span aria-hidden="true" className="flex"><SymbolLogo symbol={data.symbol} name={data.name} size={compact ? 20 : 28} /></span> : null}
      <span className={WRAP_TEXT}>{data.name}</span>
    </span>
  );

  if (compact) {
    const lead = sales ?? facts[0];
    const years = lead ? linesOf(lead, 'year').slice(-5) : [];
    const share = lead === sales && years.some((p) => (profitAt(p, 'year') ?? 0) > 0);
    return (
      <Surface tone="plain">
        <SurfaceBody className="pt-[var(--widget-pad)]">
          <Glance>
            <div className="mk-quote">
              <div className="min-w-0">
                <SurfaceTitle>{head}</SurfaceTitle>
                {say ? <p className={cn('m-0 mt-0.5', WIDGET_BODY)}>{say}</p> : null}
                {latest ? <p className={cn('m-0 mt-0.5', say ? WIDGET_LABEL : WIDGET_BODY)}>Latest filing: <FilingLine filing={latest} />, {dayText(latest.filed)}.</p> : null}
                <GlanceMeta items={[data.symbol, ...stamp]} className="mt-1" />
              </div>
              {years.length > 1 && lead ? (
                <div className="min-w-0">
                  <PeriodBars tall="4.5rem" label={`${lead.label} by year`} bars={years.map((p) => ({ id: p.end, label: under(p, 'year'), value: p.value, text: shortFact(p.value, lead.unit), name: `${p.label} ${factText(p.value, lead.unit)}`, ...(share ? { part: profitAt(p, 'year') } : {}) }))} />
                  <p className={cn('m-0 mt-0.5', WIDGET_CAPTION)}>{share ? 'Sales by year, the lower part is profit' : `${lead.label} by year`}</p>
                </div>
              ) : null}
            </div>
          </Glance>
        </SurfaceBody>
      </Surface>
    );
  }

  const fact = facts.find((f) => f.key === key) ?? facts[0];
  const hasQuarters = Boolean(fact && fact.quarterly.length > 1);
  const by: Every = every === 'quarter' && hasQuarters ? 'quarter' : 'year';
  const all = fact ? linesOf(fact, by) : [];
  const points = all.slice(by === 'quarter' ? -8 : -10);
  const chosen = points.find((p) => p.end === picked) ?? points[points.length - 1];
  const change = chosen ? yearChange(all, all.indexOf(chosen)) : undefined;
  const ofSales = (p: CompanyFactPoint): string => {
    const sold = fact && fact !== sales && sales && /income|cash_flow/.test(fact.key) ? linesOf(sales, by).find((x) => x.end === p.end)?.value : undefined;
    return sold && sold > 0 ? `${Math.round((p.value / sold) * 100)}%` : '';
  };
  const withShare = points.some((p) => ofSales(p));
  const drawPart = fact === sales && points.some((p) => (profitAt(p, by) ?? 0) > 0);
  const source = (p: CompanyFactPoint) => (p.url ? <QuietLink href={p.url}>{p.form ? `in the ${p.form}` : 'in its filing'}</QuietLink> : p.form ? `in the ${p.form}` : '');

  return (
    <Surface
      header={<><SurfaceTitle>{head}</SurfaceTitle><GlanceMeta items={[data.symbol, data.exchange, data.industry]} /></>}
      footer={<StampLine stamp={data.stamp} more={[<QuietLink key="page" href={data.pageUrl}>All filings at the SEC</QuietLink>]} />}
    >
      <SurfaceBody className="flex flex-col gap-6">
        {say ? <p className={cn('m-0', WIDGET_BODY)}>{say}</p> : null}

        {fact && chosen ? (
          <div>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div aria-live="polite">
                <h4 className={cn('m-0', WIDGET_LABEL)}>{fact.label}</h4>
                <p className="m-0 flex flex-wrap items-baseline gap-x-2.5">
                  <span className={cn(WIDGET_FIGURE_LG, 'tabular-nums')}>{factText(chosen.value, fact.unit)}</span>
                  <span className={WIDGET_BODY}>{[chosen.label, change === undefined ? '' : `${formatPercent(change, 1)} on a year before`, ofSales(chosen) ? `${ofSales(chosen)} of sales` : ''].filter(Boolean).join(', ')}</span>
                </p>
              </div>
              {hasQuarters ? <Segmented<Every> size="sm" label="Period" value={by} onChange={(v) => { setPicked(null); setEvery(v); }} options={[{ value: 'year', label: 'Years' }, { value: 'quarter', label: 'Quarters' }]} /> : null}
            </div>
            {points.length > 1 ? (
              <div className="mt-3">
                <PeriodBars
                  label={`${fact.label}, ${data.name}`} on={picked} onPick={(end) => setPicked((p) => (p === end ? null : end))}
                  bars={points.map((p) => ({ id: p.end, label: under(p, by), value: p.value, text: shortFact(p.value, fact.unit), name: `${p.label}, ${factText(p.value, fact.unit)}`, ...(drawPart ? { part: profitAt(p, by) } : {}) }))}
                />
                {drawPart ? <p className={cn('m-0 mt-1', WIDGET_CAPTION)}>The lower part is profit.</p> : null}
              </div>
            ) : null}
          </div>
        ) : null}

        {fact ? (
          <Glance>
            <div className="mk-split">
              {facts.length > 1 ? (
                <Part title="Figures">
                  <div className="mk-reads">{facts.map((f) => <FigureRow key={f.key} fact={f} every={by} on={f === fact} onPick={() => { setPicked(null); setKey(f.key); }} />)}</div>
                </Part>
              ) : null}
              <Part title="Where each figure comes from">
                <table className={cn('mk-table tabular-nums', WIDGET_BODY)}>
                  <thead className={WIDGET_CAPTION}><tr><th scope="col">{by === 'year' ? 'Year to' : 'Quarter to'}</th><th scope="col">{fact.label}</th>{withShare ? <th scope="col">Of sales</th> : null}<th scope="col">Filing</th></tr></thead>
                  <tbody>
                    {[...points].reverse().map((p) => (
                      <tr key={p.end} data-on={p === chosen && picked ? '' : undefined}>
                        <th scope="row">{shortLabel(p.label)}{p.workedOut ? '*' : ''}</th>
                        <td className="font-semibold">{shortFact(p.value, fact.unit)}</td>
                        {withShare ? <td>{ofSales(p)}</td> : null}
                        <td className={WIDGET_LABEL}>{source(p)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {points.some((p) => p.workedOut) ? <p className={cn('m-0 mt-1', WIDGET_CAPTION)}>* Worked out: the year less its first nine months.</p> : null}
              </Part>
            </div>
          </Glance>
        ) : null}

        {filings.length ? (
          <Part title="Latest filings">
            <Glance>
              <div className="mk-when">
                {filings.map((f, i) => (
                  <React.Fragment key={`${f.url}:${i}`}>
                    <div data-when="" data-past="" data-last={i === filings.length - 1 || undefined}><span className={cn('block', WIDGET_LABEL)}>{dayText(f.filed)}</span></div>
                    <div className="min-w-0 py-2.5">
                      <p className={cn('m-0', WIDGET_BODY)}><FilingLine filing={f} /></p>
                      <p className={cn('m-0', WIDGET_CAPTION)}>{[f.form, f.period ? `for the period to ${dayText(f.period)}` : ''].filter(Boolean).join(', ')}</p>
                    </div>
                  </React.Fragment>
                ))}
              </div>
            </Glance>
          </Part>
        ) : null}
        <NextSteps
          steps={[
            data.symbol && { label: 'The share price', icon: 'chart-line', ask: `How is ${data.name} (${data.symbol}) trading?` },
            latest && { label: 'What the latest filing says', icon: 'file-text', ask: `What does the latest filing of ${data.name} say? It is the ${latest.what.toLowerCase()} of ${dayText(latest.filed)}.` }
          ]}
        />
      </SurfaceBody>
    </Surface>
  );
};
