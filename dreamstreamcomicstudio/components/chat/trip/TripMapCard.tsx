// The place somebody pressed on the trip map: what it is, why it is on the board, what it costs, when it is open on the
// day of the visit, how far it is from where they sleep, and the ways to open or pick it. The same card is the popup
// on a wide map and the panel under a narrow one. Everything in it is React, so nothing from a page or a model is
// ever read as markup.
import React, { useState } from 'react';
import { Check, Plus, X } from 'lucide-react';
import type { TripBoardData, TripImage, TripPoint, TripRating } from '../../../shared/trip/types';
import { bedWhen, roomFits, type TripView } from '../../../shared/trip/when';
import { openInAppleMapsUrl, openInMapsUrl } from '../../../services/basemap';
import { cn } from '../../../lib/utils';
import { Button, IconButton, RevealImage } from '../../ds';
import { safeHref } from '../artifacts/kit';
import { safePictureSrc } from '../artifacts/imageResults.model';
import { distanceKm, formatKm } from '../map/geo';
import { HEADING, RADIUS_CONTROL, WRAP_TEXT } from '../studioDesign';
import { hopWords } from './boardDays';
import { dietWords } from './boardFacts';
import type { TripEdits } from './contract';
import { formatDay, formatMinutes } from './format';
import { VisitHours } from './HoursLine';
import { datedLinks, daysAt, itemSrc, matchWords, nightsAt, placeName, type DatedLink } from './listModel';
import { BODY, Fact, Links, PriceLine, QUIET, Sources } from './listParts';
import { PlaceName } from './PlaceName';
import { homeBase, type TripMapModel, type TripSpot } from './tripMap.model';

const TEXT = cn(BODY, WRAP_TEXT, 'm-0');
/** What a kitchen says about the diet, in the words of the food list. */
const MATCH = { all: 'The whole kitchen fits your diet', marked: 'Marks the dishes that fit your diet', said: 'Said to cook for your diet', ask: 'Ask about your diet before you go' } as const;

/** On a low screen the card is hardly higher than a wide photo, and its name matters more. */
const Photo: React.FC<{ image?: TripImage; banner: boolean; onMissing(): void }> = ({ image, banner, onMissing }) => {
  const src = safePictureSrc((banner ? image?.url : undefined) ?? image?.thumb ?? image?.url);
  if (!image || !src) return null;
  return (
    <div onErrorCapture={onMissing} className={cn('relative overflow-hidden bg-[var(--ds-well)]', banner ? 'aspect-[21/9] w-full compact-h:hidden' : cn('size-16 shrink-0', RADIUS_CONTROL))}>
      <RevealImage src={src} alt={image.alt} revealKey={src} referrerPolicy="no-referrer" fallback={null} />
    </div>
  );
};

const Point: React.FC<{ point?: TripPoint; lead?: string; board: TripBoardData; quiet?: boolean }> = ({ point, lead, board, quiet }) =>
  point ? <p className={cn(TEXT, quiet && 'text-[var(--ds-muted)]')}>{lead ? `${lead} ` : null}<Fact src={point.src} sources={board.sources} fact={point.text}>{point.text}</Fact></p> : null;

const Rating: React.FC<{ rating?: TripRating; board: TripBoardData }> = ({ rating, board }) =>
  rating ? (
    <p className={cn(TEXT, 'tabular-nums')}>
      <Fact src={rating.src} sources={board.sources} fact={`${rating.value} of ${rating.outOf} on ${rating.platform}`}><span className="font-semibold">{rating.value}</span> of {rating.outOf}</Fact>
      <span className="text-[var(--ds-muted)]">{rating.count ? `, ${rating.count.toLocaleString()} ${rating.count === 1 ? 'review' : 'reviews'}` : null} on {rating.platform}</span>
    </p>
  ) : null;

const Shell: React.FC<{ name: string; meta?: string; onClose(): void; thumb?: React.ReactNode; banner?: React.ReactNode; children?: React.ReactNode; foot?: React.ReactNode; bar?: React.ReactNode }> = ({ name, meta, onClose, thumb, banner, children, foot, bar }) => (
  <article>
    {banner}
    <div className="p-3">
      <header className="flex items-start gap-2.5">
        {thumb}
        <div className="min-w-0 flex-1 pt-0.5">
          <h4 className={cn(HEADING, WRAP_TEXT, 'm-0 text-[length:var(--ds-text-base)] leading-5')}><PlaceName>{name}</PlaceName></h4>
          {meta ? <p className={cn(QUIET, WRAP_TEXT, 'm-0 tabular-nums')}>{meta}</p> : null}
        </div>
        <IconButton label={`Close ${name}`} title={null} size="sm" className="-me-1 -mt-1 shrink-0 text-[var(--ds-muted)]" onClick={onClose}><X /></IconButton>
      </header>
      {children ? <div className="mt-2 space-y-1.5">{children}</div> : null}
      {foot}
    </div>
    {/* What can be done with the place stays in sight while the rest scrolls. */}
    {bar ? <div className="sticky bottom-0 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-[var(--ds-hairline)] bg-[var(--ds-raised)] px-3 py-2">{bar}</div> : null}
  </article>
);

