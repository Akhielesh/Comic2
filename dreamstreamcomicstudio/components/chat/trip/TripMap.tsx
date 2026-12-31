// The trip on a map: every place on the board that has a position, the day plan as routes, and the journeys between
// towns. The layers are the legend, the days are a stepper, and a press on a pin opens the place. Moving the time
// slider or picking a hotel changes the pins on the same map: the view and the open place stay.
//
// Leaflet is not imported here: the map itself (components/chat/map/MapCanvas) loads when this card comes near the
// screen.
import React, { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Bike, Bus, Car, ChevronLeft, ChevronRight, Footprints, type LucideIcon, Plane, Ship, TrainFront } from 'lucide-react';
import type { TripMode } from '../../../shared/trip/types';
import { cn } from '../../../lib/utils';
import { openInMapsUrl, ROUTE_STOPS } from '../../../services/basemap';
import { Dialog, DialogContent, DialogTitle, IconButton, prefersReducedMotion, Segmented, useNearViewport } from '../../ds';
import { useMeasure, useWidgetView } from '../artifacts/kit';
import { MapNotice } from '../artifacts/kit/MapNotice';
import { formatKm } from '../map/geo';
import type { MapView } from '../map/MapCanvas';
import { PinSwatch } from '../map/PinFace';
import type { MapLine, MapPin } from '../map/pins';
import { DENSITY, FOCUS_RING, OVERLAY, RADIUS_CONTROL, RADIUS_PANEL, TRANSITION, WRAP_TEXT } from '../studioDesign';
import { MODE_WORDS } from './boardDays';
import type { TripSectionProps } from './contract';
import { formatDay, formatMinutes } from './format';
import { BODY, Links, QUIET, Section, TextButton } from './listParts';
import { PlaceName } from './PlaceName';
import { dayRoute, dayTotals, tripMapModel, tripScene, type DayHop, type TripJourney, type TripLayer, type TripMapDay, type TripMapModel, type TripSpot } from './tripMap.model';
import { TripMapCard, TripTownCard } from './TripMapCard';

const MapCanvas = lazy(() => import('../map/MapCanvas'));

const MODE_ICON: Record<TripMode, LucideIcon> = {
  flight: Plane, train: TrainFront, metro: TrainFront, bus: Bus, shuttle: Bus, taxi: Car, rideshare: Car, car: Car, ferry: Ship, walk: Footprints, bike: Bike
};
/** Narrower than this and a popup would hide the map it belongs to: the place opens under the map instead. */
const DOCK_UNDER = 520;

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;
const totalKm = (km: number): string => formatKm(km);

// --------------------------------------------------------------- pieces ------

interface Looks {
  open: string | null;
  look: string | null;
  onOpen(key: string): void;
  onLook(key: string | null): void;
}

/** A place in a list beside the map: hover shows it, a press opens it. */
const PlaceButton: React.FC<Looks & { spot: TripSpot; pin: Pick<MapPin, 'kind' | 'hue' | 'n' | 'look'>; more?: string; block?: boolean }> = ({ spot, pin, more, block, open, look, onOpen, onLook }) => (
  <button
    type="button"
    aria-pressed={open === spot.key}
    onClick={() => onOpen(spot.key)}
    onMouseEnter={() => onLook(spot.key)}
    onMouseLeave={() => onLook(null)}
    onFocus={() => onLook(spot.key)}
    onBlur={() => onLook(null)}
    className={cn(
      'inline-flex min-w-0 max-w-full items-start gap-1.5 px-1.5 py-1 text-start hover:bg-[var(--ds-hover)] coarse:items-center',
      BODY, RADIUS_CONTROL, TRANSITION, DENSITY.coarse, FOCUS_RING, block && 'flex w-full', (open === spot.key || look === spot.key) && 'bg-[var(--ds-hover)]'
    )}
  >
    <PinSwatch pin={pin} />
    <span className={WRAP_TEXT}>
      <PlaceName className="font-medium">{spot.name}</PlaceName>
      {more ? <span className="text-[var(--ds-muted)]"> {more}</span> : null}
    </span>
  </button>
);

