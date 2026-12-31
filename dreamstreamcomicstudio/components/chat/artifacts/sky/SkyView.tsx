// The sky at one hour from one place, drawn from the sums: where each light stands, how large the brighter ones are, which
// way the lit side of the Moon points, and how much twilight, moonlight and town light leave of the stars. It is turned
// by dragging it, with the arrow keys, or by a tap on a letter; a tap on a light picks it.
import React, { memo, useEffect, useId, useMemo, useRef, useState } from 'react';
import { cn } from '../../../../lib/utils';
import { bodySpot, HOUR_MS, sunSpot, turn, wrap360, type Spot } from '../../../../shared/sky/frame';
import { canSee, faintest, radiantSpot, type SiteId, towardSun, viewOf } from '../../../../shared/sky/judge';
import { showerNamed } from '../../../../shared/sky/showers';
import { CONSTELLATIONS, STARS } from '../../../../shared/sky/stars';
import type { SkyNight, SkyPass, SkyPlace } from '../../../../shared/sky/types';
import { bodyName, capital, listed, wayName } from '../../../../shared/sky/words';
import { useMeasure } from '../kit';
import { prefersReducedMotion } from '../kit/measure';
import { FOCUS_RING, RADIUS_CONTROL } from '../../studioDesign';
import { moonPath } from '../weather/Sky';
import { figurePaths, frameOf, GROUND, lightOf, milkyWay, nearest, onPaper, pathOf, placeLabels, planetSize, type Mode, type Point, ringOf, starPaths, starSize, starsNow, starsOfNight, toPlot, turnedBy, type Wanted, WAY_MARKS } from './draw';
import './sky.css';

export interface Mark { id: string; name: string; at: Point; r: number; spot: Spot }

interface SkyViewProps {
  night: SkyNight;
  place: SkyPlace;
  at: number;
  mode: Mode;
  facing: number;
  onFacing: (az: number) => void;
  site: SiteId;
  cloud: number | null;
  picked: string | null;
  over: string | null;
  onOver: (id: string | null) => void;
  onPick: (id: string) => void;
  passes?: readonly SkyPass[];
  clock: (ms: number) => string;
  /** The tallest it may get. */
  most: number;
  /** Fewer names, for a glance. */
  small?: boolean;
}

const clamp = (n: number, lo = 0, hi = 1): number => Math.min(hi, Math.max(lo, n));

