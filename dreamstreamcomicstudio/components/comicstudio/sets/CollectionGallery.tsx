// Gallery demo "Collections" (PUB-3; docs/features/series-and-collections.md): synthetic covers and stories. The
// Director's collection card (three masthead ideas, each naming a story), the cover in its four wrappers and four
// layouts, the collection's own plates as they print (setSequence), a collection's stacked card in My comics, the public
// collection page, and the Library's set shelves.
// Taps change nothing outside the demo: no request is sent and nothing spends.

import React from 'react';
import type { ComicDoc } from '../../../shared/comic/doc';
import { createEmptyDoc } from '../../../shared/comic/doc';
import { mastheadIdeas, MOSAIC_LABEL, WRAPPERS } from '../../../shared/comic/release/collection';
import { MOSAIC_LAYOUTS, SET_WRAPPERS } from '../../../shared/comic/release/set';
import { setSequence } from '../../../shared/comic/book';
import { PlateView } from '../timeline/PlateView';
import { SET_PLATE_LABEL, setPlateLayout } from '../timeline/plates';
import { SAMPLE_COVER_URL } from '../library/sampleArt';
import { SetShelfTile } from '../library/SetShelves';
import { CollectionPage } from '../reader/sets/CollectionPage';
import { StoryStrip } from '../immersive/ReaderHud';
import { CollectionCard } from './CollectionCard';
import { CollectionCover } from './CollectionCover';

const STORIES = [
  { projectId: 'demo-1', title: 'Dragon Days', leads: ['Mira'], places: ['Ember Hill'] },
  { projectId: 'demo-2', title: 'Night Bus', leads: ['Theo'], places: [] },
  { projectId: 'demo-3', title: 'Fog Harbour', leads: [], places: ['Gull Point'] },
  { projectId: 'demo-4', title: 'Kite Weather', leads: ['Ada'], places: [] }
];
const COVERS = STORIES.map(() => SAMPLE_COVER_URL);
const SLUG = (c: string) => c.repeat(17);

const pageDoc = (): ComicDoc => ({
  ...createEmptyDoc('demo-collection', 'Room 4 Monthly', 1),
  brief: { title: 'Room 4 Monthly', logline: 'Four short comics from one classroom, one winter.', notes: [] },
  cover: { title: 'Room 4 Monthly', render: { status: 'none', history: [] } },
  series: {
    kind: 'collection',
    count: 4,
    members: STORIES.map((s, i) => ({ slug: SLUG(String.fromCharCode(65 + i)), n: i + 1, title: s.title, pageCount: 4 + i, rating: i === 1 ? 'PG' : 'G' })),
    front: { wrapper: 'magazine', masthead: 'Room 4', issueLine: 'No. 1 · Winter 2026', note: 'Welcome to our first issue. Every story here was made by someone in Room 4.', lines: STORIES.map((s) => s.title) }
  }
});

const Label: React.FC<{ children: React.ReactNode }> = ({ children }) => <p className="m-0 mb-2 text-[12px] font-medium text-[var(--ds-muted)]">{children}</p>;

