import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { NewsItem, NewsResultsArtifact } from '../../../apiTypes';
import { glanceArticle } from '../../../services/chatApi';
import { cn } from '../../../lib/utils';
import { Button } from '../../ds/Button';
import { FilterChips } from '../../ds/FilterChips';
import { FOCUS_RING, FONT_DISPLAY, RADIUS_CONTROL, WIDGET_BODY, WIDGET_LABEL, WRAP_TEXT } from '../studioDesign';
import { SourceTile } from '../SourcePanel';
import { ArticleReader } from './ArticleReader';
import { GlanceMeta, safeHref, Surface, SurfaceBody, SurfaceTitle, useCardFrame, useCompact, useLiveData } from './kit';
import { firstLines } from './news/articleText';
import { Headline, OutletList, othersOf, outletOf, OutletsToggle, StoryMeta, StoryPicture, outletCount } from './news/StoryParts';
import './news/news.css';

// A front page of the news: one lead with its picture, the other stories in columns, each with who reports it, when, and
// how many outlets carry it. A story opens in the reading room (ArticleReader) over the chat, and the next one is offered
// at its end.
//
//  - compact: the three stories that matter most, whole headlines, who and when.
//  - detailed: the front page. The lead's picture and first lines come with the list; when they do not, its page is read
//    once, when the card is on screen.
//  - live: topic chips ask for another section in place, with no model involved.

const TOPICS = [
  { value: 'top', label: 'Top' },
  { value: 'world', label: 'World' },
  { value: 'business', label: 'Business' },
  { value: 'technology', label: 'Tech' },
  { value: 'science', label: 'Science' },
  { value: 'sports', label: 'Sports' },
  { value: 'health', label: 'Health' }
] as const;
type Topic = (typeof TOPICS)[number]['value'];

/** Stories under the lead before "Show more". */
const FIRST = 6;
/** One or two more are not worth a button. */
const SLACK = 2;

const heading = (data: NewsResultsArtifact): string => {
  if (data.query) return `News on ${data.query}`;
  if (data.topic && data.topic !== 'top') return `${data.topic.charAt(0).toUpperCase()}${data.topic.slice(1)} news`;
  return 'Top stories';
};

const clock = (iso: string | undefined): string => {
  const d = iso ? new Date(iso) : null;
  if (!d || Number.isNaN(d.getTime())) return '';
  const time = d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  return d.toDateString() === new Date().toDateString() ? time : `${d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}, ${time}`;
};

/** Which service made the list, and when. */
const Credit: React.FC<{ data: NewsResultsArtifact; asOf?: string }> = ({ data, asOf }) => {
  const href = data.credit?.url ? safeHref(data.credit.url) : undefined;
  const label = data.credit?.label;
  return (
    <GlanceMeta
      items={[
        href ? <a href={href} target="_blank" rel="noopener noreferrer" className={cn('underline decoration-[color:var(--ds-faint)] underline-offset-2 can-hover:hover:text-[var(--ds-ink)]', FOCUS_RING)}>{label}</a> : label,
        clock(asOf ?? data.asOf)
      ]}
    />
  );
};

/** The list is an old one: say so, and offer to ask again. */
const Stale: React.FC<{ data: NewsResultsArtifact }> = ({ data }) => {
  const live = useLiveData();
  if (!data.stale) return null;
  return (
    <p role="status" className={cn('m-0 flex flex-wrap items-center gap-x-2', WIDGET_LABEL)}>
      The news sources did not answer. This is the list as of {clock(data.asOf) || 'earlier'}.
      {live.canRefresh ? <Button variant="link" size="sm" className="h-auto p-0" disabled={live.refreshing} onClick={() => void live.refresh()}>Try again</Button> : null}
    </p>
  );
};

