import React, { useCallback, useEffect, useRef, useState } from 'react';
import { cn } from '../../../../lib/utils';
import { HUE_SOFT_BG, HUE_SOLID, RADIUS_CONTROL } from '../../studioDesign';
import { WordButton } from '../learn/parts';
import { GameShell, dirFromKey, useGameAudio, useGamepad, useSwipe, type Dir } from '../kit/game';
import { addTile, gridOf, hasMoves, maxTile, slideTiles, type Tile } from './logic';
import { beats, keepTry, readTries } from './scores';

// 2048 with tiles that slide to where they go. The game stays on this device between visits, and the last move can be
// taken back. Each number has its own colour: a tint while it is small, the full colour from 512 on.

const KEEP = 'ds.game.2048.run.v1';
interface Run { tiles: Tile[]; score: number; on: boolean }
/** What the board shows before anybody plays. */
const SHOWN: Tile[] = [[2, 0, 0], [4, 0, 1], [8, 0, 2], [16, 0, 3], [256, 1, 0], [128, 1, 1], [64, 1, 2], [32, 1, 3], [512, 2, 0], [1024, 2, 1], [2048, 2, 2]].map(([v, r, c], i) => ({ id: i + 1, v, r, c }));
const fresh = (): Run => ({ tiles: addTile(addTile([])), score: 0, on: false });
const readRun = (): Run | null => {
  try {
    const r = JSON.parse(localStorage.getItem(KEEP) ?? 'null') as Run | null;
    return r && Array.isArray(r.tiles) && r.tiles.length > 0 && r.tiles.every((t) => t.r >= 0 && t.r < 4 && t.c >= 0 && t.c < 4 && t.v >= 2) && Number.isFinite(r.score) ? r : null;
  } catch {
    return null;
  }
};
const keepRun = (r: Run | null): void => {
  try {
    if (r) localStorage.setItem(KEEP, JSON.stringify(r));
    else localStorage.removeItem(KEEP);
  } catch {
    /* A private window. */
  }
};

/** Hue slots, from 0: 8 teal, 16 leaf, 32 orange, 64 magenta, 128 sky, 256 violet, then full colours. */
const TINT: Record<number, string> = { 2: 'bg-[var(--ds-raised)]', 4: 'bg-[var(--ds-surface-strong)]', 8: HUE_SOFT_BG[3], 16: HUE_SOFT_BG[5], 32: HUE_SOFT_BG[2], 64: HUE_SOFT_BG[1], 128: HUE_SOFT_BG[6], 256: HUE_SOFT_BG[4], 512: HUE_SOLID[5], 1024: HUE_SOLID[4], 2048: HUE_SOLID[0] };
const lookOf = (v: number): string => cn(TINT[v] ?? 'bg-[var(--ds-accent)] text-[var(--ds-on-accent)]', v < 512 && 'text-[var(--ds-ink)]');

type Phase = 'ready' | 'playing' | 'won' | 'over';