const mapLinks = (at: { lat: number; lng: number }, name: string): DatedLink[] => [
  { href: openInMapsUrl(at), words: 'Google Maps', provider: 'Google Maps' },
  { href: openInAppleMapsUrl(at, name), words: 'Apple Maps', provider: 'Apple Maps' }
];

export interface TripMapCardProps {
  spot: TripSpot;
  model: TripMapModel;
  board: TripBoardData;
  view: TripView;
  edits: TripEdits;
  /** Enough height for the photo across the top. */
  roomy: boolean;
  onClose(): void;
}

export const TripMapCard: React.FC<TripMapCardProps> = ({ spot, model, board, view, edits, roomy, onClose }) => {
  const [noPhoto, setNoPhoto] = useState(false);
  const { brief } = board;
  const { stay, food, sight } = spot;
  const thing = (stay ?? food ?? sight)!;
  const [stop] = spot.on;
  // A bed counts the night they land in, too.
  const trip = stay ? bedWhen(view.when) : view.when;
  const here = daysAt(brief, spot.placeKey, trip);
  const day = stop ? { start: stop.day.date, nights: 1 } : here;
  // The map's own links open the place itself, so a list link that only does the same is left out.
  const links = datedLinks(thing.links, stay ? here : day, brief, trip).filter((l) => !/^https:\/\/(?:www\.google\.[a-z.]+\/maps\/search|maps\.apple\.com)/.test(l.href));
  const base = homeBase(model, spot.placeKey, edits.picked);
  const before = stop ? model.days.find((d) => d.day.n === stop.day.n)?.hops.find((h) => h.to.key === spot.key) : undefined;
  const image = noPhoto ? undefined : thing.image;
  const pic = image && safePictureSrc(image.thumb ?? image.url) ? image : undefined;
  const picked = edits.picked.has(spot.key);
  const town = brief.stops.length > 1 ? placeName(brief, spot.placeKey) : undefined;
  const meta = [stay?.kind ?? food?.cuisine ?? sight?.kind, stay?.area ?? food?.area ?? town, stop ? `day ${stop.day.n}, stop ${stop.n}` : null].filter(Boolean).join(', ');
  const con = thing.cons[0];
  const page = safeHref(pic?.pageUrl);
  const photo = pic ? <Photo image={pic} banner={roomy} onMissing={() => setNoPhoto(true)} /> : null;

  return (
    <Shell
      name={spot.name}
      meta={meta.charAt(0).toUpperCase() + meta.slice(1)}
      onClose={onClose}
      banner={roomy ? photo : undefined}
      thumb={roomy ? undefined : photo}
      foot={links.length || pic || thing.src.length ? (
        <footer className="mt-2.5 space-y-1.5">
          <Links links={links} />
          <Sources src={itemSrc(thing)} sources={board.sources} fact={spot.name} />
          {pic ? <p className={cn(QUIET, WRAP_TEXT, 'm-0')}>{page ? <a href={page} target="_blank" rel="noopener noreferrer" className="text-inherit underline-offset-2 hover:underline">{pic.credit}</a> : pic.credit}</p> : null}
        </footer>
      ) : null}
      bar={
        <>
          {edits.pick ? (
            <Button size="sm" variant={picked ? 'default' : 'outline'} aria-pressed={picked} aria-label={`${picked ? 'Picked' : 'Pick'}: ${spot.name}`} onClick={() => edits.pick!(spot.key)}>
              {picked ? <Check aria-hidden="true" /> : <Plus aria-hidden="true" />}
              {picked ? 'Picked' : 'Pick'}
            </Button>
          ) : null}
          <Links className="gap-x-3" links={mapLinks(spot, spot.name)} />
        </>
      }
    >
      {stay ? <Point point={stay.fits?.[0] ?? stay.pros[0]} board={board} /> : null}
      {sight?.why ? <Point point={{ text: sight.why, src: sight.src }} board={board} /> : null}
      {food && dietWords(brief) ? (
        <p className={TEXT}>
          <span className="font-medium">{MATCH[food.match]}</span>
          {food.matchWhy ? <span className="text-[var(--ds-muted)]">. <Fact src={food.src} sources={board.sources} fact={matchWords(food.matchWhy)}>{matchWords(food.matchWhy)}</Fact></span> : null}
        </p>
      ) : null}
      {thing.price ? <p className="m-0"><PriceLine price={thing.price} sources={board.sources} board={board} stale={!!stay && roomFits(thing.price, brief, spot.placeKey, trip) === false} /></p> : stay ? <p className={cn(TEXT, 'text-[var(--ds-muted)]')}>No price found{links.length && here?.nights ? '. The link opens on your dates' : ''}</p> : null}
      <Rating rating={stay?.rating ?? food?.rating} board={board} />
      {stay ? <p className={cn(TEXT, 'tabular-nums text-[var(--ds-muted)]')}>{nightsAt(brief, spot.placeKey, trip).replace(/^./, (c) => c.toUpperCase())}</p> : null}
      {stop?.item.hours ? (
        <p className={cn(TEXT, 'tabular-nums', stop.item.hours.closed && 'font-medium')}><Fact src={thing.src} sources={board.sources} fact={stop.item.hours.text}>{stop.item.hours.text}</Fact> on {formatDay(stop.day.date, 'weekday').replace(/ /g, '\u00a0')}</p>
      ) : <VisitHours hours={food?.hours ?? sight?.hours} visits={brief.stops.filter((s) => s.key === spot.placeKey)} when={view.when} board={board} placeKey={spot.placeKey} />}
      {sight?.minutes ? <p className={cn(TEXT, 'tabular-nums')}>Takes about {formatMinutes(sight.minutes)}</p> : null}
      {before ? (
        <p className={cn(TEXT, 'tabular-nums')}>
          {before.measured ? `${hopWords(before.measured)} from ${before.from.name}` : `${formatKm(before.km)} from ${before.from.name} in a straight line`}
        </p>
      ) : null}
      {base && base.key !== spot.key && base.key !== before?.from.key ? (
        <p className={cn(TEXT, 'tabular-nums text-[var(--ds-muted)]')}>{formatKm(distanceKm(base, spot))} from {base.name} in a straight line</p>
      ) : null}
      <Point point={sight?.bookAhead} board={board} />
      <Point point={con} lead={stay ? 'Guests say:' : undefined} board={board} quiet />
      {(stay ?? food)?.note ? <p className={cn(QUIET, WRAP_TEXT, 'm-0')}>{(stay ?? food)!.note}</p> : null}
      {edits.notes[spot.key] ? <p className={TEXT}><span className="text-[var(--ds-muted)]">Your note: </span>{edits.notes[spot.key]}</p> : null}
    </Shell>
  );
};

