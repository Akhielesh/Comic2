import React, { useEffect, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import type { NewsItem } from '../../../../apiTypes';
import type { OpenCoverage, ReadArticleResult } from '../../../../shared/article';
import { findOpenCoverage } from '../../../../services/chatApi';
import { cn } from '../../../../lib/utils';
import { Skeleton } from '../../../ds/Skeleton';
import { FOCUS_RING, RADIUS_CONTROL, TWO_LINE_TEXT, WIDGET_BODY, WIDGET_CAPTION } from '../../studioDesign';
import { SourceTile } from '../../SourcePanel';
import { GlanceMeta, relativeTime } from '../kit';
import { sourceOf } from './articleText';

// The same story at publishers that let everyone read it: what the reader offers when a page is closed to us.

const asItem = (o: OpenCoverage): NewsItem => ({
  title: o.title,
  url: o.url,
  ...(o.source ? { source: o.source } : {}),
  ...(o.sourceDomain ? { sourceDomain: o.sourceDomain } : {}),
  ...(o.publishedAt ? { publishedAt: o.publishedAt } : {}),
  ...(o.dek ? { snippet: o.dek } : {}),
  ...(o.readMinutes ? { readMinutes: o.readMinutes } : {})
});

/** What the news feed itself put with this story: here at once, before anything is checked. */
const fromFeed = (item: NewsItem): OpenCoverage[] => (item.related ?? []).filter((r) => !r.paywall && r.url !== item.url).slice(0, 3).map(({ paywall: _paywall, ...r }) => r);

export const useOpenPieces = (item: NewsItem, article: ReadArticleResult | null, wanted: boolean): { looking: boolean; checked: boolean; pieces: OpenCoverage[] } => {
  const [found, setFound] = useState<{ url: string; others: OpenCoverage[] } | null>(null);
  useEffect(() => {
    if (!wanted) return;
    let gone = false;
    const { title, source } = sourceOf(item, article);
    void findOpenCoverage({ url: article?.resolvedUrl ?? item.url, title, source, publishedAt: article?.publishedAt ?? item.publishedAt, lang: article?.lang }).then((others) => {
      if (!gone) setFound({ url: item.url, others });
    });
    return () => {
      gone = true;
    };
  }, [wanted, item, article]);
  const mine = found?.url === item.url ? found : null;
  return { looking: wanted && !mine, checked: Boolean(mine?.others.length), pieces: mine?.others.length ? mine.others : fromFeed(item) };
};

/** `checked`: these pages were read and are open. Without it they are only what the news list put with the story, and it says so. */
export const OpenPieces: React.FC<{ looking: boolean; checked: boolean; pieces: readonly OpenCoverage[]; onRead: (item: NewsItem) => void }> = ({ looking, checked, pieces, onRead }) => {
  if (!looking && !pieces.length) return <p className={cn('m-0', WIDGET_BODY)}>No open version of this story turned up. The original link above is the way in.</p>;
  const heading = looking || checked ? 'The same story, open to read' : 'How others tell it';
  return (
    <section aria-label={heading} aria-busy={looking || undefined}>
      <h3 className="m-0 text-[length:var(--ds-text-md)] font-semibold leading-6">{heading}</h3>
      {checked ? null : <p role="status" className={cn('m-0 mt-0.5', WIDGET_CAPTION)}>{looking ? 'Checking which ones open here' : 'Some of these may ask for a subscription too.'}</p>}
      <ul className="m-0 mt-2 list-none divide-y divide-[var(--ds-hairline)] border-y border-[var(--ds-hairline)] p-0">
        {pieces.map((o) => (
          <li key={o.url}>
            <button type="button" onClick={() => onRead(asItem(o))} className={cn('group -mx-2 flex w-[calc(100%+1rem)] items-start gap-3 px-2 py-3 text-start can-hover:hover:bg-[var(--ds-hover)]', RADIUS_CONTROL, FOCUS_RING, '-outline-offset-2')}>
              <SourceTile site={o.source || o.sourceDomain || o.title} className="mt-0.5" />
              <span className="min-w-0 flex-1">
                <span className={cn('block font-medium', WIDGET_BODY, TWO_LINE_TEXT)}>{o.title}</span>
                <GlanceMeta className="mt-0.5" items={[o.source || o.sourceDomain, o.differs || relativeTime(o.publishedAt), o.readMinutes ? `${o.readMinutes} min` : null]} />
                {o.dek ? <span className={cn('mt-1 block text-[length:var(--ds-text-sm)] leading-5 text-[var(--ds-muted)]', TWO_LINE_TEXT)}>{o.dek}</span> : null}
              </span>
              <ArrowRight aria-hidden="true" className="mt-1 size-4 shrink-0 text-[var(--ds-muted)] rtl:-scale-x-100" />
            </button>
          </li>
        ))}
        {looking && pieces.length < 2
          ? [0, 1].slice(pieces.length).map((i) => (
              <li key={`wait-${i}`} aria-hidden="true" className="flex items-start gap-3 py-3">
                <Skeleton className="size-6" />
                <span className="min-w-0 flex-1 space-y-2">
                  <Skeleton className="h-4 w-4/5" />
                  <Skeleton className="h-3 w-2/5" />
                </span>
              </li>
            ))
          : null}
      </ul>
    </section>
  );
};
