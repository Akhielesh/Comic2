import React, { useMemo, useState } from 'react';
import type { MarketSentimentArtifact, SentimentGauge, StockRange } from '../../../apiTypes';
import { cn } from '../../../lib/utils';
import { INK, WIDGET_BODY, WIDGET_CAPTION, WIDGET_CAPTION_SIZE, WIDGET_FIGURE, WIDGET_FIGURE_LG, WIDGET_LABEL } from '../studioDesign';
import { Glance, GlanceMeta, LinkGroup, Sparkline, Surface, SurfaceBody, SurfaceTitle, timeLabel, useCompact, useLinked, useWidgetView } from './kit';
import { QuietLink, useStamp } from './MarketParts';
import { dayText } from './marketWords';
import { BANDS, bandOf, bandShares, fromWhere, ratingOf } from './markets/moodWords';
import { MoveRows, NextSteps, Part, RangeMoves, finite } from './markets/parts';
import { TrailChart } from './markets/TrailChart';

// How nervous or confident a market is: a figure from 0 (the most fear) to 100 (the most greed) that somebody publishes
// once a day.
//  - compact: the figure and its word, where it came from, and the scale with the earlier readings still on it.
//  - detailed: the year read day by day, how much of it was spent in fear or greed, and what the figure is made of.
// It describes a day. The card never says what prices do next.

const marketName = (g: SentimentGauge): string => (g.market === 'crypto' ? 'Crypto' : 'US stocks');
const isScore = (g: SentimentGauge): boolean => finite(g?.score);

const Earlier: React.FC<{ id: string; score: number }> = ({ id, score }) => {
  const link = useLinked(id);
  return <span {...link.bind} data-on={link.on || undefined} className="mk-mood-dot size-2.5 border-2 border-[var(--ds-ink)] bg-[var(--widget-ground,var(--ds-canvas))]" style={{ left: `${score}%`, zIndex: 1 }} />;
};
const EarlierWords: React.FC<{ id: string; label: string; score: number }> = ({ id, label, score }) => {
  const link = useLinked(id);
  return <span {...link.bind} className={cn('tabular-nums', link.on && INK)}>{`${label} ${Math.round(score)}`}</span>;
};

/** The scale: five bands, the readings before as rings, a line from the oldest of them to now. */
const MoodScale: React.FC<{ gauge: SentimentGauge; at?: number }> = ({ gauge, at }) => {
  const now = at ?? gauge.score;
  const band = bandOf(now);
  const before = at === undefined ? (gauge.previous ?? []).filter((p) => finite(p.score)) : [];
  const first = before[before.length - 1]?.score;
  return (
    <div dir="ltr" role="img" aria-label={`${Math.round(now)} on a scale from 0, the most fear, to 100, the most greed`} className="mk-mood">
      <div className="mk-mood-bands">{BANDS.map((b) => <span key={b.name} data-on={b === band || undefined} style={{ flex: Math.min(100, b.to) - b.from, '--band': b.color } as React.CSSProperties} />)}</div>
      {finite(first) ? <span className="absolute top-6 h-0.5 -translate-y-1/2 bg-[var(--ds-ink)]" style={{ left: `${Math.min(first, now)}%`, width: `${Math.abs(first - now)}%` }} /> : null}
      {before.map((p) => <Earlier key={p.label} id={p.label} score={p.score} />)}
      <span className="mk-mood-dot size-4 border-[3px] border-[var(--widget-ground,var(--ds-canvas))] bg-[var(--ds-ink)]" style={{ left: `${now}%`, zIndex: 2 }} />
      <span className={cn('absolute top-0 -translate-x-1/2 font-semibold tabular-nums', WIDGET_CAPTION_SIZE)} style={{ left: `clamp(1rem, ${now}%, calc(100% - 1rem))` }}>{Math.round(now)}</span>
      <span className={cn('absolute bottom-0 left-0', WIDGET_CAPTION)}>Fear</span>
      <span className={cn('absolute bottom-0 right-0', WIDGET_CAPTION)}>Greed</span>
    </div>
  );
};

type Span = '1M' | '3M' | '1Y';
const SPAN_DAYS: Record<Span, number> = { '1M': 31, '3M': 92, '1Y': 366 };
const SPAN_RANGE: Record<Span, StockRange> = { '1M': '1M', '3M': '6M', '1Y': '1Y' };
const SPAN_NAME: Record<Span, string> = { '1M': 'past month', '3M': 'past 3 months', '1Y': 'past year' };

