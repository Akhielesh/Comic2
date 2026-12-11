// Gallery demo "Series" (PUB-2; docs/features/series-and-collections.md): a synthetic comic and its series. The
// Director's next-issue card (Start issue 2, and Make this a series), a series' stacked card in My comics ("3 issues ·
// Issue 3 drawing") beside a lone comic's, and issue 2's first pages: the title page with its series line and the
// Previously… page (in the plates' own colours, and on a page design's paper).
// Taps change nothing outside the demo: no request is sent and nothing spends.

import React from 'react';
import type { Project } from '../../../types';
import type { ComicDoc } from '../../../shared/comic/doc';
import { releaseDoc } from '../../../shared/comic/release/__fixtures__/releaseDoc';
import { Demo, useGalleryStudio } from '../style/StyleSamplesGallery';
import { MyComicCard, type MyComicCardActions } from '../home/MyComicCard';
import { myComicCard } from '../home/homeModel';
import { PlateView } from '../timeline/PlateView';
import { NextIssueCard } from './NextIssueCard';
import { seriesCardModel } from './setsModel';

const NOW = Date.UTC(2026, 10, 2, 12);

const issueTwo = (designed: boolean): ComicDoc => {
  const doc = releaseDoc(4);
  return {
    ...doc,
    brief: { ...doc.brief, title: 'Mira and the Lantern Market · Issue 2' },
    cover: { ...doc.cover, title: 'Mira and the Lantern Market · Issue 2' },
    memberOf: [{ setId: 'demo-series', kind: 'series', n: 2, title: 'Mira and the Lantern Market' }],
    book: { ...(doc.book ?? { titlePage: true, endPage: true, backCover: 'auto' }), titlePage: true, previously: { on: true, text: 'Mira found the lantern that lights the night market — and the stall keeper who wants it back.' } },
    ...(designed ? { pageDesign: { id: 'editorial', paper: 'cream' } } : {})
  } as ComicDoc;
};

const project = (id: string, name: string): Project =>
  ({ id, name, createdAt: NOW - 86_400_000, updatedAt: NOW - 3_600_000, isPublic: false, state: { studioVersion: 4 } }) as unknown as Project;

const NO_ACTIONS: MyComicCardActions = {
  open: () => undefined,
  read: () => undefined,
  startRename: () => undefined,
  finishRename: () => undefined,
  toggleFeatured: () => undefined,
  details: () => undefined,
  duplicate: () => undefined,
  askDelete: () => undefined,
  startIssue: () => undefined
};

const StackDemo: React.FC = () => {
  const series = project('demo-series', 'Mira and the Lantern Market');
  const lone = project('demo-lone', 'The Paper Kite');
  const base = myComicCard(series, undefined, 'settled', NOW, 'en');
  const stacked = seriesCardModel(
    base,
    { setId: series.id, issues: [{ id: 'i1', n: 1 }, { id: 'i2', n: 2 }, { id: 'i3', n: 3 }] },
    new Map([['i1', { isPublic: true }], ['i2', { isPublic: true }]]),
    new Map([['i3', { working: true }]])
  );
  const single = { ...myComicCard(lone, undefined, 'settled', NOW, 'en'), canRead: true, nextIssue: { from: lone.id, n: 2 } };
  return (
    <ul role="list" className="m-0 grid list-none grid-cols-1 gap-4 p-0 sm:grid-cols-[repeat(auto-fill,minmax(16rem,1fr))]">
      <li className="min-w-0">
        <MyComicCard project={series} model={stacked} renaming={false} actions={NO_ACTIONS} />
      </li>
      <li className="min-w-0">
        <MyComicCard project={lone} model={single} renaming={false} actions={NO_ACTIONS} />
      </li>
    </ul>
  );
};

/** The demo's Start issue: "Setting up Issue 2" plays for a moment, then the card says where the new issue would be. */
const demoStartIssue = () => new Promise<{ projectId: string; setId: string; n: number }>((resolve) => window.setTimeout(() => resolve({ projectId: 'demo-issue-2', setId: 'demo-series', n: 2 }), 1200));

const CardDemo: React.FC<{ mode: 'start' | 'series' }> = ({ mode }) => {
  const doc = React.useMemo(() => releaseDoc(4), []);
  const studio = useGalleryStudio(doc);
  return (
    <NextIssueCard
      card={{ type: 'next_issue', id: `demo-${mode}`, mode, n: 2 }}
      studio={studio}
      api={{ makeSeries: async () => ({ setId: 'demo-series' }), startIssue: demoStartIssue, open: () => false }}
    />
  );
};

export default function SeriesGallery() {
  const plain = React.useMemo(() => issueTwo(false), []);
  const designed = React.useMemo(() => issueTwo(true), []);
  return (
    <div className="grid min-w-0 gap-5">
      <div className="grid min-w-0 gap-4 md:grid-cols-2">
        <Demo title="The Director’s card: Start issue 2 (free)">
          <CardDemo mode="start" />
        </Demo>
        <Demo title="The Director’s card: Make this a series">
          <CardDemo mode="series" />
        </Demo>
      </div>
      <Demo title="My comics: a series as one stacked card, and Start issue 2 in a comic’s ⋯ menu">
        <StackDemo />
      </Demo>
      <div className="grid min-w-0 grid-cols-2 gap-3 sm:grid-cols-4">
        <Demo title="Title page with the series line">
          <PlateView doc={plain} kind="title" className="block w-full" />
        </Demo>
        <Demo title="Previously… (issue 1’s blurb, editable)">
          <PlateView doc={plain} kind="previously" className="block w-full" />
        </Demo>
        <Demo title="Title page on a page design’s paper">
          <PlateView doc={designed} kind="title" className="block w-full" />
        </Demo>
        <Demo title="Previously… on a page design’s paper">
          <PlateView doc={designed} kind="previously" className="block w-full" />
        </Demo>
      </div>
    </div>
  );
}
