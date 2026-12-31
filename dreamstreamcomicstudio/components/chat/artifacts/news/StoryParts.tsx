import React, { useState } from 'react';
import { BookOpen, ChevronDown, Lock } from 'lucide-react';
import type { NewsItem, NewsStoryLink } from '../../../../apiTypes';
import { peekArticle } from '../../../../services/chatApi';
import { cn } from '../../../../lib/utils';
import { Button } from '../../../ds/Button';
import { Collapse } from '../../../ds/Collapse';
import { HoverPanel, type HoverPanelTrigger } from '../../../ds/HoverPanel';
import { FOCUS_RING, RADIUS_CONTROL, TWO_LINE_TEXT, WIDGET_BODY, WIDGET_LABEL } from '../../studioDesign';
import { SourceTile } from '../../SourcePanel';
import { hostOf } from '../../sourceText';
import { GlanceMeta, PictureLight, relativeTime, useCoarsePointer } from '../kit';
import { pictureSrc } from './ArticleBody';
import { firstLines } from './articleText';

// The parts of a story on a news card: who reports it and when, its picture, its first lines on hover or focus, and the
// other outlets that carry it. All of it comes with the card; pointing at a story asks nobody anything.

export type Outlet = Pick<NewsStoryLink, 'url' | 'source' | 'sourceDomain'>;
/** The outlet's name. A news redirect's own address is never one. */
export const outletOf = (n: Outlet): string => {
  const host = hostOf(n.url);
  return n.source || n.sourceDomain || (/(^|\.)news\.google\.com$/i.test(host) ? '' : host) || 'News';
};

export const ForSubscribers: React.FC = () => (
  <span className="inline-flex items-center gap-1">
    <Lock aria-hidden="true" className="size-3 shrink-0" />
    For subscribers
  </span>
);

/** The other pieces on the same story, newest first. */
export const othersOf = (n: NewsItem): NewsStoryLink[] => (n.related ?? []).filter((r) => r.url !== n.url).sort((a, b) => (b.publishedAt ?? '').localeCompare(a.publishedAt ?? ''));
/** How many outlets carry it, this one included. */
export const outletCount = (n: NewsItem): number => Math.max(n.outlets ?? 1, new Set([n, ...othersOf(n)].map(outletOf)).size);

/** Who, when, how long, and whether it can be read without a subscription. */
export const StoryMeta: React.FC<{ item: NewsItem; outlets?: boolean; className?: string }> = ({ item, outlets, className }) => {
  const count = outletCount(item);
  return (
    <GlanceMeta
      className={className}
      items={[<span className="font-medium text-[var(--ds-ink)]">{outletOf(item)}</span>, relativeTime(item.publishedAt), item.readMinutes ? `${item.readMinutes} min` : null, outlets && count > 1 ? `${count} outlets` : null, item.paywall ? <ForSubscribers /> : null]}
    />
  );
};

export const StoryPicture: React.FC<{ src: string | undefined; className?: string; onGone?: () => void; instead?: React.ReactNode }> = ({ src, className, onGone, instead = null }) => {
  const safe = pictureSrc(src);
  const [gone, setGone] = useState<string>();
  if (!safe || gone === safe) return instead;
  return (
    <PictureLight className={cn('news-picture bg-[var(--ds-well)]', RADIUS_CONTROL, className)}>
      <img src={safe} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => { setGone(safe); onGone?.(); }} className="absolute inset-0 size-full object-cover" />
    </PictureLight>
  );
};

/** What a story starts with: the feed's own lines, or the first ones of a page that was already read. */
export const openingOf = (n: NewsItem): string => n.snippet || firstLines(peekArticle(n.url));

const OutletRow: React.FC<{ piece: NewsStoryLink; onRead: () => void }> = ({ piece, onRead }) => (
  <button type="button" onClick={onRead} className={cn('-mx-2 flex w-[calc(100%+1rem)] items-start gap-2 px-2 py-1.5 text-start can-hover:hover:bg-[var(--ds-hover)] coarse:min-h-11', RADIUS_CONTROL, FOCUS_RING, '-outline-offset-2')}>
    <SourceTile site={outletOf(piece)} size="sm" className="mt-0.5" />
    <span className="min-w-0 flex-1">
      <span className={cn('block text-[length:var(--ds-text-sm)] leading-[1.125rem] text-[var(--ds-ink)]', TWO_LINE_TEXT)}>{piece.title}</span>
      <GlanceMeta items={[outletOf(piece), relativeTime(piece.publishedAt), piece.paywall ? <ForSubscribers /> : null]} />
    </span>
  </button>
);

