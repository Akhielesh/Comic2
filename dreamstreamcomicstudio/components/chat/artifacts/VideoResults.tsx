import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { VideoResultsArtifact } from '../../../apiTypes';
import { cn } from '../../../lib/utils';
import { playClock, stateWords, type VideoState } from '../../../shared/videoFacts';
import { announce } from '../../ds/announce';
import { Button, buttonClasses } from '../../ds/Button';
import { Segmented } from '../../ds/Segmented';
import { Select } from '../../ds/Select';
import { Icon } from '../../icons';
import { FADE_IN, FOCUS_RING, HUE_DOT, INK, MUTED, RADIUS_CONTROL, TRANSITION, TWO_LINE_TEXT, WIDGET_BODY, WIDGET_CAPTION, WIDGET_CAPTION_SIZE, WIDGET_LABEL, WIDGET_MEASURE, WIDGET_TITLE, WIDGET_VALUE } from '../studioDesign';
import { getPlayer, movePlayer, playVideo, seekTo, takeOver, usePlayer } from '../video/playerStore';
import { ChapterRail, NowPlayingMark, PlayerControls, playerKeys, PlayerSlot, type PlayQueue } from '../video/Player';
import { VideoPicture } from '../video/VideoPicture';
import { startOf } from '../videoEmbed';
import { GlanceMeta, LongBody, safeHref, Surface, SurfaceBody, useCardFrame, useCompact, useLiveData, useWidgetView } from './kit';
import { composeInChat, readItems } from './liveWords';
import { ageWords, askWords, canPlay, chapterAt, inOrder, linkAt, ORDER_WORDS, ordersFor, readVideos, viewText, whyWords, type VideoOrder, type VideoView } from './videoResults.model';
import './videoResults.css';

// Videos that play in the answer. A glance shows the best match beside the reason it was picked, with the others in a
// slim row; the full card is a player with its chapters, what it covers, and the rest compared by length and age.
// Nothing of a video's site is loaded before a press, nothing is ever copied, and a video that does not play here says
// so before anyone presses it.

const readShown = (s: ReturnType<typeof getPlayer>) => ({ url: s.video?.url, slot: s.slot, phase: s.phase, problem: s.problem, place: s.place });

const factsOf = (v: VideoView, withLength = true): React.ReactNode[] => [
  v.maker,
  withLength ? v.length : null,
  v.publishedAt && !v.live ? <span key="age" title={new Date(v.publishedAt).toLocaleDateString(undefined, { dateStyle: 'long' })}>{ageWords(v.publishedAt)}</span> : null,
  viewText(v)
];

const OpenOnSite: React.FC<{ video: VideoView; at?: number; strong?: boolean }> = ({ video, at, strong = false }) => {
  const href = safeHref(linkAt(video, at));
  if (!href || !video.opens) return null;
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={buttonClasses({ variant: strong ? 'default' : 'ghost', size: 'sm' })}>
      <Icon name="open-out" size={16} />
      {`Open on ${video.site}`}
    </a>
  );
};

/** One of the others, in a line: a small picture, what it is, how long. Pressing it plays it in place. */
const SlimVideo: React.FC<{ video: VideoView; onPlay: () => void }> = ({ video, onPlay }) => {
  const inside = (
    <>
      <VideoPicture pictures={video.pictures} play={canPlay(video)} faint={!canPlay(video)} className={cn('w-20 shrink-0', RADIUS_CONTROL)} />
      <span className="min-w-0 flex-1">
        <span className={cn('block', WIDGET_CAPTION_SIZE, INK, TWO_LINE_TEXT)}>{video.title}</span>
        <span className={cn('block truncate', WIDGET_CAPTION)}>{video.blocked && !canPlay(video) ? (video.opens ? `On ${video.site}` : 'No longer there') : video.length || video.maker}</span>
      </span>
    </>
  );
  const look = cn('group/play flex w-full min-w-0 items-center gap-2.5 text-start', RADIUS_CONTROL, FOCUS_RING);
  if (canPlay(video)) return <button type="button" onClick={onPlay} aria-label={`Play ${video.title}${video.length ? `, ${video.length}` : ''}`} className={look}>{inside}</button>;
  const href = video.opens ? safeHref(video.url) : undefined;
  return href ? <a href={href} target="_blank" rel="noopener noreferrer" aria-label={`${video.title}. ${video.blocked}. Open on ${video.site}`} className={look}>{inside}</a> : <span className={look}>{inside}</span>;
};

