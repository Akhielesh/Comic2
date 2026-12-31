import React, { useEffect, useMemo, useState } from 'react';
import { Heart } from 'lucide-react';
import type { MapArtifact, PlacePoint, PlaceResult, PlacesResultsArtifact } from '../../../apiTypes';
import { HERE, placesAway } from '../../../shared/places/keep';
import type { TripImage } from '../../../shared/trip/types';
import { cn } from '../../../lib/utils';
import { isShortlisted, listShortlist, onShortlistChanged, toggleShortlist, type ShortlistPick } from '../../../services/shortlist';
import { Button } from '../../ds/Button';
import { IconButton } from '../../ds/IconButton';
import { WIDGET_BODY, WIDGET_CAPTION, WIDGET_LABEL, WIDGET_LEAD, WIDGET_MEASURE, WIDGET_VALUE, WRAP_TEXT } from '../studioDesign';
import { SourceLink } from '../SourceLink';
import { weekWords } from '../trip/hours';
import { matchWords } from '../trip/dietTags';
import { readPhoto } from '../trip/photo';
import { PhotoCredit, PhotoSet, PlacePhoto } from '../trip/PlacePhoto';
import { InlineMap } from './InlineMap';
import { GlanceMeta, safeHref, Surface, SurfaceBody, SurfaceTitle, useCompact, useLiveData } from './kit';
import { QuietLink } from './MarketParts';
import { placeKind } from './placeKinds';
import { ShortlistPanel } from './ShortlistPanel';

// Places near somewhere (search_places). The rating, the price level and the distance stand in the same place in every
// row, so the eye runs down them. A place without a picture simply has none.
//  - compact: the first three in a line each.
//  - detailed: the map, then every place with what guests said, the diet and why, its hours in words and its links.
//  - saved: names and links alone, when the service that gave the places lets nobody keep them; a press looks again.
// Who the facts come from is always named: the licences of the map and of the place services ask for it.

const FEW = 3;

const distanceText = (km?: number): string | null => (typeof km !== 'number' ? null : km < 1 ? `${Math.max(10, Math.round(km * 100) * 10)} m` : `${km.toFixed(1)} km`);
const ratingText = (p: PlaceResult): string | null => (typeof p.rating === 'number' ? `${p.rating.toFixed(1)} of ${p.ratingScale ?? 5}` : null);
const kindText = (p: PlaceResult): string => {
  const words = (p.cuisine || p.category || '').replace(/_/g, ' ').split(/\s*[;,]\s*/).filter(Boolean).slice(0, 3).join(', ');
  return words.charAt(0).toUpperCase() + words.slice(1);
};
const DIET_WORDS: Record<NonNullable<PlaceResult['diet']>, string> = {
  all: 'The whole kitchen fits the diet', marked: 'Marks the dishes that fit', said: 'Said to cook for the diet', ask: 'Ask before you go'
};
const host = (url?: string): string | null => {
  const href = safeHref(url);
  return href ? new URL(href).hostname.replace(/^www\./, '') : null;
};
/** The service that gave the place, else the place's own site: whose picture it is. */
const photoOf = (p: PlaceResult): TripImage | undefined => {
  const lender = p.source && p.source !== 'OpenStreetMap' ? p.source : host(p.website);
  return p.image ? { url: p.image, alt: p.name, credit: `Photo: ${lender ?? 'the place itself'}`, pageUrl: p.website ?? p.sourceUrl ?? p.image } : undefined;
};

const CREDIT: Record<string, { words: string; url: string }> = {
  Foursquare: { words: 'Powered by Foursquare', url: 'https://foursquare.com/' },
  OpenStreetMap: { words: '© OpenStreetMap contributors', url: 'https://www.openstreetmap.org/copyright' },
  LiteAPI: { words: 'Hotels from LiteAPI', url: 'https://www.liteapi.travel/' }
};
const creditsOf = (places: readonly PlaceResult[]): React.ReactNode[] =>
  [...new Set(places.map((p) => p.source).filter((s): s is string => !!s))].map((s) => (CREDIT[s] ? <QuietLink key={s} href={CREDIT[s].url}>{CREDIT[s].words}</QuietLink> : `From ${s}`));

/** What guests said, each line leading to where it was read. */
const Said: React.FC<{ head: string; points?: readonly PlacePoint[] }> = ({ head, points }) =>
  points?.length ? (
    <div className="min-w-0">
      <span className={cn('block', WIDGET_LABEL)}>{head}</span>
      <ul className="m-0 list-none space-y-0.5 p-0">
        {points.slice(0, FEW).map((point) => (
          <li key={point.text} className={WIDGET_BODY}>
            {point.url ? <SourceLink source={{ url: point.url, site: point.source, snippet: point.text }} fact={point.text}>{point.text}</SourceLink> : <span title={point.source}>{point.text}</span>}
          </li>
        ))}
      </ul>
    </div>
  ) : null;