/** How the other outlets put it. */
export const OutletList: React.FC<{ item: NewsItem; most?: number; onRead: (item: NewsItem) => void; className?: string }> = ({ item, most = 6, onRead, className }) => (
  <ul className={cn('m-0 list-none p-0', className)}>
    {othersOf(item).slice(0, most).map((r) => <li key={r.url} className="min-w-0"><OutletRow piece={r} onRead={() => onRead(r)} /></li>)}
  </ul>
);

/** "4 outlets": opens the other pieces on this story in place. */
export const OutletsToggle: React.FC<{ item: NewsItem; onRead: (item: NewsItem) => void }> = ({ item, onRead }) => {
  const [open, setOpen] = useState(false);
  const id = React.useId();
  if (!othersOf(item).length) return null;
  return (
    <>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen((v) => !v)}
        className={cn('-mx-1.5 mt-1 inline-flex items-center gap-1 px-1.5 py-0.5 text-xs font-medium leading-4 text-[var(--ds-ink)] can-hover:hover:bg-[var(--ds-hover)] coarse:min-h-11', RADIUS_CONTROL, FOCUS_RING)}
      >
        {outletCount(item)} outlets on this
        <ChevronDown aria-hidden="true" className={cn('size-3.5 transition-transform duration-[var(--ds-motion-medium)] motion-reduce:transition-none', open && 'rotate-180')} />
      </button>
      <Collapse open={open} id={id}><OutletList item={item} onRead={onRead} /></Collapse>
    </>
  );
};

const Preview: React.FC<{ item: NewsItem; wordsId: string; onRead: () => void }> = ({ item, wordsId, onRead }) => {
  const opening = openingOf(item);
  const others = othersOf(item).slice(0, 3);
  return (
    <div className="space-y-2.5 p-3.5">
      <div className="flex min-w-0 items-center gap-2">
        <SourceTile site={outletOf(item)} />
        <StoryMeta item={item} />
      </div>
      <div id={wordsId} className="space-y-2">
        {opening ? <p className={cn('m-0', WIDGET_BODY, 'line-clamp-6')}>{opening}</p> : null}
        {others.length ? (
          <div>
            <p className={cn('m-0', WIDGET_LABEL)}>{opening ? 'Others put it this way' : 'How others put it'}</p>
            <ul className="m-0 mt-1 list-none space-y-1.5 p-0">
              {others.map((r) => (
                <li key={r.url}>
                  <span className={cn('block text-[length:var(--ds-text-sm)] leading-[1.125rem]', TWO_LINE_TEXT)}>{r.title}</span>
                  <GlanceMeta items={[outletOf(r), relativeTime(r.publishedAt)]} />
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
      <Button size="sm" variant="outline" onClick={onRead}><BookOpen /> Read here</Button>
    </div>
  );
};

/**
 * A headline that opens its story. With a mouse or a keyboard, resting on it shows the first lines and how others put
 * it; with a finger a tap opens the story straight away.
 */
export const Headline: React.FC<{ item: NewsItem; onRead: () => void; peek?: boolean; className?: string }> = ({ item, onRead, peek = true, className }) => {
  const coarse = useCoarsePointer();
  const button = (trigger?: HoverPanelTrigger) => (
    <button
      type="button"
      data-headline=""
      {...trigger}
      onClick={(e) => {
        trigger?.onClick(e);
        if (!e.defaultPrevented) onRead();
      }}
      className={cn('block w-full text-start text-[var(--ds-ink)]', className)}
    >
      {item.title}
    </button>
  );
  if (coarse || !peek || (!openingOf(item) && !othersOf(item).length)) return button();
  return (
    <HoverPanel
      label={`First lines: ${item.title}`}
      panel={(s) => (
        <Preview
          item={item}
          wordsId={s.wordsId}
          onRead={() => {
            s.close();
            onRead();
          }}
        />
      )}
    >
      {button}
    </HoverPanel>
  );
};