/** Turns to where it is sent, the short way round, unless the person holds it or asked for no motion. */
const useTurning = (facing: number, held: React.RefObject<boolean>): number => {
  const [shown, setShown] = useState(facing);
  const now = useRef(shown);
  now.current = shown;
  useEffect(() => {
    const by = turn(facing, now.current);
    if (held.current || Math.abs(by) < 0.5 || prefersReducedMotion()) {
      setShown(facing);
      return undefined;
    }
    const [from, began] = [now.current, performance.now()];
    let frame = requestAnimationFrame(function step(t: number) {
      const k = clamp((t - began) / 420);
      setShown(k < 1 ? wrap360(from + by * (1 - (1 - k) ** 3)) : facing);
      if (k < 1) frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [facing, held]);
  return held.current ? facing : shown;
};

/** Where the station is on its way at a moment, or null when it is not crossing. */
export const passAt = (passes: readonly SkyPass[], ms: number): { pass: SkyPass; spot: Spot } | null => {
  for (const pass of passes) {
    const i = pass.path.findIndex((p) => p.at >= ms);
    if (i < 0 || ms < pass.path[0].at) continue;
    const [a, b] = [pass.path[Math.max(0, i - 1)], pass.path[i]];
    const k = b.at === a.at ? 0 : (ms - a.at) / (b.at - a.at);
    return { pass, spot: { alt: a.alt + (b.alt - a.alt) * k, az: wrap360(a.az + turn(b.az, a.az) * k) } };
  }
  return null;
};

export const SkyView: React.FC<SkyViewProps> = memo(function SkyView({ night, place, at, mode, facing, onFacing, site, cloud, picked, over, onOver, onPick, passes = [], clock, most, small = false }) {
  const id = useId();
  const [attach, size, node] = useMeasure<HTMLDivElement>();
  const held = useRef(false);
  const [turning, setTurning] = useState(false);
  const grab = useRef<{ at: Point; facing: number; moved: boolean } | null>(null);
  const shown = useTurning(facing, held);
  const width = size.width || 340;
  const height = mode === 'whole' ? Math.min(most, width) : Math.min(most, Math.round(width / (small ? 2.24 : 1.65)) + GROUND);
  const f = useMemo(() => frameOf(mode, width, height, shown), [mode, width, height, shown]);
  const scale = clamp(f.r / (mode === 'whole' ? 170 : 190), 0.78, 1.25);

  const sun = sunSpot(night, place, at);
  const moonSpot = bodySpot(night, place, night.moon, at);
  const limit = faintest(sun.alt, moonSpot.alt, night.moon.lit, site);
  const { stars, band } = useMemo(() => starsOfNight(night.lowest.at), [night.lowest.at]);
  // It takes a really dark sky, so a town or the Moon hides it.
  const milk = clamp((limit - 5.3) / 0.9);
  const spots = useMemo(() => starsNow(stars, place, at), [stars, place, at]);
  const field = useMemo(() => starPaths(f, spots, limit, scale), [f, spots, limit, scale]);
  const figures = useMemo(() => figurePaths(f, spots, limit), [f, spots, limit]);

  // What can be tapped, in the order names are given out.
  const marks = useMemo<Mark[]>(() => {
    const out: Mark[] = [];
    const add = (key: string, name: string, spot: Spot, r: number) => {
      const p = toPlot(f, spot);
      if (spot.alt > -0.3 && onPaper(f, p, -1)) out.push({ id: key, name, at: p, r, spot });
    };
    if (night.moon.lit > 0.01 || moonSpot.alt > 0) add('moon', 'Moon', moonSpot, (mode === 'whole' ? 8 : 9) * scale);
    const flying = passAt(passes, at);
    if (flying) add('station', 'Space station', flying.spot, 4 * scale);
    for (const b of night.bodies) {
      const s = bodySpot(night, place, b, at);
      // What needs binoculars is drawn only for somebody who picked it.
      if (b.need !== 'eye' ? b.id === picked : canSee(b.mag, s.alt, limit) || b.id === picked) add(b.id, b.name, s, planetSize(b.mag, scale));
    }
    if (sun.alt < -6) for (const s of night.showers) add(`shower:${s.id}`, showerNamed(s.id)?.name ?? 'Meteors', radiantSpot(s.ra, s.dec, at, place), 7 * scale);
    spots.forEach(({ i, spot }) => {
      const [, , mag, , name] = STARS[i];
      if (name && canSee(mag, spot.alt, limit)) add(name, name, spot, starSize(mag, scale));
    });
    return out;
  }, [f, night, place, at, passes, spots, limit, scale, picked, moonSpot, sun.alt, mode]);

  const labels = useMemo(() => {
    const first = (m: Mark) => (m.id === picked || m.id === over ? 0 : 1);
    const isStar = (m: Mark) => STARS.some((s) => s[4] === m.id);
    const room = small ? 3 : mode === 'whole' ? 8 : 9;
    let left = room;
    const wanted: Wanted[] = [...marks]
      .sort((a, b) => first(a) - first(b))
      .filter((m) => first(m) === 0 || !isStar(m) || left-- > 0)
      .map((m) => ({ id: m.id, text: m.name, at: m.at, r: m.id === picked || m.id === over ? m.r + 5 : m.r, must: first(m) === 0 || !isStar(m) }));
    // A figure is named when there is room, and always when the light that is pointed at stands in it.
    const pointed = STARS.find((s) => s[4] === (over ?? picked))?.[3];
    const names: Wanted[] = small ? [] : figures.map((g) => ({ id: `figure:${g.con}`, text: CONSTELLATIONS[g.con] ?? g.name, at: g.at, r: 0, middle: true, con: g.con })).sort((a, b) => Number(b.con === pointed) - Number(a.con === pointed)).slice(0, mode === 'whole' ? (f.r > 190 ? 12 : 7) : 8);
    return placeLabels(f, [...wanted, ...names]);
  }, [f, marks, figures, picked, over, small, mode]);

  // The way of the picked light through the hours it can be seen, a tick at every hour.
  const way = useMemo(() => {
    const body = picked === 'moon' ? night.moon : night.bodies.find((b) => b.id === picked);
    const view = body && viewOf(night, place, body, site);
    if (picked === 'station') {
      const pass = passAt(passes, at)?.pass ?? passes.filter((p) => p.top.at >= night.from && p.top.at < night.to).sort((a, b) => Math.abs(a.top.at - at) - Math.abs(b.top.at - at))[0];
      return pass ? { d: pathOf(f, pass.path), ticks: [] as Point[], ends: [pass.path[0], pass.path[pass.path.length - 1]].map((p) => ({ text: clock(p.at), p: toPlot(f, p) })) } : null;
    }
    if (!body || !view) return null;
    const step = HOUR_MS / 6;
    const along = Array.from({ length: Math.floor((view.to - view.from) / step) + 1 }, (_, i) => bodySpot(night, place, body, view.from + i * step));
    const ticks: Point[] = [];
    for (let h = Math.ceil(view.from / HOUR_MS) * HOUR_MS; h <= view.to; h += HOUR_MS) {
      const p = toPlot(f, bodySpot(night, place, body, h));
      if (onPaper(f, p)) ticks.push(p);
    }
    return { d: pathOf(f, along), ticks, ends: [] };
  }, [f, night, place, passes, picked, site, at, clock]);

  const ways = useMemo(() => WAY_MARKS.flatMap(([text, az]) => {
    if (mode === 'whole') {
      const p = toPlot(f, { alt: 0, az })!;
      const k = (f.r + 12) / f.r;
      return [{ text, az, x: f.cx + (p.x - f.cx) * k, y: f.cy + (p.y - f.cy) * k, main: text.length === 1 }];
    }
    const p = toPlot(f, { alt: 0, az });
    return p && p.x > 10 && p.x < f.width - 10 ? [{ text, az, x: p.x, y: f.cy + 16, main: text.length === 1 }] : [];
  }), [f, mode]);

  const pointIn = (e: React.PointerEvent): Point => {
    const box = (node.current ?? e.currentTarget).getBoundingClientRect();
    const k = box.width > 0 ? width / box.width : 1;
    return { x: (e.clientX - box.left) * k, y: (e.clientY - box.top) * k };
  };
  const find = (p: Point, reach: number): string | null => nearest([...marks, ...ways.map((w) => ({ id: `way:${w.az}`, at: { x: w.x, y: w.y }, r: 4 }))], p, reach);
  const drop = () => {
    grab.current = null;
    held.current = false;
    setTurning(false);
  };
  const plot = `${id}plot`;
  const light = lightOf(sun.alt);
  const glow = clamp(1 - Math.abs(sun.alt + 3) / 11);
  const sunAt = toPlot(f, { alt: Math.max(0, sun.alt), az: sun.az });
  const moon = marks.find((m) => m.id === 'moon');
  const lit = useMemo(() => {
    if (!moon) return 0;
    const [a, b] = [toPlot(f, moonSpot), toPlot(f, { ...towardSun(night, place, at) })];
    // Toward a Sun that is under the horizon the line still points the right way: from the Moon down to it.
    const down = b ?? toPlot(f, { alt: Math.max(0, moonSpot.alt - 3), az: moonSpot.az });
    return a && down ? (Math.atan2(down.y - a.y, down.x - a.x) * 180) / Math.PI : 0;
  }, [f, moon, moonSpot, night, place, at]);
  const inSight = marks.filter((m) => m.id === 'moon' || night.bodies.some((b) => b.id === m.id)).map((m) => (m.id === 'moon' ? 'the Moon' : m.name));

  return (
    <div
      ref={attach}
      role="slider"
      tabIndex={0}
      aria-label={mode === 'whole' ? 'Map of the whole sky' : 'The sky the way you face'}
      aria-valuemin={0}
      aria-valuemax={359}
      aria-valuenow={Math.round(wrap360(facing)) % 360}
      aria-valuetext={`Facing ${wayName(facing)} at ${clock(at)}. ${inSight.length ? `Up: ${listed(inSight)}.` : 'No planet and no Moon in sight.'}`}
      data-over={over ? '' : undefined}
      data-turning={turning ? '' : undefined}
      data-mode={mode}
      className={cn('sky-inks sky-plot', mode === 'one' && 'overflow-hidden', RADIUS_CONTROL, FOCUS_RING)}
      style={{ height }}
      onKeyDown={(e) => {
        const by = { ArrowLeft: -15, ArrowDown: -15, ArrowRight: 15, ArrowUp: 15, PageDown: -45, PageUp: 45 }[e.key];
        if (by === undefined) return;
        e.preventDefault();
        onFacing(wrap360(facing + by));
      }}
      onPointerDown={(e) => {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        grab.current = { at: pointIn(e), facing, moved: false };
        if (e.pointerType === 'mouse') e.currentTarget.setPointerCapture?.(e.pointerId);
      }}
      onPointerMove={(e) => {
        const p = pointIn(e);
        const g = grab.current;
        if (!g) {
          if (e.pointerType !== 'touch') onOver(find(p, 14)?.replace(/^way:.*/, '') || null);
          return;
        }
        if (!g.moved && Math.hypot(p.x - g.at.x, p.y - g.at.y) < 6) return;
        g.moved = true;
        held.current = true;
        setTurning(true);
        onFacing(wrap360(g.facing + turnedBy(frameOf(mode, width, height, g.facing), g.at, p)));
      }}
      onPointerUp={(e) => {
        const g = grab.current;
        drop();
        if (!g || g.moved) return;
        const hit = find(pointIn(e), e.pointerType === 'touch' ? 26 : 16);
        if (hit?.startsWith('way:')) onFacing(Number(hit.slice(4)));
        else if (hit) onPick(hit);
      }}
      onPointerCancel={drop}
      onPointerLeave={() => !grab.current && onOver(null)}
    >
      <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true" focusable="false">
        <defs>
          <clipPath id={plot}>
            {mode === 'whole' ? <circle cx={f.cx} cy={f.cy} r={f.r} /> : <rect width={width} height={f.cy} />}
          </clipPath>
          <filter id={`${id}soft`} x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation={f.r * 0.035} /></filter>
          {sunAt && glow > 0 ? (
            <radialGradient id={`${id}low`} gradientUnits="userSpaceOnUse" cx={sunAt.x} cy={sunAt.y} r={f.r * 0.95}>
              <stop offset="0" stopOpacity="0.85" style={{ stopColor: 'var(--sky-low)' }} />
              <stop offset="0.45" stopOpacity="0.26" style={{ stopColor: 'var(--sky-low)' }} />
              <stop offset="1" stopOpacity="0" style={{ stopColor: 'var(--sky-low)' }} />
            </radialGradient>
          ) : null}
          {moon ? (
            <radialGradient id={`${id}moon`} gradientUnits="userSpaceOnUse" cx={moon.at.x} cy={moon.at.y} r={f.r * 0.62}>
              <stop offset="0" stopOpacity={0.34 * night.moon.lit} style={{ stopColor: 'var(--sky-moon)' }} />
              <stop offset="1" stopOpacity="0" style={{ stopColor: 'var(--sky-moon)' }} />
            </radialGradient>
          ) : null}
        </defs>
        <g clipPath={`url(#${plot})`}>
          <rect width={width} height={height} fill="var(--sky-night)" />
          <rect width={width} height={height} fill="var(--sky-dusk)" opacity={light.dusk} />
          <rect width={width} height={height} fill="var(--sky-day)" opacity={light.day} />
          {sunAt && glow > 0 ? <rect width={width} height={height} fill={`url(#${id}low)`} opacity={glow} /> : null}
          {moon && sun.alt < -4 ? <rect width={width} height={height} fill={`url(#${id}moon)`} /> : null}
          {milk > 0 ? (
            <g fill="none" stroke="var(--sky-dim)" strokeLinejoin="round" filter={`url(#${id}soft)`} opacity={milk}>
              <path d={milkyWay(f, band, place, at)} strokeWidth={f.r * 0.24} opacity="0.13" />
              <path d={milkyWay(f, band, place, at)} strokeWidth={f.r * 0.1} opacity="0.12" />
            </g>
          ) : null}
          <g fill="none" stroke="var(--sky-line)" strokeWidth="1" opacity="0.38" strokeDasharray="1 5" strokeLinecap="round">
            {[30, 60].map((alt) => <path key={alt} d={ringOf(f, alt)} />)}
          </g>
          <g fill="none" stroke="var(--sky-line)" strokeLinecap="round">
            {figures.map((g) => <path key={g.con} d={g.d} strokeWidth={over && STARS.some((s) => s[4] === over && s[3] === g.con) ? 1.6 : 1} opacity={small ? 0.55 : 0.7} />)}
          </g>
          <path d={field.faint} fill="var(--sky-ink)" opacity="0.78" />
          <path d={field.bright} fill="var(--sky-ink)" />
          {way ? (
            <g fill="none" stroke="var(--sky-planet)" strokeLinecap="round" opacity="0.85">
              <path d={way.d} strokeWidth="1.25" strokeDasharray="4 4" />
              {way.ticks.map((p, i) => <circle key={i} cx={p.x} cy={p.y} r="1.6" fill="var(--sky-planet)" stroke="none" />)}
            </g>
          ) : null}
          {sun.alt > -0.8 && sunAt ? <circle cx={sunAt.x} cy={sunAt.y} r={11 * scale} fill="var(--sky-planet)" /> : null}
          {marks.map((m) => {
            const on = m.id === picked || m.id === over;
            if (m.id === 'moon') {
              return (
                <g key={m.id} transform={`translate(${m.at.x} ${m.at.y})`}>
                  <circle r={m.r} fill="var(--sky-earthlit)" stroke="var(--sky-moon)" strokeOpacity="0.45" strokeWidth="0.75" />
                  <path d={moonPath(m.r, night.moon.lit, true, false)} transform={`rotate(${lit.toFixed(1)})`} fill="var(--sky-moon)" />
                  {on ? <circle r={m.r + 4.5} fill="none" stroke="var(--sky-planet)" strokeWidth="1.5" /> : null}
                </g>
              );
            }
            if (m.id.startsWith('shower:')) {
              return (
                <g key={m.id} transform={`translate(${m.at.x} ${m.at.y})`} stroke="var(--sky-ink)" strokeWidth={on ? 1.8 : 1.3} strokeLinecap="round" opacity={on ? 1 : 0.85}>
                  {[12, 84, 156, 228, 300].map((a, i) => <path key={a} d={`M${3 * scale} 0h${(i % 2 ? 4 : 6.5) * scale}`} transform={`rotate(${a})`} />)}
                </g>
              );
            }
            const planet = m.id === 'station' || night.bodies.some((b) => b.id === m.id);
            return (
              <g key={m.id}>
                {planet ? <circle cx={m.at.x} cy={m.at.y} r={m.r} fill={m.id === 'station' ? 'var(--sky-ink)' : 'var(--sky-planet)'} /> : null}
                {on ? <circle cx={m.at.x} cy={m.at.y} r={m.r + 4.5} fill="none" stroke="var(--sky-planet)" strokeWidth="1.5" /> : null}
              </g>
            );
          })}
          {cloud !== null && cloud > 5 ? <rect width={width} height={height} fill="var(--sky-dim)" opacity={0.34 * clamp(cloud / 100)} /> : null}
          {way?.ends.map((e, i) => (onPaper(f, e.p, 24) ? <text key={i} className="sky-word" x={e.p.x} y={e.p.y - 8} fontSize="12" textAnchor="middle">{e.text}</text> : null))}
          {labels.map((l) => {
            const figure = l.id.startsWith('figure:');
            return <text key={l.id} className="sky-word" data-kind={figure ? 'figure' : undefined} x={l.x} y={l.y} fontSize="12" fontWeight={l.id === picked || l.id === over ? 600 : 400} textAnchor={l.anchor}>{l.text}</text>;
          })}
        </g>
        {mode === 'whole' ? (
          <>
            <circle cx={f.cx} cy={f.cy} r={f.r} fill="none" stroke="var(--ds-ink)" strokeWidth="1.5" />
            {ways.map((w) => {
              const [dx, dy] = [(w.x - f.cx) / (f.r + 12), (w.y - f.cy) / (f.r + 12)];
              return w.main ? (
                <text key={w.az} x={w.x} y={w.y + 4.5} fontSize="13" fontWeight="600" textAnchor="middle" fill="var(--ds-ink)">{w.text}</text>
              ) : <path key={w.az} d={`M${f.cx + dx * f.r} ${f.cy + dy * f.r}l${dx * 5} ${dy * 5}`} stroke="var(--ds-ink)" strokeWidth="1.5" strokeLinecap="round" />;
            })}
          </>
        ) : (
          <>
            <rect y={f.cy} width={width} height={GROUND} fill="var(--sky-ground)" />
            <path d={`M0 ${f.cy}H${width}`} stroke="var(--sky-dim)" strokeWidth="1.25" />
            {ways.map((w) => <text key={w.az} x={w.x} y={w.y} fontSize="12" fontWeight={w.main ? 600 : 400} textAnchor="middle" fill={w.main ? 'var(--sky-ink)' : 'var(--sky-dim)'}>{w.text}</text>)}
          </>
        )}
      </svg>
    </div>
  );
});

/** A name for whatever was picked on the plot. */
export const markName = (night: SkyNight, id: string): string =>
  id === 'moon' ? 'The Moon' : id === 'station' ? 'Space station' : id.startsWith('shower:') ? showerNamed(id.slice(7))?.name ?? 'Meteors' : night.bodies.find((b) => b.id === id) ? capital(bodyName(night.bodies.find((b) => b.id === id)!.id)) : id;
