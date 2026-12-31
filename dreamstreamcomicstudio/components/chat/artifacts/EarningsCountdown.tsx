import React, { useState } from 'react';
import type { EarningsCalendarArtifact, EarningsItem } from '../../../apiTypes';
import { cn } from '../../../lib/utils';
import { Icon } from '../../icons';
import { FOCUS_RING, MUTED, RADIUS_CONTROL, TRANSITION, WIDGET_BODY, WIDGET_CAPTION, WIDGET_FIGURE, WIDGET_LABEL, WIDGET_VALUE } from '../studioDesign';
import { Glance, GlanceMeta, LinkGroup, PeekLine, Surface, SurfaceBody, SurfaceTitle, SymbolLogo, parseDate, useCompact, usePeek } from './kit';
import { Move, StampLine, UnsourcedCard, useStamp } from './MarketParts';
import { dayText, daysFromToday } from './marketWords';
import { NextSteps, finite, sentenceCase } from './markets/parts';
import { Quarters } from './markets/Quarters';
import { resultsWords } from './markets/quoteWords';
import { dayName, dueText, figures, isOut, lastTime, perShare, reporter, salesWords, sessionOf } from './markets/reportWords';

// Which companies report next, and what came out.
//  - compact: how long until the next one, what is expected of it and how the quarter before went, then who follows.
//  - detailed: the days on a line, what is out behind and what comes ahead. A report opens on its sales, on the quarters
//    before with what was earned against what was expected, and on what to ask about it.
// An estimate is said to be one. A line the assistant wrote about a report says that it is the assistant's.

const GLANCE_ITEMS = 4;

const NextRow: React.FC<{ item: EarningsItem; id: string; now: number }> = ({ item, id, now }) => {
  const more = [sessionOf(item), salesWords(item)].filter(Boolean).join('. ') || figures(item).text;
  const peek = usePeek(id, more ? `${reporter(item)}: ${more}.` : undefined);
  const inside = (
    <>
      <span className={cn('flex min-w-0 items-center gap-2 text-start', WIDGET_BODY)}><SymbolLogo symbol={item.symbol} name={item.name} size={16} /><span className="line-clamp-2 min-w-0">{reporter(item)}</span></span>
      <span className={cn('text-end tabular-nums', WIDGET_LABEL)}>{finite(item.epsActual) ? perShare(item.epsActual) : finite(item.epsEstimate) ? `${perShare(item.epsEstimate)} expected` : ''}</span>
      <span className={cn('text-end', WIDGET_VALUE)}>{dayName(item.date, now)}</span>
    </>
  );
  return peek.can ? <button {...peek.button} className={cn(RADIUS_CONTROL, TRANSITION, 'can-hover:hover:shadow-[0_0_0_4px_var(--ds-hover)] can-hover:hover:bg-[var(--ds-hover)]', FOCUS_RING)}>{inside}<span className="sr-only">. {more}</span></button> : <div {...peek.bind}>{inside}</div>;
};

const Report: React.FC<{ item: EarningsItem; open: boolean; onToggle: () => void }> = ({ item, open, onToggle }) => {
  const { text, by } = figures(item);
  // The four that are drawn, so that the sentence counts what one sees.
  const quarters = (item.history ?? []).filter((q) => finite(q.actual) || finite(q.expected)).slice(-4);
  const name = reporter(item);
  const sales = salesWords(item);
  return (
    <div className="min-w-0">
      <button type="button" aria-expanded={open} onClick={onToggle} className={cn('-mx-2 flex w-[calc(100%+1rem)] items-start gap-2.5 px-2 py-2 text-start can-hover:hover:bg-[var(--ds-hover)]', RADIUS_CONTROL, TRANSITION, FOCUS_RING)}>
        <SymbolLogo symbol={item.symbol} name={item.name} size={24} />
        <span className="min-w-0 flex-1">
          <span className={cn('flex flex-wrap items-center gap-x-1.5', WIDGET_VALUE)}><span className="min-w-0">{name}</span>{item.name && name !== item.symbol ? <span className={cn('shrink-0', WIDGET_LABEL)}>{item.symbol}</span> : null}<Icon name="chevron-down" size={12} className={cn(MUTED, TRANSITION, open && 'rotate-180')} /></span>
          {text ? <span className={cn('block', WIDGET_BODY)}>{by === undefined ? text : <Move text={text} by={by} className="font-normal" />}</span> : <span className={cn('block', WIDGET_LABEL)}>No estimate yet</span>}
          <span className={cn('block', WIDGET_CAPTION)}>{sentenceCase([sessionOf(item), sales].filter(Boolean).join('. '))}</span>
          {item.preview ? <span className={cn('mt-0.5 block', WIDGET_LABEL)}>{`Assistant's note: ${item.preview}`}</span> : null}
        </span>
      </button>
      {open ? (
        <div className="mk-open flex flex-col gap-3 pb-3 pt-1">
          {quarters.length > 1 ? (
            <div>
              <p className={cn('m-0 mb-1', WIDGET_BODY)}>{resultsWords(quarters)}</p>
              <Quarters quarters={quarters} money={perShare} />
              <p className={cn('m-0 mt-1 flex flex-wrap items-center gap-x-3', WIDGET_CAPTION)}>
                <span className="inline-flex items-center gap-1.5"><span aria-hidden="true" className="size-2 rounded-full bg-[var(--ds-ink)]" />earned per share</span>
                <span className="inline-flex items-center gap-1.5"><span aria-hidden="true" className="size-2 rounded-full border-2 border-[var(--ds-muted)]" />expected</span>
              </p>
            </div>
          ) : <p className={cn('m-0', WIDGET_LABEL)}>The quarters before are not known here.</p>}
          <NextSteps
            steps={isOut(item)
              ? [{ label: 'What it said', icon: 'file-text', ask: `What did ${name} say in its latest results?` }, { label: 'What the price did', icon: 'chart-line', ask: `How did ${name} (${item.symbol}) trade after its results?` }]
              : [{ label: 'What to look for', icon: 'file-text', ask: `What should I look for in the next results of ${name}?` }, { label: `Open ${name}`, icon: 'chart-line', ask: `How is ${name} (${item.symbol}) doing?` }]}
          />
        </div>
      ) : null}
    </div>
  );
};

