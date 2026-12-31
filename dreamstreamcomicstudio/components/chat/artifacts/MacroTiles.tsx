import React, { useState } from 'react';
import type { MacroTile, MacroTilesArtifact } from '../../../apiTypes';
import { cn } from '../../../lib/utils';
import { FOCUS_RING, RADIUS_CONTROL, TRANSITION, WIDGET_BODY, WIDGET_CAPTION, WIDGET_FIGURE_LG, WIDGET_LABEL, WIDGET_VALUE } from '../studioDesign';
import { Glance, GlanceMeta, LinkGroup, PeekLine, Sparkline, Surface, SurfaceBody, SurfaceTitle, useCompact, usePeek, useWidgetView } from './kit';
import { MissingLine, QuietLink, RangeSpark, UnsourcedCard } from './MarketParts';
import { dayText, daysFromToday } from './marketWords';
import { deltaText, meaningOf, mostMoved, nextText, periodOf, periodText, readingSentence, readingText, standsWords, valueParts, valueText } from './markets/economyWords';
import { NextSteps, Part } from './markets/parts';
import { TrailChart } from './markets/TrailChart';

export { periodText } from './markets/economyWords';

// Readings about the economy, each with the period it is for: inflation is always last month's, and a card that hides
// that reads as today's.
//  - compact: the reading that moved most in a sentence, then every reading as a row with its line and its change.
//  - detailed: one reading at a time in full, with what it measures, how it stands in its own past, its line by month and
//    the day of the next one. The others stay under it as rows, one press away, and the next releases stand by date.
// A rise is neither good nor bad here, so changes carry a sign and no colour. A reading that was not found is named under
// the card, never drawn as a figure.

const GLANCE_TILES = 6;
const LINE = 'var(--ds-ink)';
/** Asked for by the source's terms wherever its data is shown. */
const FRED_NOTICE = 'This product uses the FRED® API but is not endorsed or certified by the Federal Reserve Bank of St. Louis.';

const lineOf = (t: MacroTile): number[] => (t.history?.length ? t.history.map((h) => h.value) : (t.spark ?? [])).filter(Number.isFinite);

const Row: React.FC<{ tile: MacroTile; id: string; on?: boolean; onPick?: () => void }> = ({ tile, id, on, onPick }) => {
  const line = lineOf(tile);
  const more = [standsWords(tile), nextText(tile) ? `${nextText(tile)}.` : ''].filter(Boolean).join(' ') || meaningOf(tile.label, tile.seriesId);
  const peek = usePeek(id, onPick || !more ? undefined : `${tile.label}: ${more.charAt(0).toLowerCase()}${more.slice(1)}`);
  const [figure, unit] = valueParts(tile);
  const inside = (
    <>
      <span className="min-w-0 text-start">
        <span className={cn('block', WIDGET_BODY, on && 'font-semibold')}>{tile.label}</span>
        <span className={cn('block', WIDGET_CAPTION)}>{[unit, periodText(tile, true)].filter(Boolean).join(', ')}</span>
      </span>
      <span aria-hidden="true">{line.length > 1 ? <Sparkline values={line} color={LINE} height={24} fill={false} endDot /> : null}</span>
      <span className="text-end tabular-nums">
        <span className={cn('block', WIDGET_VALUE)}>{figure}</span>
        <span className={cn('block', WIDGET_CAPTION)}>{deltaText(tile)}</span>
      </span>
    </>
  );
  const look = cn(RADIUS_CONTROL, TRANSITION, 'can-hover:hover:bg-[var(--ds-hover)] can-hover:hover:shadow-[-6px_0_0_var(--ds-hover),6px_0_0_var(--ds-hover)]', FOCUS_RING);
  if (onPick) return <button type="button" aria-pressed={on} onClick={onPick} className={cn(look, on && 'bg-[var(--ds-hover)] shadow-[-6px_0_0_var(--ds-hover),6px_0_0_var(--ds-hover)]')}>{inside}</button>;
  return peek.can ? <button {...peek.button} className={cn(look, peek.dim && 'opacity-60')}>{inside}<span className="sr-only">. {more}</span></button> : <div {...peek.bind}>{inside}</div>;
};