/** Where a chapter starts, what it is called, how long it is. Pressing one goes there. */
const Chapters: React.FC<{ video: VideoView; on: boolean; onGo: (at: number) => void }> = ({ video, on, onGo }) => {
  const [pointed, setPointed] = useState<number | null>(null);
  const time = usePlayer((s) => (on ? Math.floor(s.time) : 0));
  const known = usePlayer((s) => (on ? s.length : undefined));
  const length = known ?? video.seconds;
  const now = on ? chapterAt(video.chapters, time) : -1;
  return (
    <section aria-label="Chapters">
      <h4 className={cn('m-0', WIDGET_LABEL)}>{`${video.chapters.length} chapters`}</h4>
      {length ? <ChapterRail chapters={video.chapters} length={length} time={on ? time : null} moment={video.moment?.at} onSeek={onGo} onPoint={setPointed} pointed={pointed} /> : null}
      <div className="-mx-[var(--widget-pad)]"><LongBody limit={272} more={`Show all ${video.chapters.length} chapters`} className="px-[var(--widget-pad)] pt-1">
        <ol className="video-chapters m-0 list-none p-0">
          {video.chapters.map((c, i) => (
            <li key={`${c.at}:${i}`}>
              <button
                type="button"
                onClick={() => onGo(c.at)}
                onPointerEnter={(e) => e.pointerType !== 'touch' && setPointed(i)}
                onPointerLeave={() => setPointed(null)}
                onFocus={() => setPointed(i)}
                onBlur={() => setPointed(null)}
                aria-current={i === now || undefined}
                className={cn('-mx-2 flex w-[calc(100%+1rem)] items-start gap-2 px-2 py-1 text-start can-hover:hover:bg-[var(--ds-hover)] coarse:min-h-11 coarse:items-center', RADIUS_CONTROL, TRANSITION, FOCUS_RING, pointed === i && 'bg-[var(--ds-hover)]')}
              >
                <span className={cn('w-12 shrink-0 pt-0.5', WIDGET_CAPTION_SIZE, i === now ? INK : MUTED)}>{playClock(c.at)}</span>
                <span className={cn('min-w-0 flex-1', WIDGET_BODY, i === now && 'font-semibold')}>
                  {c.title}
                  {video.moment?.at === c.at ? (
                    <span className={cn('flex items-center gap-1.5 font-normal', WIDGET_CAPTION)}>
                      <span aria-hidden="true" className={cn('size-1.5 rounded-full', HUE_DOT[0])} />
                      Names what you asked about
                    </span>
                  ) : null}
                </span>
                {i === now ? <NowPlayingMark on={on} className="mt-1" /> : null}
              </button>
            </li>
          ))}
        </ol>
      </LongBody></div>
    </section>
  );
};

/** A length on the scale all of them share, with a cut where each chapter starts. */
const LengthBar: React.FC<{ video: VideoView; longest: number; on: boolean }> = ({ video, longest, on }) => {
  if (!video.seconds) return <span className={WIDGET_CAPTION}>{video.length || 'Length not given'}</span>;
  return (
    <span className="flex min-w-0 items-center gap-2">
      <span aria-hidden="true" className="relative block h-1.5 min-w-0 flex-1">
        <span className="absolute inset-y-0 start-0 flex min-w-1 gap-px overflow-hidden rounded-full" style={{ width: `${(video.seconds / longest) * 100}%` }}>
          {(video.chapters.length ? video.chapters : [{ at: 0, title: '' }]).map((c, i, all) => (
            <span key={c.at} className={cn('block h-full', video.moment?.at === c.at ? HUE_DOT[0] : on ? 'bg-[var(--ds-chart-2)]' : 'bg-[var(--ds-chart-4)]', TRANSITION)} style={{ flex: `${Math.max(0.001, (all[i + 1]?.at ?? video.seconds!) - c.at)} 1 0` }} />
          ))}
        </span>
      </span>
      <span className={cn('w-[4.5rem] shrink-0 text-end', WIDGET_CAPTION_SIZE, INK)}>{video.length}</span>
    </span>
  );
};