/** The lead's picture and first lines, from its own page: asked for once, and only when the card is on screen. */
const useLead = (lead: NewsItem | undefined, wanted: boolean): { ref: React.RefObject<HTMLDivElement | null>; image?: string; opening: string } => {
  const ref = useRef<HTMLDivElement>(null);
  const [page, setPage] = useState<{ url: string; image?: string; opening: string } | null>(null);
  const url = lead?.url;
  const needs = wanted && !!lead && !lead.paywall && (!lead.image || !lead.snippet);
  useEffect(() => {
    const el = ref.current;
    if (!needs || !url || !el || typeof IntersectionObserver !== 'function') return;
    let gone = false;
    const watch = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      watch.disconnect();
      void glanceArticle(url).then((a) => {
        if (!gone && a?.ok) setPage({ url, image: a.lead?.src ?? a.image, opening: firstLines(a, 240) });
      });
    });
    watch.observe(el);
    return () => {
      gone = true;
      watch.disconnect();
    };
  }, [needs, url]);
  const mine = page && page.url === url ? page : null;
  return { ref, image: lead?.image ?? mine?.image, opening: lead?.snippet || mine?.opening || '' };
};

const Lead: React.FC<{ item: NewsItem; onRead: (item: NewsItem) => void }> = ({ item, onRead }) => {
  const { ref, image, opening } = useLead(item, true);
  const [noPicture, setNoPicture] = useState<string>();
  const picture = image && image !== noPicture ? image : undefined;
  const others = othersOf(item);
  return (
    <article ref={ref} className="min-w-0">
      <div className="news-story news-lead" data-picture={picture ? '' : undefined}>
        {picture ? <StoryPicture src={picture} onGone={() => setNoPicture(picture)} className="aspect-[16/9] w-full" /> : null}
        <div className="min-w-0">
          <h4 className="m-0">
            <Headline item={item} peek={false} onRead={() => onRead(item)} className={cn('text-balance text-[length:var(--ds-text-xl)] font-semibold leading-[1.25] tracking-[-0.02em]', FONT_DISPLAY)} />
          </h4>
          {opening ? <p className={cn('m-0 mt-2 line-clamp-4 text-pretty text-[length:var(--ds-text-md)] leading-[1.5] text-[var(--ds-muted)]', WRAP_TEXT)}>{opening}</p> : null}
          <StoryMeta item={item} className="mt-2" />
        </div>
      </div>
      {others.length ? (
        <section aria-label="How others put it" className="mt-3">
          <p className={cn('m-0 mb-0.5', WIDGET_LABEL)}>{outletCount(item)} outlets on this story</p>
          <OutletList item={item} most={4} onRead={onRead} className="news-outlets" />
        </section>
      ) : null}
    </article>
  );
};

const Story: React.FC<{ item: NewsItem; onRead: (item: NewsItem) => void }> = ({ item, onRead }) => (
  <article className="border-t border-[var(--ds-hairline-soft)] py-3">
    <div className="news-story flex gap-3">
      <div className="min-w-0 flex-1">
        <h4 className="m-0"><Headline item={item} onRead={() => onRead(item)} className={cn(WIDGET_BODY, 'font-semibold')} /></h4>
        {item.snippet ? <p className={cn(WIDGET_LABEL, 'news-lines mt-0.5 line-clamp-2')}>{item.snippet}</p> : null}
        <StoryMeta item={item} outlets={!othersOf(item).length} className="mt-1" />
      </div>
      <StoryPicture src={item.image} className="size-16 shrink-0" />
    </div>
    <OutletsToggle item={item} onRead={onRead} />
  </article>
);

const Glimpse: React.FC<{ item: NewsItem; lead?: boolean; onRead: (item: NewsItem) => void }> = ({ item, lead, onRead }) => (
  <li data-lead={lead ? '' : undefined} className="news-story flex min-w-0 items-start gap-2.5">
    <StoryPicture src={lead ? item.image : undefined} className="mt-0.5 h-14 w-20 shrink-0" instead={<SourceTile site={outletOf(item)} className="mt-0.5" />} />
    <div className="min-w-0 flex-1">
      <Headline item={item} onRead={() => onRead(item)} className={cn(WIDGET_BODY, lead ? 'font-semibold' : 'font-medium', 'line-clamp-3')} />
      {lead && item.snippet ? <p className={cn('m-0 mt-0.5 line-clamp-2', WIDGET_LABEL)}>{item.snippet}</p> : null}
      <StoryMeta item={item} outlets className="mt-0.5" />
    </div>
  </li>
);

