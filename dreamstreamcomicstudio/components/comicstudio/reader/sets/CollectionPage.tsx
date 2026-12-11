// A collection's public page (/c/<slug>; PUB-3): the cover with its masthead, issue line and cover lines in the
// wrapper's face, then the contents (number, title, page it starts on, rating), the editor's note, and Start reading.
// Each story opens in its own reader (/c/<story>?in=<this page>): its own pages, reading direction, lettering, languages
// and downloads under its author's switch, with "Story 2 of 4 · Contents" and "Next story" around it. Phone: stacked;
// from 768 px the cover sits beside the contents. Read-only; English chrome (owner decision 24).

import React, { useMemo, useState } from 'react';
import { BookOpen, Printer } from 'lucide-react';
import type { PublicPublicationInfo } from '../../../../shared/comic/publication';
import { publicDownloadsAllowed } from '../../export/publicLanguages';
import { loadPublicComicBySlug } from '../../studioApi';
import { collectionPrintRun } from '../../share/printRun';
import type { ComicDoc } from '../../../../shared/comic/doc';
import { contentsOf, storiesWord, WRAPPERS } from '../../../../shared/comic/release/collection';
import { readPublicPointer, readPublicSeries, visibleMembers } from '../../../../shared/comic/release/set';
import { cn } from '../../../../lib/utils';
import { FOCUS_RING, HEADING, OVERLINE, RADIUS_CONTROL, RADIUS_PANEL } from '../../../chat/studioDesign';
import { ReportDialog } from '../../safety/ReportDialog';
import { CollectionCover } from '../../sets/CollectionCover';
import { SeriesHeader } from './SeriesPage';

export interface CollectionPageProps {
  doc: ComicDoc;
  urls: Record<string, string> | null;
  slug: string;
  rating?: string;
  /** The publication's own word for it ("Magazine", "Family shelf"). */
  kindLabel?: string;
  embed?: boolean;
  canReport?: boolean;
  onClose?: () => void;
  /** PUB-4: the collection's publication (its download switch): "Print the magazine" while downloads are on. */
  publication?: PublicPublicationInfo;
}

const PrintKeepSheet = React.lazy(() => import('../../share/PrintKeepSheet'));