export const Game2048: React.FC = () => {
  const audio = useGameAudio();
  const [run, setRun] = useState<Run>(() => readRun() ?? fresh());
  const [before, setBefore] = useState<Run | null>(null);
  const [phase, setPhase] = useState<Phase>('ready');
  const [tries, setTries] = useState(() => readTries('2048', 'normal'));
  const [record, setRecord] = useState(false);
  const now = useRef({ run, phase });
  now.current = { run, phase };

  const slide = useCallback((dir: Dir) => {
    const { run: r, phase: p } = now.current;
    if (p === 'over' || p === 'won') return;
    const moved = slideTiles(r.tiles, dir);
    if (p === 'ready') setPhase('playing');
    if (!moved.moved) return;
    const next: Run = { tiles: addTile(moved.tiles), score: r.score + moved.gained, on: r.on };
    const grid = gridOf(next.tiles);
    now.current.run = next;
    setBefore(r);
    setRun(next);
    audio.play(moved.gained ? 'match' : 'flip');
    if (!r.on && maxTile(grid) >= 2048) {
      setPhase('won');
      audio.play('win');
      keepRun({ ...next, on: true });
    } else if (!hasMoves(grid)) {
      setRecord(beats('2048', next.score, readTries('2048', 'normal').best));
      setTries(keepTry('2048', 'normal', next.score));
      setPhase('over');
      audio.play('lose');
      keepRun(null);
    } else keepRun(next);
  }, [audio]);

  const start = useCallback(() => {
    const r = fresh();
    // A game left in the middle counts as a try too.
    if (now.current.phase !== 'over' && now.current.run.score > 0) setTries(keepTry('2048', 'normal', now.current.run.score));
    now.current.run = r;
    setRun(r);
    setBefore(null);
    keepRun(null);
    setPhase('playing');
  }, []);
  const swipe = useSwipe(slide);
  useGamepad({ onDir: slide, enabled: phase !== 'ready' });
  const kept = phase === 'ready' && run.score > 0;
  // The tiles that slid under others are gone once they have arrived.
  useEffect(() => {
    if (!run.tiles.some((t) => t.gone)) return undefined;
    const t = window.setTimeout(() => setRun((r) => (r === run ? { ...r, tiles: r.tiles.filter((x) => !x.gone) } : r)), 160);
    return () => window.clearTimeout(t);
  }, [run]);

  const top = maxTile(gridOf(run.tiles));
  const cover =
    phase === 'ready' ? { title: kept ? `You were at ${run.score}` : undefined, action: kept ? 'Go on' : 'Play', onAction: () => setPhase('playing'), low: true, ...(kept ? { other: { label: 'Start again', onPress: start } } : {}) }
    : phase === 'won' ? { title: 'You made 2048', say: 'You can go on for a higher score.', action: 'Go on', onAction: () => { setRun((r) => ({ ...r, on: true })); setPhase('playing'); }, other: { label: 'Start again', onPress: start } }
    : phase === 'over' ? { title: record ? `${run.score}, your best so far` : `No move is left, at ${run.score}`, say: `Your highest tile was ${top}.`, action: 'Play again', onAction: start }
    : null;

  return (
    <GameShell
      title="2048"
      say="Slide all the tiles one way. Two that are the same become one, up to 2048."
      score={{ label: 'Score', value: run.score }}
      more={phase === 'playing' ? [{ label: 'Highest tile', value: top }] : []}
      tries={tries}
      cover={cover}
      ready={phase === 'ready' && !kept}
      playing={phase === 'playing'}
      onRestart={start}
      onKeyDown={(e) => {
        const k = dirFromKey(e.key);
        if (k && k !== 'action') slide(k);
      }}
      extra={
        <WordButton
          icon="undo"
          disabled={!before || phase === 'won'}
          onClick={() => {
            if (!before) return;
            setRun({ ...before, tiles: before.tiles.filter((t) => !t.gone).map(({ id, v, r, c }) => ({ id, v, r, c })) });
            keepRun(before);
            setBefore(null);
            setPhase('playing');
          }}
        >
          Take the move back
        </WordButton>
      }
      keys={[['Arrows', 'slide the tiles']]}
      audio={audio}
    >
      {({ width }) => {
        const gap = Math.max(5, Math.round(width * 0.022));
        const cell = (width - gap * 5) / 4;
        const at = (n: number) => gap + n * (cell + gap);
        const type = (v: number) => Math.max(12, Math.round(cell * (v < 100 ? 0.42 : v < 1000 ? 0.35 : v < 10_000 ? 0.28 : 0.22)));
        return (
          <div role="img" dir="ltr" aria-label={`The board, row by row: ${gridOf(run.tiles).map((row) => row.map((v) => v || 'empty').join(', ')).join('; ')}`} className={cn('relative isolate h-full w-full', RADIUS_CONTROL)} {...swipe}>
            {Array.from({ length: 16 }, (_, i) => <span key={i} className={cn('absolute bg-[var(--ds-well-strong)]', RADIUS_CONTROL)} style={{ width: cell, height: cell, left: at(i % 4), top: at(Math.floor(i / 4)) }} />)}
            {[...(phase === 'ready' && !kept ? SHOWN : run.tiles)].sort((a, b) => a.id - b.id).map((t) => (
              <span key={t.id} data-tile={t.v} className="absolute left-0 top-0 transition-transform duration-[var(--ds-motion-fast)] ease-[var(--ds-ease)] motion-reduce:transition-none" style={{ zIndex: t.gone ? 0 : 1, width: cell, height: cell, transform: `translate(${at(t.c)}px, ${at(t.r)}px)` }}>
                <span key={t.v} className={cn('flex h-full w-full items-center justify-center font-semibold tabular-nums', RADIUS_CONTROL, lookOf(t.v), t.fresh && 'ds-pop', t.joined && 'ds-settle')} style={{ fontSize: type(t.v) }}>{t.v}</span>
              </span>
            ))}
          </div>
        );
      }}
    </GameShell>
  );
};
