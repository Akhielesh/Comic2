// Gallery demo "Publishing a release" (PUB-1; docs/features/publishing-releases.md): a synthetic six-page comic (Mira and
// the Lantern Market, drawn as flat shapes) and its release look. The six link-card designs as the server will paint
// them; "Make it look great" open (the cover with its masthead, kicker and badge, the messenger mock with the square
// guide, the cover and card designers) on the allowance (prices as a share of the usage) and on an own key (dollars);
// "Who can read it?" as an adult, a family link and a kid see it; the kids' "Pick your favourite picture"; the published
// moment; and the Director's release look card with its Undo. PUB-5 "Out on Friday": the When step (an adult, and a
// kid's day chips), the published moment after a scheduled publish, a scheduled link's Release row, a series' rhythm,
// the Coming soon page and the Library's Coming soon card, on a fixed Friday morning in London.
// Taps change the demo's own copy; nothing is sent and nothing spends.

import React from 'react';
import type { ComicDoc } from '../../../shared/comic/doc';
import type { PublicationOwnerView } from '../../../shared/comic/publication';
import { CARD_TEMPLATES, CARD_TEMPLATE_LABEL } from '../../../shared/comic/release/card';
import { estimateMeasure } from '../../../shared/comic/lettering/layout';
import { releaseDoc } from '../../../shared/comic/release/__fixtures__/releaseDoc';
import { Demo, useGalleryStudio, type Who } from '../style/StyleSamplesGallery';
import { CardArt } from './CardArt';
import { KidsPicturePick } from './KidsPicturePick';
import { LookDesigner } from './LookDesigner';
import { PublishedMoment } from './PublishedMoment';
import { ReleaseLookChatCard } from './ReleaseLookCard';
import { cardPlanFor } from './publishFlowModel';
import { WhoTiles, type Who as Reader } from './WhoTiles';
import { WhenPicker } from '../share/WhenPicker';
import { ReleaseRow } from '../share/ReleaseRow';
import { SeriesRhythm } from '../sets/SeriesRhythm';
import { ScheduledCover } from '../reader/sets/ScheduledCover';
import { ComingSoonTile } from '../library/ComingSoonShelf';
import type { SetRhythm } from '../../../shared/comic/release/schedule';

