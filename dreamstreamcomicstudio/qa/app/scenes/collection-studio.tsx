// QA scene `collection-studio` (PUB-3; the scene contract is in qa/app/index.tsx): a magazine of four synthetic stories,
// for the layout smoke at every width (320 to 2560, 852×393 landscape included).
//
//   ?surface=app&scene=collection-studio               the collection studio: Stories (one story shared more narrowly
//                                                      than a Library pick, one not out yet), the preview beside it
//                                                      from 768 px paging through the collection as it prints
//                                     &view=page       the collection's public page (cover, contents, editor's note)
//                                     &view=shelves    the Library's Series and Collections & magazines shelves
//
// Nothing reaches the network: the studio's reads and writes are local stand-ins, the shelves are handed their rows, and
// the covers are the app's own sample art. Synthetic comics only.

import React from 'react';
import { CANVAS_BG, INK } from '../../../components/chat/studioDesign';
import { cn } from '../../../lib/utils';
import { createEmptyDoc, type ComicDoc } from '../../../shared/comic/doc';
import type { PublicationOwnerView } from '../../../shared/comic/publication';
import { SAMPLE_COVER_URL } from '../../../components/comicstudio/library/sampleArt';
import { SetShelves } from '../../../components/comicstudio/library/SetShelves';
import type { SetShelfCard } from '../../../components/comicstudio/library/setShelves';
import { CollectionPage } from '../../../components/comicstudio/reader/sets/CollectionPage';
import { CollectionStudio } from '../../../components/comicstudio/sets/CollectionStudio';
import { useGalleryStudio } from '../../../components/comicstudio/style/StyleSamplesGallery';
import { makeSampleDoc } from '../../../components/comicstudio/conversation/testing/fixtures';
import type { QaAppScene } from '../index';

const STORIES = [
  { id: 'qa-dragon', title: 'Dragon Days' },
  { id: 'qa-bus', title: 'Night Bus' },
  { id: 'qa-fog', title: 'Fog Harbour, a Very Long Story Title That Has to Wrap Somewhere' },
  { id: 'qa-kite', title: 'Kite Weather' }
];
const SLUG = (c: string) => c.repeat(17);

export const collectionSceneDoc = (): ComicDoc =>
  makeSampleDoc({
    id: 'qa-room4',
    pages: [],
    brief: { title: 'Room 4 Monthly', logline: 'Four short comics from one classroom, one winter.', notes: [] },
    set: { v: 1, kind: 'collection', wrapper: 'magazine', masthead: 'Room 4', issueLine: 'No. 1 · Winter 2026', note: 'Welcome to our first issue. Every story here was made by someone in Room 4.', members: STORIES.map((s, i) => ({ projectId: s.id, n: i + 1 })) }
  } as Partial<ComicDoc>);

const VIEW = {
  visibility: 'private',
  status: null,
  languages: ['en'],
  allowDownload: true,
  allowEmbed: true,
  showCreator: false,
  publishedRev: 0,
  docRev: 1,
  behind: false,
  readiness: {
    ok: true,
    drawnPages: 0,
    plannedPages: 0,
    missing: [],
    stalePages: [],
    safety: { status: 'cleared', blockedPages: [], reasons: [] },
    languages: [],
    series: {
      listed: 3,
      total: 4,
      stories: [
        { projectId: 'qa-dragon', state: 'listed', rating: 'G', visibility: 'public', title: 'Dragon Days' },
        { projectId: 'qa-bus', state: 'listed', rating: 'PG', visibility: 'unlisted', title: 'Night Bus' },
        { projectId: 'qa-fog', state: 'unpublished' },
        { projectId: 'qa-kite', state: 'listed', rating: 'G', visibility: 'public', title: 'Kite Weather' }
      ]
    }
  }
} as unknown as PublicationOwnerView;

const projects = STORIES.map((s) => ({ id: s.id, name: s.title, state: { studioVersion: 4, coverImageUrl: SAMPLE_COVER_URL } })) as never;

const Studio: React.FC = () => {
  const studio = useGalleryStudio(collectionSceneDoc());
  return <CollectionStudio studio={studio} onBack={() => undefined} projects={projects} onOpen={() => undefined} api={{ publication: async () => VIEW, publish: async () => null, change: async () => [] }} />;
};

const pageDoc = (): ComicDoc => ({
  ...createEmptyDoc('qa-room4-page', 'Room 4 Monthly', 1),
  brief: { title: 'Room 4 Monthly', logline: 'Four short comics from one classroom, one winter.', notes: [] },
  cover: { title: 'Room 4 Monthly', render: { status: 'none', history: [] } },
  series: {
    kind: 'collection',
    count: STORIES.length,
    members: STORIES.map((s, i) => ({ slug: SLUG(String.fromCharCode(65 + i)), n: i + 1, title: s.title, pageCount: 4 + i, rating: i === 1 ? 'PG' : 'G' })),
    front: { wrapper: 'magazine', masthead: 'Room 4', issueLine: 'No. 1 · Winter 2026', note: 'Welcome to our first issue. Every story here was made by someone in Room 4.', lines: STORIES.map((s) => s.title) }
  }
}) as ComicDoc;

const shelfCard = (id: string, kind: 'series' | 'collection', name: string, count: number): SetShelfCard => ({ id, slug: SLUG(id.slice(-1).toUpperCase()), name, kind, count, members: Array.from({ length: count }, (_, i) => ({ s: SLUG(String(i)), n: i + 1 })), rating: 'G' });
const loadShelves = async () => ({
  rows: [shelfCard('qa-s1', 'series', 'Moon Pirates', 4), shelfCard('qa-s2', 'series', 'The Lighthouse Keepers of the Northern Sea', 2), shelfCard('qa-c1', 'collection', 'Room 4 Monthly', 4), shelfCard('qa-c2', 'collection', 'Tales of Mira', 3)],
  followed: []
});

const Scene: React.FC = () => {
  const view = typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get('view');
  if (view === 'page') return <CollectionPage doc={pageDoc()} urls={{}} slug={SLUG('C')} rating="PG" kindLabel="Magazine" />;
  if (view === 'shelves') {
    return (
      <main className={cn('min-h-screen px-4 py-6 sm:px-6', CANVAS_BG, INK)} data-qa-scene="collection-shelves">
        <h1 className="m-0 mb-4 text-[20px] font-semibold text-[var(--ds-ink)]">Library</h1>
        <SetShelves load={loadShelves} />
      </main>
    );
  }
  return <Studio />;
};

const scene: QaAppScene = { id: 'collection-studio', title: 'Collections: the studio, the collection page and the Library shelves (PUB-3)', Scene };
export default scene;
