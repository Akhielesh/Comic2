import React, { useEffect, useMemo, useState } from 'react';
import type { DebtClockArtifact } from '../../../apiTypes';
import { cn } from '../../../lib/utils';
import { Segmented } from '../../ds/Segmented';
import { WIDGET_BODY, WIDGET_CAPTION, WIDGET_FIGURE, WIDGET_FIGURE_LG } from '../studioDesign';
import { FactList, Glance, GlanceMeta, LinkGroup, Surface, SurfaceBody, SurfaceTitle, useCompact, useWidgetView } from './kit';
import { QuietLink } from './MarketParts';
import { dayText } from './marketWords';
import { debtNow, grewInYear, halfOf, perYear } from './markets/debt';
import { bigWords } from './markets/model';
import { MoveRows, NextSteps, Part, finite } from './markets/parts';
import { TrailChart } from './markets/TrailChart';

// What the US government owes. The Treasury publishes one figure per working day; between two of them the card counts on
// at the average pace of the past year, and says that this is an estimate.
//  - compact: the count, the published figure it starts from, what a year added, and the year as a line.
//  - detailed: the same with the pace in amounts one can picture, the past year or the past decades, who it is owed to,
//    what each year added, and the average interest.
// The count stands still for a reader who asked for less movement, and in a tab nobody looks at.

const dollars = (n: number): string => `$${Math.round(n).toLocaleString('en-US')}`;
const big = (n: number): string => bigWords(n, '$');
const grew = (n: number): string => `${n < 0 ? 'fell' : 'grew'} by ${big(Math.abs(n))}`;

const stands = (): boolean => Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

const useSeconds = (on: boolean): number => {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!on || stands()) return;
    const id = setInterval(() => { if (!document.hidden) setNow(Date.now()); }, 1000);
    return () => clearInterval(id);
  }, [on]);
  return now;
};

/** The count itself, alone in its own part: only these digits are drawn again each second. */
const Count: React.FC<{ data: DebtClockArtifact; perSecond: number; size: string }> = ({ data, perSecond, size }) => {
  const now = useSeconds(perSecond !== 0);
  return (
    <p className="m-0">
      <span className="sr-only">{`${big(data.amount)}, published for ${dayText(data.asOf)}`}</span>
      <span aria-hidden="true" dir="ltr" className={cn('inline-block tabular-nums', size)}>{dollars(debtNow(data.amount, perSecond, data.asOf, now))}</span>
    </p>
  );
};

/** What was added while the card has been in view. */
const Since: React.FC<{ perSecond: number }> = ({ perSecond }) => {
  const [from] = useState(() => Date.now());
  const now = useSeconds(true);
  const seconds = Math.round((now - from) / 1000);
  return <>{seconds > 0 ? `${big(perSecond * seconds)} in ${seconds < 60 ? `${seconds} s` : `${Math.floor(seconds / 60)} min`}` : 'just opened'}</>;
};