/** One reading in full. While a point of the line is read, the figure is that point's. */
const Reading: React.FC<{ tile: MacroTile }> = ({ tile }) => {
  const [at, setAt] = useState<number | null>(null);
  const history = (tile.history ?? []).filter((h) => Number.isFinite(h.value));
  const read = at !== null && at < history.length ? history[at] : null;
  const [figure, unit] = read ? [readingText(tile, read.value).split(' ')[0], valueParts(tile)[1]] : valueParts(tile);
  const values = history.map((h) => h.value);
  const under = values.some((v) => v < 0) && values.some((v) => v > 0);
  const means = meaningOf(tile.label, tile.seriesId);
  return (
    <div>
      <h4 className={cn('m-0', WIDGET_LABEL)}><QuietLink href={tile.url}>{tile.label}</QuietLink></h4>
      <p className="m-0 flex flex-wrap items-baseline gap-x-2.5">
        <span className={cn(WIDGET_FIGURE_LG, 'tabular-nums')}>{figure}</span>
        <span className={WIDGET_BODY}>{[unit, read ? periodOf(read.date, tile.seriesId) : periodText(tile)].filter(Boolean).join(', ')}</span>
        {!read && deltaText(tile) ? <span className={WIDGET_LABEL}>{deltaText(tile)}</span> : null}
      </p>
      {means ? <p className={cn('m-0 mt-1', WIDGET_LABEL)}>{means}</p> : null}
      {standsWords(tile) ? <p className={cn('m-0 mt-1', WIDGET_BODY)}>{standsWords(tile)}</p> : null}
      {history.length > 2 ? (
        <TrailChart
          name={tile.label} dates={history.map((h) => h.date)} range={history.length > 14 ? '5Y' : '1Y'} area={!under} {...(under ? { baseline: 0, zero: true } : {})}
          lines={[{ id: 'reading', name: tile.label, color: LINE, values }]} format={(n) => readingText(tile, n).split(' ')[0]} height={176} aspect={0.28} maxHeight={260}
          words={(i, from) => (from === undefined ? `${periodOf(history[i].date, tile.seriesId)}, ${readingText(tile, values[i])}` : `${periodOf(history[from].date, tile.seriesId)} to ${periodOf(history[i].date, tile.seriesId)}, ${readingText(tile, values[from])} to ${readingText(tile, values[i])}`)}
          onRead={(s) => setAt(s.index)}
        />
      ) : tile.spark && tile.spark.length > 1 ? (
        <RangeSpark
          className="mt-2" values={tile.spark} period={`Past ${tile.sparkRange ?? `${tile.spark.length} readings`}`} format={(n) => readingText(tile, n)} name={tile.label} color={LINE} height={64}
          labelAt={(i) => (i === tile.spark!.length - 1 ? 'Latest' : `${tile.spark!.length - 1 - i} ${tile.spark!.length - 1 - i === 1 ? 'reading' : 'readings'} before`)}
        />
      ) : null}
      {nextText(tile) ? <p className={cn('m-0 mt-1', WIDGET_LABEL)}>{`${nextText(tile)}.`}</p> : null}
    </div>
  );
};