const HopWords: React.FC<{ hop: DayHop }> = ({ hop }) => {
  const Icon = hop.measured ? MODE_ICON[hop.measured.mode] : ArrowRight;
  return (
    <span className={cn(QUIET, 'inline-flex min-w-0 items-center gap-1 px-1 tabular-nums')}>
      <Icon aria-hidden="true" className="size-3.5 shrink-0 rtl:-scale-x-100" />
      {hop.measured ? `${formatMinutes(hop.measured.minutes)}, ${totalKm(hop.measured.km)}` : `${formatKm(hop.km)} straight`}
      <span className="sr-only">{hop.measured ? MODE_WORDS[hop.measured.mode] : 'line'}</span>
    </span>
  );
};

const JourneyWords: React.FC<{ journey: TripJourney }> = ({ journey }) => {
  const Icon = MODE_ICON[journey.mode];
  return (
    <span className={cn(BODY, WRAP_TEXT, 'inline-flex items-start gap-1.5 px-1.5 py-1 tabular-nums')}>
      <Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-[var(--ds-muted)]" />
      <span className="min-w-0">
        <span className="font-medium"><PlaceName>{journey.from.name}</PlaceName> to <PlaceName>{journey.to.name}</PlaceName></span>
        <span className="text-[var(--ds-muted)]"> {[MODE_WORDS[journey.mode], journey.minutes ? formatMinutes(journey.minutes) : null].filter(Boolean).join(', ')}</span>
      </span>
    </span>
  );
};

/** One day in the order it happens, with the numbers that are on the pins and what lies between them. */
const DayRouteList: React.FC<Looks & { day: TripMapDay; stacked?: boolean }> = ({ day, stacked, ...looks }) => {
  const totals = dayTotals(day.hops);
  const route = dayRoute(day);
  const onMap = day.stops.filter((s) => s.spot).length;
  const roads = day.hops.length > 0 && day.hops.every((h) => h.measured?.road);
  const said = [
    totals.measured ? `Measured between stops: ${formatMinutes(totals.minutes)}, ${totalKm(totals.km)}.` : null,
    totals.straight ? `${totals.measured ? plural(totals.straight, 'way was', 'ways were') : 'The ways between stops were'} not measured, so the distance is a straight line.` : null,
    totals.measured && !roads ? 'The dashed line only joins the stops.' : null
  ].filter(Boolean).join(' ');
  return (
    <div className="space-y-1">
      {day.journeys.map((j) => <JourneyWords key={j.key} journey={j} />)}
      {day.stops.length ? (
        <ol className={cn('m-0 flex min-w-0 list-none p-0', stacked ? 'flex-col' : 'flex-wrap items-center gap-y-0.5')}>
          {day.stops.map((s) => {
            const hop = s.spot ? day.hops.find((h) => h.to === s.spot) : undefined;
            return (
              <li key={s.item.item.key} className={cn('flex min-w-0 max-w-full', stacked ? 'flex-col' : 'items-center')}>
                {hop ? <span className={stacked ? 'ms-[0.9375rem] border-s-2 border-dotted border-[var(--ds-control-border)] py-0.5 ps-2.5' : undefined}><HopWords hop={hop} /></span> : null}
                {s.spot ? (
                  <PlaceButton {...looks} spot={s.spot} pin={{ kind: 'other', n: String(s.n), hue: day.hue }} block={stacked} />
                ) : (
                  <span className={cn(BODY, WRAP_TEXT, 'inline-flex items-start gap-1.5 px-1.5 py-1')}>
                    <PinSwatch pin={{ kind: 'other', n: String(s.n), hue: day.hue }} />
                    <span className="min-w-0"><span className="font-medium">{s.item.item.title}</span> <span className="text-[var(--ds-muted)]">not on the map</span></span>
                  </span>
                )}
              </li>
            );
          })}
        </ol>
      ) : null}
      {said ? <p className={cn(QUIET, WRAP_TEXT, 'm-0 px-1.5 tabular-nums')}>{said}</p> : null}
      {route ? <Links className="px-1.5" links={[{ href: route, words: onMap > ROUTE_STOPS ? `Open the first ${ROUTE_STOPS} stops in Google Maps` : 'Open this day in Google Maps', provider: 'Google Maps' }]} /> : null}
    </div>
  );
};

