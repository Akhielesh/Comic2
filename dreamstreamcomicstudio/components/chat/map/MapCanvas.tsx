// The one map every card draws on. Plain Leaflet (no react-leaflet), loaded only when a map is on the page: import this
// file through React.lazy, never directly from a card.
//
// The map is built once. Pins, lines and the popup are React components that add themselves to it and take themselves
// off, so new data (a moved time slider, a picked hotel) changes what changed and nothing else: the view and the open
// popup stay. Their faces are React too, drawn into Leaflet's elements by portals, so no string of HTML is ever built
// from what a tool or a model sent.
import React, { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import '../map.css';
import { ArrowUp, LocateFixed, Maximize2, Minus, Plus, Scan } from 'lucide-react';
import { cn } from '../../../lib/utils';
import { addBasemap } from '../../../services/basemap';
import { IconButton } from '../../ds/IconButton';
import { motionMs } from '../../ds/useImageReveal';
import { useReducedMotion } from '../../ds/useReducedMotion';
import { useCoarsePointer } from '../artifacts/kit/useCoarsePointer';
import { DENSITY, FOCUS_RING, OVERLAY, RADIUS_CONTROL, RADIUS_ROUND, TRANSITION } from '../studioDesign';
import { bearing, besidePins, compassWord, distanceKm, formatKm, middleOf, nearLng, sliceLine, toPixels, type LatLng } from './geo';
import { canSplit, fitNames, groupPins, hits, labelBox, placeLabels, type LabelInput, type LabelSide, type PinGroup, type Rect, type ShrinkingName } from './layout';
import { GroupFace, groupName, PinFace, stopsText, TownFace } from './PinFace';
import { markColour, type MapLine, type MapPin } from './pins';

/** Where the map stands, so a second copy of the card opens on the same spot. */
export interface MapView extends LatLng {
  zoom: number;
  /** The frame it was reached from. */
  frame: string;
}

export interface MapFrame {
  /** A new key moves the map to `points`. New points under the same key leave the person's view alone. */
  key: string;
  points: readonly LatLng[];
  /** Pins left out of this view on purpose, far from the rest: the map names them. */
  beyond?: readonly string[];
  /** Never closer than this, so one place is shown with its streets around it. */
  maxZoom?: number;
}

export interface MapCanvasProps {
  /** What the map shows, for a screen reader. */
  label: string;
  pins: readonly MapPin[];
  lines?: readonly MapLine[];
  frame: MapFrame;
  /** The place whose details are open. */
  selected?: string | null;
  /** `viaKeys`: a keyboard did it, so the focus should follow. */
  onSelect?(key: string | null, viaKeys?: boolean): void;
  /** The place being looked at, here or in a list beside the map. */
  focused?: string | null;
  onFocus?(key: string | null): void;
  /** Details drawn over the pin. Without it the host shows them itself, and the map only keeps the pin in sight. */
  popup?(key: string): React.ReactNode;
  view?: MapView | null;
  onView?(view: MapView): void;
  /** Full screen: one finger and a plain wheel move the map, because there is no page to scroll. */
  whole?: boolean;
  onExpand?(): void;
  /** Extra room at the bottom that something else covers. */
  covered?: number;
  onMissing?(missing: boolean): void;
  /** The Leaflet map, for a layer of the host's own. */
  onMap?(map: L.Map | null): void;
}

const useLatest = <T,>(value: T): React.MutableRefObject<T> => {
  const ref = useRef(value);
  useLayoutEffect(() => {
    ref.current = value;
  });
  return ref;
};

const ll = (p: LatLng): L.LatLngExpression => [p.lat, p.lng];

// ----------------------------------------------------------------- marks ------

interface MarkProps {
  map: L.Map;
  at: LatLng;
  /** Higher is drawn over lower. */
  rank: number;
  /** How much of the map it takes, so a finger and a screen reader find it where the eye does (map.css). */
  shape?: 'pin' | 'dot' | 'group' | 'town';
  /** The accessible name; without one the mark is decoration. */
  name?: string;
  expanded?: boolean;
  markKey: string;
  onPress?(key: string, viaKeys: boolean): void;
  onLook?(key: string | null): void;
  /** A keyboard came to it: the map brings it into sight. */
  onReach?(at: LatLng): void;
  children: React.ReactNode;
}

/** One element on the map at one place. */
const Mark: React.FC<MarkProps> = memo(({ map, at, rank, shape, name, expanded, markKey, onPress, onLook, onReach, children }) => {
  const [el] = useState(() => document.createElement('span'));
  const marker = useRef<L.Marker | null>(null);
  const live = useLatest({ onPress, onLook, onReach, markKey, at });
  const interactive = !!name;

  useLayoutEffect(() => {
    const m = L.marker(ll(at), {
      icon: L.divIcon({ html: el, className: 'ds-map-mark', iconSize: undefined }),
      keyboard: interactive,
      interactive,
      // Leaflet's own way stops with the pin in the very corner, and moves the map under a mouse that only pressed.
      autoPanOnFocus: false
    }).addTo(map);
    marker.current = m;
    const node = m.getElement();
    const look = () => live.current.onLook?.(live.current.markKey);
    const away = () => live.current.onLook?.(null);
    const reach = () => {
      look();
      if (node?.matches(':focus-visible')) live.current.onReach?.(live.current.at);
    };
    const keys = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault();
      e.stopPropagation();
      live.current.onPress?.(live.current.markKey, true);
    };
    if (interactive && node) {
      node.dataset.mapKey = live.current.markKey;
      m.on('click', () => live.current.onPress?.(live.current.markKey, false));
      m.on('mouseover', look);
      m.on('mouseout', away);
      node.addEventListener('focus', reach);
      node.addEventListener('blur', away);
      node.addEventListener('keydown', keys);
    }
    return () => {
      node?.removeEventListener('focus', reach);
      node?.removeEventListener('blur', away);
      node?.removeEventListener('keydown', keys);
      m.remove();
      marker.current = null;
    };
    // The place itself is moved below, without a new marker.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, el, interactive]);

  useLayoutEffect(() => {
    marker.current?.setLatLng(ll(at));
  }, [at.lat, at.lng]); // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    marker.current?.setZIndexOffset(rank);
  }, [rank]);
  useLayoutEffect(() => {
    if (shape) marker.current?.getElement()?.setAttribute('data-shape', shape);
  }, [shape]);
  useLayoutEffect(() => {
    const node = marker.current?.getElement();
    if (!node || !name) return;
    node.setAttribute('aria-label', name);
    if (expanded === undefined) node.removeAttribute('aria-expanded');
    else node.setAttribute('aria-expanded', String(expanded));
  }, [name, expanded]);

  return createPortal(children, el);
});
Mark.displayName = 'Mark';