/** One video of the list. Its title plays it; the row says how it compares. */
const CompareRow: React.FC<{ video: VideoView; longest: number; on: boolean; playing: boolean; onPlay: () => void }> = ({ video, longest, on, playing, onPlay }) => {
  const plays = canPlay(video);
  const href = !plays && video.opens ? safeHref(video.url) : undefined;
  const reach = cn('block text-start outline-none after:absolute after:inset-0 after:rounded-[inherit]', TWO_LINE_TEXT);
  return (
    <li data-on={on || undefined} className={cn('video-row group/play relative -mx-2 px-2 py-2 has-[[data-reach]:focus-visible]:outline has-[[data-reach]:focus-visible]:outline-2 has-[[data-reach]:focus-visible]:outline-[var(--ds-focus)]', RADIUS_CONTROL, TRANSITION, (plays || href) && 'can-hover:hover:bg-[var(--ds-hover)]', on && 'bg-[var(--ds-well)]')}>
      <VideoPicture pictures={video.pictures} stills={plays && video.embed?.provider === 'youtube' ? video.embed.id : undefined} play={plays && !on} faint={!plays} className={cn('video-row-picture', RADIUS_CONTROL)} />
      <div className="min-w-0">
        <div className={cn(WIDGET_BODY, 'font-medium')}>
          {plays ? (
            <button type="button" data-reach="" onClick={onPlay} aria-label={`${on ? 'Now shown: ' : 'Play '}${video.title}`} className={reach}>{video.title}</button>
          ) : href ? (
            <a data-reach="" href={href} target="_blank" rel="noopener noreferrer" className={reach}>{video.title}</a>
          ) : <span className={cn('block', TWO_LINE_TEXT)}>{video.title}</span>}
        </div>
        {on ? (
          <div className={cn('flex items-center gap-1.5', WIDGET_CAPTION_SIZE, INK)}>{playing ? <NowPlayingMark on /> : null}{playing ? 'Playing now' : 'Shown above'}</div>
        ) : null}
        <GlanceMeta items={[video.maker, video.publishedAt ? ageWords(video.publishedAt) : null, viewText(video), video.chapters.length ? `${video.chapters.length} chapters` : null]} />
        {!plays && video.blocked ? <p className={cn('m-0', WIDGET_CAPTION)}>{`${video.blocked}.`}</p> : null}
      </div>
      <div className="video-row-length"><LengthBar video={video} longest={longest} on={on} /></div>
    </li>
  );
};

const LENGTHS = [{ value: '', label: 'Any length' }, { value: 'short', label: 'Under 4 min' }, { value: 'medium', label: '4 to 20 min' }, { value: 'long', label: 'Over 20 min' }];
const AGES = [{ value: '', label: 'Any age' }, { value: 'week', label: 'Past week' }, { value: 'month', label: 'Past month' }, { value: 'year', label: 'Past year' }];

/** Looks again with a limit. Only where the search can be asked again. */
const LookAgain: React.FC<{ asked?: VideoResultsArtifact['asked'] }> = ({ asked }) => {
  const live = useLiveData();
  if (!live.canRefresh) return null;
  const at = (name: 'length' | 'recent') => String((live.refreshing && live.patch && name in live.patch ? live.patch[name] : asked?.[name]) ?? '');
  return (
    <div className="flex flex-wrap items-center gap-2" aria-busy={live.refreshing || undefined}>
      <Select aria-label="How long" size="sm" options={LENGTHS} value={at('length')} disabled={live.refreshing} onChange={(e) => void live.refresh({ length: e.target.value || undefined })} wrapperClassName="w-32" />
      <Select aria-label="How old" size="sm" options={AGES} value={at('recent')} disabled={live.refreshing} onChange={(e) => void live.refresh({ recent: e.target.value || undefined })} wrapperClassName="w-32" />
      {live.refreshing ? <span className={WIDGET_CAPTION}>Looking</span> : live.back ? <Button size="sm" variant="ghost" onClick={live.back}>Back to what was here</Button> : null}
    </div>
  );
};