/** All the days at once: the colour of each line, and a press to look at that day alone. */
const DayLegend: React.FC<{ days: readonly TripMapDay[]; stacked?: boolean; onDay(n: number): void }> = ({ days, stacked, onDay }) => (
  <ul className={cn('m-0 flex min-w-0 list-none gap-x-1 gap-y-0.5 p-0', stacked ? 'flex-col' : 'flex-wrap')}>
    {days.map((d) => (
      <li key={d.day.n} className="min-w-0">
        <button type="button" onClick={() => onDay(d.day.n)} className={cn('inline-flex min-w-0 items-center gap-2 px-1.5 py-1 text-start hover:bg-[var(--ds-hover)]', BODY, RADIUS_CONTROL, TRANSITION, DENSITY.coarse, FOCUS_RING)}>
          <span aria-hidden="true" className="h-1 w-4 shrink-0 rounded-full" style={{ background: d.stops.some((s) => s.spot) ? `var(--ds-hue-${d.hue}-solid)` : 'var(--ds-ink)' }} />
          <span className={WRAP_TEXT}><span className="font-medium">Day {d.day.n}</span> <span className="text-[var(--ds-muted)]">{d.day.day.title}</span></span>
        </button>
      </li>
    ))}
  </ul>
);

/** What the marks mean when they are not the plain ones, and what could not be put on the map. */
const MapNotes: React.FC<{ model: TripMapModel; layer: TripLayer }> = ({ model, layer }) => {
  const ask = layer !== 'stays' && layer !== 'sights' && layer !== 'days' && model.spots.some((s) => s.food?.match === 'ask');
  const kind = layer === 'stays' || layer === 'food' || layer === 'sights';
  const dots = kind && model.spots.some((s) => s.on.length);
  const lost = layer === 'all' ? model.lost : [];
  const said = [
    ask ? 'An outlined kitchen is not known to fit your diet: ask first.' : null,
    dots ? 'Small dots are places in your day plan.' : null,
    lost.length ? `Not on the map, no position found: ${lost.slice(0, 4).map((l) => l.name).join(', ')}${lost.length > 4 ? ` and ${lost.length - 4} more` : ''}.` : null
  ].filter(Boolean).join(' ');
  return said ? <p className={cn(QUIET, WRAP_TEXT, 'm-0')}>{said}</p> : null;
};

const LAYER_SPOT = { stays: 'stay', food: 'food', sights: 'sight' } as const;
const SPOT_PIN = { stay: 'hotel', food: 'food', sight: 'sight' } as const;

const Layers: React.FC<{ model: TripMapModel; value: TripLayer; swatches: boolean; counts?: boolean; onChange(layer: TripLayer): void }> = ({ model, value, swatches, counts = true, onChange }) => {
  const count = (kind: TripSpot['kind']) => model.spots.filter((s) => s.kind === kind).length;
  const label = (word: string, n?: number) => (n === undefined || !counts ? word : <>{word} <span className="tabular-nums text-[var(--ds-muted)]">{n}</span></>);
  const kinds = (['stays', 'food', 'sights'] as const).filter((l) => count(LAYER_SPOT[l]));
  const words = { stays: 'Stays', food: 'Food', sights: 'Sights' } as const;
  const options = [
    { value: 'all' as const, label: label('All', model.spots.length || undefined) },
    ...(model.days.length ? [{ value: 'days' as const, label: 'Days' }] : []),
    ...kinds.map((l) => ({ value: l, label: label(words[l], count(LAYER_SPOT[l])), icon: swatches ? <PinSwatch pin={{ kind: SPOT_PIN[LAYER_SPOT[l]] }} /> : undefined }))
  ];
  return options.length > 2 ? <Segmented label="Show on the map" size="sm" value={value} onChange={onChange} options={options} /> : null;
};

