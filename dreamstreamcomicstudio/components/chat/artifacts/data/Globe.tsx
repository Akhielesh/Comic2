// A globe that can be turned: places at their true spots, and the shortest way between two of them, which on a round world
// is a curve. It has no coastlines, because it draws only what the card was given.
import React, { useMemo, useRef, useState } from 'react';
import { cn } from '../../../../lib/utils';
import { FOCUS_RING, TRANSITION, WIDGET_BODY, WIDGET_CAPTION, WIDGET_VALUE } from '../../studioDesign';
import { formatKm, greatCircle, type LatLng } from '../../map/geo';
import { useLinked } from '../kit/link';
import { px } from '../kit/scale';
import { HALO, STRONG, textWidth } from './chart/axis';
import type { Leg } from './dashboardModel';

const SIZE = 220;
const R = 98;
const C = SIZE / 2;
const RAD = Math.PI / 180;

interface Spot {
  x: number;
  y: number;
  front: boolean;
}
export const onGlobe = (p: LatLng, view: { lat: number; lng: number }): Spot => {
  const [la, lo, v] = [p.lat * RAD, (p.lng - view.lng) * RAD, view.lat * RAD];
  return {
    x: px(C + R * Math.cos(la) * Math.sin(lo)),
    y: px(C - R * (Math.cos(v) * Math.sin(la) - Math.sin(v) * Math.cos(la) * Math.cos(lo))),
    front: Math.sin(v) * Math.sin(la) + Math.cos(v) * Math.cos(la) * Math.cos(lo) >= -0.01
  };
};
const pathOf = (points: readonly LatLng[], view: { lat: number; lng: number }): string => {
  let d = '';
  let pen = false;
  for (const p of points) {
    const s = onGlobe(p, view);
    if (s.front) d += `${pen ? 'L' : 'M'}${s.x},${s.y}`;
    pen = s.front;
  }
  return d;
};

/** The middle of all points as a direction, so places on both sides of the date line meet in front and not behind. */
const middle = (points: readonly LatLng[]): { lat: number; lng: number } => {
  let [x, y, z] = [0, 0, 0];
  for (const p of points) {
    x += Math.cos(p.lat * RAD) * Math.cos(p.lng * RAD);
    y += Math.cos(p.lat * RAD) * Math.sin(p.lng * RAD);
    z += Math.sin(p.lat * RAD);
  }
  return points.length ? { lat: Math.max(-60, Math.min(60, Math.atan2(z, Math.hypot(x, y)) / RAD)), lng: Math.atan2(y, x) / RAD } : { lat: 20, lng: 0 };
};

const GRID: LatLng[][] = [
  ...[-60, -30, 0, 30, 60].map((lat) => Array.from({ length: 73 }, (_, i) => ({ lat, lng: -180 + i * 5 }))),
  ...Array.from({ length: 12 }, (_, k) => Array.from({ length: 37 }, (_, i) => ({ lat: -90 + i * 5, lng: k * 30 })))
];

const Arc: React.FC<{ leg: Leg; view: { lat: number; lng: number } }> = ({ leg, view }) => {
  const link = useLinked(leg.id);
  const way = useMemo(() => greatCircle(leg.a, leg.b, 48), [leg]);
  return <path data-leg="" d={pathOf(way, view)} fill="none" stroke="var(--ds-hue-1)" strokeWidth={link.on ? 3.5 : 2} strokeLinecap="round" opacity={link.dim ? 0.3 : 1} />;
};

const LegRow: React.FC<{ leg: Leg }> = ({ leg }) => {
  const link = useLinked(leg.id);
  return (
    <li {...link.bind} className={cn('flex items-baseline justify-between gap-3', TRANSITION, link.dim && 'opacity-60')}>
      <span className={cn('min-w-0', WIDGET_BODY)}>{leg.from} to {leg.to}</span>
      <span className={cn('shrink-0', WIDGET_VALUE)}><bdi>{formatKm(leg.km)}</bdi></span>
    </li>
  );
};