const Figure: React.FC<{ label: string; value: string | null; note?: string | null }> = ({ label, value, note }) => (
  <div className="min-w-0">
    <dt className={WIDGET_LABEL}>{label}</dt>
    <dd className={cn('m-0', value ? WIDGET_VALUE : WIDGET_LABEL)}>
      {value ?? 'Not known'}
      {note ? <span className={cn('block font-normal', WIDGET_CAPTION)}>{note}</span> : null}
    </dd>
  </div>
);

export const PlacesResults: React.FC<{ data: PlacesResultsArtifact }> = ({ data }) => {
  const compact = useCompact();
  const [shortlistOpen, setShortlistOpen] = useState(false);
  const [savedCount, setSavedCount] = useState(() => listShortlist().length);
  useEffect(() => onShortlistChanged(() => setSavedCount(listShortlist().length)), []);
  const places = useMemo(() => data?.results ?? [], [data?.results]);
  const photos = useMemo(() => places.map((p) => ({ name: p.name, image: photoOf(p) })), [places]);
  if (!places.length) return null;

  const title = data.query.charAt(0).toUpperCase() + data.query.slice(1);
  const head = (
    <>
      <SurfaceTitle>{title}</SurfaceTitle>
      <p className={cn('m-0', WIDGET_LABEL)}>{`${places.length === 1 ? '1 place' : `${places.length} places`} near ${data.near}`}</p>
    </>
  );
  const foot = creditsOf(places);
  if (placesAway({ type: 'places_results', data })) return <SavedPlaces head={head} foot={foot} places={places} near={data.near} compact={compact} />;

  if (compact) {
    return (
      <Surface tone="plain">
        <SurfaceBody className="pt-[var(--widget-pad)]">
          {head}
          <ul className="m-0 mt-2 list-none divide-y divide-[var(--ds-hairline-soft)] p-0">
            {places.slice(0, FEW).map((p, i) => (
              <li key={`${p.name}-${i}`} className="flex items-baseline justify-between gap-4 py-1.5">
                <span className="min-w-0">
                  <span className={WIDGET_VALUE}>{p.name}</span>
                  {p.diet ? <span className={cn('block', WIDGET_LABEL)}>{DIET_WORDS[p.diet]}</span> : null}
                </span>
                <span className={cn('shrink-0 text-end tabular-nums', WIDGET_LABEL)}>{[ratingText(p), distanceText(p.distanceKm)].filter(Boolean).join(', ')}</span>
              </li>
            ))}
          </ul>
          <GlanceMeta className="mt-1.5" items={foot} />
        </SurfaceBody>
      </Surface>
    );
  }

  const map: MapArtifact = {
    title: `${title} near ${data.near}`,
    markers: places.flatMap((p) => (p.lat === undefined || p.lng === undefined ? [] : [{
      lat: p.lat, lng: p.lng, label: p.name, category: placeKind(p.category || p.cuisine || data.query),
      description: [distanceText(p.distanceKm), kindText(p), p.address].filter(Boolean).join(', ')
    }]))
  };
  // A column nobody has a figure for is not drawn. One that some have says "Not known" for the others.
  const has = { rating: places.some((p) => ratingText(p)), price: places.some((p) => p.price), distance: places.some((p) => distanceText(p.distanceKm)) };
  const say = sayOf(places);
  return (
    <Surface>
      <SurfaceBody className="pt-[var(--widget-pad)] [container-type:inline-size]">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">{head}</div>
          {savedCount > 0 ? <Button size="sm" variant="ghost" onClick={() => setShortlistOpen(true)} aria-label={`Open your shortlist, ${savedCount} saved`} className="-me-3 -mt-1 shrink-0"><Heart aria-hidden="true" className="size-4 fill-current" />{savedCount}</Button> : null}
        </div>
        {say ? <p className={cn(WIDGET_LEAD, WIDGET_MEASURE, 'mt-2')}>{say}</p> : null}
        {map.markers.length ? <div className="mt-3"><InlineMap data={map} height={220} /></div> : null}
        <PhotoSet label={title} photos={photos}>
          <ul className="m-0 mt-2 list-none divide-y divide-[var(--ds-hairline-soft)] p-0">
            {places.map((p, i) => <PlaceRow key={`${p.name}-${i}`} place={p} has={has} from={`${data.query} near ${data.near}`} />)}
          </ul>
        </PhotoSet>
        <GlanceMeta className="mt-2" items={foot} />
      </SurfaceBody>
      {shortlistOpen ? <ShortlistPanel onClose={() => setShortlistOpen(false)} /> : null}
    </Surface>
  );
};