export const VideoResults: React.FC<{ data: VideoResultsArtifact }> = ({ data }) => {
  const compact = useCompact();
  const { showAll } = useCardFrame();
  const slot = useId();
  /** What the player itself found out: a video it could not play is not offered again. */
  const [failed, setFailed] = useWidgetView<Record<string, string>>('video-failed', {});
  const videos = useMemo(() => readVideos(data).map((v) => (failed[v.url] ? { ...v, blocked: failed[v.url] } : v)), [data, failed]);
  const [order, setOrder] = useWidgetView<VideoOrder>('video-order', 'match');
  const [open, setOpen] = useWidgetView<string>('video-open', '');
  const [copied, setCopied] = useState(false);
  const player = usePlayer(readShown);

  const listed = useMemo(() => inOrder(videos, order), [videos, order]);
  const lead = useMemo(() => inOrder(videos, 'match')[0], [videos]);
  const here = player.slot === slot;
  // The video that is on stays on when the list around it is looked up again.
  const last = useRef<VideoView | undefined>(undefined);
  const shown = videos.find((v) => v.url === open) ?? (here && last.current?.url === player.url ? last.current : undefined) ?? lead;
  last.current = shown;
  const on = here && Boolean(shown) && player.url === shown.url && player.phase !== 'problem';

  // The same card drawn again, larger or after another view: the picture that is on moves to it and goes on.
  useEffect(() => {
    const playing = getPlayer();
    if (playing.video && playing.slot !== slot && videos.some((v) => v.url === playing.video!.url)) {
      setOpen(playing.video.url);
      takeOver(slot);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slot]);

  const problem = here && player.phase === 'problem' ? player.problem : undefined;
  const problemUrl = problem ? player.url : undefined;
  useEffect(() => {
    const video = videos.find((v) => v.url === problemUrl);
    if (!video || !problem) return;
    const why = stateWords((problem === 'other' ? undefined : problem) as VideoState | undefined, video.site) ?? 'It did not start here';
    setFailed((was) => ({ ...was, [video.url]: why }));
    announce(`${video.title}. ${why}.`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [problem, problemUrl]);

  if (!shown) {
    return (
      <Surface tone="plain">
        <SurfaceBody className="pt-[var(--widget-pad)]"><p className={cn('m-0', WIDGET_BODY)}>{data.query ? `No videos were found for “${data.query}”.` : 'There are no videos to show here.'}</p></SurfaceBody>
      </Surface>
    );
  }

  const play = (v: VideoView, at = startOf(v.url)) => {
    setOpen(v.url);
    if (!canPlay(v)) return;
    playVideo(slot, { url: v.url, title: v.title, publisher: v.maker, seconds: v.seconds }, at);
  };
  const goTo = (at: number) => (on ? seekTo(at) : play(shown, at));
  const line = listed.filter(canPlay);
  const place = line.findIndex((v) => v.url === shown.url);
  const [before, after] = [place > 0 ? line[place - 1] : undefined, line[place + 1]];
  const queue: PlayQueue = {
    ...(before ? { previous: { title: before.title, play: () => play(before) } } : {}),
    ...(after ? { next: { title: after.title, play: () => play(after) } } : {})
  };
  const why = whyWords(shown, videos, data.source?.name);
  const others = listed.filter((v) => v !== shown);
  const plays = canPlay(shown);
  const { moment } = shown;
  const caption = [videos.length > 1 ? `${videos.length} found for “${data.query}”` : null, ...readItems(data.source)];

  const stage = (big: boolean) => (
    <div className="relative">
      <PlayerSlot id={slot} queue={queue} chapters={shown.chapters} moment={moment?.at} className={cn('aspect-video w-full overflow-hidden', on && 'min-h-[200px] bg-black', big && RADIUS_CONTROL)}>
        <button type="button" onClick={() => movePlayer('page')} className={cn('absolute inset-0 grid w-full place-items-center bg-[var(--ds-well)] text-center', FOCUS_RING, '-outline-offset-2')}>
          <span className={cn(WIDGET_LABEL)}>{player.place === 'mini' ? 'Playing in the corner. Press to bring it back.' : 'Playing in the wide view.'}</span>
        </button>
      </PlayerSlot>
      {on ? null : plays ? (
        <button type="button" onClick={() => play(shown)} aria-label={`Play ${shown.title}${shown.length ? `, ${shown.length}` : ''}`} className={cn('group/play absolute inset-0 overflow-hidden', big && RADIUS_CONTROL, FOCUS_RING, !big && '-outline-offset-2')}>
          <VideoPicture pictures={shown.pictures} length={shown.length} size="big" eager stills={shown.embed?.provider === 'youtube' ? shown.embed.id : undefined} className="h-full" />
        </button>
      ) : (
        <VideoPicture pictures={shown.pictures} length={shown.length} size="big" eager play={false} faint={!shown.opens} className={cn('absolute inset-0 h-full', big && RADIUS_CONTROL)} />
      )}
    </div>
  );

  /** What to do about a video that does not play here. */
  const blocked = !plays ? (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <p className={cn('m-0', WIDGET_BODY)}>{`${shown.blocked}.`}</p>
      {after ?? line[0] ? <Button size="sm" onClick={() => play(after ?? line[0])}><Icon name="play" size={16} />Play the next one</Button> : null}
      <OpenOnSite video={shown} at={moment?.at} strong={!line.length} />
    </div>
  ) : null;
  const done = on && player.phase === 'ended' && after ? (
    <div className={cn('flex flex-wrap items-center gap-x-3 gap-y-2', FADE_IN)}>
      <p className={cn('m-0 min-w-0', WIDGET_BODY)}>{`Next: ${after.title}`}</p>
      <Button size="sm" onClick={() => play(after)}><Icon name="play" size={16} />Play it</Button>
    </div>
  ) : null;

  if (compact) {
    return (
      <Surface tone="plain">
        <SurfaceBody className="pt-[var(--widget-pad)]">
          <div className="video-card" onKeyDown={playerKeys(queue)}>
            <div className="video-glance" data-playing={on || undefined}>
              <div data-part="stage">{stage(true)}</div>
              <div data-part="words" className="grid content-start gap-1">
                {on ? <PlayerControls queue={queue} chapters={shown.chapters} /> : null}
                <h3 className={WIDGET_TITLE}>{shown.title}</h3>
                <GlanceMeta items={factsOf(shown, false)} />
                {on ? done : blocked ?? (why ? (
                  <p className={cn('m-0', WIDGET_BODY)}>
                    {`${why}. `}
                    {moment ? <button type="button" onClick={() => goTo(moment.at)} className={cn('font-medium underline decoration-[color:var(--ds-faint)] underline-offset-4 can-hover:hover:decoration-current coarse:-my-3 coarse:min-h-11', RADIUS_CONTROL, FOCUS_RING)}>{`Play from ${playClock(moment.at)}`}</button> : null}
                  </p>
                ) : null)}
                {!on && plays && shown.seconds && shown.chapters.length > 1 ? (
                  <div className="video-glance-rail mt-1"><ChapterRail chapters={shown.chapters} length={shown.seconds} time={null} moment={moment?.at} onSeek={goTo} /></div>
                ) : null}
              </div>
            </div>
            {others.length ? <ul className="video-others m-0 list-none p-0">{others.slice(0, 3).map((v) => <li key={v.id} className="min-w-0"><SlimVideo video={v} onPlay={() => play(v)} /></li>)}</ul> : null}
            <GlanceMeta
              className="mt-2.5"
              items={[...caption, showAll && others.length > 1 ? <button key="all" type="button" onClick={showAll} className={cn('underline decoration-[color:var(--ds-faint)] underline-offset-2 can-hover:hover:text-[var(--ds-ink)]', RADIUS_CONTROL, FOCUS_RING)}>{`Compare all ${videos.length}`}</button> : null]}
            />
          </div>
        </SurfaceBody>
      </Surface>
    );
  }

  const orders = ordersFor(videos);
  const longest = Math.max(1, ...videos.map((v) => v.seconds ?? 0));
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(linkAt(shown, on ? getPlayer().time : 0));
      setCopied(true);
      announce('Link copied');
      setTimeout(() => setCopied(false), 1800);
    } catch {
      /* The browser keeps the clipboard to itself: the way to open the video is beside this. */
    }
  };
  const rows = (
    <ol className="m-0 list-none p-0">
      {listed.map((v) => <CompareRow key={v.id} video={v} longest={longest} on={v === shown} playing={v === shown && on && player.phase === 'playing'} onPlay={() => play(v)} />)}
    </ol>
  );
  const list = videos.length > 1 ? (
    <section aria-label="All of the videos" className="grid gap-1">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {orders.length ? (
          <Segmented size="sm" label="In which order" value={orders.includes(order) ? order : 'match'} onChange={(o: VideoOrder) => setOrder(o)} options={orders.map((o) => ({ value: o, label: ORDER_WORDS[o] }))} />
        ) : <h4 className={cn('m-0', WIDGET_LABEL)}>{`All ${videos.length}`}</h4>}
        <LookAgain asked={data.asked} />
      </div>
      {listed.length > 10 ? <div className="-mx-[var(--widget-pad)]"><LongBody limit={760} more={`Show all ${listed.length} videos`} className="px-[var(--widget-pad)]">{rows}</LongBody></div> : rows}
    </section>
  ) : null;
  const details = shown.chapters.length || shown.about ? (
    <div className="grid content-start gap-4">
      {shown.chapters.length ? <Chapters video={shown} on={on} onGo={goTo} /> : null}
      {shown.about ? (
        <section aria-label="What it covers">
          <h4 className={cn('m-0 mb-1', WIDGET_LABEL)}>What it covers</h4>
          <p className={cn('m-0 whitespace-pre-line', WIDGET_BODY, WIDGET_MEASURE)}>{shown.about}</p>
          <p className={cn('m-0 mt-1', WIDGET_CAPTION)}>In its maker’s words. What is said in the video was not read.</p>
        </section>
      ) : null}
    </div>
  ) : null;

  return (
    <Surface>
      <div className="video-card" onKeyDown={playerKeys(queue)}>
        <div className="video-main" data-aside={Boolean(details ?? list) || undefined}>
          <div className="min-w-0">
            {stage(false)}
            <div className="grid gap-2 px-[var(--widget-pad)] pt-2">
              {on ? <PlayerControls queue={queue} chapters={shown.chapters} /> : null}
              <div>
                <h3 className={cn(WIDGET_TITLE, 'line-clamp-3')}>{shown.title}</h3>
                <GlanceMeta className="mt-0.5" items={[...factsOf(shown), shown.captions ? <span key="cc" className="inline-flex items-center gap-1"><Icon name="captions" size={16} />Has captions</span> : null]} />
              </div>
              {blocked ?? done ?? (why ? <p className={cn('m-0', WIDGET_BODY)}>{`${why}.`}</p> : null)}
              <div className="-ms-0.5 flex flex-wrap gap-1.5">
                {moment && plays ? <Button size="sm" onClick={() => goTo(moment.at)}><Icon name="play" size={16} />{`Play from ${playClock(moment.at)}`}</Button> : null}
                <Button size="sm" variant="outline" title="Answers come from its description and its chapters" onClick={() => composeInChat(askWords(shown, on ? getPlayer().time : 0))}><Icon name="chat" size={16} />Ask about this video</Button>
                {plays ? <OpenOnSite video={shown} /> : null}
                {shown.opens ? <Button size="icon" variant="ghost" aria-label={copied ? 'Copied' : 'Copy link'} title={on ? 'Copy a link that starts where the video is now' : 'Copy link'} onClick={() => void copy()} className="size-8"><Icon name={copied ? 'check' : 'copy'} size={16} /></Button> : null}
              </div>
            </div>
          </div>
          {details || list ? <div className="min-w-0 px-[var(--widget-pad)] pt-3">{details ?? list}</div> : null}
        </div>
        {details && list ? <div className="mt-4 border-t border-[var(--ds-hairline-soft)] px-[var(--widget-pad)] pt-3">{list}</div> : null}
        <GlanceMeta className="px-[var(--widget-pad)] pb-[var(--widget-pad)] pt-3" items={caption} />
      </div>
    </Surface>
  );
};