const COLOURS: Array<[string, string]> = [
  ['#1d3557', '#e63946'],
  ['#2a9d8f', '#e9c46a'],
  ['#264653', '#f4a261'],
  ['#6a4c93', '#ffca3a'],
  ['#3a86ff', '#ff006e'],
  ['#8ac926', '#1982c4'],
  ['#ff595e', '#6a994e']
];
/** A flat drawing: two colours split on a diagonal, with round shapes (a synthetic page, no real art). */
const art = (i: number): string => {
  const [a, b] = COLOURS[i % COLOURS.length];
  const dots = Array.from({ length: 5 }, (_v, k) => `<circle cx="${(k * 330 + i * 57) % 1400 + 100}" cy="${(k * 470 + i * 91) % 2200 + 100}" r="130" fill="${k % 2 ? '#fff' : '#111'}"/>`).join('');
  return `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 2400"><rect width="1600" height="2400" fill="${a}"/><polygon points="0,2400 1600,0 1600,2400" fill="${b}"/>${dots}</svg>`)}`;
};

const IMAGES: Record<string, string> = Object.fromEntries([
  ['u/user-1/p/p_release/img/cover.webp', art(6)],
  ...Array.from({ length: 6 }, (_v, i) => [`u/user-1/p/p_release/img/page-${i + 1}.webp`, art(i)])
]);

const docOf = (edit: (d: ComicDoc) => void = () => undefined): ComicDoc => {
  const d = releaseDoc();
  d.cover = { ...d.cover, lettering: 'overlay', kicker: 'Book one', badge: { kind: 'text', text: 'No. 2' }, titleStyle: { preset: 'storybook' } };
  d.style = { ...d.style, palette: ['#e63946', '#ffca3a', '#2a9d8f'] };
  d.release = { v: 1, card: { template: 'poster', line: 'Mira and the Lantern Market' } };
  edit(d);
  return d;
};
const VIEW = { rating: 'PG', slug: 'Ab3dEf6hIj9kLm2nP', visibility: 'unlisted', status: 'live', card: { coverUrl: art(6) } } as unknown as PublicationOwnerView;

const Designer: React.FC<{ who: Who }> = ({ who }) => {
  const studio = useGalleryStudio(docOf(), who, undefined, IMAGES);
  return <LookDesigner studio={studio} doc={studio.doc!} view={VIEW} defaultOpen />;
};
const Kids: React.FC = () => {
  const studio = useGalleryStudio(docOf((d) => (d.release = undefined)), 'allowance', undefined, IMAGES);
  return <KidsPicturePick studio={studio} doc={studio.doc!} view={VIEW} />;
};
const Cards: React.FC = () => {
  const studio = useGalleryStudio(docOf(), 'allowance', undefined, IMAGES);
  const doc = studio.doc!;
  return (
    <div className="grid min-w-0 gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {CARD_TEMPLATES.map((t) => (
        <Demo key={t} title={CARD_TEMPLATE_LABEL[t]}>
          <CardArt plan={cardPlanFor(doc, VIEW, { template: t, ...(t === 'poster' || t === 'panel' ? { line: 'Mira and the Lantern Market' } : {}) }, estimateMeasure)} doc={doc} urlFor={studio.urlFor} className="block h-auto w-full rounded-[var(--ds-radius-sm)]" label={`${CARD_TEMPLATE_LABEL[t]} card`} squareGuide={t === 'poster'} />
        </Demo>
      ))}
    </div>
  );
};
const WhoDemo: React.FC<{ family: boolean; kid: boolean; grownUpFirst: boolean; start: Reader | null }> = ({ family, kid, grownUpFirst, start }) => {
  const [value, setValue] = React.useState<Reader | null>(start);
  return <WhoTiles value={value} onChange={setValue} family={family} kid={kid} grownUpFirst={grownUpFirst} />;
};
const LookCard: React.FC = () => {
  const studio = useGalleryStudio(docOf(), 'allowance', undefined, IMAGES);
  const card = { type: 'release_look' as const, id: 'k_rel', before: {}, after: { preset: 'storybook' as const, kicker: 'Book one', badge: { kind: 'text' as const, text: 'No. 2' }, card: { template: 'poster' as const, line: 'Mira and the Lantern Market' } } };
  return <ReleaseLookChatCard card={card} studio={studio} />;
};

/** PUB-5 demos: a fixed Friday morning in London, so the chips and words never move. */
const FRIDAY = Date.UTC(2026, 11, 11, 10, 0);
const LONDON = 'Europe/London';
const WhenDemo: React.FC<{ kids?: boolean }> = ({ kids }) => {
  const [at, setAt] = React.useState<number | null>(null);
  return <WhenPicker value={at} onChange={setAt} now={FRIDAY} tz={LONDON} kids={kids} />;
};
const RhythmDemo: React.FC = () => {
  const [rhythm, setRhythm] = React.useState<SetRhythm | null>({ every: 'week', weekday: 5, hour: 17, tz: LONDON });
  const [upcoming, setUpcoming] = React.useState(true);
  return (
    <SeriesRhythm
      rhythm={rhythm ?? undefined}
      showUpcoming={upcoming}
      ready={[
        { projectId: 'demo-3', n: 3, name: 'The far side' },
        { projectId: 'demo-4', n: 4, name: 'Moonfall' }
      ]}
      visibility="unlisted"
      tz={LONDON}
      now={FRIDAY}
      onRhythm={setRhythm}
      onShowUpcoming={setUpcoming}
      publish={async () => null}
    />
  );
};

export const PublishGallery: React.FC = () => (
  <div className="min-w-0 space-y-6">
    <Cards />
    <Demo title="Who can read it? (an adult: nothing chosen until the first tap)">
      <WhoDemo family={false} kid={false} grownUpFirst={false} start={null} />
    </Demo>
    <Demo title="Who can read it? (a handmade book: Family & friends, already chosen)">
      <WhoDemo family kid={false} grownUpFirst={false} start="unlisted" />
    </Demo>
    <Demo title="Who can read it? (a young creator: a grown-up checks before the Library)">
      <WhoDemo family kid grownUpFirst start="unlisted" />
    </Demo>
    <Demo title="Make it look great: on the allowance (prices as a share of your usage)">
      <Designer who="allowance" />
    </Demo>
    <Demo title="Make it look great: on your own key (prices in dollars)">
      <Designer who="own-key" />
    </Demo>
    <Demo title="Kids: pick your favourite picture">
      <Kids />
    </Demo>
    <Demo title="The published moment">
      <PublishedMoment view={VIEW} title="The Lantern Thief" coverUrl={art(6)} shelfColour="#c0392b" onDone={() => undefined} />
    </Demo>
    <Demo title="The Director’s release look card (Undo)">
      <LookCard />
    </Demo>
    <Demo title="Out on Friday: When (an adult: Now, the days, a picked day and time)">
      <WhenDemo />
    </Demo>
    <Demo title="Out on Friday: When (a kid: Now and the days, no times)">
      <WhenDemo kids />
    </Demo>
    <Demo title="Out on Friday: the published moment after a scheduled publish">
      <PublishedMoment view={{ ...VIEW, releaseAt: Date.now() + 7 * 86_400_000, released: false }} title="The Lantern Thief" coverUrl={art(6)} shelfColour="#c0392b" onDone={() => undefined} />
    </Demo>
    <Demo title="Out on Friday: a scheduled link’s Release row">
      <ReleaseRow view={{ releaseAt: Date.UTC(2026, 11, 11, 17), released: false }} tz={LONDON} now={FRIDAY} onReleaseNow={() => undefined} onChange={() => undefined} onCancel={() => undefined} />
    </Demo>
    <Demo title="Out on Friday: a series’ rhythm and Release one a week">
      <RhythmDemo />
    </Demo>
    <Demo title="Out on Friday: the Coming soon page readers see">
      <div className="h-[560px] overflow-auto">
        <ScheduledCover
          slug="DemoSoonLink00001"
          title="The Lantern Thief"
          description="Mira chases the lights through the market."
          coverUrl={art(6)}
          rating="PG"
          releaseAt={Date.UTC(2026, 11, 18, 18)}
          issueOf={{ slug: 'DemoSeriesPage001', title: 'Lantern Nights', n: 3 }}
          embed
          onReadNow={() => undefined}
          now={() => FRIDAY}
          tz={LONDON}
        />
      </div>
    </Demo>
    <Demo title="Out on Friday: the Library’s Coming soon card">
      <div className="w-[160px]">
        <ComingSoonTile card={{ id: 'demo', slug: 'DemoSoonLink00001', name: 'The Lantern Thief', releaseAt: Date.UTC(2026, 11, 18, 18), rating: 'PG' }} tz={LONDON} />
      </div>
    </Demo>
  </div>
);

export default PublishGallery;