// ----------------------------------------------------------------- lines ------

const Way: React.FC<{ map: L.Map; line: MapLine; settled: boolean; reduced: boolean }> = memo(({ map, line, settled, reduced }) => {
  const layers = useRef<L.Polyline[]>([]);
  const drawn = useRef(reduced);
  const points = useMemo(() => line.points.map((p) => ({ lat: p.lat, lng: p.lng })), [line.points]);

  useLayoutEffect(() => {
    const quiet = { interactive: false, lineCap: 'round', lineJoin: 'round', smoothFactor: 0.4 } as const;
    layers.current = [L.polyline([], { ...quiet, className: 'ds-map-way-halo' }), L.polyline([], { ...quiet, className: 'ds-map-way' })].map((l) => l.addTo(map));
    return () => {
      layers.current.forEach((l) => l.remove());
      layers.current = [];
    };
  }, [map]);

  useLayoutEffect(() => {
    for (const layer of layers.current) {
      const path = layer.getElement() as SVGPathElement | undefined;
      if (!path?.style) continue;
      path.style.setProperty('--mark', markColour({ hue: line.hue ?? null, colour: line.colour }));
      path.toggleAttribute('data-dashed', !!line.dashed);
      path.toggleAttribute('data-faint', !!line.faint);
    }
  }, [map, line.hue, line.colour, line.dashed, line.faint]);

  // The line is drawn from its first stop to its last once the map stands still, then kept in step with the data.
  useLayoutEffect(() => {
    const put = (part: LatLng[]) => layers.current.forEach((l) => l.setLatLngs(part.map(ll)));
    if (drawn.current) {
      put(points);
      return;
    }
    if (!settled) return;
    const ms = motionMs(map.getContainer(), '--ds-motion-slow', 300) * 2.5;
    let frame = 0;
    let started = 0;
    const step = (now: number) => {
      started ||= now;
      const t = Math.min(1, (now - started) / ms);
      put(sliceLine(points, 1 - (1 - t) ** 3));
      if (t < 1) frame = requestAnimationFrame(step);
      else drawn.current = true;
    };
    frame = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(frame);
      // Stopped half way by new data: show it whole.
      drawn.current = true;
      put(points);
    };
  }, [map, points, settled]);
  return null;
});
Way.displayName = 'Way';

// ----------------------------------------------------------------- popup ------

