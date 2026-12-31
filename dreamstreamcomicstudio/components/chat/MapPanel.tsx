// The map in chat answers: the side panel, the map card, place results, the itinerary, the weather card. It draws a
// `map` artifact on the shared map (components/chat/map/MapCanvas), which loads only when this comes near the screen.
// New data changes the pins, not the map: the view and the open place stay.
import React, { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import type { Map as LeafletMap } from 'leaflet';
import { X } from 'lucide-react';
import type { MapArtifact } from '../../apiTypes';
import { cn } from '../../lib/utils';
import { openInAppleMapsUrl, openInMapsUrl, openRouteUrl, type RouteMode } from '../../services/basemap';
import { IconButton, useNearViewport } from '../ds';
import { useMeasure } from './artifacts/kit/measure';
import { MapNotice } from './artifacts/kit/MapNotice';
import { artifactMap, artifactPins, PLACE_KIND_SINGLE, type ArtifactPlace, type LegendItem } from './map/artifactMap';
import { formatKm } from './map/geo';
import type { MapView } from './map/MapCanvas';
import { PinSwatch } from './map/PinFace';
import { markColour } from './map/pins';
import { addRadar } from './map/radar';
import { DENSITY, FOCUS_RING, HEADING, RADIUS_CONTROL, RADIUS_PANEL, TRANSITION, WRAP_TEXT } from './studioDesign';

const MapCanvas = lazy(() => import('./map/MapCanvas'));

const SIZE = 'text-[13px] leading-5';
const INK = 'text-[var(--ds-ink)]';
const MUTED = 'text-[var(--ds-muted)]';
const BODY = `${SIZE} ${INK}`;
const QUIET = 'text-[12px] leading-[1.125rem] text-[var(--ds-muted)]';
const LINK = cn(BODY, RADIUS_CONTROL, DENSITY.coarse, FOCUS_RING, 'inline-flex items-center font-medium underline decoration-[var(--ds-control-border)] underline-offset-4 hover:decoration-[var(--ds-ink)]');
/** Below these a popup would hide the map it belongs to: the place opens under the map. */
const DOCK_WIDTH = 520;
const DOCK_HEIGHT = 300;

export interface MapPanelProps {
  data: MapArtifact;
  /** Live rain over the map (the weather card). */
  radar?: boolean;
  /** The height of the map itself; words go under it. Without it the map fills the space it is given. */
  height?: number;
  /** Nothing around the map scrolls: one finger and a plain wheel move it. */
  whole?: boolean;
  onExpand?(): void;
  /** Another copy of this map is open: this one gives up its tiles. */
  paused?: boolean;
  /** Shared with a list beside the map. */
  open?: string | null;
  onOpen?(key: string | null): void;
  focused?: string | null;
  onFocus?(key: string | null): void;
  view?: MapView | null;
  onView?(view: MapView): void;
  /** A card that says the distance itself. */
  quiet?: boolean;
}

/** What the data says about one place, and the ways to open it. */
const PlaceCard: React.FC<{ place: ArtifactPlace; onClose(): void }> = ({ place, onClose }) => (
  <article className="p-3">
    <header className="flex items-start gap-2">
      <div className="min-w-0 flex-1">
        <h4 className={cn(HEADING, WRAP_TEXT, 'm-0 text-[length:var(--ds-text-base)] leading-5')}>{place.name}</h4>
        {place.n || place.kind !== 'other' ? <p className={cn(QUIET, 'm-0 tabular-nums')}>{[place.n ? `Stop ${place.n}` : null, place.kind !== 'other' ? PLACE_KIND_SINGLE[place.kind] : null].filter(Boolean).join(', ')}</p> : null}
      </div>
      <IconButton label={`Close ${place.name}`} title={null} size="sm" className="-me-1 -mt-1 shrink-0 text-[var(--ds-muted)]" onClick={onClose}><X /></IconButton>
    </header>
    {place.said ? <p className={cn(BODY, WRAP_TEXT, 'm-0 mt-1')}>{place.said}</p> : null}
    {place.before && place.before.km > 0.01 ? <p className={cn(SIZE, MUTED, WRAP_TEXT, 'm-0 mt-1 tabular-nums')}>{formatKm(place.before.km)} from {place.before.name} in a straight line</p> : null}
    <div className="mt-1.5 flex flex-wrap gap-x-4">
      <a href={openInMapsUrl(place)} target="_blank" rel="noopener noreferrer" className={LINK}>Google Maps</a>
      <a href={openInAppleMapsUrl(place, place.name)} target="_blank" rel="noopener noreferrer" className={LINK}>Apple Maps</a>
    </div>
  </article>
);

const Legend: React.FC<{ items: readonly LegendItem[]; only: string | null; onOnly(key: string | null): void }> = ({ items, only, onOnly }) => (
  <ul aria-label="On the map" className="m-0 flex min-w-0 list-none flex-wrap gap-x-1 gap-y-0.5 p-0">
    {items.map((i) => (
      <li key={i.key} className="min-w-0">
        <button
          type="button" aria-pressed={only === i.key} onClick={() => onOnly(only === i.key ? null : i.key)}
          className={cn('inline-flex min-w-0 items-center gap-1.5 px-1.5 py-1 text-start hover:bg-[var(--ds-hover)]', SIZE, only && only !== i.key ? MUTED : INK, RADIUS_CONTROL, TRANSITION, DENSITY.coarse, FOCUS_RING, only === i.key && 'bg-[var(--ds-well-strong)]')}
        >
          {i.line ? <span aria-hidden="true" className="h-1 w-4 shrink-0 rounded-full" style={{ background: markColour({ hue: i.line.hue, colour: i.line.colour }) }} /> : <PinSwatch pin={{ kind: i.kind ?? 'other' }} />}
          <span className={WRAP_TEXT}>{i.label}</span>
          {i.count ? <span className="tabular-nums text-[var(--ds-muted)]">{i.count}</span> : null}
        </button>
      </li>
    ))}
  </ul>
);

const ROUTE_MODES: Record<string, RouteMode> = { walk: 'walking', drive: 'driving', car: 'driving', transit: 'transit', train: 'transit', bus: 'transit', bike: 'bicycling' };

const MapPanel: React.FC<MapPanelProps> = ({ data, radar, height, whole = false, onExpand, paused, open: openHere, onOpen, focused, onFocus, view, onView, quiet }) => {
  const [ownOpen, setOwnOpen] = useState<string | null>(null);
  const [ownLook, setOwnLook] = useState<string | null>(null);
  const [only, setOnly] = useState<string | null>(null);
  const [missing, setMissing] = useState(false);
  const [leaflet, setLeaflet] = useState<LeafletMap | null>(null);
  const [measure, size] = useMeasure<HTMLDivElement>();
  const [nearRef, near] = useNearViewport<HTMLDivElement>('240px');
  const under = useRef<HTMLDivElement>(null);
  const map = useMemo(() => artifactMap(data), [data]);
  const chosen = map.legend.find((l) => l.key === only) ?? null;
  const pins = useMemo(() => artifactPins(map, chosen), [map, chosen]);
  const lines = useMemo(() => (chosen?.line ? map.lines.map((l) => ({ ...l, faint: l.key !== chosen.key })) : map.lines), [map, chosen]);
  const frame = useMemo(() => {
    const shown = chosen ? (chosen.line ? map.lines.find((l) => l.key === chosen.key)?.points : pins.filter((p) => p.look !== 'dot')) : null;
    return { key: chosen ? `only:${chosen.key}` : 'all', points: shown?.length ? shown : map.points, maxZoom: map.places.length === 1 ? 13 : 15 };
  }, [map, chosen, pins]);

  useEffect(() => (radar && leaflet ? addRadar(leaflet) : undefined), [radar, leaflet]);

  if (!map.places.length) return null;
  const open = openHere === undefined ? ownOpen : openHere;
  const setOpen = (key: string | null) => {
    setOwnOpen(key);
    onOpen?.(key);
  };
  const place = map.places.find((p) => p.key === open);
  const dock = size.width > 0 && (size.width < DOCK_WIDTH || (height ?? size.height) < DOCK_HEIGHT);
  const card = place ? <PlaceCard place={place} onClose={() => setOpen(null)} /> : null;
  const stops = map.lines.some((l) => l.key === 'route') ? openRouteUrl(map.places, ROUTE_MODES[(data.routeInfo?.mode ?? '').toLowerCase()]) : null;
  const words = map.legend.length > 0 || (!quiet && (map.far || stops));
  const waiting = <div className="h-full w-full bg-[var(--ds-well)]" />;

  return (
    <div className={cn('flex min-w-0 flex-col', height === undefined && 'h-full')}>
      <div ref={measure} className={cn('relative min-h-0 overflow-hidden', height === undefined ? 'flex-1' : cn('border border-[var(--ds-hairline)]', RADIUS_PANEL))} style={height === undefined ? undefined : { height }}>
        <div ref={nearRef} className="h-full w-full">
          {paused ? <p className={cn(QUIET, 'm-0 grid h-full place-items-center bg-[var(--ds-well)]')}>The map is open in its own view.</p> : near ? (
            <Suspense fallback={waiting}>
              <MapCanvas
                label={`Map${data.title ? ` of ${data.title}` : ''}: ${map.places.slice(0, 6).map((p) => p.name).join(', ')}${map.places.length > 6 ? ` and ${map.places.length - 6} more` : ''}`}
                pins={pins} lines={lines} frame={frame} selected={place?.key ?? null} focused={focused ?? ownLook}
                onSelect={(key, viaKeys) => {
                  setOpen(key);
                  if (key && viaKeys && dock) window.requestAnimationFrame(() => under.current?.focus({ preventScroll: true }));
                }}
                onFocus={(key) => {
                  setOwnLook(key);
                  onFocus?.(key);
                }}
                popup={dock ? undefined : () => card}
                view={view} onView={onView} whole={whole} onExpand={onExpand} onMissing={setMissing} onMap={setLeaflet}
              />
            </Suspense>
          ) : waiting}
        </div>
        {missing && !paused ? <MapNotice href={openInMapsUrl(map.places[0])} /> : null}
      </div>
      {dock && card && !paused ? <div ref={under} role="group" aria-label={place?.name} tabIndex={-1} className={cn('ds-rise-in shrink-0 outline-none', height === undefined ? 'max-h-[45%] overflow-y-auto border-t border-[var(--ds-hairline)]' : cn('mt-2 border border-[var(--ds-hairline)]', RADIUS_PANEL))}>{card}</div> : null}
      {words ? (
        <div className={cn('flex min-w-0 shrink-0 flex-wrap items-center gap-x-4 gap-y-0.5', height === undefined ? 'border-t border-[var(--ds-hairline)] px-3 py-1.5' : 'pt-1.5')}>
          {map.legend.length ? <Legend items={map.legend} only={chosen?.key ?? null} onOnly={setOnly} /> : null}
          {!quiet && map.far ? <p className={cn(BODY, WRAP_TEXT, 'm-0 tabular-nums')}>{map.far}</p> : null}
          {!quiet && stops ? <a href={stops} target="_blank" rel="noopener noreferrer" className={LINK}>Open the route in Google Maps</a> : null}
        </div>
      ) : null}
    </div>
  );
};

export default MapPanel;