/** What a chat may keep of places that were only lent (shared/places/keep.ts), and the press that looks them up again. */
const SavedPlaces: React.FC<{ head: React.ReactNode; foot: React.ReactNode[]; places: readonly PlaceResult[]; near: string; compact: boolean }> = ({ head, foot, places, near, compact }) => {
  const live = useLiveData();
  const from = places.find((p) => p.source)?.source ?? 'the service';
  return (
    <Surface tone={compact ? 'plain' : undefined}>
      <SurfaceBody className="pt-[var(--widget-pad)]">
        {head}
        <p className={cn('m-0 mt-2', WIDGET_BODY, WIDGET_MEASURE)}>{`Only the names and links are saved. What ${from} says about each place, like its address and hours, is ${live.canRefresh ? 'looked up again when you ask' : 'on its page'}.`}</p>
        <ul className="m-0 mt-2 list-none divide-y divide-[var(--ds-hairline-soft)] p-0">
          {(compact ? places.slice(0, FEW) : places).map((p, i) => <SavedPlace key={`${p.name}-${i}`} place={p} near={near} />)}
        </ul>
        {live.canRefresh ? (
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
            <Button size="sm" variant="outline" loading={live.refreshing} onClick={() => void live.refresh()}>Look them up again</Button>
            {near === HERE ? <span className={WIDGET_LABEL}>This looks around where you are now.</span> : null}
          </div>
        ) : null}
        <GlanceMeta className="mt-2" items={foot} />
      </SurfaceBody>
    </Surface>
  );
};

const SavedPlace: React.FC<{ place: PlaceResult; near: string }> = ({ place, near }) => {
  const why = place.matchWhy ? matchWords(place.matchWhy) : null;
  return (
    <li data-place="" className="py-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5">
        <span className={cn(WIDGET_VALUE, WRAP_TEXT)}>{place.name}</span>
        <GlanceMeta
          items={[
            near === HERE ? null : <QuietLink key="way" href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${place.name}, ${near}`)}`} label={`Directions to ${place.name}`}>Directions</QuietLink>,
            place.sourceUrl ? <QuietLink key="page" href={place.sourceUrl} label={`${place.name} on ${place.source}`}>{`On ${place.source}`}</QuietLink> : null
          ]}
        />
      </div>
      {place.diet ? <p className={cn('m-0', WIDGET_LABEL)}>{[DIET_WORDS[place.diet], why].filter(Boolean).join('. ')}</p> : null}
    </li>
  );
};

/** The one thing the figures say together: the best rated, and the nearest when that is another place. */
const sayOf = (places: readonly PlaceResult[]): string | null => {
  const near = places.filter((p) => typeof p.distanceKm === 'number').sort((a, b) => a.distanceKm! - b.distanceKm!)[0];
  const rated = places.filter((p) => typeof p.rating === 'number');
  if (places.length < 2) return null;
  const sure = places.filter((p) => p.diet === 'all').length;
  if (places.some((p) => p.diet)) return sure ? `${sure === 1 ? 'One kitchen fits' : `${sure} kitchens fit`} the diet completely. ${sure === places.length ? '' : 'For the others, the reason is with each place.'}`.trim() : 'None of them is known to fit the diet completely. The reason is with each place.';
  if (rated.length < 2) return null;
  const best = [...rated].sort((a, b) => b.rating! - a.rating!)[0];
  const words = `${best.name} is rated highest, ${ratingText(best)}`;
  return near && near !== best ? `${words}. ${near.name} is the nearest, ${distanceText(near.distanceKm)} away.` : `${words}${near === best ? ', and also the nearest' : ''}.`;
};

