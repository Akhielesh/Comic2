import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { GameKind } from '../../../../../apiTypes';
import { cn } from '../../../../../lib/utils';
import { Button } from '../../../../ds/Button';
import { Dialog, DialogContent, DialogTitle } from '../../../../ds/Dialog';
import { IconButton } from '../../../../ds/IconButton';
import { Segmented } from '../../../../ds/Segmented';
import { useInViewPause } from '../../../../ds/useInViewPause';
import { Icon } from '../../../../icons';
import { FADE_IN, FOCUS_RING, RADIUS_CONTROL, WIDGET_BODY, WIDGET_CAPTION, WIDGET_FIGURE, WIDGET_LABEL, WIDGET_LEAD, WIDGET_TITLE } from '../../../studioDesign';
import { KeyHints, WordButton } from '../../learn/parts';
import type { Level, Tries } from '../../games/scores';
import { useCardFrame } from '../flow';
import { useCompact } from '../density';
import { useMeasure } from '../measure';
import { Surface, SurfaceBody } from '../Surface';
import type { GameAudio } from './useGameAudio';
import { isGameKey } from './useInput';

// What every game in the chat shares: the board, what it says before, between and after a try, the score beside it,
// the last tries on one scale, how hard it is, the other games, sound and the whole screen.
//
// A game never holds the chat: the board takes the finger only while somebody plays, a game that scrolls out of view
// or into another tab waits, and Escape lets go of the keys.

export interface GameDims { width: number; height: number; fullscreen: boolean }

/** Which game and how hard: the card keeps both, every game shows them. */
export interface GameChoice { game: GameKind; onGame: (g: GameKind) => void; level: Level; onLevel: (l: Level) => void }
export const GameChoiceContext = createContext<GameChoice | null>(null);

const GAMES: { value: GameKind; label: string }[] = [
  { value: 'snake', label: 'Snake' },
  { value: 'breakout', label: 'Brick breaker' },
  { value: '2048', label: '2048' },
  { value: 'memory', label: 'Find the pairs' }
];
const LEVELS: { value: Level; label: string }[] = [
  { value: 'easy', label: 'Easy' },
  { value: 'normal', label: 'Normal' },
  { value: 'hard', label: 'Hard' }
];

/** The words over a board that is not being played. */
export interface GameCover { title?: string; say?: string; action: string; onAction: () => void; other?: { label: string; onPress: () => void }; /** The press sits at the foot of the board. */ low?: boolean }

interface GameShellProps {
  title: string;
  /** How it is played, in one sentence. */
  say: string;
  /** Width by height. */
  aspect?: number;
  /** The one number that counts, and up to two beside it. */
  score: { label: string; value: number };
  more?: { label: string; value: React.ReactNode }[];
  tries: Tries;
  /** Fewer is better: a game that counts turns. */
  fewer?: boolean;
  levels?: boolean;
  /** The board is a field with an edge. A table of cards is not. */
  framed?: boolean;
  cover?: GameCover | null;
  keys: ReadonlyArray<readonly [string, string]>;
  /** Nothing has been played yet: the board shows what it is, and no score. */
  ready: boolean;
  /** The board is being played: keys and the finger belong to it. */
  playing: boolean;
  /** Told when the board left the screen, or Escape was pressed. */
  onAway?: () => void;
  onRestart: () => void;
  onKeyDown?: (e: React.KeyboardEvent) => void;
  onKeyUp?: (e: React.KeyboardEvent) => void;
  audio: Pick<GameAudio, 'muted' | 'setMuted'>;
  /** One more press that belongs to this game only. */
  extra?: React.ReactNode;
  children: (dims: GameDims) => React.ReactNode;
}