const DayStepper: React.FC<{ days: readonly TripMapDay[]; day: number; narrow: boolean; onDay(n: number): void }> = ({ days, day, narrow, onDay }) => {
  const steps = [0, ...days.map((d) => d.day.n)];
  const at = Math.max(0, steps.indexOf(day));
  const one = days.find((d) => d.day.n === day);
  const before = <IconButton label="Day before" size="sm" disabled={at === 0} onClick={() => onDay(steps[at - 1])}><ChevronLeft className="rtl:-scale-x-100" /></IconButton>;
  const after = <IconButton label="Day after" size="sm" disabled={at === steps.length - 1} onClick={() => onDay(steps[at + 1])}><ChevronRight className="rtl:-scale-x-100" /></IconButton>;
  const pick = <Segmented label="Day on the map" size="sm" value={String(steps[at])} onChange={(v) => onDay(Number(v))} options={steps.map((n) => ({ value: String(n), label: n ? <span className="tabular-nums"><span className="sr-only">Day</span>{` ${n}`}</span> : 'All days' }))} />;
  const words = one
    ? <><span className="font-medium">{one.day.day.title}</span><span className="text-[var(--ds-muted)]">, {formatDay(one.day.date, 'weekday')}</span></>
    : <span className="text-[var(--ds-muted)]">{plural(days.length, 'day', 'days')} with a place on the map</span>;
  if (narrow) {
    return (
      <div className="min-w-0 space-y-1">
        {pick}
        <div className="flex min-w-0 items-center gap-1">
          {before}
          <p aria-live="polite" className={cn(BODY, WRAP_TEXT, 'm-0 min-w-0 flex-1 text-center tabular-nums')}>{words}</p>
          {after}
        </div>
      </div>
    );
  }
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-1">
      {before}
      {pick}
      {after}
      <p aria-live="polite" className={cn(BODY, WRAP_TEXT, 'm-0 ms-1 min-w-40 flex-1 tabular-nums')}>{words}</p>
    </div>
  );
};

/** The stops of the trip, to look at one of them. */
const Towns: React.FC<{ model: TripMapModel; board: TripSectionProps['board']; layer: TripLayer; value: string; onChange(key: string): void }> = ({ model, board, layer, value, onChange }) => {
  const kind = layer === 'stays' || layer === 'food' || layer === 'sights' ? LAYER_SPOT[layer] : null;
  const towns = board.brief.stops.filter((p) => model.spots.some((s) => s.placeKey === p.key && (!kind || s.kind === kind)));
  if (towns.length < 2) return null;
  return <Segmented label="Look at" size="sm" value={towns.some((t) => t.key === value) ? value : ''} onChange={onChange} options={[{ value: '', label: 'Whole trip' }, ...towns.map((t) => ({ value: t.key, label: t.name }))]} />;
};

// -------------------------------------------------------------- the map ------

/** How many ways of the day lie behind the stop one is at: the one pointed at, else the one the reader has come to. */
export const trailOf = (day: TripMapDay | undefined, look: string | null, read: string | null): number | null => {
  const on = day?.stops.filter((s) => s.spot) ?? [];
  const pointed = on.findIndex((s) => look !== null && s.spot?.key === look);
  if (pointed >= 0) return pointed;
  if (!day || read === null) return null;
  // A stop without a position has no pin: the trail waits at the last one that has.
  const at = day.stops.findIndex((s) => s.item.item.key === read);
  return at < 0 ? null : Math.max(0, day.stops.slice(0, at + 1).filter((s) => s.spot).length - 1);
};

/** Days that only fly past while the page scrolls do not send the map anywhere: it moves once the reader stays on one. */
const useSettled = <T,>(value: T): T => {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const wait = window.setTimeout(() => setSettled(value), 220);
    return () => window.clearTimeout(wait);
  }, [value]);
  return settled;
};

const OPEN_WHOLE = '[aria-label="Open the map full screen"]';
/** Focus a control that is only now being drawn again. It is looked for once a frame, for a second at most, and only while the focus is nowhere else. */
const backTo = (box: React.RefObject<HTMLElement | null>, control: string, left = 60): void => {
  const found = box.current?.querySelector<HTMLElement>(control);
  if (found) found.focus();
  else if (left > 0 && (document.activeElement === document.body || !document.activeElement)) window.requestAnimationFrame(() => backTo(box, control, left - 1));
};