export const EarningsCountdown: React.FC<{ data: EarningsCalendarArtifact }> = ({ data }) => {
  const compact = useCompact();
  const [open, setOpen] = useState<string | null | undefined>(undefined);
  const stamp = data.stamp ?? (data.live ? { source: 'Finnhub' } : undefined);
  const when = useStamp(stamp);
  const now = Date.now();
  const items = (data.items ?? [])
    .filter((i) => i?.symbol && Number.isFinite(parseDate(i.date).getTime()))
    .sort((a, b) => parseDate(a.date).getTime() - parseDate(b.date).getTime());
  if (!items.length) return null;

  const title = data.title ?? 'Company results ahead';
  if (!stamp) return <UnsourcedCard title={title} about={[...new Set(items.map(reporter))]} />;
  const ahead = items.filter((i) => !isOut(i) && daysFromToday(i.date, now) >= 0);
  const next = ahead[0];

  if (compact) {
    const lead = next ?? items[items.length - 1];
    const rest = next ? ahead.slice(1) : items.slice(0, -1).reverse();
    const shown = rest.slice(0, GLANCE_ITEMS);
    const out = next ? items.filter(isOut).slice(-1)[0] : undefined;
    return (
      <Surface tone="plain">
        <SurfaceBody className="pt-[var(--widget-pad)]">
          <LinkGroup>
            <Glance>
              <div className="mk-quote">
                <div className="min-w-0">
                  <SurfaceTitle>{title}</SurfaceTitle>
                  <p className="m-0 flex flex-wrap items-baseline gap-x-2.5">
                    <span className={WIDGET_FIGURE}>{sentenceCase(dueText(lead.date, now))}</span>
                    <span className={cn('inline-flex items-center gap-1.5', WIDGET_BODY)}><SymbolLogo symbol={lead.symbol} name={lead.name} size={16} />{[reporter(lead), sessionOf(lead)].filter(Boolean).join(', ')}</span>
                  </p>
                  <PeekLine className={cn('mt-0.5', WIDGET_BODY)}>{[figures(lead).text ? `${figures(lead).text}.` : next ? 'No estimate yet.' : '', lastTime(lead)].filter(Boolean).join(' ')}</PeekLine>
                  {out ? <p className={cn('m-0 mt-0.5', WIDGET_LABEL)}>{`Out ${dueText(out.date, now)}: ${reporter(out)}, ${figures(out).text}.`}</p> : null}
                  <GlanceMeta items={next ? when : ['Every report on this list is out', ...when]} className="mt-1" />
                </div>
                {shown.length ? (
                  <div className="mk-next">
                    {shown.map((i, at) => <NextRow key={`${i.symbol}:${at}`} id={`${i.symbol}:${at}`} item={i} now={now} />)}
                    {rest.length > shown.length ? <p className={cn('m-0', WIDGET_CAPTION)}><span className="col-span-full">{`and ${rest.length - shown.length} more`}</span></p> : null}
                  </div>
                ) : null}
              </div>
            </Glance>
          </LinkGroup>
        </SurfaceBody>
      </Surface>
    );
  }

  const groups: { date: string; items: { item: EarningsItem; id: string }[] }[] = [];
  items.forEach((item, at) => {
    const row = { item, id: `${item.symbol}:${at}` };
    const last = groups[groups.length - 1];
    if (last?.date.slice(0, 10) === item.date.slice(0, 10)) last.items.push(row);
    else groups.push({ date: item.date, items: [row] });
  });
  // The next one with a past to show is open: it is what the reader came for.
  const first = groups.flatMap((g) => g.items).find((r) => r.item === next)?.id ?? null;
  const shown = open === undefined ? first : open;

  return (
    <Surface
      header={<><SurfaceTitle>{title}</SurfaceTitle><GlanceMeta items={[`${items.length} ${items.length === 1 ? 'report' : 'reports'}`, next ? `${reporter(next)} next, ${dueText(next.date, now)}` : 'all out']} /></>}
      footer={<><StampLine stamp={stamp} /><p className={cn('m-0', WIDGET_CAPTION)}>Expected figures are the average of what analysts wrote. Companies can move their day.</p></>}
    >
      <SurfaceBody>
        <LinkGroup>
          <Glance>
            <div className="mk-when">
              {groups.map((g, at) => {
                const past = g.items.every((r) => isOut(r.item)) || daysFromToday(g.date, now) < 0;
                return (
                  <React.Fragment key={g.date}>
                    <div data-when="" data-past={past || undefined} data-next={g.items.some((r) => r.item === next) || undefined} data-last={at === groups.length - 1 || undefined}>
                      <span className={cn('block', WIDGET_VALUE)}>{dayName(g.date, now)}</span>
                      <span className={cn('block', WIDGET_CAPTION)}>{Math.abs(daysFromToday(g.date, now)) < 2 ? dayText(g.date, now) : dueText(g.date, now)}</span>
                    </div>
                    <div className="min-w-0">{g.items.map((r) => <Report key={r.id} item={r.item} open={shown === r.id} onToggle={() => setOpen(shown === r.id ? null : r.id)} />)}</div>
                  </React.Fragment>
                );
              })}
            </div>
          </Glance>
        </LinkGroup>
      </SurfaceBody>
    </Surface>
  );
};
