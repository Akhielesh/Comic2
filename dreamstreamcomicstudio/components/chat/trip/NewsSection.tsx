// News that may change the trip: newest first, with who wrote it and when, and the words of the page itself.
import React from 'react';
import { cn } from '../../../lib/utils';
import { WRAP_TEXT } from '../studioDesign';
import { SourceLink } from '../SourceLink';
import type { TripSectionProps } from './contract';
import { formatDay } from './format';
import { BODY_QUIET, LIST, QUIET, quietNote, Section, TextButton, useFew } from './listParts';

export const NewsSection: React.FC<TripSectionProps> = ({ board, mode }) => {
  const news = [...board.news].sort((a, b) => (b.publishedAt ?? '').localeCompare(a.publishedAt ?? ''));
  const { shown, more, showAll } = useFew('news', news, mode === 'card' ? 3 : 6);
  if (!news.length) {
    const none = quietNote({ board }, 'news', 'No recent news was found.');
    return none ? <Section name="news" title="In the news" said={none} /> : null;
  }
  return (
    <Section name="news" title="In the news">
      <ul className={LIST}>
        {shown.map((n) => (
          <li key={n.key} className="grid gap-x-6 gap-y-0.5 py-2.5 first:pt-0 [@container(min-width:40rem)]:grid-cols-[8.5rem_minmax(0,1fr)]">
            <p className={cn(QUIET, WRAP_TEXT, 'm-0 leading-5 tabular-nums')}>
              {n.publishedAt ? <time dateTime={n.publishedAt}>{formatDay(n.publishedAt.slice(0, 10), 'full')}</time> : 'No date given'}
              <span className="[@container(min-width:40rem)]:block"><span className="[@container(min-width:40rem)]:hidden">, </span>{n.site}</span>
            </p>
            <div className="min-w-0">
              <SourceLink source={{ url: n.url, title: n.title, site: n.site, ...(n.snippet ? { snippet: n.snippet } : {}), ...(n.publishedAt ? { publishedAt: n.publishedAt } : {}) }} className={cn('text-[length:var(--ds-text-base)] font-medium leading-5 text-[var(--ds-ink)]', WRAP_TEXT)}>
                {n.title}
              </SourceLink>
              {n.snippet ? <p className={cn(BODY_QUIET, WRAP_TEXT, 'm-0 mt-0.5 max-w-[72ch]')}>{n.snippet}</p> : null}
            </div>
          </li>
        ))}
      </ul>
      {more ? <TextButton className="mt-1" onClick={showAll}>{`Show ${more} more`}</TextButton> : null}
    </Section>
  );
};