export const DebtClock: React.FC<{ data: DebtClockArtifact }> = ({ data }) => {
  const compact = useCompact();
  const [chosen, setSpan] = useWidgetView<'year' | 'long'>('span', 'year');
  const perSecond = finite(data.perSecond) ? data.perSecond : 0;
  const history = useMemo(() => (data.history ?? []).filter((d) => finite(d.amount)), [data.history]);
  const years = useMemo(() => (data.years ?? []).filter((d) => finite(d.amount)), [data.years]);
  if (!finite(data.amount)) return null;

  const title = data.label ?? 'US national debt';
  const inYear = grewInYear(history);
  const lastDay = data.previous && finite(data.previous.amount) ? data.amount - data.previous.amount : undefined;
  // Older cards name the pace inside the source's words. The name is what comes before it.
  const source = (data.source ?? 'US Treasury').split('. ')[0];
  const published = perSecond !== 0 ? `The last published figure is ${big(data.amount)}, for ${dayText(data.asOf)}.` : `Published for ${dayText(data.asOf)}.`;
  const say = [published, inYear ? `It ${grew(inYear.by)} in a year.` : lastDay ? `It ${grew(lastDay)} since ${dayText(data.previous!.date)}.` : ''].filter(Boolean).join(' ');
  const meta = [perSecond !== 0 ? 'Counting on is an estimate at last year\'s pace' : null, <QuietLink key="who" href={data.url}>{source}</QuietLink>];

  if (compact) {
    return (
      <Surface tone="plain">
        <SurfaceBody className="pt-[var(--widget-pad)]">
          <Glance>
            <div className="mk-quote">
              <div className="min-w-0">
                <SurfaceTitle>{title}</SurfaceTitle>
                <Count data={data} perSecond={perSecond} size={WIDGET_FIGURE} />
                <p className={cn('m-0 mt-0.5', WIDGET_BODY)}>{say}</p>
                <GlanceMeta items={meta} className="mt-1" />
              </div>
              {history.length > 2 ? <TrailChart small area height={84} name={`${title}, past year`} dates={history.map((h) => h.date)} range="1Y" lines={[{ id: 'debt', name: 'Debt', color: 'var(--ds-ink)', values: history.map((h) => h.amount) }]} format={big} /> : null}
            </div>
          </Glance>
        </SurfaceBody>
      </Surface>
    );
  }

  const long = [...years, { date: data.asOf.slice(0, 10), amount: data.amount }];
  const spans = [...(history.length > 2 ? ['year' as const] : []), ...(years.length > 2 ? ['long' as const] : [])];
  const span = spans.includes(chosen) ? chosen : spans[0];
  const line = span === 'long' ? long : history;
  const added = perYear(years).slice(-8);
  const half = halfOf(years, data.amount);
  const [open, own] = [data.heldByPublic, data.heldByGovernment];
  const interest = data.averageRate && finite(data.averageRate.percent) ? data.averageRate : undefined;
  return (
    <Surface header={<SurfaceTitle>{title}</SurfaceTitle>} footer={<GlanceMeta items={meta} />}>
      <SurfaceBody className="flex flex-col gap-6">
        <div>
          <Count data={data} perSecond={perSecond} size={WIDGET_FIGURE_LG} />
          <p className={cn('m-0 mt-0.5', WIDGET_BODY)}>{`${say}${half ? ` It was half of this in ${half.slice(0, 4)}.` : ''}`}</p>
          {perSecond !== 0 ? (
            <FactList className="mt-3" facts={[
              { label: 'A second', value: big(perSecond) }, { label: 'An hour', value: big(perSecond * 3600) }, { label: 'A day', value: big(perSecond * 86_400) },
              ...(stands() ? [] : [{ label: 'While you look', value: <Since perSecond={perSecond} /> }])
            ]} />
          ) : null}
        </div>

        {span ? (
          <Part title={span === 'long' ? `Since ${long[0].date.slice(0, 4)}` : 'The past year'} aside={spans.length > 1 ? <Segmented<'year' | 'long'> size="sm" label="Time range" value={span} onChange={setSpan} options={[{ value: 'year', label: 'Past year' }, { value: 'long', label: `Since ${years[0].date.slice(0, 4)}` }]} /> : undefined}>
            <TrailChart
              key={span} area name={`${title}, ${span === 'long' ? 'by year' : 'past year'}`} dates={line.map((h) => h.date)} range={span === 'long' ? 'MAX' : '1Y'} zero={span === 'long'}
              lines={[{ id: 'debt', name: 'Debt', color: 'var(--ds-ink)', values: line.map((h) => h.amount) }]} format={big} formatTick={(n) => (n === 0 ? '$0' : `$${(n / 1e12).toFixed(span === 'long' ? 0 : 1)}T`)} height={184} aspect={0.3} maxHeight={280}
            />
            <p className={cn('m-0', WIDGET_CAPTION)}>{span === 'long' ? 'At the end of each fiscal year, September 30, and the newest figure. T is a trillion.' : 'The scale does not start at zero, so that the days can be told apart. T is a trillion.'}</p>
          </Part>
        ) : null}

        {added.length || finite(open) || interest ? (
          <Glance>
            <div className="mk-split">
              {added.length ? (
                <Part title="What each fiscal year added">
                  <MoveRows rows={[...added].reverse().map((y) => ({ id: y.year, name: y.year, value: y.by, plain: true, text: big(y.by) }))} />
                </Part>
              ) : null}
              {finite(open) || interest ? (
                <div className="flex flex-col gap-5">
                  {finite(open) && finite(own) ? (
                    <Part title="Who it is owed to">
                      <LinkGroup><MoveRows to={data.amount} rows={[{ id: 'public', name: 'Investors and others', value: open, plain: true, text: big(open), detail: `${Math.round((open / data.amount) * 100)}% of it: people, funds, banks and other countries` }, { id: 'own', name: 'Its own funds', value: own, plain: true, text: big(own), detail: `${Math.round((own / data.amount) * 100)}% of it: mostly the funds behind pensions` }]} /></LinkGroup>
                    </Part>
                  ) : null}
                  {interest ? (
                    <Part title="What it costs">
                      <p className={cn('m-0', WIDGET_BODY)}>{`The average interest is ${interest.percent.toFixed(2)}% a year, for ${dayText(interest.date)}. On the whole debt that would be about ${big((data.amount * interest.percent) / 100)} a year.`}</p>
                      <p className={cn('m-0 mt-0.5', WIDGET_CAPTION)}>The second figure is worked out here, not published.</p>
                    </Part>
                  ) : null}
                </div>
              ) : null}
            </div>
          </Glance>
        ) : null}
        <NextSteps steps={[{ label: 'What the US spends it on', icon: 'chart-pie', ask: 'What does the US government spend its money on?' }, { label: 'Treasury yields', icon: 'chart-line', ask: 'Show me the US Treasury yield curve' }]} />
      </SurfaceBody>
    </Surface>
  );
};