export const TripMap: React.FC<TripSectionProps> = ({ board, view, edits, mode, focused, onFocusItem, reading }) => {
  const [layer, setLayer] = useWidgetView<TripLayer>('trip-map-layer', 'all');
  const [day, setDay] = useWidgetView<number>('trip-map-day', 0);
  const [town, setTown] = useWidgetView<string>('trip-map-town', '');
  const [open, setOpen] = useWidgetView<string | null>('trip-map-open', null);
  const [place, setPlace] = useWidgetView<MapView | null>('trip-map-view', null);
  // Beside the day plan the map turns to the day being read, until the person takes the map in hand.
  const [mine, setMine] = useWidgetView<boolean>('trip-map-mine', false);
  const [own, setOwn] = useState<string | null>(null);
  const [whole, setWhole] = useState(false);
  const [missing, setMissing] = useState(false);
  const [measure, { width }] = useMeasure<HTMLDivElement>();
  const [nearRef, near] = useNearViewport<HTMLDivElement>('240px');
  const [cardRef, card] = useMeasure<HTMLDivElement>();
  const under = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement | null>(null);
  const holder = useCallback((el: HTMLDivElement | null) => {
    nearRef(el);
    box.current = el;
  }, [nearRef]);

  const model = useMemo(() => tripMapModel(board, view, edits), [board, view, edits.picked, edits.hidden]); // eslint-disable-line react-hooks/exhaustive-deps
  // A list may point at the thing itself or at its line in the day plan.
  const resolved = useMemo(() => {
    if (!focused || model.byKey.has(focused)) return focused ?? null;
    return board.days.flatMap((d) => d.items).find((i) => i.key === focused)?.ref ?? null;
  }, [focused, model, board.days]);
  const look = own ?? resolved;
  const opened = open && (model.byKey.has(open) || /^(?:town|air):/.test(open)) ? open : null;
  const read = useSettled(!mine && !whole ? reading?.day ?? null : null);
  const follows = read !== null && model.days.some((d) => d.day.n === read && d.stops.some((s) => s.spot)) ? read : null;
  const dayOn = follows ?? day;
  const layerNow: TripLayer = follows !== null ? 'days' : (layer === 'days' && !model.days.length) || (layer !== 'days' && layer !== 'all' && !model.spots.some((s) => s.kind === LAYER_SPOT[layer])) ? 'all' : layer;
  const scene = useMemo(() => tripScene(model, board.brief, layerNow, dayOn, town, edits.picked, [opened, look]), [model, board.brief, layerNow, dayOn, town, edits.picked, opened, look]);
  // The trail: the way of the day is strong up to the stop one is at, and faint after it.
  const walked = useMemo(() => (layerNow === 'days' ? trailOf(model.days.find((d) => d.day.n === dayOn), look, follows !== null ? reading?.key ?? null : null) : null), [model, layerNow, dayOn, look, follows, reading]);
  const lines = useMemo<MapLine[]>(() => scene.lines.map((l) => {
    const m = scene.modes.get(l.key);
    const ahead = walked !== null && l.key.startsWith('day:') && Number(l.key.slice(l.key.lastIndexOf(':') + 1)) >= walked;
    return m || ahead ? { ...l, ...(m ? { noteIcon: MODE_ICON[m] } : {}), ...(ahead ? { faint: true } : {}) } : l;
  }), [scene, walked]);
  const frame = useMemo(() => ({ key: scene.key, points: scene.points, beyond: scene.beyond, maxZoom: layerNow === 'days' ? 15 : 14 }), [scene, layerNow]);

  if (!scene.pins.length) return null;

  const show = (next: TripLayer, n = 0) => {
    setOpen(null);
    setMine(true);
    setLayer(next);
    setDay(n);
  };
  const onLook = (key: string | null) => {
    setOwn(key);
    onFocusItem?.(key && model.byKey.has(key) ? key : null);
  };
  const looks: Looks = { open: opened, look, onOpen: (key) => setOpen(open === key ? null : key), onLook };
  const dayNow = layerNow === 'days' ? model.days.find((d) => d.day.n === dayOn) : undefined;
  /** A keyboard that was in the place goes back to its pin: what it stood on is gone. */
  const close = () => {
    const from = document.activeElement?.closest('[role="group"]');
    const map = from?.closest('[role="dialog"]') ?? box.current;
    setOpen(null);
    if (!from || !opened) return;
    (map?.querySelector<HTMLElement>(`[data-map-key="${CSS.escape(opened)}"]`) ?? map?.querySelector<HTMLElement>('.ds-map'))?.focus({ preventScroll: true });
  };
  const onEsc = (e: React.KeyboardEvent) => {
    if (e.key !== 'Escape') return;
    e.stopPropagation();
    close();
  };
  const placeCard = (roomy: boolean) => (key: string) => {
    const spot = model.byKey.get(key);
    return spot
      ? <TripMapCard key={key} spot={spot} model={model} board={board} view={view} edits={edits} roomy={roomy} onClose={close} />
      : <TripTownCard key={key} pinKey={key} board={board} view={view} onClose={close} />;
  };
  const label = `Map of ${board.brief.title}: ${dayNow ? `day ${dayNow.day.n}, ${dayNow.day.day.title}` : plural(model.spots.length, 'place', 'places')}`;
  const height = mode === 'page' ? (width && width < DOCK_UNDER ? 380 : 520) : width && width < DOCK_UNDER ? 300 : 380;
  const docked = width > 0 && width < DOCK_UNDER;
  const notice = missing ? <MapNotice href={board.brief.stops[0] && openInMapsUrl(board.brief.stops[0])} /> : null;
  const waiting = <div className="h-full w-full bg-[var(--ds-well)]" />;

  const canvas = (full: boolean, dock: boolean) => (
    <Suspense fallback={waiting}>
      <MapCanvas
        label={label} pins={scene.pins} lines={lines} frame={frame} selected={opened} focused={look}
        onSelect={(key) => {
          setOpen(key);
          // Under a narrow map the place opens below it, often past the edge of the screen: it is brought into sight, and a
          // keyboard goes there too.
          if (key && dock) window.requestAnimationFrame(() => {
            under.current?.focus({ preventScroll: true });
            under.current?.scrollIntoView?.({ block: 'nearest', behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
          });
        }}
        onFocus={onLook} popup={dock ? undefined : placeCard(full || mode === 'page')} view={place} onView={setPlace} whole={full}
        onExpand={full ? undefined : () => setWhole(true)} covered={full && dock && opened ? card.height + 32 : 0} onMissing={setMissing}
      />
    </Suspense>
  );
  const second = (narrow: boolean) => layerNow === 'days'
    ? <DayStepper days={model.days} day={dayNow?.day.n ?? 0} narrow={narrow} onDay={(n) => show('days', n)} />
    : <Towns model={model} board={board} layer={layerNow} value={town} onChange={(key) => { setOpen(null); setMine(true); setTown(key); }} />;
  const below = (
    <>
      {layerNow === 'days' ? (dayNow ? <DayRouteList {...looks} day={dayNow} stacked={docked} /> : <DayLegend days={model.days} onDay={(n) => show('days', n)} />) : null}
      <MapNotes model={model} layer={layerNow} />
      {reading !== undefined && model.days.length > 1 ? (
        <TextButton aria-pressed={!mine} onClick={() => { setOpen(null); setMine(!mine); }}>{mine ? 'Follow the day I read' : 'Stop following the day I read'}</TextButton>
      ) : null}
    </>
  );

  return (
    <Section name="map" title="Map" tools={<Layers model={model} value={layerNow} swatches={width >= 620} counts={!width || width >= 330} onChange={(l) => show(l)} />}>
      <div ref={measure} className="min-w-0 space-y-2">
        {second(docked)}
        <div ref={holder} data-drawn="" className={cn('relative overflow-hidden border border-[var(--ds-hairline)]', RADIUS_PANEL)} style={{ height }}>
          {whole ? <p className={cn(QUIET, 'm-0 grid h-full place-items-center bg-[var(--ds-well)]')}>The map is open full screen.</p> : near ? canvas(false, docked) : waiting}
          {whole ? null : notice}
        </div>
        {docked && opened && !whole ? (
          <div ref={under} role="group" aria-label={model.byKey.get(opened)?.name ?? 'Place'} tabIndex={-1} onKeyDown={onEsc} className={cn('ds-rise-in overflow-hidden border border-[var(--ds-hairline)] outline-none', RADIUS_PANEL)}>{placeCard(false)(opened)}</div>
        ) : null}
        {below}
      </div>
      {whole ? (
        <Dialog open onOpenChange={(on) => { if (!on) setWhole(false); }}>
          <DialogContent
            aria-describedby={undefined}
            scrimClassName="p-0 sm:p-4"
            onCloseAutoFocus={(e) => {
              // The button it was opened with is on the small map, which comes back when this one goes.
              e.preventDefault();
              backTo(box, OPEN_WHOLE);
            }}
            className="flex h-[var(--app-h,100dvh)] max-h-none w-full max-w-none flex-col gap-0 overflow-hidden rounded-none p-0 sm:h-[calc(var(--app-h,100dvh)-2rem)] sm:rounded-[var(--ds-radius-panel)]"
            onEscapeKeyDown={(e) => {
              // The first Esc puts the place away, the next one closes the map.
              if (!opened) return;
              e.preventDefault();
              close();
            }}
          >
            <WholeMap title={<DialogTitle className={cn('text-[length:var(--ds-text-md)] leading-6', WRAP_TEXT)}>{board.brief.title}</DialogTitle>} layers={(wide) => <Layers model={model} value={layerNow} swatches={wide} onChange={(l) => show(l)} />} stepper={second(true)}
              side={layerNow === 'days' ? (dayNow ? <DayRouteList {...looks} day={dayNow} stacked /> : <DayLegend days={model.days} stacked onDay={(n) => show('days', n)} />) : <PlaceList {...looks} model={model} board={board} layer={layerNow} picked={edits.picked} />}
              notes={<MapNotes model={model} layer={layerNow} />}
              map={(dock) => (
                <>
                  {canvas(true, dock)}
                  {notice}
                  {dock && opened ? <div ref={(el) => { cardRef(el); under.current = el; }} role="group" aria-label={model.byKey.get(opened)?.name ?? 'Place'} tabIndex={-1} className={cn(OVERLAY, 'ds-rise-in absolute inset-x-2 bottom-6 max-h-[55%] overflow-y-auto overscroll-contain outline-none')}>{placeCard(false)(opened)}</div> : null}
                </>
              )}
            />
          </DialogContent>
        </Dialog>
      ) : null}
    </Section>
  );
};

/** Every place of a layer beside the full map, by town. */
const PlaceList: React.FC<Looks & { model: TripMapModel; board: TripSectionProps['board']; layer: TripLayer; picked: ReadonlySet<string> }> = ({ model, board, layer, picked, ...looks }) => {
  const kind = layer === 'stays' || layer === 'food' || layer === 'sights' ? LAYER_SPOT[layer] : null;
  const spots = model.spots.filter((s) => !kind || s.kind === kind);
  const towns = [...board.brief.stops.map((p) => ({ key: p.key, name: p.name })), { key: '', name: 'Elsewhere' }];
  return (
    <div className="space-y-3">
      {towns.map((t) => {
        const here = spots.filter((s) => (t.key ? s.placeKey === t.key : !board.brief.stops.some((p) => p.key === s.placeKey)));
        if (!here.length) return null;
        return (
          <section key={t.key} aria-label={t.name}>
            <h4 className={cn(QUIET, 'm-0 px-1.5 font-medium')}><PlaceName>{t.name}</PlaceName></h4>
            <ul className="m-0 list-none p-0">
              {here.map((s) => (
                <li key={s.key}>
                  <PlaceButton {...looks} block spot={s} pin={{ kind: SPOT_PIN[s.kind], look: s.food?.match === 'ask' ? 'outline' : undefined }} more={[s.on[0] ? `day ${s.on[0].day.n}` : null, picked.has(s.key) ? 'picked' : null].filter(Boolean).join(', ')} />
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
};

const WholeMap: React.FC<{ title: React.ReactNode; layers(wide: boolean): React.ReactNode; stepper: React.ReactNode; side: React.ReactNode; notes: React.ReactNode; map(dock: boolean): React.ReactNode }> = ({ title, layers, stepper, side, notes, map }) => {
  const [measure, { width }] = useMeasure<HTMLDivElement>();
  const wide = width >= 760;
  return (
    <>
      <div className={cn('flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-b border-[var(--ds-hairline)] px-3 py-2 sm:px-4', wide ? 'pe-14 sm:pe-14' : 'pt-3')}>
        <div className={wide ? 'min-w-0' : 'w-full pe-12 coarse:min-h-9'}>{title}</div>
        {layers(wide)}
        {wide ? null : stepper}
      </div>
      <div ref={measure} className="flex min-h-0 flex-1">
        {wide ? <aside aria-label="Places on the map" className="w-80 shrink-0 space-y-3 overflow-y-auto overscroll-contain border-e border-[var(--ds-hairline)] p-3">{stepper}{side}{notes}</aside> : null}
        <div className="relative min-w-0 flex-1">{width ? map(!wide && width < DOCK_UNDER) : null}</div>
      </div>
    </>
  );
};