const PlaceRow: React.FC<{ place: PlaceResult; has: { rating: boolean; price: boolean; distance: boolean }; from: string }> = ({ place, has, from }) => {
  const photo = useMemo(() => readPhoto(photoOf(place)), [place]);
  const [gone, setGone] = useState(false);
  const shown = photo && !gone ? photo : null;
  // The same heart on every card of the same place (services/shortlist.ts says what of it is kept).
  const pick = useMemo((): ShortlistPick => ({ name: place.name, kind: placeKind(place.category || place.cuisine || from), lat: place.lat, lng: place.lng, address: place.address, source: from, service: place.source, page: place.sourceUrl }), [place, from]);
  const [saved, setSaved] = useState(() => isShortlisted(pick));
  useEffect(() => onShortlistChanged(() => setSaved(isShortlisted(pick))), [pick]);
  const why = place.matchWhy ? matchWords(place.matchWhy) : null;
  const hours = weekWords(place.openingHours) ?? place.openingHours;
  const phone = place.phone?.replace(/[^\d+]/g, '');
  // The distance alone is no column to compare: it stands with the kind of place.
  const lone = has.distance && !has.rating && !has.price;
  const away = distanceText(place.distanceKm);
  const under = [kindText(place), lone && away ? `${away} away` : null].filter(Boolean).join(', ');
  const figures = lone ? 0 : [has.rating, has.price, has.distance].filter(Boolean).length;
  const page = place.sourceUrl && place.source && place.source !== 'LiteAPI' ? { url: place.sourceUrl, site: place.source, title: `${place.name} on ${place.source}` } : null;
  return (
    <li data-place="" className={cn('grid min-w-0 gap-x-5 gap-y-2.5 py-4', shown && '[@container(min-width:34rem)]:grid-cols-[12.5rem_minmax(0,1fr)]')}>
      {shown ? (
        <figure className="m-0 min-w-0">
          <PlacePhoto photo={shown} name={place.name} className="aspect-[16/9] [@container(min-width:34rem)]:aspect-[4/3]" onGone={() => setGone(true)} />
          <figcaption className={cn('mt-1', WIDGET_CAPTION, WRAP_TEXT)}><PhotoCredit photo={shown} /></figcaption>
        </figure>
      ) : null}
      <div className="min-w-0 space-y-2">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h4 className={cn('m-0 text-[length:var(--ds-text-md)] font-semibold leading-5 text-[var(--ds-ink)]', WRAP_TEXT)}>{place.name}</h4>
            {under ? <span className={cn('block', WIDGET_LABEL)}>{under}</span> : null}
          </div>
          <IconButton
            label={saved ? `Take ${place.name} off your shortlist` : `Put ${place.name} on your shortlist`}
            aria-pressed={saved}
            onClick={() => toggleShortlist(pick)}
            className="-me-1.5 -mt-1 shrink-0"
          >
            <Heart className={cn('size-4', saved && 'fill-current text-[var(--ds-ink)]')} />
          </IconButton>
        </div>
        {figures ? (
          <dl className={cn('m-0 grid min-w-0 gap-x-4', FIGURES[figures as 1 | 2 | 3])}>
            {has.rating ? <Figure label="Rating" value={ratingText(place)} note={place.reviewCount ? `${place.reviewCount.toLocaleString()} ${place.reviewCount === 1 ? 'review' : 'reviews'}` : null} /> : null}
            {has.price ? <Figure label="Price level" value={place.price ? `${Math.min(4, place.price)} of 4` : null} /> : null}
            {has.distance ? <Figure label="Distance" value={away} /> : null}
          </dl>
        ) : null}
        {place.diet ? (
          <p className={cn('m-0', WIDGET_BODY)}>
            <span className="font-medium">{DIET_WORDS[place.diet]}</span>
            {why ? <span className="text-[var(--ds-muted)]">. {page ? <SourceLink source={{ ...page, snippet: place.matchWhy }} fact={why}>{why}</SourceLink> : why}</span> : null}
          </p>
        ) : null}
        {place.pros?.length || place.cons?.length ? (
          <div className="grid min-w-0 grid-cols-2 gap-x-5 gap-y-2">
            <Said head="Guests liked" points={place.pros} />
            <Said head="Guests complained about" points={place.cons} />
          </div>
        ) : null}
        {hours ? <p className={cn('m-0 tabular-nums', WIDGET_BODY)}>{hours}</p> : null}
        {place.address ? <p className={cn('m-0', WIDGET_LABEL)}>{place.address}</p> : null}
        <GlanceMeta
          items={[
            <QuietLink key="way" href={`https://www.google.com/maps/dir/?api=1&destination=${place.lat},${place.lng}`} label={`Directions to ${place.name}`}>Directions</QuietLink>,
            place.website ? <QuietLink key="site" href={place.website} label={`Website of ${place.name}`}>Website</QuietLink> : null,
            phone ? <a key="call" href={`tel:${phone}`} className="underline decoration-[color:var(--ds-faint)] underline-offset-2">{place.phone}</a> : null,
            page ? <QuietLink key="page" href={page.url} label={page.title}>{`On ${page.site}`}</QuietLink> : null
          ]}
        />
      </div>
    </li>
  );
};
const FIGURES = { 1: 'grid-cols-1', 2: 'grid-cols-[repeat(2,minmax(0,9rem))]', 3: 'grid-cols-[repeat(3,minmax(0,9rem))]' } as const;
