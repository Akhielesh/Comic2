import React, { useMemo, useState } from 'react';
import type { TickerTapeArtifact, TickerTapeItem } from '../../../apiTypes';
import { stampTogether } from '../../../shared/dataStamp';
import { cn } from '../../../lib/utils';
import { Button } from '../../ds/Button';
import { Segmented } from '../../ds/Segmented';
import { WIDGET_BODY, WIDGET_CAPTION } from '../studioDesign';
import { Glance, GlanceMeta, LinkGroup, PeekLine, Surface, SurfaceBody, SurfaceTitle, timeLabel, useCardFrame, useCompact, useLiveData, useWidgetView } from './kit';
import { MissingLine, useStamp } from './MarketParts';
import { dayMove, dayText, daysFromToday, isYield, namesText, stampWords, whenText } from './marketWords';
import { GlanceQuotes, OpenQuotes, lineOf, useTogether, type QuoteLine } from './markets/QuoteRows';
import { TrailChart } from './markets/TrailChart';
import { shortPercent } from './markets/model';
import { Part, finite, sentenceCase } from './markets/parts';

// Several markets at once.
//  - compact: how the set is doing in a sentence, then every quote on one line: where it has been, its price, the day's
//    move. Pointing at one says its range in the sentence.
//  - detailed: the rows, in the order asked for or by the day's move, each opening its own month; then all of them on
//    one scale from the same day.

const GLANCE_ITEMS = 8;

const nameOf = (item: TickerTapeItem): string => item.name || item.symbol;
const moveText = (item: TickerTapeItem, digits?: number): string => dayMove(item.symbol, item.change, item.changePercent, digits);

/** "4 of 6 are up. Bitcoin moved the most, -2.4%." Only from the moves that are known. */
export const marketSentence = (items: readonly TickerTapeItem[], when: string): string => {
  const known = items.filter((i) => finite(i.changePercent));
  if (!known.length) return '';
  const up = known.filter((i) => i.changePercent! > 0).length;
  const down = known.filter((i) => i.changePercent! < 0).length;
  // A percentage of a yield is no size to rank by: it leads only when there is nothing else.
  const ranked = known.some((i) => !isYield(i.symbol)) ? known.filter((i) => !isYield(i.symbol)) : known;
  const most = [...ranked].sort((a, b) => Math.abs(b.changePercent!) - Math.abs(a.changePercent!))[0];
  if (known.length === 1) return `${nameOf(most)} ${moveText(most, 1)}${when}.`;
  const side = up === known.length ? `All ${known.length} are up` : down === known.length ? `All ${known.length} are down` : up >= down ? `${up} of ${known.length} are up` : `${down} of ${known.length} are down`;
  return `${side}${when}. ${nameOf(most)} moved the most, ${moveText(most, 1)}.`;
};

/** " today", " on Dec 29", or nothing when the prices are from different days: no day would be true of all of them. */
export const whenOf = (items: readonly TickerTapeItem[]): string => {
  const days = new Set(items.map((i) => (i.stamp?.at && !Number.isNaN(daysFromToday(i.stamp.at)) ? dayText(i.stamp.at) : '')));
  const at = items[0]?.stamp?.at;
  return days.size !== 1 || !at || days.has('') ? '' : daysFromToday(at) === 0 ? ' today' : ` on ${dayText(at)}`;
};

/** The lines of a set beside each other, from the first day they share. */
export const TogetherPart: React.FC<{ lines: readonly QuoteLine[]; period?: string }> = ({ lines, period }) => {
  const together = useTogether(lines);
  const [at, setAt] = useState<number | null>(null);
  if (!together.lines.length) return null;
  const now = at !== null && at < together.dates.length ? at : null;
  return (
    <Part title={`${period ? sentenceCase(`the past ${period.replace(/^1 /, '')}`) : 'All of them'} on one scale`} aside={`Change since ${dayText(together.dates[0])}`}>
      <TrailChart
        name="All of them on one scale"
        dates={together.dates}
        range="1M"
        lines={now === null ? together.lines : together.lines.map((l) => ({ ...l, tag: shortPercent(l.values[now]) }))}
        baseline={0}
        format={shortPercent}
        formatTick={(n) => `${n > 0 ? '+' : ''}${Number(n.toFixed(2))}%`}
        words={(i, from) => (from === undefined ? timeLabel(together.dates[i], '1M') : `${timeLabel(together.dates[from], '1M')} to ${timeLabel(together.dates[i], '1M')}`)}
        onRead={(s) => setAt(s.index)}
      />
      {together.left.length ? <p className={cn('m-0', WIDGET_CAPTION)}>{`Not drawn here: ${namesText(together.left)}. A yield moves in points, not in percent.`}</p> : null}
    </Part>
  );
};