/** The collection's own plates, as setSequence lays the book out: a treasury (with "This book belongs to") and a magazine. */
const PlatesDemo: React.FC = () => {
  const plates = (['treasury', 'magazine'] as const).flatMap((wrapper) => {
    const doc: ComicDoc = {
      ...createEmptyDoc(`demo-${wrapper}`, 'Room 4 Monthly', 1),
      brief: { title: 'Room 4 Monthly', notes: [] },
      set: { v: 1, kind: 'collection', members: [], wrapper, masthead: 'Room 4', issueLine: 'No. 1 · Winter 2026', note: 'Welcome to our first issue. Every story here was made by someone in Room 4.' }
    };
    const slots = setSequence(doc, STORIES.map((s, i) => ({ slug: s.projectId, n: i + 1, title: s.title, pageCount: 4 + i })));
    return slots
      .filter((s) => s.kind !== 'cover' && s.kind !== 'story' && (wrapper === 'magazine' || s.kind === 'masthead'))
      .filter((s, i, all) => s.kind !== 'opener' || all.findIndex((o) => o.kind === 'opener') === i)
      .map((slot) => ({ key: `${wrapper}-${slot.key}`, doc, slot, slots }));
  });
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
      {plates.map(({ key, doc, slot, slots }) => (
        <figure key={key} className="m-0">
          <PlateView doc={doc} layout={setPlateLayout(doc, slot, slots)} className="block aspect-[2/3] w-full rounded-[var(--ds-radius-control)]" />
          <figcaption className="mt-1 text-[12px]">{SET_PLATE_LABEL[slot.kind as keyof typeof SET_PLATE_LABEL]}</figcaption>
        </figure>
      ))}
    </div>
  );
};

export const CollectionGallery: React.FC = () => (
  <div className="space-y-8" data-gallery="collections">
    <section>
      <Label>The Director’s card: one free tap, three masthead ideas that each name a story</Label>
      <CollectionCard
        card={{ type: 'collection', id: 'demo-card', stories: STORIES.slice(0, 3).map(({ projectId, title }) => ({ projectId, title })), wrapper: 'magazine', mastheads: mastheadIdeas(STORIES.slice(0, 3)) }}
        api={{ create: async () => ({ setId: 'demo' }), open: () => true }}
      />
    </section>
    <section>
      <Label>Four wrappers, drawn on the person’s own covers</Label>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {SET_WRAPPERS.map((w) => (
          <figure key={w} className="m-0">
            <CollectionCover wrapper={w} covers={COVERS} layout="grid" masthead="Room 4" issueLine="No. 1" lines={STORIES.map((s) => s.title)} />
            <figcaption className="mt-1 text-[12px]">{WRAPPERS[w].label}</figcaption>
          </figure>
        ))}
      </div>
    </section>
    <section>
      <Label>Four cover layouts (free, software)</Label>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {MOSAIC_LAYOUTS.map((l) => (
          <figure key={l} className="m-0">
            <CollectionCover wrapper="anthology" covers={COVERS} layout={l} masthead="Tales of Mira" compact />
            <figcaption className="mt-1 text-[12px]">{MOSAIC_LABEL[l]}</figcaption>
          </figure>
        ))}
      </div>
    </section>
    <section>
      <Label>The collection’s own plates, as it prints: belongs-to, contents with page numbers, note, opener, next issue, colophon</Label>
      <PlatesDemo />
    </section>
    <section>
      <Label>The reader’s story strip (“Story 2 of 4 · Contents”)</Label>
      <div className="max-w-xs bg-[var(--ds-reader-hud-bg,var(--ds-surface-strong))] p-2">
        <StoryStrip n={2} count={4} title="Room 4 Monthly" contentsHref="#contents" />
      </div>
    </section>
    <section>
      <Label>Library shelves: a series stack and a collection</Label>
      <ul className="m-0 flex list-none gap-3 p-0">
        <li className="w-40">
          <SetShelfTile card={{ id: 's', slug: SLUG('S'), name: 'Moon Pirates', kind: 'series', count: 4, members: [1, 2, 3, 4].map((n) => ({ s: SLUG(String(n)), n })), rating: 'PG' }} />
        </li>
        <li className="w-40">
          <SetShelfTile card={{ id: 'c', slug: SLUG('C'), name: 'Room 4 Monthly', kind: 'collection', count: 4, members: [], rating: 'G' }} />
        </li>
      </ul>
    </section>
    <section className="overflow-hidden rounded-[var(--ds-radius-panel)] border border-[var(--ds-hairline)]">
      <CollectionPage doc={pageDoc()} urls={{}} slug={SLUG('C')} rating="PG" kindLabel="Magazine" embed />
    </section>
  </div>
);

export default CollectionGallery;