const Bubble: React.FC<{ map: L.Map; at: LatLng; lift: number; name: string; takeFocus: boolean; clear: { w: number; h: number }; onClose(): void; children: React.ReactNode }> = ({ map, at, lift, name, takeFocus, clear, onClose, children }) => {
  const [el] = useState(() => document.createElement('div'));
  const panel = useRef<HTMLDivElement>(null);
  const close = useLatest(onClose);
  const popup = useRef<L.Popup | null>(null);
  const size = map.getSize();
  const width = Math.min(312, Math.max(200, size.x - 32));
  // It opens beside the buttons where the map is wide enough, below them where it is not: its own close button must show.
  const beside = size.x >= width + clear.w + 24;
  const top = beside ? 12 : clear.h + 4;

  useLayoutEffect(() => {
    const p = L.popup({
      closeButton: false, closeOnClick: false, autoClose: false, offset: [0, -lift], minWidth: width, maxWidth: width,
      autoPanPaddingTopLeft: [12, top], autoPanPaddingBottomRight: [beside ? clear.w + 4 : 12, lift + 14]
    })
      .setLatLng(ll(at))
      .setContent(el)
      .openOn(map);
    popup.current = p;
    // Leaflet closes it too (Esc on the map).
    const gone = () => close.current();
    p.on('remove', gone);
    if (takeFocus) panel.current?.focus({ preventScroll: true });
    return () => {
      p.off('remove', gone);
      const shell = p.getElement();
      p.remove();
      // Leaflet fades the frame out; its words are already gone, so the frame goes with them.
      shell?.remove();
      popup.current = null;
    };
    // Opened once for a pin; the content below changes on its own.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, el]);
  useLayoutEffect(() => {
    popup.current?.setLatLng(ll(at));
  }, [at.lat, at.lng]); // eslint-disable-line react-hooks/exhaustive-deps

  return createPortal(
    <div ref={panel} role="group" aria-label={name} tabIndex={-1} className="overflow-y-auto overscroll-contain outline-none" style={{ maxHeight: Math.max(140, size.y - top - lift - 34) }}>
      {children}
    </div>,
    el
  );
};

// ---------------------------------------------------------------- the map ------

/** Words are measured with the face they are written in; an estimate where there is no canvas (tests). */
let pen: CanvasRenderingContext2D | null | undefined;
const widths = new Map<string, number>();
const widthOf = (text: string): number => {
  const known = widths.get(text);
  if (known !== undefined) return known;
  if (pen === undefined) {
    try {
      pen = document.createElement('canvas').getContext('2d');
    } catch {
      pen = null;
    }
    if (pen) pen.font = `600 12px ${getComputedStyle(document.documentElement).getPropertyValue('--ds-font-sans') || 'sans-serif'}`;
  }
  const w = Math.ceil(pen ? pen.measureText(text).width : text.length * 6.6) + 4;
  widths.set(text, w);
  return w;
};

const NAME_MAX = 200;
const PIN_BOX: Rect = { x: -15, y: -35, w: 30, h: 36 };
const DOT_BOX: Rect = { x: -7, y: -7, w: 14, h: 14 };
const GROUP_BOX: Rect = { x: -18, y: -18, w: 36, h: 36 };
const TOWN_BOX: Rect = { x: -7, y: -7, w: 14, h: 14 };
const NOTE_H = 24;
const around = (at: { x: number; y: number }, box: Rect): Rect => ({ x: at.x + box.x, y: at.y + box.y, w: box.w, h: box.h });
const TOWN_SIDES = ['top', 'bottom', 'right', 'left'] as const;
/** The buttons at the top right: names are not written under them. */
const buttonsBox = (coarse: boolean, count: number): { w: number; h: number } => (coarse ? { w: 16 + count * 44, h: 62 } : { w: 24 + count * 28, h: 46 });
/** The line with the map's authors, at the bottom. Nothing is written on it. */
const CREDIT_H = 18;
/** What MapNotice takes above it, at the left. */
const noticeBox = (coarse: boolean): { w: number; h: number } => ({ w: 280, h: coarse ? 82 : 58 });
/** Where on its line a time is tried: the middle first. */
const NOTE_SHARES = [0.5, 0.38, 0.62, 0.26, 0.74, 0.44, 0.56, 0.32, 0.68, 0.2, 0.8];
const onApple = (): boolean => /Mac|iPhone|iPad/.test(typeof navigator === 'undefined' ? '' : navigator.platform || navigator.userAgent);

const MapCanvas: React.FC<MapCanvasProps> = ({
  label, pins, lines = [], frame, selected = null, onSelect, focused = null, onFocus, popup, view, onView, whole = false, onExpand, covered = 0, onMissing, onMap
}) => {
  const wrap = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<L.Map | null>(null);
  const [zoom, setZoom] = useState(3);
  // Counts the times the map came to rest: names are placed again, because the edges moved.
  const [rest, setRest] = useState(0);
  const [settled, setSettled] = useState(false);
  /** The street map did not load, and the host says so at the bottom left. */
  const [bare, setBare] = useState(false);
  const [hint, setHint] = useState<string | null>(null);
  const [crowd, setCrowd] = useState<string | null>(null);
  const [viaKeys, setViaKeys] = useState(false);
  const [me, setMe] = useState<(LatLng & { accuracy: number }) | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  const [locating, setLocating] = useState(false);
  const reduced = useReducedMotion();
  const coarse = useCoarsePointer();
  /** The person moved the map themselves: it is theirs until they ask for the frame again. */
  const own = useRef(false);
  const framed = useRef<string | null>(null);
  const live = useLatest({ frame, onView, onMissing, onMap, covered, whole, reduced, coarse, onSelect, onFocus });

  const showFrame = useCallback((m: L.Map, animate: boolean, points: readonly LatLng[] = live.current.frame.points) => {
    const size = m.getSize();
    if (!points.length || size.x < 2 || size.y < 2) return;
    own.current = false;
    framed.current = live.current.frame.key;
    const smooth = animate && !live.current.reduced;
    // A pin stands 35 px above its place and its name beside it; the buttons are at the top.
    const pad = (want: number, share: number, of: number) => Math.min(want, Math.round(of * share));
    // Nor does a place belong under the word that the street map is missing.
    const notice = m.getContainer().hasAttribute('data-bare') ? noticeBox(live.current.coarse).h + 10 : 0;
    const options: L.FitBoundsOptions = {
      paddingTopLeft: [pad(48, 0.14, size.x), pad(64, 0.26, size.y)],
      paddingBottomRight: [pad(48, 0.14, size.x), Math.max(pad(36, 0.12, size.y), pad(notice, 0.4, size.y)) + live.current.covered],
      maxZoom: live.current.frame.maxZoom ?? 15
    };
    const bounds = L.latLngBounds(points.map(ll));
    if (!smooth) {
      m.fitBounds(bounds, { ...options, animate: false });
      setSettled(true);
      return;
    }
    setSettled(false);
    m.once('moveend', () => setSettled(true));
    m.flyToBounds(bounds, { ...options, duration: (motionMs(m.getContainer(), '--ds-motion-slow', 300) * 3) / 1000 });
  }, [live]);

  // Built once, taken down once.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const m = L.map(el, { zoomControl: false, attributionControl: false, scrollWheelZoom: false, minZoom: 2, maxZoom: 19, worldCopyJump: false, bounceAtZoomLimits: false, closePopupOnClick: false });
    L.control.attribution({ prefix: false, position: 'bottomright' }).addTo(m);
    L.control.scale({ position: 'bottomleft', metric: true, imperial: false, maxWidth: 88 }).addTo(m);
    const saved = view?.frame === frame.key ? view : null;
    const first = frame.points[0] ?? pins[0] ?? { lat: 20, lng: 0 };
    m.setView(saved ? ll(saved) : ll(first), saved ? saved.zoom : frame.points.length ? 12 : 2, { animate: false });
    if (saved) {
      own.current = true;
      framed.current = frame.key;
      setSettled(true);
    } else showFrame(m, false);

    const removeBasemap = addBasemap(L, m, {
      onMissing: (missing) => {
        // The host says so at the bottom left: the scale and the names move out of its way (map.css).
        el.toggleAttribute('data-bare', missing);
        setBare(missing);
        if (missing && !own.current) showFrame(m, false);
        live.current.onMissing?.(missing);
      }
    });
    const atRest = () => {
      setZoom(m.getZoom());
      setRest((n) => n + 1);
      if (!own.current) return;
      const c = m.getCenter();
      live.current.onView?.({ lat: c.lat, lng: c.lng, zoom: m.getZoom(), frame: live.current.frame.key });
    };
    m.on('moveend', atRest);
    m.on('dragstart', () => {
      own.current = true;
    });
    m.on('click', () => {
      setCrowd(null);
      setSaid(null);
      live.current.onSelect?.(null);
    });
    atRest();

    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => {
      const before = m.getSize();
      m.invalidateSize({ pan: false });
      const now = m.getSize();
      if (before.equals(now)) return;
      // A frame chosen for the old size no longer fits; a view the person chose stays theirs.
      if (!own.current) showFrame(m, false);
      setRest((n) => n + 1);
    });
    ro?.observe(el);
    setMap(m);
    live.current.onMap?.(m);
    return () => {
      ro?.disconnect();
      // Leaflet leaves its wheel timer running, and would zoom a map that is gone.
      window.clearTimeout((m.scrollWheelZoom as unknown as { _timer?: number })._timer);
      removeBasemap();
      live.current.onMap?.(null);
      m.remove();
      setMap(null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A new frame flies there. New places under the same frame leave the view alone, unless none of them is on it.
  const spots = frame.points.map((p) => `${p.lat},${p.lng}`).join(';');
  useEffect(() => {
    if (!map) return;
    if (framed.current !== frame.key) {
      showFrame(map, true);
      return;
    }
    const seen = map.getBounds();
    const has = (p: LatLng) => seen.contains(ll(p));
    if (own.current ? !frame.points.some(has) : !frame.points.every(has)) showFrame(map, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, frame.key, spots]);

  // Gestures ---------------------------------------------------------------
  // In a page the wheel and one finger belong to the page. Ctrl (or a pinch) and two fingers are the map's.
  const hintTimer = useRef(0);
  const sayHint = useCallback((words: string) => {
    setHint(words);
    window.clearTimeout(hintTimer.current);
    hintTimer.current = window.setTimeout(() => setHint(null), 1400);
  }, []);
  useEffect(() => () => window.clearTimeout(hintTimer.current), []);
  useEffect(() => {
    const el = wrap.current;
    const area = box.current;
    if (!map || !el || !area) return;
    area.classList.toggle('ds-map-shared', !whole);
    if (whole) {
      map.scrollWheelZoom.enable();
      map.dragging.enable();
      return () => {
        map.scrollWheelZoom?.disable();
      };
    }
    // These run before Leaflet's own listeners on the map inside, so each gesture finds the right one switched on. The
    // event itself always goes on: the chat's own scroll handling must hear it.
    const wheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        // Not passive, and said here: a browser that finds no such listener before the wheel turns zooms the whole page.
        e.preventDefault();
        own.current = true;
        map.scrollWheelZoom.enable();
        return;
      }
      map.scrollWheelZoom.disable();
      if (!(e.target as Element | null)?.closest?.('.leaflet-popup') && Math.abs(e.deltaY) > 3) sayHint(onApple() ? 'Hold ⌘ and scroll to zoom' : 'Hold Ctrl and scroll to zoom');
    };
    const press = (e: PointerEvent) => (e.pointerType === 'touch' ? map.dragging.disable() : map.dragging.enable());
    let from: { x: number; y: number } | null = null;
    const touch = (e: TouchEvent) => {
      from = e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null;
    };
    const move = (e: TouchEvent) => {
      if (e.touches.length > 1) {
        own.current = true;
        e.preventDefault();
        return;
      }
      const t = e.touches[0];
      // Only a sideways drag looks like somebody trying to move the map; up and down is the page.
      if (!from || !t || Math.abs(t.clientX - from.x) < 14 || Math.abs(t.clientX - from.x) < Math.abs(t.clientY - from.y)) return;
      from = null;
      sayHint('Use two fingers to move the map');
    };
    el.addEventListener('wheel', wheel, { capture: true, passive: false });
    el.addEventListener('pointerdown', press, { capture: true });
    el.addEventListener('touchstart', touch, { capture: true, passive: true });
    el.addEventListener('touchmove', move, { capture: true, passive: false });
    return () => {
      el.removeEventListener('wheel', wheel, { capture: true });
      el.removeEventListener('pointerdown', press, { capture: true });
      el.removeEventListener('touchstart', touch, { capture: true });
      el.removeEventListener('touchmove', move, { capture: true });
    };
  }, [map, whole, sayHint]);

  // What is drawn at this zoom ----------------------------------------------
  // Every longitude is written on the side of the world the frame is on, so a trip over the date line stays in one piece.
  const middle = frame.points[0]?.lng ?? pins[0]?.lng ?? 0;
  const { spotsOnMap, dots, byKey } = useMemo(() => {
    const near = pins.map((p) => ({ ...p, lng: nearLng(p.lng, middle), anchor: p.town }));
    return { spotsOnMap: near.filter((p) => p.look !== 'dot'), dots: near.filter((p) => p.look === 'dot'), byKey: new Map(near.map((p) => [p.key, p])) };
  }, [pins, middle]);
  // The lines go with them. A line drawn from both sides carries its measured time once.
  const ways = useMemo(
    () => lines.flatMap((line) => besidePins(line.points, middle).map((points, i): MapLine => (i ? { ...line, key: `${line.key}|${i}`, points, note: undefined } : points === line.points ? line : { ...line, points }))),
    [lines, middle]
  );
  const groups = useMemo<PinGroup<MapPin & { anchor?: boolean; solo?: boolean }>[]>(
    () => groupPins(spotsOnMap.map((p) => ({ ...p, solo: p.key === selected || p.key === focused })), zoom),
    [spotsOnMap, zoom, selected, focused]
  );
  // A place that is only nearby gives way to one that is shown.
  const freeDots = useMemo(() => {
    const taken = groups.map((g) => toPixels(g.at, zoom));
    return dots.filter((d) => {
      if (d.key === selected || d.key === focused) return true;
      const at = toPixels(d, zoom);
      if (taken.some((t) => Math.hypot(t.x - at.x, t.y - at.y) < 15)) return false;
      taken.push(at);
      return true;
    });
  }, [dots, groups, zoom, selected, focused]);

  // On a phone five buttons would cover a third of the map: the full screen has them all.
  const roomy = whole || !onExpand || !coarse || (map?.getSize().x ?? 0) >= 480;
  const buttons = useMemo(() => buttonsBox(coarse, 2 + (roomy ? 2 : 0) + (onExpand ? 1 : 0)), [coarse, roomy, !!onExpand]); // eslint-disable-line react-hooks/exhaustive-deps

  // Names and measured times share the room that the pins, the buttons, the credit and the edges leave: first the names
  // of the towns, then the times on the lines, then what is said beside a town's name, then the names of the places.
  const { names, notes } = useMemo(() => {
    const names = new Map<string, { side: LabelSide; less?: number }>();
    if (!map) return { names, notes: [] };
    const size = map.getSize();
    const room = { width: size.x, height: size.y - CREDIT_H };
    const xy = (p: LatLng) => map.latLngToContainerPoint(ll(p));
    const inside = (p: { x: number; y: number }) => p.x > -40 && p.y > -10 && p.x < size.x + 40 && p.y < size.y + 40;
    const towns: ShrinkingName[] = [];
    const places: LabelInput[] = [];
    for (const g of groups) {
      const at = xy(g.at);
      if (!inside(at)) continue;
      if (g.anchor) {
        const kinds = new Set(g.pins.map((p) => p.kind)).size;
        const alone = widthOf(g.anchor.name) + (g.anchor.kind === 'home' ? 20 : 0) + 24;
        const stay = alone + (g.anchor.note ? widthOf(g.anchor.note) + 6 : 0);
        towns.push({ key: g.key, at, box: TOWN_BOX, forms: [stay + (kinds ? kinds * 34 + 12 : 0), stay, alone], height: 28, sides: TOWN_SIDES });
      } else if (g.pins.length > 1) places.push({ key: g.key, at, box: GROUP_BOX, width: Math.min(NAME_MAX, widthOf(groupName(g.pins))) });
      else places.push({ key: g.key, at, box: PIN_BOX, width: Math.min(NAME_MAX, widthOf(g.pins[0].name)) });
    }
    // The nearby dots come last: their names fill the room that is left.
    for (const d of freeDots) {
      const at = xy(d);
      if (inside(at)) places.push({ key: d.key, at, box: DOT_BOX, width: zoom >= 14 ? Math.min(NAME_MAX, widthOf(d.name)) : null });
    }
    // The scale, the buttons at the top right and the word that the street map is missing. The credit is under the room.
    const notice = noticeBox(coarse);
    const scale: Rect = { x: 8, y: size.y - 26 - (bare ? notice.h : 0), w: 100, h: 20 };
    const taken: Rect[] = [scale, { x: size.x - buttons.w, y: 0, ...buttons }, ...(bare ? [{ x: 0, y: size.y - notice.h, ...notice }] : []), ...[...towns, ...places].map((l) => around(l.at, l.box))];
    const rank = (l: LabelInput) => (l.key === selected ? 0 : l.key === focused ? 1 : l.box === GROUP_BOX ? 4 : l.box === DOT_BOX ? 5 : 3);
    const routes = ways.map((line) => line.points.map(xy));
    const write = (list: readonly LabelInput[]) => {
      for (const [key, side] of placeLabels(list, room, taken, routes)) {
        names.set(key, { side });
        taken.push(labelBox(list.find((l) => l.key === key)!, side));
      }
    };
    write(places.filter((l) => rank(l) < 2).sort((a, b) => rank(a) - rank(b)));
    // A measured time is written on its line where the line is long enough to carry it, beside the pins and not on them.
    const seen = (r: Rect) => r.x >= 2 && r.y >= 2 && r.x + r.w <= room.width - 2 && r.y + r.h <= room.height - 2;
    const gone = (r: Rect) => r.x > size.x || r.y > size.y || r.x + r.w < 0 || r.y + r.h < 0;
    const timesBeside = (written: readonly Rect[]) => !settled ? [] : ways.flatMap((line) => {
      if (!line.note || line.points.length < 2) return [];
      const [a, b] = [xy(line.points[0]), xy(line.points[line.points.length - 1])];
      const w = widthOf(line.note) + 34;
      if (Math.hypot(a.x - b.x, a.y - b.y) <= w + 38) return [];
      const spots = NOTE_SHARES.flatMap((share) => {
        const at = share === 0.5 ? middleOf(line.points) : sliceLine(line.points, share).at(-1);
        if (!at) return [];
        const rect = around(xy(at), { x: -w / 2, y: -NOTE_H / 2, w, h: NOTE_H });
        return [...taken, ...written].some((t) => hits(t, rect)) ? [] : [{ at, rect }];
      });
      // Never half under the edge. One that is out of sight altogether waits there for whoever moves the map.
      const spot = spots.find((s) => seen(s.rect)) ?? spots.find((s) => gone(s.rect));
      if (!spot) return [];
      taken.push(spot.rect);
      return [{ line, ...spot }];
    });
    let notes: ReturnType<typeof timesBeside> = [];
    const first = [...towns].sort((a, b) => Number(b.key === focused) - Number(a.key === focused));
    for (const [key, { side, form, rect }] of fitNames(first, room, taken, (written) => (notes = timesBeside(written)).map((n) => n.rect))) {
      names.set(key, { side, less: form });
      taken.push(rect);
    }

    write(places.filter((l) => rank(l) > 1).sort((a, b) => rank(a) - rank(b)));
    return { names, notes };
    // `rest` stands for where the map is.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, ways, groups, freeDots, zoom, settled, rest, selected, focused, buttons, coarse, bare]);

  // Looking and choosing ----------------------------------------------------
  const press = useCallback((key: string, keys: boolean) => {
    setViaKeys(keys);
    setCrowd(null);
    live.current.onSelect?.(key === selected ? null : key, keys);
  }, [live, selected]);
  const look = useCallback((key: string | null) => live.current.onFocus?.(key), [live]);

  const reach = useCallback((at: LatLng) => {
    if (!map) return;
    own.current = true;
    map.panInside(ll(at), { paddingTopLeft: [64, 72], paddingBottomRight: [64, 48], animate: !reduced });
  }, [map, reduced]);

  const pendingFocus = useRef<string[] | null>(null);
  const openGroup = useCallback((key: string, keys: boolean) => {
    const group = groups.find((g) => g.key === key);
    if (!map || !group) return;
    setViaKeys(keys);
    if (!group.pins.length) {
      press(key, keys);
      return;
    }
    if (group.pins.length > 1 && !group.anchor && !canSplit(group.pins)) {
      setCrowd((c) => (c === key ? null : key));
      return;
    }
    if (keys) pendingFocus.current = group.pins.map((p) => p.key);
    own.current = true;
    const bounds = L.latLngBounds(group.pins.map(ll));
    const size = map.getSize();
    // At least one step closer, or a press would seem to do nothing.
    const target = Math.min(18, Math.max(map.getZoom() + 1, map.getBoundsZoom(bounds, false, L.point(Math.min(96, size.x / 4), Math.min(110, size.y / 3)))));
    if (reduced) map.setView(bounds.getCenter(), target, { animate: false });
    else map.flyTo(bounds.getCenter(), target, { duration: (motionMs(map.getContainer(), '--ds-motion-slow', 300) * 2) / 1000 });
  }, [map, groups, press, reduced]);

  // A keyboard that opened a group goes on inside it.
  useEffect(() => {
    const want = pendingFocus.current;
    if (!want || !box.current) return;
    const next = [...box.current.querySelectorAll<HTMLElement>('[data-map-key]')].find((n) => want.some((k) => n.dataset.mapKey === k || n.dataset.mapKey === `group:${k}`));
    if (!next) return;
    pendingFocus.current = null;
    next.focus({ preventScroll: true });
  }, [groups]);

  const closePopup = useCallback(() => {
    setCrowd(null);
    live.current.onSelect?.(null);
  }, [live]);
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key !== 'Escape' || (!selected && !crowd)) return;
    e.stopPropagation();
    const back = selected ?? crowd;
    closePopup();
    box.current?.querySelector<HTMLElement>(`[data-map-key="${CSS.escape(back ?? '')}"]`)?.focus({ preventScroll: true });
  };

  // The chosen place is never under the edge or under what the host lays over the map.
  const chosen = selected ? byKey.get(selected) : undefined;
  useEffect(() => {
    if (!map || !chosen || popup) return;
    map.panInside(ll(chosen), { paddingTopLeft: [40, 60], paddingBottomRight: [40, 24 + covered], animate: !reduced });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, selected, covered]);

  // A place somebody points at in a list and cannot see here: the map says which way it is instead of jumping there.
  const looked = focused ? byKey.get(focused) : undefined;
  const away = useMemo(() => {
    if (!map || !looked || map.getBounds().contains(ll(looked))) return null;
    const c = map.getCenter();
    return { pin: looked, km: distanceKm(c, looked), turn: bearing(c, looked) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, looked, rest]);

  const outside = useMemo(() => {
    if (!map || own.current) return [];
    const seen = map.getBounds();
    return (frame.beyond ?? []).flatMap((k) => byKey.get(k) ?? []).filter((p) => !seen.contains(ll(p)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, frame.beyond, byKey, rest]);

  // Buttons -----------------------------------------------------------------
  const step = (by: number) => {
    if (!map) return;
    own.current = true;
    map.setZoom(map.getZoom() + by, { animate: !reduced });
  };
  const locate = () => {
    if (!map || locating) return;
    if (!navigator.geolocation) {
      setSaid('This browser cannot say where you are.');
      return;
    }
    setLocating(true);
    setSaid(null);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setLocating(false);
        const here = { lat: coords.latitude, lng: nearLng(coords.longitude, middle), accuracy: coords.accuracy };
        setMe(here);
        const nearest = [...byKey.values()].map((p) => ({ p, km: distanceKm(p, here) })).sort((a, b) => a.km - b.km)[0];
        if (nearest) setSaid(`You are ${formatKm(nearest.km)} from ${nearest.p.name} in a straight line.`);
        own.current = true;
        const show = L.latLngBounds([ll(here), ...(nearest ? [ll(nearest.p)] : [])]);
        const options: L.FitBoundsOptions = { padding: [48, 56], maxZoom: 15 };
        if (reduced) map.fitBounds(show, { ...options, animate: false });
        else map.flyToBounds(show, { ...options, duration: (motionMs(map.getContainer(), '--ds-motion-slow', 300) * 3) / 1000 });
      },
      (error) => {
        setLocating(false);
        setSaid(error.code === 1 ? 'Your browser did not share where you are. You can allow it in the site settings.' : 'Where you are could not be found. Try again in a moment.');
      },
      { enableHighAccuracy: false, timeout: 12_000, maximumAge: 300_000 }
    );
  };

  const crowded = crowd ? groups.find((g) => g.key === crowd && g.pins.length > 1) : undefined;
  const nameOf = (p: MapPin) => [p.n ? `Stop ${p.n}` : null, p.name, p.note, p.say, p.picked ? 'picked' : null].filter(Boolean).join(', ');

  return (
    <div ref={wrap} className="relative h-full w-full overflow-hidden" onKeyDown={onKeyDown}>
      <div ref={box} role="region" aria-label={label} className="ds-map isolate h-full w-full" />
      {map && (
        <>
          {ways.map((line) => <Way key={line.key} map={map} line={line} settled={settled} reduced={reduced} />)}
          {me && <Mark map={map} markKey="me" at={me} rank={-200}><span className="ds-map-me" /></Mark>}
          {notes.map(({ line, at }) => (
            <Mark key={`note:${line.key}`} map={map} markKey={line.key} at={at} rank={-400}>
              <span className="ds-way-note ds-fade-in">{line.noteIcon && <line.noteIcon strokeWidth={2.2} />}{line.note}</span>
            </Mark>
          ))}
          {freeDots.map((d) => (
            <Mark key={d.key} map={map} markKey={d.key} shape="dot" at={d} name={nameOf(d)} expanded={d.key === selected} rank={d.key === selected || d.key === focused ? 2000 : -300} onPress={press} onLook={look} onReach={reach}>
              <PinFace pin={d} active={d.key === focused} open={d.key === selected} side={names.get(d.key)?.side} />
            </Mark>
          ))}
          {groups.map((g) => {
            if (g.anchor) {
              const words = `${nameOf(g.anchor)}${g.pins.length ? `, ${g.pins.length} ${g.pins.length === 1 ? 'place' : 'places'}, zoom in` : ''}`;
              return (
                <Mark key={g.key} map={map} markKey={g.key} shape="town" at={g.at} name={words} rank={400} onPress={openGroup} onLook={look} onReach={reach}>
                  <TownFace pin={g.anchor} pins={g.pins} active={g.key === focused} side={names.get(g.key)?.side} less={names.get(g.key)?.less} />
                </Mark>
              );
            }
            if (g.pins.length > 1) {
              const shown = g.pins.slice(0, 4).map((p) => p.name).join(', ');
              return (
                <Mark key={g.key} map={map} markKey={g.key} shape="group" at={g.at} rank={100} name={`${stopsText(g.pins) ? `Stops ${stopsText(g.pins)}` : `${g.pins.length} places`}: ${shown}${g.pins.length > 4 ? ' and more' : ''}`} expanded={canSplit(g.pins) ? undefined : g.key === crowd} onPress={openGroup} onReach={reach}>
                  <GroupFace pins={g.pins} active={g.key === crowd} side={names.get(g.key)?.side} />
                </Mark>
              );
            }
            const p = g.pins[0];
            return (
              <Mark key={g.key} map={map} markKey={p.key} shape="pin" at={p} name={nameOf(p)} expanded={p.key === selected} rank={p.key === selected || p.key === focused ? 2000 : p.n ? 300 : 0} onPress={press} onLook={look} onReach={reach}>
                <PinFace pin={p} active={p.key === focused && p.key !== selected} open={p.key === selected} side={p.key === selected && popup ? undefined : names.get(p.key)?.side} />
              </Mark>
            );
          })}
          {chosen && popup && (
            <Bubble key={chosen.key} map={map} at={chosen} lift={chosen.look === 'dot' ? 10 : 40} name={chosen.name} takeFocus={viaKeys} clear={buttons} onClose={closePopup}>
              {popup(chosen.key)}
            </Bubble>
          )}
          {crowded && (
            <Bubble key={crowded.key} map={map} at={crowded.at} lift={18} name={`${crowded.pins.length} places here`} takeFocus={viaKeys} clear={buttons} onClose={() => setCrowd(null)}>
              <ul className="m-0 list-none p-1.5">
                {crowded.pins.map((p) => (
                  <li key={p.key}>
                    <button type="button" onClick={() => press(p.key, viaKeys)} className={cn('flex w-full items-center gap-2 px-2 py-1.5 text-left text-[13px] font-medium hover:bg-[var(--ds-hover)]', RADIUS_CONTROL, TRANSITION, DENSITY.coarse, FOCUS_RING)}>
                      <span className="min-w-0 [overflow-wrap:anywhere]">{p.name}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </Bubble>
          )}
        </>
      )}

      <div role="group" aria-label="Map controls" className={cn(OVERLAY, RADIUS_CONTROL, 'absolute right-2 top-2 flex p-0.5')}>
        <IconButton label="Zoom in" size="sm" onClick={() => step(1)}><Plus className="size-4" /></IconButton>
        <IconButton label="Zoom out" size="sm" onClick={() => step(-1)}><Minus className="size-4" /></IconButton>
        {roomy && <IconButton label="Show everything" size="sm" onClick={() => map && showFrame(map, true)}><Scan className="size-4" /></IconButton>}
        {roomy && <IconButton label="Show where I am" size="sm" aria-busy={locating || undefined} onClick={locate}><LocateFixed className="size-4" /></IconButton>}
        {onExpand && <IconButton label="Open the map full screen" size="sm" onClick={onExpand}><Maximize2 className="size-4" /></IconButton>}
      </div>

      {outside.length > 0 && !away && !hint && (
        <button
          type="button"
          onClick={() => map && showFrame(map, true, [...frame.points, ...outside])}
          className={cn(OVERLAY, RADIUS_ROUND, TRANSITION, FOCUS_RING, DENSITY.coarse, 'ds-fade-in absolute left-2 top-2 flex max-w-[calc(100%-12rem)] items-center gap-1.5 px-3 py-1 text-start text-[12px] font-medium leading-4 hover:bg-[var(--ds-hover)]')}
        >
          {outside.length === 1 && <ArrowUp aria-hidden="true" className="size-3.5 shrink-0" style={{ transform: `rotate(${Math.round(bearing(map!.getCenter(), outside[0]))}deg)` }} />}
          <span className="min-w-0 [overflow-wrap:anywhere]">{outside.length === 1 ? `${outside[0].name}, ${formatKm(distanceKm(map!.getCenter(), outside[0]))} away` : `${outside.length} more places further out`}</span>
        </button>
      )}
      {away && !hint && (
        <div aria-hidden="true" className={cn(OVERLAY, RADIUS_ROUND, 'ds-fade-in pointer-events-none absolute inset-x-0 mx-auto flex w-fit max-w-[calc(100%-1rem)] items-center gap-1.5 px-3 py-1 text-[12px] font-medium', bare ? 'bottom-14 coarse:bottom-20' : 'bottom-6')}>
          <ArrowUp className="size-3.5 shrink-0" style={{ transform: `rotate(${Math.round(away.turn)}deg)` }} />
          <span className="min-w-0 [overflow-wrap:anywhere]">{away.pin.name}, {formatKm(away.km)} {compassWord(away.turn)}</span>
        </div>
      )}
      {hint && (
        <div aria-hidden="true" className={cn(OVERLAY, RADIUS_ROUND, 'ds-fade-in pointer-events-none absolute inset-x-0 top-1/2 mx-auto w-fit max-w-[calc(100%-1rem)] -translate-y-1/2 px-3.5 py-1.5 text-center text-[13px] font-medium')}>{hint}</div>
      )}
      <p role="status" className={said ? cn(OVERLAY, RADIUS_CONTROL, 'ds-fade-in absolute left-2 top-2 m-0 max-w-[calc(100%-13rem)] px-2.5 py-1.5 text-[12px] leading-4 coarse:right-2 coarse:top-16 coarse:max-w-none') : 'sr-only'}>{said}</p>
      {me && map && <Accuracy map={map} me={me} />}
    </div>
  );
};

/** How sure the browser is of where the person is. */
const Accuracy: React.FC<{ map: L.Map; me: LatLng & { accuracy: number } }> = ({ map, me }) => {
  useEffect(() => {
    const ring = L.circle(ll(me), { radius: Math.max(1, me.accuracy), interactive: false, className: 'ds-map-me-area' }).addTo(map);
    return () => {
      ring.remove();
    };
  }, [map, me]);
  return null;
};

export default MapCanvas;
