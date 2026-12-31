import React, { useMemo } from 'react';
import type { FinanceTerminalArtifact, TickerTapeItem } from '../../../apiTypes';
import { cn } from '../../../lib/utils';
import { WIDGET_BODY, WIDGET_LABEL } from '../studioDesign';
import { ChartCard } from './ChartCard';
import { DataTableCard } from './DataTableCard';
import { HeatmapCard } from './HeatmapCard';
import { MarketCard } from './MarketCard';
import { MissingLine, QuietLink, StampLine } from './MarketParts';
import { Glance, GlanceMeta, LinkGroup, PeekLine, Surface, SurfaceBody, SurfaceTitle, relativeTime, useCompact, useWidgetView } from './kit';
import { dayText, daysFromToday } from './marketWords';
import { marketSentence } from './TickerTape';
import { GlanceQuotes, OpenQuotes, lineOf, lineOfQuote, lineOfTile } from './markets/QuoteRows';
import { NextSteps, Part, finite } from './markets/parts';
import { againstWords } from './markets/quoteWords';
import { plainName } from './markets/model';

// The market dashboard: how the markets did, the one asset it is about, what is being watched, the headlines and a map
// of who moved, all read together, so the time and the source stand on the last line once.
//  - compact: a sentence, then the markets and the asset as rows on the same columns.
//  - detailed: every part on one ground, divided by a hairline. A watched name opens its month in its row.

/** The parts that are there, with a hairline between them and none under the title. */
const Sections: React.FC<{ children: React.ReactNode }> = ({ children }) =>
  React.Children.toArray(children).map((part, i) => (
    <section key={i} className={cn('[&>[data-surface=plain]]:[--widget-pad:0.75rem]', i > 0 && 'border-t border-[var(--ds-hairline-soft)]')}>{part}</section>
  ));

