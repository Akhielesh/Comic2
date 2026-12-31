import React, { useMemo } from 'react';
import type { ScreenEpisode } from '../../../apiTypes';
import { cn } from '../../../lib/utils';
import { chartHue, FOCUS_RING, INK, MUTED, RADIUS_CONTROL, WIDGET_CAPTION_SIZE } from '../studioDesign';
import { useLinked, useLinkPointer, useMeasure, useScrub } from './kit';
import { useDescribed } from './kit/link';
import { episodeKey, episodeWords, type SeasonView } from './screenTitle.model';
import './screenTitle.css';

// Every episode of a series as a dot: its season along the foot, what viewers gave it up the side. A line marks each
// season's average, so a series that gets better, or loses its way, shows at once. Resting on a dot, dragging a finger
// or the arrow keys name the episode in the sentence above, and light up its row where there is a list.

const DOT = 3.5;
const HUE = chartHue('fill', 0);

interface Placed {
  episode: ScreenEpisode;
  x: number;
  y: number;
}

const Dot: React.FC<{ at: Placed; r: number; faint: boolean }> = ({ at, r, faint }) => {
  const { on } = useLinked(episodeKey(at.episode));
  return <circle className={cn('episode-dot', on ? 'fill-[var(--ds-ink)]' : faint ? 'fill-[var(--ds-chart-4)]' : HUE)} cx={at.x} cy={at.y} r={on ? r + 2 : r} />;
};

export const EpisodePlot: React.FC<{
  seasons: readonly SeasonView[];
  scale: readonly [number, number];
  now: number;
  height?: number;
  /** The season that is meant: the others step back. */
  season?: number;
}> = ({ seasons, scale, now, height = 72, season }) => {
  const [attach, { width }] = useMeasure<HTMLDivElement>();
  const point = useLinkPointer();
  const left = 20;
  const room = Math.max(0, width - left);
  const count = seasons.reduce((n, s) => n + s.episodes.length, 0);
  const gap = seasons.length > 1 ? Math.min(14, (room * 0.18) / (seasons.length - 1)) : 0;
  const slot = count ? (room - gap * (seasons.length - 1)) / count : 0;
  const r = Math.max(1, Math.min(DOT, slot * 0.42));
  const [lo, hi] = scale;
  const y = (mark: number): number => DOT + 2 + (1 - (mark - lo) / (hi - lo)) * (height - 2 * DOT - 4);

  const { placed, spans } = useMemo(() => {
    const dots: Placed[] = [];
    const areas: { season: SeasonView; from: number; to: number }[] = [];
    let x = left;
    for (const s of seasons) {
      const from = x;
      for (const e of s.episodes) {
        if (e.rating) dots.push({ episode: e, x: x + slot / 2, y: y(e.rating) });
        x += slot;
      }
      areas.push({ season: s, from, to: x });
      x += gap;
    }
    return { placed: dots, spans: areas };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seasons, slot, gap, height, lo, hi]);

  // The one people liked best carries its own number, on the side that has room.
  const top = placed.length > 4 ? placed.reduce((a, b) => (b.episode.rating! > a.episode.rating! ? b : a)) : undefined;

  const described = useMemo(() => placed.map((p) => ({ id: episodeKey(p.episode), words: episodeWords(p.episode, now) })), [placed, now]);
  useDescribed(described);
  const { bind } = useScrub({
    count: placed.length,
    width,
    padL: left,
    padR: 0,
    label: `What viewers gave each episode, from ${lo} to ${hi} of 10`,
    valueText: (i) => episodeWords(placed[i].episode, now),
    indexAt: (x) => placed.reduce((best, p, i) => (Math.abs(p.x - x) < Math.abs(placed[best].x - x) ? i : best), 0),
    onChange: (s) => point?.(s.index === null ? null : episodeKey(placed[s.index].episode))
  });

  // The word where there is room for it, then the number, then every other number.
  const narrow = Math.min(...spans.map((s) => s.to - s.from));
  const word = narrow > 62;
  const step = narrow > 14 ? 1 : narrow > 7 ? 2 : 5;
  return (
    <div dir="ltr" ref={attach} {...bind} className={cn('relative cursor-default select-none', RADIUS_CONTROL, FOCUS_RING, 'focus-visible:outline-offset-4')}>
      <svg aria-hidden="true" width={width || undefined} height={height} className="block max-w-full overflow-visible">
        {[hi, lo].map((mark) => (
          <g key={mark}>
            <line x1={left} x2={width} y1={y(mark)} y2={y(mark)} stroke="var(--ds-hairline-soft)" />
            <text x={0} y={y(mark)} dy="0.32em" fontSize={12} fill="var(--ds-muted)" className="tabular-nums">{mark}</text>
          </g>
        ))}
        {spans.map(({ season: s, from, to }) => (s.mean !== undefined ? <line key={s.number} x1={from + 1} x2={to - 1} y1={y(s.mean)} y2={y(s.mean)} stroke="var(--ds-chart-4)" strokeWidth={2} strokeLinecap="round" opacity={season !== undefined && s.number !== season ? 0.45 : 1} /> : null))}
        {placed.map((p) => <Dot key={episodeKey(p.episode)} at={p} r={r} faint={season !== undefined && p.episode.season !== season} />)}
        {top ? <text x={top.x + (top.x > width - 40 ? -r - 5 : r + 5)} y={top.y} dy="0.32em" textAnchor={top.x > width - 40 ? 'end' : 'start'} fontSize={12} fontWeight={600} fill="var(--ds-ink)" className="tabular-nums">{top.episode.rating}</text> : null}
      </svg>
      <div aria-hidden="true" className="relative h-4">
        {spans.map(({ season: s, from, to }, i) => (i % step === 0 || s.number === season ? (
          <span key={s.number} className={cn('absolute top-0 w-max -translate-x-1/2', WIDGET_CAPTION_SIZE, s.number === season ? INK : MUTED, s.number === season && 'font-semibold')} style={{ left: (from + to) / 2 }}>{word || (seasons.length === 1) ? `Season\u00A0${s.number}` : s.number}</span>
        ) : null))}
      </div>
    </div>
  );
};