/** A town on the route, or an airport near it. */
export const TripTownCard: React.FC<{ pinKey: string; board: TripBoardData; view: TripView; onClose(): void }> = ({ pinKey, board, view, onClose }) => {
  const { brief } = board;
  const all = [...brief.stops, ...(brief.origin ? [brief.origin] : [])];
  const air = pinKey.startsWith('air:') ? all.find((p) => p.airport?.iata === pinKey.slice(4)) : undefined;
  if (air?.airport) {
    const at = { lat: air.airport.lat!, lng: air.airport.lng! };
    return (
      <Shell name={air.airport.name} meta={`Airport, ${air.airport.iata}`} onClose={onClose} foot={<Links className="mt-2" links={mapLinks(at, air.airport.name)} />}>
        <p className={cn(TEXT, 'tabular-nums')}>{formatKm(distanceKm(at, air))} from {air.name} in a straight line</p>
      </Shell>
    );
  }
  const town = all.find((p) => p.key === pinKey.slice(5));
  if (!town) return null;
  const isStop = brief.stops.includes(town);
  return (
    <Shell name={town.name} meta={[isStop ? null : 'Where the trip starts', town.country].filter(Boolean).join(', ') || undefined} onClose={onClose} foot={<Links className="mt-2" links={mapLinks(town, town.name)} />}>
      {isStop ? <p className={cn(TEXT, 'tabular-nums')}>{nightsAt(brief, town.key, view.when).replace(/^./, (c) => c.toUpperCase())}</p> : null}
      {isStop && town.elevationM && town.elevationM >= 1500 ? <p className={cn(TEXT, 'tabular-nums')}>{town.elevationM.toLocaleString()} m above the sea</p> : null}
      {town.airport ? <p className={cn(TEXT, 'text-[var(--ds-muted)] tabular-nums')}>Airport: <PlaceName>{town.airport.name}</PlaceName>{town.airport.km ? `, ${formatKm(town.airport.km)} in a straight line` : ''}</p> : null}
    </Shell>
  );
};