export const CollectionPage: React.FC<CollectionPageProps> = ({ doc, urls, slug, rating, kindLabel, embed = false, canReport = false, onClose, publication }) => {
  const [reportOpen, setReportOpen] = useState(false);
  const [printOpen, setPrintOpen] = useState(false);
  const set = useMemo(() => readPublicSeries(doc.series), [doc.series]);
  const front = set?.front ?? { wrapper: 'magazine' as const };
  const theme = WRAPPERS[front.wrapper];
  // PUB-5: a collection lists the stories that are out when the page opens (one still to come joins at its time).
  const [now] = useState(Date.now);
  const members = useMemo(() => visibleMembers(set, now), [set, now]);
  const contents = contentsOf(members);
  const issue = readPublicPointer(doc.issueOf);
  const title = doc.brief?.title || doc.cover?.title || 'Collection';
  const urlOf = (path?: string) => (path && urls ? urls[path] : undefined);
  const cover = urlOf(doc.cover?.render?.asset?.path);
  // The print preview shows the cover in its own shape (never stretched to the trim).
  const coverAsset = doc.cover?.render?.asset;
  const coverShape = coverAsset?.w && coverAsset.h ? { aspect: coverAsset.w / coverAsset.h } : undefined;
  const story = (s: string) => `/c/${s}?in=${slug}`;
  return (
    <main className="min-h-full bg-[var(--ds-canvas)] text-[var(--ds-ink)]" data-part="collection-page" lang="en">
      {!embed && <SeriesHeader title={title} canReport={canReport} onReport={() => setReportOpen(true)} onClose={onClose} />}
      <div className="mx-auto grid max-w-[1200px] gap-6 px-4 py-6 sm:px-6 md:grid-cols-[minmax(0,360px)_1fr] md:items-start md:py-10">
        <div className="mx-auto w-full max-w-[360px]">
          <CollectionCover wrapper={front.wrapper} image={cover} masthead={front.masthead || title} issueLine={front.issueLine} lines={front.lines} alt={`Cover of ${title}`} className={cn('shadow-[shadow:var(--ds-shadow-lift)]', RADIUS_PANEL)} />
        </div>
        <div className="min-w-0">
          <p className={OVERLINE}>
            {kindLabel || theme.label} · {storiesWord(members.length)}
            {rating ? ` · Rated ${rating}` : ''}
          </p>
          <h1 className={cn(HEADING, 'mt-2 text-[28px] leading-tight [overflow-wrap:anywhere] md:text-[40px]')} dir="auto">
            {title}
          </h1>
          {issue && (
            <p className="mt-1 text-[14px] text-[var(--ds-muted)]">
              <a className={cn('underline', FOCUS_RING)} href={`/c/${issue.slug}`}>
                Issue {issue.n} of {issue.title}
              </a>
            </p>
          )}
          {doc.brief?.logline && (
            <p className="mt-3 max-w-2xl text-[16px] text-[var(--ds-muted)] [overflow-wrap:anywhere]" dir="auto">
              {doc.brief.logline}
            </p>
          )}
          {contents[0] && (
            <a href={story(contents[0].slug)} data-primary="" className={cn('mt-5 inline-flex min-h-11 items-center gap-2 bg-[var(--ds-ink)] px-5 text-[15px] font-semibold text-[var(--ds-canvas)]', RADIUS_CONTROL, FOCUS_RING)}>
              <BookOpen className="h-4 w-4" aria-hidden /> Start reading
            </a>
          )}
          {/* PUB-4: the whole collection as one magazine, made on this device from the stories' public pages. */}
          {!embed && publication && urls && publicDownloadsAllowed(publication) && contents.length > 0 && (
            <button type="button" onClick={() => setPrintOpen(true)} className={cn('ml-2 mt-5 inline-flex min-h-11 items-center gap-2 border border-[var(--ds-hairline)] px-4 text-[15px] font-medium text-[var(--ds-ink)] hover:bg-[var(--ds-hover)]', RADIUS_CONTROL, FOCUS_RING)} data-part="collection-print">
              <Printer className="h-4 w-4" aria-hidden /> Print the magazine
            </button>
          )}
          <section aria-labelledby="contents" className={cn('mt-6 p-4 sm:p-5', RADIUS_PANEL)} style={{ background: theme.paper, color: theme.ink }}>
            <h2 id="contents" className={cn(OVERLINE, 'm-0')} style={{ color: theme.ink }}>
              Contents
            </h2>
            {theme.belongsTo && <p className="m-0 mt-2 text-[13px]" style={{ color: theme.muted }}>This book belongs to ______________</p>}
            {contents.length === 0 ? (
              <p className="m-0 mt-3 text-[14px]">No stories are out yet.</p>
            ) : (
              <ol className="m-0 mt-3 list-none space-y-1 p-0">
                {contents.map((c) => {
                  const m = members.find((x) => x.slug === c.slug)!;
                  const thumb = urlOf(m.cover?.path);
                  return (
                    <li key={c.slug}>
                      <a href={story(c.slug)} className={cn('flex min-h-11 items-center gap-3 p-1.5 hover:opacity-80', RADIUS_CONTROL, FOCUS_RING)}>
                        <span className="w-6 text-[14px] font-semibold tabular-nums">{c.n}</span>
                        <span className={cn('block w-10 shrink-0 overflow-hidden', RADIUS_CONTROL)}>
                          <span className="block aspect-[2/3]">{thumb && <img src={thumb} alt="" loading="lazy" className="h-full w-full object-cover" />}</span>
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[15px] font-semibold" dir="auto">
                            {c.title}
                          </span>
                          <span className="block text-[12px]" style={{ color: theme.muted }}>
                            {m.rating ? `Rated ${m.rating}` : ''}
                          </span>
                        </span>
                        <span className="text-[13px] tabular-nums" style={{ color: theme.muted }} aria-label={`page ${c.page}`}>
                          p. {c.page}
                        </span>
                      </a>
                    </li>
                  );
                })}
              </ol>
            )}
            {front.note && (
              <div className="mt-5 border-t pt-4" style={{ borderColor: theme.muted }}>
                <h2 className={cn(OVERLINE, 'm-0')} style={{ color: theme.ink }}>{front.wrapper === 'magazine' ? 'From the editor' : 'A note'}</h2>
                <p className="m-0 mt-2 whitespace-pre-line text-[15px]" dir="auto">
                  {front.note}
                </p>
              </div>
            )}
          </section>
        </div>
      </div>
      {!embed && (
        <footer className="mx-auto max-w-[1200px] px-4 pb-8 pt-2 sm:px-6">
          <a href="/" className={cn('inline-flex min-h-11 items-center px-1 text-[13px] text-[var(--ds-muted)] hover:text-[var(--ds-ink)]', RADIUS_CONTROL, FOCUS_RING)}>
            Made with Comic Studio
          </a>
        </footer>
      )}
      {canReport && !embed && <ReportDialog slug={slug} open={reportOpen} onClose={() => setReportOpen(false)} title="Report this collection" />}
      {printOpen && publication && urls && (
        <React.Suspense fallback={null}>
          <PrintKeepSheet
            open
            onClose={() => setPrintOpen(false)}
            mode="reader"
            collection
            title={title}
            previewUrl={cover}
            previewPage={coverShape}
            run={collectionPrintRun({ publication, doc, urls }, (s, signal) => loadPublicComicBySlug(s, { signal }), contents.map((c) => c.slug))}
          />
        </React.Suspense>
      )}
    </main>
  );
};

export default CollectionPage;