export const Globe: React.FC<{ places: readonly (LatLng & { label: string })[]; legs: readonly Leg[]; label: string }> = ({ places, legs, label }) => {
  const [view, setView] = useState(() => middle(legs.length ? legs.flatMap((l) => greatCircle(l.a, l.b, 12)) : places));
  const grab = useRef<{ x: number; y: number; lat: number; lng: number } | null>(null);
  const turn = (lat: number, lng: number) => setView({ lat: Math.max(-80, Math.min(80, lat)), lng: ((lng + 540) % 360) - 180 });
  const spots = places.map((p) => ({ p, s: onGlobe(p, view) }));
  const front = spots.filter(({ s }) => s.front);
  return (
    <div className="data-box">
      <div className="globe-part">
        <div
          role="group"
          tabIndex={0}
          aria-label={`${label}: a globe with ${places.map((p) => p.label).join(', ')}. The arrow keys turn it.`}
          className={cn('mx-auto cursor-grab touch-pan-y rounded-full active:cursor-grabbing', FOCUS_RING)}
          onKeyDown={(e) => {
            const [dx, dy] = e.key === 'ArrowLeft' ? [-15, 0] : e.key === 'ArrowRight' ? [15, 0] : e.key === 'ArrowUp' ? [0, 15] : e.key === 'ArrowDown' ? [0, -15] : [0, 0];
            if (!dx && !dy) return;
            e.preventDefault();
            turn(view.lat + dy, view.lng + dx);
          }}
          onPointerDown={(e) => {
            grab.current = { x: e.clientX, y: e.clientY, ...view };
            e.currentTarget.setPointerCapture?.(e.pointerId);
          }}
          onPointerMove={(e) => {
            const g = grab.current;
            if (g) turn(g.lat + (e.clientY - g.y) * 0.5, g.lng - (e.clientX - g.x) * 0.6);
          }}
          onPointerUp={() => (grab.current = null)}
          onPointerCancel={() => (grab.current = null)}
        >
          <svg aria-hidden="true" width={SIZE} height={SIZE} viewBox={`0 0 ${SIZE} ${SIZE}`} className="block overflow-visible">
            <circle cx={C} cy={C} r={R} fill="var(--ds-well)" stroke="var(--ds-hairline)" />
            {GRID.map((g, i) => <path key={i} d={pathOf(g, view)} fill="none" stroke="var(--ds-ink)" strokeOpacity={i === 2 ? 0.22 : 0.09} />)}
            {legs.map((l) => <Arc key={l.id} leg={l} view={view} />)}
            {front.map(({ p, s }) => <circle key={p.label} cx={s.x} cy={s.y} r="4.5" fill="var(--ds-hue-1)" stroke="var(--ds-canvas)" strokeWidth="2" />)}
            {front.map(({ p, s }, i) => {
              // A name that would sit on an earlier one is left to the list beside the globe.
              if (front.slice(0, i).some((o) => Math.abs(o.s.y - s.y) < 14 && Math.abs(o.s.x - s.x) < textWidth(p.label) + 12)) return null;
              const left = s.x > C;
              return <text key={p.label} x={s.x + (left ? -9 : 9)} y={s.y - 7} textAnchor={left ? 'end' : 'start'} className={STRONG} {...HALO}>{p.label}</text>;
            })}
          </svg>
        </div>
        <div className="min-w-0 self-center">
          <ul className="m-0 grid list-none gap-1.5 p-0">
            {legs.length ? legs.map((l) => <LegRow key={l.id} leg={l} />) : places.map((p) => <li key={p.label} className={WIDGET_BODY}>{p.label}</li>)}
          </ul>
          <p className={cn('m-0 mt-2', WIDGET_CAPTION)}>{legs.length ? 'The shortest way over the globe. Drag to turn it' : 'Drag the globe to turn it'}</p>
        </div>
      </div>
    </div>
  );
};