const GaugeInFull: React.FC<{ gauge: SentimentGauge; several: boolean }> = ({ gauge, several }) => {
  const days = useMemo(() => (gauge.days ?? []).filter((d) => finite(d.score) && !Number.isNaN(Date.parse(d.date))), [gauge.days]);
  const covers = days.length > 1 ? (Date.parse(days[days.length - 1].date) - Date.parse(days[0].date)) / 86_400_000 : 0;
  const spans = (['1M', '3M', '1Y'] as const).filter((s, i, all) => i === 0 || covers > SPAN_DAYS[all[i - 1]] + 5);
  const [chosen, setSpan] = useWidgetView<Span>(`span:${gauge.market}`, '1Y');
  const [at, setAt] = useState<number | null>(null);
  const span = spans.includes(chosen) ? chosen : spans[spans.length - 1];
  const cut = useMemo(() => {
    const last = Date.parse(days[days.length - 1]?.date ?? '');
    return days.filter((d) => (last - Date.parse(d.date)) / 86_400_000 <= SPAN_DAYS[span]);
  }, [days, span]);
  const read = at !== null && at < cut.length ? cut[at] : null;
  const move = (s: Span): string | undefined => {
    const from = days.find((d) => (Date.parse(days[days.length - 1].date) - Date.parse(d.date)) / 86_400_000 <= SPAN_DAYS[s]);
    const by = from ? Math.round(gauge.score) - Math.round(from.score) : 0;
    return from ? (by ? `${by > 0 ? '+' : ''}${by}` : '0') : undefined;
  };
  const top = cut.reduce<(typeof cut)[number] | null>((m, d) => (!m || d.score > m.score ? d : m), null);
  const foot = cut.reduce<(typeof cut)[number] | null>((m, d) => (!m || d.score < m.score ? d : m), null);
  const shares = bandShares(cut);
  const parts = (gauge.components ?? []).filter((c) => finite(c.score));
  const score = read ? read.score : gauge.score;
  return (
    <LinkGroup>
      <div className="flex flex-col gap-5">
        <div>
          {several ? <p className={cn('m-0', WIDGET_LABEL)}>{marketName(gauge)}</p> : null}
          <p className="m-0 flex flex-wrap items-baseline gap-x-3">
            <span className={cn(WIDGET_FIGURE_LG, 'tabular-nums')}>{Math.round(score)}</span>
            <span className={cn(WIDGET_BODY, 'font-semibold')}>{read ? bandOf(read.score).name : ratingOf(gauge)}</span>
            <span className={WIDGET_LABEL}>{read ? timeLabel(read.date, SPAN_RANGE[span]) : fromWhere(gauge)}</span>
          </p>
          <MoodScale gauge={gauge} at={read ? read.score : undefined} />
          <GlanceMeta items={(gauge.previous ?? []).filter((p) => finite(p.score)).map((p) => <EarlierWords key={p.label} id={p.label} label={p.label} score={p.score} />)} />
        </div>
        {cut.length > 2 ? (
          <div>
            {spans.length > 1 ? <RangeMoves<Span> label="Time range" value={span} onChange={(s) => { setAt(null); setSpan(s); }} options={spans.map((s) => ({ value: s, label: s, name: SPAN_NAME[s], text: move(s) }))} /> : null}
            <TrailChart
              name={`${marketName(gauge)}, mood, ${SPAN_NAME[span]}`} dates={cut.map((d) => d.date)} range={SPAN_RANGE[span]} baseline={50} baselineName="50, in the middle"
              lines={[{ id: 'mood', name: 'Mood', color: 'var(--ds-ink)', values: cut.map((d) => d.score) }]}
              format={(n) => String(Math.round(n))} words={(i, from) => (from === undefined ? `${timeLabel(cut[i].date, SPAN_RANGE[span])}, ${Math.round(cut[i].score)}` : `${timeLabel(cut[from].date, SPAN_RANGE[span])} to ${timeLabel(cut[i].date, SPAN_RANGE[span])}, ${Math.round(cut[from].score)} to ${Math.round(cut[i].score)}`)}
              onRead={(s) => setAt(s.index)}
            />
            {top && foot && top !== foot ? <p className={cn('m-0', WIDGET_CAPTION)}>{`Highest ${Math.round(top.score)} on ${dayText(top.date)}, lowest ${Math.round(foot.score)} on ${dayText(foot.date)}.`}</p> : null}
          </div>
        ) : (gauge.history?.length ?? 0) > 1 ? (
          <Part title={`The last ${gauge.history!.length} readings`}>
            <Sparkline values={gauge.history!} color="var(--ds-ink)" height={48} interactive endDot label={`${marketName(gauge)}, mood`} valueText={(i) => String(Math.round(gauge.history![i]))} />
          </Part>
        ) : null}
        {shares.length || parts.length ? (
          <Glance>
            <div className="mk-split">
              {shares.length ? (
                <Part title={`How the ${SPAN_NAME[span]} was spent`}>
                  <MoveRows to={1} rows={shares.map(({ band, share }) => ({ id: band.name, name: band.name, value: share, plain: true, color: band.color, text: share > 0 && share < 0.01 ? 'under 1%' : `${Math.round(share * 100)}%`, strong: band === bandOf(gauge.score) }))} />
                </Part>
              ) : null}
              {parts.length ? (
                <Part title="What it is made of">
                  <MoveRows to={100} rows={parts.map((c) => ({ id: c.label, name: c.label, value: c.score!, plain: true, color: bandOf(c.score!).color, text: <><span className={cn('me-3', WIDGET_LABEL)}>{ratingOf({ score: c.score!, rating: c.rating ?? '' })}</span>{Math.round(c.score!)}</> }))} />
                </Part>
              ) : null}
            </div>
          </Glance>
        ) : null}
      </div>
    </LinkGroup>
  );
};