export const FinanceTerminal: React.FC<{ data: FinanceTerminalArtifact }> = ({ data }) => {
  const compact = useCompact();
  const [open, setOpen] = useWidgetView<string | null>('open', null);
  const { focus } = data;
  const priced = (list: TickerTapeItem[] | undefined) => (list ?? []).filter((i) => finite(i?.price));
  const indices = useMemo(() => priced(data.indices), [data.indices]);
  const watch = useMemo(() => priced(data.watch), [data.watch]);
  const tiles = data.metrics?.tiles ?? [];
  const markets = useMemo(() => (indices.length ? indices.map((i, k) => lineOf(i, k)) : (data.metrics?.tiles ?? []).filter((t) => !t.chart).map(lineOfTile)), [indices, data.metrics]);
  const watched = useMemo(() => watch.map((i, k) => lineOf(i, k)), [watch]);
  // A tile that is a chart is one of the charts here.
  const charts = [...(data.charts ?? []), ...tiles.flatMap((t) => t.chart ?? [])];
  // The one asset brings its own headlines: the same ones are not listed twice.
  const seen = new Set<string>();
  const news = [...(focus?.headlines ?? []), ...(data.news ?? [])].filter((n) => {
    const key = n.url || n.title;
    return !seen.has(key) && Boolean(seen.add(key));
  });
  if (!focus && !data.table && !data.heatmap && !markets.length && !watched.length && !charts.length && !news.length) return null;

  const title = data.title || 'Markets';
  const at = data.stamp?.at;
  const when = !at || Number.isNaN(daysFromToday(at)) ? '' : daysFromToday(at) === 0 ? ' today' : ` on ${dayText(at)}`;
  // The markets speak for the day. Without them, the names that are watched do.
  const say = marketSentence(indices.length ? indices : watch, when);
  const beside = focus ? againstWords(focus.changePercent, focus.against) : undefined;
  const focusWords = focus && beside ? `${plainName(focus.name || focus.symbol)}: ${beside.charAt(0).toLowerCase()}${beside.slice(1)}` : undefined;

  if (compact) {
    const rows = [...(focus && finite(focus.price) ? [{ ...lineOfQuote(focus), id: 'focus' }] : []), ...markets.slice(0, 6), ...(markets.length ? [] : watched.slice(0, 6))];
    return (
      <Surface tone="plain">
        <SurfaceBody className="pt-[var(--widget-pad)]">
          <Glance>
            <LinkGroup>
              <SurfaceTitle>{title}</SurfaceTitle>
              <PeekLine className={cn('m-0', WIDGET_BODY)}>{[say, focusWords].filter(Boolean).join(' ') || data.subtitle || 'Since the previous close'}</PeekLine>
              <GlanceQuotes lines={rows} className="mt-1.5" />
            </LinkGroup>
            {rows.length ? null : news.slice(0, 2).map((n) => <p key={n.url || n.title} className={cn('m-0 mt-1', WIDGET_BODY)}><QuietLink href={n.url}>{n.title}</QuietLink></p>)}
            <StampLine stamp={data.stamp} className="mt-1.5" more={rows.some((r) => r.values.length > 1 && r.period) ? ['Each line covers 1 month'] : []} />
            <MissingLine names={data.missing} />
          </Glance>
        </SurfaceBody>
      </Surface>
    );
  }

  const headlines = news.length ? (
    <Part title="Headlines">
      <ul className="m-0 list-none p-0">
        {news.slice(0, 5).map((n) => (
          <li key={n.url || n.title} className="py-1 coarse:py-2">
            <span className={cn('block', WIDGET_BODY)}><QuietLink href={n.url}>{n.title}</QuietLink></span>
            <GlanceMeta items={[n.source, n.publishedAt ? relativeTime(n.publishedAt) : null]} />
          </li>
        ))}
      </ul>
    </Part>
  ) : null;

  return (
    <Surface
      header={<><SurfaceTitle>{title}</SurfaceTitle>{data.subtitle ? <p className={cn('m-0', WIDGET_LABEL)}>{data.subtitle}</p> : null}</>}
      footer={
        data.stamp || data.asOf || data.missing?.length ? (
          <>
            {data.stamp ? <StampLine stamp={data.stamp} /> : <GlanceMeta items={[data.asOf]} />}
            <MissingLine names={data.missing} />
          </>
        ) : undefined
      }
    >
      <Sections>
        {markets.length ? (
          <SurfaceBody>
            <Glance>
              <LinkGroup>
                <PeekLine className={cn('m-0', WIDGET_BODY)}>{say || 'Since the previous close'}</PeekLine>
                <GlanceQuotes lines={markets} className="mt-1.5" />
              </LinkGroup>
            </Glance>
          </SurfaceBody>
        ) : null}
        {focus ? <MarketCard data={focus} brief /> : null}
        {watched.length || headlines ? (
          <SurfaceBody className="pt-[var(--widget-pad)]">
            <Glance>
              <div className="mk-split">
                {watched.length ? <Part title="Watched"><OpenQuotes lines={watched} open={open} onOpen={setOpen} /></Part> : null}
                {headlines}
              </div>
            </Glance>
          </SurfaceBody>
        ) : null}
        {data.table ? <DataTableCard data={data.table} /> : null}
        {data.heatmap ? <HeatmapCard data={data.heatmap} brief /> : null}
        {charts.map((chart, i) => <ChartCard key={`${chart.title ?? 'chart'}:${i}`} data={chart} />)}
        {focus || watched.length > 1 ? (
          <SurfaceBody className="pt-[var(--widget-pad)]">
            <NextSteps
              steps={[
                focus && { label: `All about ${plainName(focus.name || focus.symbol)}`, icon: 'trend-up', ask: `How is ${focus.name || focus.symbol} (${focus.symbol}) doing?` },
                watched.length > 1 && { label: 'Compare the watched ones', icon: 'balance', ask: `Compare ${watch.slice(0, 5).map((w) => w.symbol).join(', ')} over the past year` }
              ]}
            />
          </SurfaceBody>
        ) : null}
      </Sections>
    </Surface>
  );
};