type Order = 'given' | 'up' | 'down';

export const TickerTape: React.FC<{ data: TickerTapeArtifact }> = ({ data }) => {
  const compact = useCompact();
  const live = useLiveData();
  const { showAll } = useCardFrame();
  const [order, setOrder] = useWidgetView<Order>('order', 'given');
  const [open, setOpen] = useWidgetView<string | null>('open', null);
  const items = useMemo(() => (data.items ?? []).filter((i) => finite(i?.price)), [data.items]);
  const together = useMemo(() => stampTogether(items.map((i) => i.stamp)), [items]);
  const stamp = useStamp(together);
  const lines = useMemo(
    () => items.map((item, i) => {
      // Its own time, when it is not the one under the card.
      const own = item.stamp && together && (item.stamp.timing !== together.timing || item.stamp.at?.slice(0, 10) !== together.at?.slice(0, 10)) ? stampWords(item.stamp) : '';
      return lineOf(item, i, own);
    }),
    [items, together]
  );
  if (!items.length && !data.missing?.length) return null;

  const say = marketSentence(items, whenOf(items));
  const title = data.title ?? 'Markets';
  const readAt = live.asOf ?? data.asOf;
  const periods = [...new Set(items.filter((i) => (i.spark?.length ?? 0) > 1).map((i) => i.sparkRange ?? ''))].filter(Boolean);
  const meta = [...(stamp.length ? stamp : readAt ? [`Prices at ${whenText(readAt)}`] : []), periods.length === 1 ? `Each line covers ${periods[0]}` : null];

  if (compact) {
    const shown = lines.length > GLANCE_ITEMS + 1 ? lines.slice(0, GLANCE_ITEMS) : lines;
    return (
      <Surface tone="plain">
        <SurfaceBody className="pt-[var(--widget-pad)]">
          <Glance>
            <LinkGroup>
              {data.title ? <SurfaceTitle>{title}</SurfaceTitle> : null}
              {say || !data.title ? <PeekLine className={cn('m-0', WIDGET_BODY)}>{say || title}</PeekLine> : null}
              <GlanceQuotes lines={shown} className="mt-1.5" />
            </LinkGroup>
            <div className="mt-1.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
              <GlanceMeta items={meta} />
              {shown.length < lines.length && showAll ? (
                <Button size="sm" variant="ghost" onClick={showAll} className="-mx-3">{`Show all ${lines.length}`}</Button>
              ) : null}
            </div>
            <MissingLine names={data.missing} className="mt-1" />
          </Glance>
        </SurfaceBody>
      </Surface>
    );
  }

  const sorted = order === 'given' ? lines : [...lines].sort((a, b) => (order === 'up' ? 1 : -1) * ((b.by ?? (order === 'up' ? -Infinity : Infinity)) - (a.by ?? (order === 'up' ? -Infinity : Infinity))));
  return (
    <Surface
      className="flex min-h-full flex-col"
      header={<SurfaceTitle>{title}</SurfaceTitle>}
      footer={<><GlanceMeta items={meta} /><MissingLine names={data.missing} className="mt-0.5" /></>}
    >
      <SurfaceBody className="flex flex-col gap-5">
        <div>
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            {say ? <p className={cn('m-0 min-w-0 shrink grow basis-64', WIDGET_BODY)}>{say}</p> : null}
            {lines.length > 3 ? <Segmented<Order> size="sm" label="Order" value={order} onChange={setOrder} options={[{ value: 'given', label: 'As listed' }, { value: 'up', label: 'Rose most' }, { value: 'down', label: 'Fell most' }]} /> : null}
          </div>
          <OpenQuotes className="mt-1.5" lines={sorted} open={open} onOpen={setOpen} />
        </div>
        <TogetherPart lines={lines} period={periods.length === 1 ? periods[0] : undefined} />
      </SurfaceBody>
    </Surface>
  );
};