export const MarketSentiment: React.FC<{ data: MarketSentimentArtifact }> = ({ data }) => {
  const compact = useCompact();
  // Cards saved before the stamp existed carry the day of the index and its sources.
  const stamp = useStamp(data.stamp);
  const gauges = (data.gauges ?? []).filter(isScore);
  if (!gauges.length) return null;
  const several = gauges.length > 1;
  const title = data.title ?? (several ? 'How do markets feel?' : `How does the ${gauges[0].market === 'crypto' ? 'crypto market' : 'stock market'} feel?`);
  const who = (data.sources ?? []).map((s) => <QuietLink key={s.name} href={s.url}>{s.name}</QuietLink>);
  const meta = stamp.length ? stamp : [data.asOf ? `Figure of ${dayText(data.asOf)}` : null, ...who];

  if (compact) {
    return (
      <Surface tone="plain">
        <SurfaceBody className="pt-[var(--widget-pad)]">
          <SurfaceTitle>{title}</SurfaceTitle>
          <Glance>
            {gauges.map((g) => (
              <LinkGroup key={g.market}>
                <div className="mk-quote mt-1">
                  <div className="min-w-0">
                    <p className="m-0 flex flex-wrap items-baseline gap-x-2.5">
                      <span className={cn(WIDGET_FIGURE, 'tabular-nums')}>{Math.round(g.score)}</span>
                      <span className={cn(WIDGET_BODY, 'font-semibold')}>{ratingOf(g)}</span>
                      {several ? <span className={WIDGET_LABEL}>{marketName(g)}</span> : null}
                    </p>
                    {fromWhere(g) ? <p className={cn('m-0', WIDGET_BODY)}>{fromWhere(g)}</p> : null}
                  </div>
                  <MoodScale gauge={g} />
                </div>
              </LinkGroup>
            ))}
          </Glance>
          <GlanceMeta items={meta} className="mt-1" />
        </SurfaceBody>
      </Surface>
    );
  }

  return (
    <Surface
      className="flex min-h-full flex-col"
      header={<SurfaceTitle>{title}</SurfaceTitle>}
      footer={<><GlanceMeta items={stamp.length ? [...stamp, ...(data.stamp?.url ? [] : who)] : meta} /><p className={cn('m-0', WIDGET_CAPTION)}>0 is the most fear, 100 the most greed. The figure describes a day. It does not say what prices do next.</p></>}
    >
      <SurfaceBody className="flex flex-col gap-6">
        {gauges.map((g) => <GaugeInFull key={g.market} gauge={g} several={several} />)}
        <NextSteps
          steps={[
            gauges.some((g) => g.market === 'crypto') && { label: 'Bitcoin this month', icon: 'bitcoin', ask: 'How did bitcoin do over the past month?' },
            gauges.some((g) => g.market === 'stocks') && { label: 'US stocks this month', icon: 'trend-up', ask: 'How did the S&P 500 do over the past month?' }
          ]}
        />
      </SurfaceBody>
    </Surface>
  );
};
