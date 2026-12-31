import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { ScreenTitleArtifact, VideoResultsArtifact } from '../../../apiTypes';
import { cn } from '../../../lib/utils';
import { refreshArtifact } from '../../../services/chatApi';
import { announce } from '../../ds/announce';
import { Button, buttonClasses } from '../../ds/Button';
import { Icon } from '../../icons';
import { FADE_IN, FOCUS_RING, RADIUS_CONTROL, WIDGET_BODY, WIDGET_LABEL } from '../studioDesign';
import { DOCK_SLOT, getPlayer, movePlayer, playVideo, stopVideo, takeOver, usePlayer } from '../video/playerStore';
import { PlayerControls, playerKeys, PlayerSlot, type PlayQueue } from '../video/Player';
import { GlanceMeta, safeHref, useWidgetView } from './kit';
import { nameOf, trailerQuery, trailersIn } from './screenTitle.model';
import { ageWords, readVideos, type VideoView } from './videoResults.model';

// The trailer of a film or a series, played in the card. It is looked for only when somebody presses for it, through the
// app's own video search, and only a video that calls itself a trailer of this title is played. Who published it is
// always said, because anybody can put a trailer online.

type Phase = 'idle' | 'looking' | 'none' | 'failed';
const readOn = (s: ReturnType<typeof getPlayer>) => ({ url: s.video?.url, slot: s.slot, phase: s.phase, place: s.place });

export interface TrailerView {
  /** It is on the card: playing, paused or in its corner. */
  on: boolean;
  phase: Phase;
  play: () => void;
  stage: React.ReactNode;
  /** What to say when there is none, or when nobody answered. */
  said: React.ReactNode;
}

export const useTrailer = (data: ScreenTitleArtifact): TrailerView => {
  const slot = useId();
  const [found, setFound] = useWidgetView<VideoView[]>('trailers', []);
  const [at, setAt] = useWidgetView('trailer-at', 0);
  const [phase, setPhase] = useState<Phase>('idle');
  /** The one that was pressed. Its place is drawn first: a video can only play where there is a place for it. */
  const [wanted, setWanted] = useState<VideoView | null>(null);
  const player = usePlayer(readOn);
  const on = player.slot === slot && found.some((v) => v.url === player.url);
  useLayoutEffect(() => {
    if (!wanted) return;
    playVideo(slot, { url: wanted.url, title: wanted.title, publisher: wanted.maker, seconds: wanted.seconds });
    setWanted(null);
  }, [slot, wanted]);

  // The same card drawn again, larger or shorter: its place is drawn first, then the picture that is on moves into it and
  // goes on. The corner had it in between.
  const [claims, setClaims] = useState(false);
  const fresh = useRef(true);
  useEffect(() => {
    const now = getPlayer();
    const mine = Boolean(now.video) && found.some((v) => v.url === now.video!.url);
    if (mine && now.slot !== slot && (fresh.current || now.slot === DOCK_SLOT)) setClaims(true);
    fresh.current = false;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slot, player.slot]);
  useLayoutEffect(() => {
    if (!claims) return;
    takeOver(slot);
    setClaims(false);
  }, [slot, claims]);

  const start = (list: readonly VideoView[], i: number) => {
    const v = list[i];
    if (!v) return;
    setAt(i);
    setWanted(v);
  };
  const play = () => {
    if (phase === 'looking') return;
    if (found.length) return start(found, at);
    setPhase('looking');
    refreshArtifact('video_search', { query: trailerQuery(data) }).then(
      (out) => {
        const videos = (out.artifacts ?? []).filter((a) => a.type === 'video_results').flatMap((a) => readVideos(a.data as VideoResultsArtifact));
        const list = trailersIn(videos, data);
        // The search says itself when it did not answer: that is not "there is no trailer".
        if (!videos.length && out.notice?.level === 'error') return setPhase('failed');
        if (!list.length) {
          announce('No trailer was found');
          return setPhase('none');
        }
        setFound(list);
        setPhase('idle');
        start(list, 0);
      },
      () => setPhase('failed')
    );
  };

  const v = found[at];
  const queue: PlayQueue = {
    ...(found[at - 1] ? { previous: { title: found[at - 1].title, play: () => start(found, at - 1) } } : {}),
    ...(found[at + 1] ? { next: { title: found[at + 1].title, play: () => start(found, at + 1) } } : {})
  };
  const failedToStart = on && player.phase === 'problem';
  const href = v ? safeHref(v.url) : undefined;
  const stage = (on || wanted || claims) && v ? (
    <div className={cn('grid gap-1.5', FADE_IN)} onKeyDown={playerKeys(queue)}>
      <PlayerSlot id={slot} queue={queue} className={cn('aspect-video min-h-[200px] w-full overflow-hidden bg-black', RADIUS_CONTROL)}>
        <button type="button" onClick={() => movePlayer('page')} className={cn('absolute inset-0 grid w-full place-items-center bg-[var(--ds-well)] text-center', FOCUS_RING, '-outline-offset-2')}>
          <span className={WIDGET_LABEL}>{player.place === 'mini' ? 'Playing in the corner. Press to bring it back.' : 'Playing in the wide view.'}</span>
        </button>
      </PlayerSlot>
      {failedToStart ? <p className={cn('m-0', WIDGET_BODY)}>It does not play here.</p> : <PlayerControls queue={queue} />}
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <div className="min-w-0 flex-1 basis-56">
          <p className={cn('m-0 truncate', WIDGET_BODY)} title={v.title}>{v.title}</p>
          <GlanceMeta items={[v.maker ? `Put online by ${v.maker}` : 'Who put it online is not given', v.length, v.publishedAt ? ageWords(v.publishedAt) : null]} />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {found[at + 1] ? <Button size="sm" variant="ghost" onClick={() => start(found, at + 1)}>Try another</Button> : null}
          {href ? <a href={href} target="_blank" rel="noopener noreferrer" className={buttonClasses({ variant: 'ghost', size: 'sm' })}><Icon name="open-out" size={16} />{`Open on ${v.site}`}</a> : null}
          <Button size="sm" variant="ghost" onClick={stopVideo}><Icon name="close" size={16} />Close</Button>
        </div>
      </div>
    </div>
  ) : null;

  const search = `https://www.youtube.com/results?search_query=${encodeURIComponent(trailerQuery(data))}`;
  const said = phase === 'none' || phase === 'failed' ? (
    <p role="status" className={cn('m-0', WIDGET_LABEL)}>
      {phase === 'none' ? `No video that calls itself a trailer of ${nameOf(data)} was found. ` : 'The video search did not answer. '}
      <a href={search} target="_blank" rel="noopener noreferrer" className={cn('underline decoration-[color:var(--ds-faint)] underline-offset-2 can-hover:hover:decoration-current', RADIUS_CONTROL, FOCUS_RING)}>Look on YouTube</a>
    </p>
  ) : null;
  return { on, phase, play, stage, said };
};

export const TrailerButton: React.FC<{ trailer: TrailerView; variant?: 'default' | 'outline' }> = ({ trailer, variant = 'default' }) =>
  trailer.on ? null : (
    <Button size="sm" variant={variant} onClick={trailer.play} disabled={trailer.phase === 'looking'} aria-busy={trailer.phase === 'looking' || undefined}>
      <Icon name="play" size={16} />
      {trailer.phase === 'looking' ? 'Looking for it' : 'Play the trailer'}
    </Button>
  );
