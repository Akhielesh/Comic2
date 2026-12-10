// A series' public page (/c/<slug>; PUB-2): what readers see for a series link. A hero with issue 1's cover and the
// series' title and line, "Series · 4 issues · Rated PG", one filled button ("Start with Issue 1", or "Continue Issue 3 ·
// page 5" from this device's history), Follow (this device only, no account), and the issues as rows on a phone and a
// grid from 768 px (4-6 columns on a desktop, at most 1440 wide). Read-only: every link is an issue's own /c/<slug>.
// English chrome (owner decision 24); the series' own words are its source language.

import React, { useMemo, useState } from 'react';
import { BellPlus, BellRing, BookOpen } from 'lucide-react';
import type { ComicDoc } from '../../../../shared/comic/doc';
import { issuesWord, readPublicSeries } from '../../../../shared/comic/release/set';
import { cn } from '../../../../lib/utils';
import { FOCUS_RING, HEADING, OVERLINE, RADIUS_CONTROL, RADIUS_PANEL } from '../../../chat/studioDesign';
import { continueIn, followedSeries, setFollowed } from './seriesReader';

export interface SeriesPageProps {
  doc: ComicDoc;
  urls: Record<string, string> | null;
  slug: string;
  rating?: string;
}

export const SeriesPage: React.FC<SeriesPageProps> = ({ doc, urls, slug, rating }) => {
  const series = useMemo(() => readPublicSeries(doc.series), [doc.series]);
  const [followed, setFollowedState] = useState(() => followedSeries().includes(slug));
  const resume = useMemo(() => continueIn(series), [series]);
  const members = series?.members ?? [];
  const first = members[0];
  const urlOf = (path?: string) => (path && urls ? urls[path] : undefined);
  const hero = urlOf(doc.cover?.render?.asset?.path) ?? urlOf(first?.cover?.path);
  const title = doc.brief?.title || doc.cover?.title || 'Series';
  const primary = resume
    ? { href: `/c/${resume.member.slug}${resume.page > 1 ? `?p=${resume.page}` : ''}`, label: `Continue Issue ${resume.member.n}${resume.page > 1 ? ` · page ${resume.page}` : ''}` }
    : first
      ? { href: `/c/${first.slug}`, label: `Start with Issue ${first.n}` }
      : null;
  return (
    <main className="min-h-full bg-[var(--ds-canvas)] text-[var(--ds-ink)]" data-part="series-page" lang="en">
      <section className="relative overflow-hidden border-b border-[var(--ds-hairline)]">
        {hero && <img src={hero} alt="" aria-hidden className="absolute inset-0 h-full w-full scale-110 object-cover opacity-30 blur-2xl" />}
        <div className="relative mx-auto grid max-w-[1440px] gap-6 px-4 py-8 sm:px-6 md:grid-cols-[minmax(0,240px)_1fr] md:items-end md:py-12">
          {hero && <img src={hero} alt={`Cover of ${title}`} className={cn('mx-auto w-40 shadow-[shadow:var(--ds-shadow-lift)] md:mx-0 md:w-full', RADIUS_PANEL)} />}
          <div className="min-w-0 text-center md:text-start">
            <p className={OVERLINE}>
              Series · {issuesWord(members.length)}
              {rating ? ` · Rated ${rating}` : ''}
            </p>
            <h1 className={cn(HEADING, 'mt-2 text-[30px] leading-tight [overflow-wrap:anywhere] md:text-[44px]')} dir="auto">
              {title}
            </h1>
            {doc.brief?.logline && (
              <p className="mx-auto mt-3 max-w-2xl text-[16px] text-[var(--ds-muted)] [overflow-wrap:anywhere] md:mx-0" dir="auto">
                {doc.brief.logline}
              </p>
            )}
            <div className="mt-5 flex flex-wrap justify-center gap-2 md:justify-start">
              {primary && (
                <a href={primary.href} data-primary="" className={cn('inline-flex min-h-11 items-center gap-2 bg-[var(--ds-ink)] px-5 text-[15px] font-semibold text-[var(--ds-canvas)]', RADIUS_CONTROL, FOCUS_RING)}>
                  <BookOpen className="h-4 w-4" aria-hidden /> {primary.label}
                </a>
              )}
              <button
                type="button"
                aria-pressed={followed}
                onClick={() => setFollowedState(setFollowed(slug, !followed))}
                className={cn('inline-flex min-h-11 items-center gap-2 border border-[var(--ds-hairline)] px-4 text-[14px] font-medium hover:bg-[var(--ds-hover)]', RADIUS_CONTROL, FOCUS_RING)}
              >
                {followed ? <BellRing className="h-4 w-4" aria-hidden /> : <BellPlus className="h-4 w-4" aria-hidden />}
                {followed ? 'Following on this device' : 'Follow'}
              </button>
            </div>
          </div>
        </div>
      </section>
      <section aria-labelledby="episodes" className="mx-auto max-w-[1440px] px-4 py-6 sm:px-6">
        <h2 id="episodes" className={cn(HEADING, 'text-[18px]')}>
          Issues
        </h2>
        {members.length === 0 ? (
          <p className="mt-3 text-[14px] text-[var(--ds-muted)]">No issues are out yet.</p>
        ) : (
          <ol className="mt-3 grid gap-2 md:grid-cols-2 md:gap-4 lg:grid-cols-4 2xl:grid-cols-6">
            {members.map((m) => {
              const cover = urlOf(m.cover?.path);
              return (
                <li key={m.slug}>
                  <a href={`/c/${m.slug}`} className={cn('flex gap-3 p-2 hover:bg-[var(--ds-hover)] md:flex-col md:p-0', RADIUS_PANEL, FOCUS_RING)}>
                    <span className={cn('block w-16 shrink-0 overflow-hidden bg-[var(--ds-well)] md:w-full', RADIUS_CONTROL)}>
                      <span className="block aspect-[2/3]">{cover && <img src={cover} alt="" loading="lazy" className="h-full w-full object-cover object-top" />}</span>
                    </span>
                    <span className="min-w-0 self-center md:self-start">
                      <span className="block text-[12px] font-semibold tabular-nums text-[var(--ds-muted)]">Issue {m.n}</span>
                      <span className="block text-[15px] font-semibold [overflow-wrap:anywhere]" dir="auto">
                        {m.title}
                      </span>
                      <span className="block text-[12px] text-[var(--ds-muted)]">
                        {m.pageCount ? `${m.pageCount} ${m.pageCount === 1 ? 'page' : 'pages'}` : ''}
                        {m.rating ? ` · ${m.rating}` : ''}
                      </span>
                    </span>
                  </a>
                </li>
              );
            })}
          </ol>
        )}
      </section>
    </main>
  );
};

export default SeriesPage;
