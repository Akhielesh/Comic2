// The trip as a row of places: every stop with a large photo of it, as wide as the time spent there. When the nights
// change on the slider the pictures change their widths with them. Without a single picture the route in words says it.
import React, { useMemo, useState } from 'react';
import { ArrowDown } from 'lucide-react';
import type { TripBoardData } from '../../../shared/trip/types';
import { bedWhen, type TripView } from '../../../shared/trip/when';
import { cn } from '../../../lib/utils';
import { prefersReducedMotion } from '../../ds';
import { FONT_DISPLAY, FOCUS_RING, HEADING, RADIUS_PANEL, WRAP_TEXT } from '../studioDesign';
import { stopPhotos, type Photo } from './boardPhotos';
import { nightsAt, stopWhen } from './listModel';
import { BODY_QUIET } from './listParts';
import { PlaceName } from './PlaceName';
import { CreditOnPhoto, PhotoSet, PlacePhoto } from './PlacePhoto';
import { degreeRange, useTempUnit } from './temperature';

/** Where a press on a stop goes: its first day in the plan (DaySection marks it). */
export const dayAnchor = (placeKey: string): string => `trip-days-${placeKey}`;

const Stop: React.FC<{ name: string; photo: Photo | null; nights: number; stay: string; weather: string | null; only: boolean; first: boolean; onGone(src: string): void; onGo?(): void }> = ({ name, photo, nights, stay, weather, only, first, onGone, onGo }) => {
  const shape = only ? 'aspect-[16/10] [@container(min-width:40rem)]:aspect-[3/1]' : 'h-44 [@container(min-width:40rem)]:h-56 [@container(min-width:90rem)]:h-72';
  const words = <><span className="tabular-nums">{stay.replace(/^./, (c) => c.toUpperCase())}</span>{weather ? <span className="tabular-nums">{`. ${weather}`}</span> : null}</>;
  return (
    <li
      style={only ? undefined : { flexGrow: Math.max(1, nights), flexBasis: 0 }}
      className={cn('min-w-0 snap-start transition-[flex] duration-[var(--ds-motion-panel)] ease-[var(--ds-ease)] motion-reduce:transition-none', only ? 'w-full' : 'min-w-[min(17rem,74cqw)]')}
    >
      {photo ? (
        <figure className="relative m-0">
          <PlacePhoto photo={photo} name={name} large priority={first} className={cn(shape, RADIUS_PANEL)} onGone={() => onGone(photo.src)}><CreditOnPhoto photo={photo} /></PlacePhoto>
        </figure>
      ) : (
        // No picture of this town: its name takes the room, so nothing looks missing and nothing stands in for the place.
        <div aria-hidden="true" className={cn('flex items-end bg-[var(--ds-well)] p-4', shape, RADIUS_PANEL)}>
          <span className={cn(FONT_DISPLAY, WRAP_TEXT, 'text-[length:var(--ds-text-3xl)] font-semibold leading-9 tracking-[-0.03em] text-[var(--ds-muted)]')}><PlaceName>{name}</PlaceName></span>
        </div>
      )}
      <div className="mt-2">
        <p className={cn(HEADING, 'm-0 text-[length:var(--ds-text-xl)] leading-7', WRAP_TEXT)}>
          {onGo ? (
            <button type="button" onClick={onGo} title={`The days in ${name}`} className={`${cn('group/go inline-flex items-center gap-1.5 rounded-[var(--ds-radius-sm)] text-start text-inherit [font:inherit] [letter-spacing:inherit]')} ${FOCUS_RING}`}>
              <PlaceName>{name}</PlaceName>
              <ArrowDown aria-hidden="true" className="size-4 shrink-0 text-[var(--ds-muted)] transition-transform duration-[var(--ds-motion-medium)] motion-safe:group-hover/go:translate-y-0.5" />
              <span className="sr-only">, go to the days there</span>
            </button>
          ) : <PlaceName>{name}</PlaceName>}
        </p>
        <p className={cn(BODY_QUIET, WRAP_TEXT, 'm-0')}>{words}</p>
      </div>
    </li>
  );
};

export const StopStrip: React.FC<{ board: TripBoardData; view: TripView; className?: string }> = ({ board, view, className }) => {
  const { brief } = board;
  const photos = useMemo(() => stopPhotos(board), [board]);
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set());
  const [unit] = useTempUnit();
  const set = useMemo(() => brief.stops.map((s) => ({ name: s.name, image: photos.get(s.key) })), [brief.stops, photos]);
  const shown = brief.stops.map((s) => ({ stop: s, photo: [photos.get(s.key)].find((p) => p && !gone.has(p.src)) ?? null }));
  if (!shown.some((s) => s.photo)) return null;
  const go = (key: string) => {
    const el = document.getElementById(dayAnchor(key));
    if (!el) return;
    el.scrollIntoView({ block: 'start', behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
    el.focus({ preventScroll: true });
  };
  return (
    <PhotoSet label="Pictures of the stops" photos={set}>
      <ol aria-label="The stops" className={cn('relative m-0 flex min-w-0 list-none snap-x gap-3 overflow-x-auto overscroll-x-contain p-0 [container-type:inline-size] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden', className)}>
        {shown.map(({ stop, photo }, i) => {
          const { nights } = stopWhen(brief, stop.key, bedWhen(view.when));
          const weather = view.climate.find((c) => c.placeKey === stop.key);
          return (
            <Stop
              key={stop.key} name={stop.name} photo={photo} nights={nights} stay={nightsAt(brief, stop.key, view.when)} only={shown.length === 1} first={i === 0}
              weather={weather ? `${weather.from === 'forecast' ? 'Forecast' : 'Usually'} ${degreeRange(weather.lowC.mid, weather.highC.mid, unit)}` : null}
              onGone={(src) => setGone((was) => new Set(was).add(src))}
              onGo={board.days.some((d) => d.placeKey === stop.key) ? () => go(stop.key) : undefined}
            />
          );
        })}
      </ol>
    </PhotoSet>
  );
};