export const MacroTiles: React.FC<{ data: MacroTilesArtifact }> = ({ data }) => {
  const compact = useCompact();
  const [chosen, setChosen] = useWidgetView<string | null>('reading', null);
  const tiles = (data.tiles ?? []).filter((t) => t?.label);
  if (!tiles.length) return null;

  const title = data.title ?? 'The economy now';
  // Older cards say it once for the whole wall, newer ones on every tile.
  const read = tiles.filter((t) => (data.live || t.live) && valueText(t));
  if (!read.length && tiles.some((t) => valueText(t))) return <UnsourcedCard title={title} about={tiles.map((t) => t.label)} />;
  const unread = tiles.filter((t) => !read.includes(t)).map((t) => t.label);
  const sources = [...new Set(read.map((t) => t.source).filter((s): s is string => Boolean(s)))];
  const fred = !sources.length || sources.some((s) => /fred/i.test(s));
  const source = read.length ? <QuietLink key="who" href={fred ? 'https://fred.stlouisfed.org' : undefined}>{sources.length ? sources.join(' and ') : 'FRED'}</QuietLink> : null;
  const missing = <MissingLine names={unread} what="No reading was found for" className="mt-0.5" />;
  const lead = mostMoved(read);
  const changes = read.some((t) => deltaText(t)) ? 'Changes are from the reading before' : null;

  if (compact) {
    const shown = read.slice(0, GLANCE_TILES);
    return (
      <Surface tone="plain">
        <SurfaceBody className="pt-[var(--widget-pad)]">
          <LinkGroup>
            <SurfaceTitle>{title}</SurfaceTitle>
            {lead ? <PeekLine className={WIDGET_BODY}>{readingSentence(lead)}</PeekLine> : null}
            <Glance>
              <div className="mk-reads mt-1" data-wide={shown.length > 1 || undefined}>{shown.map((t, i) => <Row key={`${t.label}:${i}`} id={`${t.label}:${i}`} tile={t} />)}</div>
            </Glance>
            <GlanceMeta items={[source, changes, read.length > shown.length ? `${read.length - shown.length} more in the full view` : null]} className="mt-1" />
            {missing}
          </LinkGroup>
        </SurfaceBody>
      </Surface>
    );
  }

  const key = (t: MacroTile): string => t.seriesId ?? t.label;
  const open = read.find((t) => key(t) === chosen) ?? lead;
  const coming = read.filter((t) => t.nextRelease && daysFromToday(t.nextRelease) >= 0).sort((a, b) => a.nextRelease!.localeCompare(b.nextRelease!));
  return (
    <Surface
      header={<SurfaceTitle>{title}</SurfaceTitle>}
      footer={<><GlanceMeta items={[source, changes, fred && read.length ? FRED_NOTICE : null]} />{missing}</>}
    >
      <SurfaceBody className="flex flex-col gap-6">
        {open ? <Reading key={key(open)} tile={open} /> : null}
        {read.length > 1 || coming.length ? (
          <Glance>
            <div className="mk-split">
              {read.length > 1 ? (
                <Part title="Readings">
                  <div className="mk-reads">{read.map((t, i) => <Row key={`${t.label}:${i}`} id={`${t.label}:${i}`} tile={t} on={t === open} onPick={() => setChosen(key(t))} />)}</div>
                </Part>
              ) : null}
              {coming.length > 1 ? (
                <Part title="What comes next">
                  <div className="mk-when">
                    {coming.map((t, i) => (
                      <React.Fragment key={t.label}>
                        <div data-when="" data-next={i === 0 || undefined} data-last={i === coming.length - 1 || undefined}><span className={cn('block', WIDGET_VALUE)}>{dayText(t.nextRelease!)}</span></div>
                        <div className="py-2.5">
                          <span className={cn('block', WIDGET_BODY)}>{t.label}</span>
                          <span className={cn('block', WIDGET_CAPTION)}>{`${valueText(t)} last time`}</span>
                        </div>
                      </React.Fragment>
                    ))}
                  </div>
                </Part>
              ) : null}
            </div>
          </Glance>
        ) : null}
        <NextSteps steps={[{ label: 'Which releases come up', icon: 'calendar', ask: 'What economic figures come out in the next two weeks?' }, { label: 'What central banks did', icon: 'bank', ask: 'What did the main central banks do with their rates lately?' }]} />
      </SurfaceBody>
    </Surface>
  );
};
