// The two Studio samples at the end of the Library, and the page one opens on (`?sample=`; docs/features/
// public-library.md § Studio samples). A sample is a page of the Library with an address of its own.
import React from 'react';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { cn } from '../../../lib/utils';
import { FOCUS_RING } from '../../chat/studioDesign';
import { ComicSampleReader } from '../../comicshost/ComicSampleReader';
import { SAMPLE_COVER_URL, SAMPLE_LOOKS } from './sampleArt';

export type SampleStory = 'paper-boat' | 'last-tram';
const SAMPLES = [
  { id: 'last-tram' as const, title: 'The Last Tram', note: 'One last ride through a city after dark.', image: '/assets/comic-sample/last-tram-page-1-480.webp', detail: 'A city story · 2 pages' },
  { id: 'paper-boat' as const, title: 'The Paper Boat', note: 'A small boat. A big adventure for Mira and Biscuit.', image: SAMPLE_COVER_URL, detail: 'An everyday adventure · 2 pages' }
];

export const sampleFromLocation = (): SampleStory | null => {
  const value = new URLSearchParams(window.location.search).get('sample');
  return value === 'paper-boat' || value === 'last-tram' ? value : null;
};
export const libraryHref = (sample?: SampleStory): string => {
  const url = new URL(window.location.href);
  url.searchParams.set('view', 'gallery');
  url.searchParams.delete('id');
  if (sample) url.searchParams.set('sample', sample);
  else url.searchParams.delete('sample');
  url.hash = '';
  return `${url.pathname}${url.search}${url.hash}`;
};

type Navigate = (event: React.MouseEvent<HTMLAnchorElement>, story: SampleStory | null) => void;

export const LibrarySamples: React.FC<{ onNavigate: Navigate }> = ({ onNavigate }) => (
  <section aria-labelledby="library-samples-title" className="library-samples">
    <div className="library-section-heading"><h2 id="library-samples-title">Studio samples</h2><span>Two short stories to try the reader</span></div>
    <div className="library-sample-grid">
      {SAMPLES.map((story) => (
        <a key={story.id} href={libraryHref(story.id)} onClick={(event) => onNavigate(event, story.id)} className={cn('library-sample-card', FOCUS_RING)} aria-label={`Read ${story.title}`}>
          <div className="library-sample-image" data-story={story.id}><img src={story.image} srcSet={story.id === 'last-tram' ? '/assets/comic-sample/last-tram-page-1-480.webp 480w, /assets/comic-sample/last-tram-page-1-768.webp 768w, /assets/comic-sample/last-tram-page-1-1200.webp 1200w' : undefined} sizes={story.id === 'last-tram' ? '(max-width: 639px) 44vw, 24vw' : undefined} alt="" width={story.id === 'paper-boat' ? 768 : 480} height={story.id === 'paper-boat' ? 1152 : 384} loading="lazy" decoding="async" /></div>
          <div className="library-sample-copy"><h3>{story.title}</h3><p className="library-sample-note">{story.note}</p><p className="library-sample-detail">{story.detail}</p><span className="library-read-link">Read the story <ArrowRight aria-hidden /></span></div>
        </a>
      ))}
    </div>
  </section>
);

export const LibrarySampleReader: React.FC<{ sample: SampleStory; titleRef: React.Ref<HTMLHeadingElement>; onNavigate: Navigate }> = ({ sample, titleRef, onNavigate }) => (
  <section aria-labelledby="library-sample-title" className="library-reader">
    <a className={cn('library-back', FOCUS_RING)} href={libraryHref()} onClick={(event) => onNavigate(event, null)}><ArrowLeft aria-hidden /> Back to Library</a>
    <div className="library-reader-heading">
      <p className="library-eyebrow">Studio sample · 2 pages</p>
      <h1 id="library-sample-title" ref={titleRef} tabIndex={-1}>{SAMPLES.find((story) => story.id === sample)?.title}</h1>
      <p>Read at your own pace. Use the arrows or swipe to turn the page.</p>
    </div>
    <ComicSampleReader key={sample} look={SAMPLE_LOOKS[0]} standalone story={sample} />
    <a className={cn('library-back', FOCUS_RING)} href={libraryHref()} onClick={(event) => onNavigate(event, null)}><ArrowLeft aria-hidden /> Find your next read</a>
  </section>
);