/** The last tries as bars on one scale, the best one full ink. */
const TriesStrip: React.FC<{ tries: Tries; fewer?: boolean }> = ({ tries, fewer }) => {
  if (tries.last.length < 2) return null;
  const top = Math.max(1, ...tries.last, tries.best ?? 0);
  return (
    <div role="img" aria-label={`Your last ${tries.last.length} tries: ${tries.last.join(', ')}. ${fewer ? 'Fewest' : 'Best'}: ${tries.best}.`}>
      <div dir="ltr" aria-hidden="true" className="flex h-10 items-end gap-1 border-b border-[var(--ds-hairline)]">
        {tries.last.map((n, i) => (
          <span key={i} title={String(n)} className={cn('min-w-0 max-w-4 flex-1 rounded-t-[2px]', n === tries.best ? 'bg-[var(--ds-ink)]' : 'bg-[color:color-mix(in_srgb,var(--ds-ink)_30%,transparent)]')} style={{ height: `${Math.max(4, (n / top) * 100)}%` }} />
        ))}
      </div>
      <p aria-hidden="true" className={cn('m-0 mt-1', WIDGET_CAPTION)}>Your last {tries.last.length} tries</p>
    </div>
  );
};

const SIDE = 220;
const GAP = 20;
/** The room around a board on the whole screen: it never touches the edge of the glass. */
const RIM = 16;
/** Over the page: the whole window, clear of the notch and the bar at the foot. */
const OVER_PAGE = 'block h-[var(--app-h,100dvh)] max-h-none max-w-none overflow-hidden rounded-none border-0 bg-[var(--ds-canvas)] p-0 pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)]';
export const GameShell: React.FC<GameShellProps> = ({ title, say, aspect = 1, score, more = [], tries, fewer, levels, framed = true, cover, keys, ready, playing, onAway, onRestart, onKeyDown, onKeyUp, audio, extra, children }) => {
  const compact = useCompact();
  const { showAll } = useCardFrame();
  const choice = useContext(GameChoiceContext);
  const [attach, size] = useMeasure<HTMLDivElement>();
  const [real, setReal] = useState(false);
  const [over, setOver] = useState(false);
  const fullscreen = real || over;
  const holder = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLDivElement>(null);
  const away = useRef(onAway);
  away.current = onAway;
  // The holder stays in place through every size, so what it says about being on screen can be trusted.
  const big = useRef(false);
  big.current = fullscreen;
  useInViewPause(holder, (inView) => {
    if (!inView && (!big.current || document.visibilityState === 'hidden')) away.current?.();
  });

  useEffect(() => {
    const sync = () => setReal(document.fullscreenElement !== null && document.fullscreenElement === holder.current);
    document.addEventListener('fullscreenchange', sync);
    return () => document.removeEventListener('fullscreenchange', sync);
  }, []);
  useEffect(() => {
    if (fullscreen) field.current?.focus({ preventScroll: true });
  }, [fullscreen]);
  // Where the browser gives no whole screen to a part of a page, the board lies over the page instead.
  const whole = useCallback(async () => {
    if (fullscreen) {
      if (document.fullscreenElement) await document.exitFullscreen().catch(() => undefined);
      setOver(false);
      return;
    }
    if (holder.current?.requestFullscreen) {
      try {
        await holder.current.requestFullscreen();
        return;
      } catch {
        /* Not allowed here: over the page. */
      }
    }
    setOver(true);
  }, [fullscreen]);

  const beside = !fullscreen && size.width >= (compact ? 416 : 560);
  const room = beside ? size.width - SIDE - GAP : size.width;
  const most = fullscreen ? Infinity : compact ? (beside ? 236 : 340) : 520;
  const bar = 56;
  let width = Math.max(200, Math.floor(Math.min(room, most)));
  if (fullscreen && size.height) width = Math.max(200, Math.floor(Math.min(size.width - 2 * RIM, (size.height - bar - RIM) * aspect)));
  const height = Math.round(width / aspect);

  const press = (action: () => void) => () => {
    action();
    field.current?.focus({ preventScroll: true });
  };
  const board = (
    <div
      ref={field}
      role="group"
      aria-label={`${title}, the board`}
      tabIndex={0}
      onKeyDown={(e) => {
        const onControl = e.target instanceof HTMLElement && e.target !== e.currentTarget && e.target.closest('button') !== null;
        if (e.key === 'Escape' && playing) {
          away.current?.();
          return;
        }
        // A button inside the board keeps Space and Enter for itself.
        if (onControl && (e.key === ' ' || e.key === 'Enter')) return;
        if (isGameKey(e.key)) {
          e.preventDefault();
          e.stopPropagation();
        }
        onKeyDown?.(e);
      }}
      onKeyUp={onKeyUp}
      className={cn('relative shrink-0 select-none', framed && 'bg-[var(--ds-well)] shadow-[inset_0_0_0_1px_var(--ds-hairline)]', RADIUS_CONTROL, FOCUS_RING)}
      style={{ width, height, touchAction: playing ? 'none' : 'pan-y' }}
    >
      {children({ width, height, fullscreen })}
      {cover ? (
        <div className={cn('absolute inset-0 flex flex-col items-center gap-3 p-4 text-center', cover.title ? 'justify-center bg-[color:color-mix(in_srgb,var(--ds-surface)_80%,transparent)]' : cover.low ? 'justify-end pb-[9%]' : 'justify-end pb-[20%]', RADIUS_CONTROL, FADE_IN)}>
          {cover.title || cover.say ? (
            <div role="status">
              {cover.title ? <p className={cn('m-0', WIDGET_LEAD, 'font-semibold')}>{cover.title}</p> : null}
              {cover.say ? <p className={cn('m-0', WIDGET_LABEL)}>{cover.say}</p> : null}
            </div>
          ) : null}
          <div className="flex flex-wrap justify-center gap-2">
            <Button onClick={press(cover.onAction)}><Icon name="play" size={16} />{cover.action}</Button>
            {cover.other ? <Button variant="outline" onClick={press(cover.other.onPress)}>{cover.other.label}</Button> : null}
          </div>
        </div>
      ) : null}
    </div>
  );

  const figures = [...(ready ? [] : [score, ...more]), ...(tries.best !== null ? [{ label: fewer ? 'Fewest' : 'Best', value: tries.best }] : [])];
  const line = figures.length ? (
    <dl className={cn('m-0 flex flex-wrap items-baseline gap-x-3', WIDGET_LABEL)}>
      {figures.map((f) => (
        <div key={f.label} className="flex items-baseline gap-1"><dt>{f.label}</dt><dd className="m-0 font-semibold tabular-nums text-[var(--ds-ink)]">{f.value}</dd></div>
      ))}
    </dl>
  ) : null;
  const sound = <WordButton icon={audio.muted ? 'mute' : 'volume'} aria-pressed={!audio.muted} onClick={() => audio.setMuted(!audio.muted)}>{audio.muted ? 'Sound is off' : 'Sound is on'}</WordButton>;

  if (fullscreen) {
    const inner = (heading: React.ReactNode) => (
      <div ref={attach} className="flex h-full w-full flex-col bg-[var(--ds-canvas)]">
        <div className="flex shrink-0 items-center justify-between gap-3 px-4" style={{ height: bar }}>
          <div className="flex min-w-0 flex-wrap items-baseline gap-x-4">{heading}{line}</div>
          <IconButton label="Leave the whole screen" onClick={() => void whole()}><Icon name="shrink" size={20} /></IconButton>
        </div>
        <div className="grid min-h-0 flex-1 place-items-center" style={{ paddingBottom: RIM }}>{board}</div>
      </div>
    );
    // A dialog and not a bare layer: the card can stand in one itself (the Gallery, a card opened large), and under an
    // open dialog nothing else on the page takes a press, not even the way back.
    const page = (
      <Dialog open onOpenChange={(open) => { if (!open) setOver(false); }}>
        <DialogContent hideClose aria-describedby={undefined} scrimClassName="p-0" className={OVER_PAGE} onOpenAutoFocus={(e) => { e.preventDefault(); field.current?.focus({ preventScroll: true }); }}>
          {inner(<DialogTitle className={WIDGET_TITLE}>{title}</DialogTitle>)}
        </DialogContent>
      </Dialog>
    );
    return <div ref={holder} className="h-full w-full">{over ? page : inner(<h3 className={cn('m-0', WIDGET_TITLE)}>{title}</h3>)}</div>;
  }

  if (compact)
    return (
      <div ref={holder}>
       <Surface tone="plain">
        <SurfaceBody>
          <div ref={attach} className={cn('flex min-w-0', beside ? 'items-center gap-5' : 'flex-col gap-2.5')}>
            {beside ? null : <div className="flex flex-wrap items-baseline justify-between gap-x-3"><h3 className={cn('m-0', WIDGET_TITLE)}>{title}</h3>{line}</div>}
            {board}
            <div className="flex min-w-0 flex-1 flex-col items-start gap-1.5">
              {beside ? <h3 className={cn('m-0', WIDGET_TITLE)}>{title}</h3> : null}
              <p className={cn('m-0', beside ? WIDGET_BODY : WIDGET_LABEL)}>{say}</p>
              {beside ? line : null}
              {beside ? <KeyHints keys={keys} /> : null}
              <div className="flex flex-wrap items-center gap-x-5">{sound}{ready ? null : extra}{showAll ? <WordButton icon="gamepad" onClick={showAll}>{levels ? 'Level and more games' : 'More games'}</WordButton> : null}</div>
            </div>
          </div>
        </SurfaceBody>
       </Surface>
      </div>
    );

  return (
    <div ref={holder}>
     <Surface>
      <SurfaceBody className="pt-[var(--widget-pad)]">
        <div ref={attach} className={cn('flex min-w-0', beside ? 'items-start gap-5' : 'flex-col gap-4')}>
          {beside ? null : <div className="flex flex-wrap items-baseline justify-between gap-x-3"><h3 className={cn('m-0', WIDGET_TITLE)}>{title}</h3>{line}</div>}
          {board}
          <div className="flex min-w-0 flex-1 flex-col gap-4 self-stretch">
            {beside ? (
              <>
                <div>
                  <h3 className={cn('m-0', WIDGET_TITLE)}>{title}</h3>
                  <p className={cn('m-0 mt-0.5', WIDGET_LABEL)}>{say}</p>
                </div>
                {ready ? line : <div>
                  <p className={cn('m-0 tabular-nums', WIDGET_FIGURE)}>{score.value}</p>
                  <dl className={cn('m-0 flex flex-wrap items-baseline gap-x-3', WIDGET_LABEL)}>
                    <div><dt>{score.label}</dt></div>
                    {figures.slice(1).map((f) => <div key={f.label} className="flex items-baseline gap-1"><dt>{f.label}</dt><dd className="m-0 font-semibold tabular-nums text-[var(--ds-ink)]">{f.value}</dd></div>)}
                  </dl>
                </div>}
              </>
            ) : <p className={cn('m-0 -mt-2', WIDGET_LABEL)}>{say}</p>}
            <TriesStrip tries={tries} fewer={fewer} />
            {levels && choice ? <Segmented<Level> size="sm" label="How hard" value={choice.level} onChange={choice.onLevel} options={LEVELS} /> : null}
            <KeyHints keys={keys} />
            <div className={cn('flex', beside ? 'flex-col items-start' : 'flex-wrap gap-x-6')}>
              {ready ? null : <WordButton icon="refresh" onClick={press(onRestart)}>Start again</WordButton>}
              {ready ? null : extra}
              {sound}
              <WordButton icon="expand" onClick={() => void whole()}>Play on the whole screen</WordButton>
            </div>
            {choice ? (
              <div className={cn(beside && 'mt-auto')}>
                <p className={cn('m-0', WIDGET_CAPTION)}>Another game</p>
                <div className="flex flex-wrap gap-x-6">{GAMES.filter((g) => g.value !== choice.game).map((g) => <WordButton key={g.value} onClick={() => choice.onGame(g.value)}>{g.label}</WordButton>)}</div>
              </div>
            ) : null}
          </div>
        </div>
      </SurfaceBody>
     </Surface>
    </div>
  );
};