export const NewsDigest: React.FC<{ data: NewsResultsArtifact }> = ({ data }) => {
  const compact = useCompact();
  const live = useLiveData();
  const frame = useCardFrame();
  const items = useMemo(() => (data.items ?? []).filter((n) => n?.title && n.url), [data.items]);
  const [showAll, setShowAll] = useState(false);
  const [reading, setReading] = useState<NewsItem | null>(null);

  // What was asked for shows as chosen while it is on its way.
  const asked = live.refreshing && typeof live.patch?.topic === 'string' ? live.patch.topic : undefined;
  const topic = (asked ?? (data.query ? '' : data.topic || 'top')).toLowerCase() as Topic;
  const reader = reading ? <ArticleReader item={reading} stories={items} onClose={() => setReading(null)} /> : null;

  if (compact) {
    if (!items.length) return null;
    const more = items.length - 3;
    return (
      <Surface tone="plain" header={<SurfaceTitle>{heading(data)}</SurfaceTitle>} right={<Credit data={data} asOf={live.asOf} />}>
        <SurfaceBody className="news-page">
          <ul className="news-glance m-0 list-none p-0">
            {items.slice(0, 3).map((n, i) => <Glimpse key={n.url} item={n} lead={i === 0} onRead={setReading} />)}
          </ul>
          <Stale data={data} />
          {more > 0 && frame.showAll ? (
            <button type="button" onClick={frame.showAll} className={cn('-mx-1.5 mt-2 px-1.5 py-0.5 text-xs font-medium leading-4 text-[var(--ds-ink)] can-hover:hover:bg-[var(--ds-hover)] coarse:min-h-11', RADIUS_CONTROL, FOCUS_RING)}>
              {more} more {more === 1 ? 'story' : 'stories'}
            </button>
          ) : null}
        </SurfaceBody>
        {reader}
      </Surface>
    );
  }

  const [lead, ...rest] = items;
  const many = rest.length > FIRST + SLACK;
  const shown = showAll || !many ? rest : rest.slice(0, FIRST);
  return (
    <Surface header={<SurfaceTitle>{heading(data)}</SurfaceTitle>} right={<Credit data={data} asOf={live.asOf} />}>
      <SurfaceBody className="news-page space-y-3">
        {live.canRefresh ? (
          <FilterChips
            label="Section"
            scroll
            value={topic}
            onChange={(next) => {
              setShowAll(false);
              void live.refresh({ topic: next, query: undefined });
            }}
            options={TOPICS.map((t) => ({ ...t, disabled: live.refreshing && t.value !== topic }))}
          />
        ) : null}
        <Stale data={data} />
        {lead ? (
          <div aria-busy={live.refreshing || undefined} className={cn('transition-opacity duration-[var(--ds-motion-medium)]', live.refreshing && 'pointer-events-none opacity-50')}>
            <Lead key={lead.url} item={lead} onRead={setReading} />
            {shown.length ? <div className="news-columns mt-3">{shown.map((n) => <Story key={n.url} item={n} onRead={setReading} />)}</div> : null}
            {many ? (
              <Button variant="ghost" size="sm" className="-ms-3 mt-1" aria-expanded={showAll} onClick={() => setShowAll((v) => !v)}>
                {showAll ? 'Show fewer' : `Show ${rest.length - FIRST} more`}
              </Button>
            ) : null}
          </div>
        ) : (
          <p className={cn('m-0', WIDGET_BODY)}>No stories here right now.{live.canRefresh ? ' Try another section.' : ''}</p>
        )}
      </SurfaceBody>
      {reader}
    </Surface>
  );
};
