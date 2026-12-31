// A film or a recording: the browser's own player with the reader's controls under it. What is said stands beside it when
// there are captions. The place is kept like a page is.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { cn } from '../../../lib/utils';
import type { ReaderHandle, ReaderMark, ReaderViewProps } from '../../../services/reader/types';
import { sizeWords } from '../../../shared/library/words';
import { CLIP_TEXT, HEADING, MUTED, WIDGET_CAPTION, WIDGET_LABEL, WRAP_TEXT } from '../../chat/studioDesign';
import { announce } from '../../ds/announce';
import { Button } from '../../ds/Button';
import { IconButton } from '../../ds/IconButton';
import { Menu, MenuContent, MenuItem, MenuLabel, MenuRadioGroup, MenuRadioItem, MenuSeparator, MenuTrigger } from '../../ds/Menu';
import { Slider } from '../../ds/Slider';
import { storedNumberIn, useStoredState } from '../../ds/storage';
import { toast } from '../../ds/Toast';
import { useReducedMotion } from '../../ds/useReducedMotion';
import { Icon } from '../../icons';
import { useBox } from '../foot';
import { clock, clockWords, cueAt } from './captions';
import { captionsFrom, type Captions, type MediaFile } from './mediaFile';
import { soundShape } from './soundShape';
import { SpokenList, type SpokenHandle, type SpokenMark } from './SpokenList';
import { SpokenWords } from './spokenWords';

const SKIP = 15;
const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3] as const;
const TELL_MS = 1_000;
/** From here on what is said stands beside a film instead of under it. */
const BESIDE = 860;
const OFF = 'off';

type FilmElement = HTMLVideoElement & { webkitEnterFullscreen?: () => void };

export const MediaView: React.FC<ReaderViewProps<MediaFile>> = (props) => {
  const { doc, file } = props;
  const calls = useRef(props);
  calls.current = props;
  const still = useReducedMotion();
  const root = useRef<HTMLDivElement>(null);
  const box = useBox(root);
  const small = box.width > 0 && box.width < 560;
  const player = useRef<FilmElement | HTMLAudioElement>(null);
  const spoken = useRef<SpokenHandle>(null);

  const [playing, setPlaying] = useState(false);
  const [at, setAt] = useState(() => (props.start?.in === 'time' ? props.start.seconds : 0));
  const [seconds, setSeconds] = useState(doc.seconds);
  const [waiting, setWaiting] = useState(false);
  const [muted, setMuted] = useState(false);
  const [speed, setSpeed] = useStoredState<number>('ds.reader.speed.v1', 1, { parse: storedNumberIn(SPEEDS[0], SPEEDS[SPEEDS.length - 1]) });
  const [all, setAll] = useState<readonly Captions[]>(doc.captions);
  const [chosen, setChosen] = useState(doc.captions.length ? '0' : OFF);
  const captions = chosen === OFF ? null : (all[Number(chosen)] ?? null);
  const words = useMemo(() => (captions ? new SpokenWords(captions.cues) : null), [captions]);
  const now = words ? cueAt(words.cues, at) : -1;

  // ── The player ─────────────────────────────────────────────────────────────────────────────────────────────────────
  const go = useCallback((to: number) => {
    const el = player.current;
    if (!el) return;
    const next = Math.max(0, Math.min(to, el.duration || to));
    el.currentTime = next;
    setAt(next);
  }, []);
  const toggle = useCallback(() => {
    const el = player.current;
    if (!el) return;
    if (el.paused) void el.play().catch(() => toast({ title: 'It did not start', message: 'Press play once more.', tone: 'attention' }));
    else el.pause();
  }, []);
  const skip = useCallback((by: number) => go((player.current?.currentTime ?? 0) + by), [go]);
  const faster = useCallback((by: 1 | -1) => {
    const next = SPEEDS[Math.min(SPEEDS.length - 1, Math.max(0, SPEEDS.findIndex((s) => s >= (player.current?.playbackRate ?? 1)) + by))];
    setSpeed(next);
    announce(`Speed ${next}`);
  }, [setSpeed]);
  useEffect(() => {
    if (player.current) player.current.playbackRate = speed;
  }, [speed]);
  useEffect(() => {
    const el = player.current;
    const { start } = calls.current;
    if (el && start?.in === 'time') el.currentTime = start.seconds;
    // Taken off the page it would go on playing.
    return () => el?.pause();
  }, []);

  const told = useRef(0);
  const tell = useCallback((soon = false) => {
    const el = player.current;
    if (!el) return;
    const t = Date.now();
    if (!soon && t - told.current < TELL_MS) return;
    told.current = t;
    const long = Number.isFinite(el.duration) && el.duration ? el.duration : doc.seconds;
    calls.current.onMove({ place: { in: 'time', seconds: Math.round(el.currentTime * 10) / 10 }, percent: long ? Math.min(100, (el.currentTime / long) * 100) : 0, label: long ? `${clock(el.currentTime)} of ${clock(long)}` : clock(el.currentTime) });
  }, [doc]);

  // The keys of a keyboard and the buttons of a headset.
  useEffect(() => {
    if (!playing || typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    const { mediaSession } = navigator;
    const hear = (what: MediaSessionAction, act: ((d: MediaSessionActionDetails) => void) | null): void => {
      try {
        mediaSession.setActionHandler(what, act);
      } catch {
        // Not one this browser has.
      }
    };
    if (typeof MediaMetadata !== 'undefined') mediaSession.metadata = new MediaMetadata({ title: calls.current.file.request.about?.title || calls.current.file.name });
    hear('seekbackward', (d) => skip(-(d.seekOffset ?? SKIP)));
    hear('seekforward', (d) => skip(d.seekOffset ?? SKIP));
    hear('seekto', (d) => d.seekTime !== undefined && go(d.seekTime));
    return () => {
      mediaSession.metadata = null;
      for (const what of ['seekbackward', 'seekforward', 'seekto'] as const) hear(what, null);
    };
  }, [playing, go, skip]);

  // The captions as the browser draws them over the film. Written in as words: a mark in them stays a mark.
  useEffect(() => {
    const el = player.current;
    if (!doc.video || !el || !captions || typeof VTTCue === 'undefined') return;
    const track = el.addTextTrack('captions', captions.name);
    for (const cue of captions.cues) track.addCue(new VTTCue(cue.from, cue.to, cue.text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')));
    track.mode = 'showing';
    return () => {
      // A track that was added cannot be taken away again, only put out of use.
      track.mode = 'disabled';
      for (const cue of [...(track.cues ?? [])]) track.removeCue(cue);
    };
  }, [doc, captions]);

  const [full, setFull] = useState(false);
  useEffect(() => {
    const change = (): void => setFull(document.fullscreenElement === player.current && Boolean(player.current));
    document.addEventListener('fullscreenchange', change);
    return () => document.removeEventListener('fullscreenchange', change);
  }, []);
  const fill = (): void => {
    const el = player.current as FilmElement | null;
    if (el?.requestFullscreen) void el.requestFullscreen().catch(() => undefined);
    else el?.webkitEnterFullscreen?.();
  };
  const canFloat = doc.video && typeof document !== 'undefined' && document.pictureInPictureEnabled === true;
  const float = (): void => {
    const el = player.current as FilmElement | null;
    if (document.pictureInPictureElement) void document.exitPictureInPicture().catch(() => undefined);
    else void el?.requestPictureInPicture?.().catch(() => undefined);
  };

  const chooser = useRef<HTMLInputElement>(null);
  const addCaptions = async (picked: File | undefined): Promise<void> => {
    if (!picked) return;
    const found = await captionsFrom(picked, picked.name).catch(() => null);
    if (!found) return void toast({ title: 'No captions were found in that file', message: 'Choose one that ends in .vtt or .srt.', tone: 'attention' });
    setAll((was) => [...was, found]);
    setChosen(String(all.length));
  };

  // ── What is said ───────────────────────────────────────────────────────────────────────────────────────────────────
  const [asked, setAsked] = useState<readonly ReaderMark[]>([]);
  const marks = useMemo<SpokenMark[]>(
    () =>
      words
        ? asked.flatMap((m) => {
            const spot = words.locate(m.passage);
            return spot ? [{ id: m.id, as: m.as, hue: Math.min(7, Math.max(1, m.hue ?? 3)), from: spot[0], to: spot[1] }] : [];
          })
        : [],
    [asked, words]
  );
  useEffect(() => {
    if (!words) return;
    let had = false;
    const change = (): void => {
      const marked = window.getSelection();
      const inside = Boolean(marked && !marked.isCollapsed && marked.anchorNode && root.current?.contains(marked.anchorNode));
      if (inside || had) calls.current.onSelect();
      had = inside;
    };
    document.addEventListener('selectionchange', change);
    return () => document.removeEventListener('selectionchange', change);
  }, [words]);

  const act = useRef({ go, toggle, skip, faster, at });
  act.current = { go, toggle, skip, faster, at };
  const handle = useMemo<ReaderHandle>(() => {
    const said = Boolean(words);
    return {
      capabilities: { find: said, outline: false, thumbs: false, zoom: false, type: false, select: said, highlight: said, print: false, night: false, listen: false },
      goTo(place) {
        if (place.in === 'time') act.current.go(place.seconds);
      },
      async *find(query, how) {
        if (words) yield* words.find(query, how);
      },
      outline: async () => [],
      selection() {
        const marked = spoken.current?.selected();
        return marked && words ? words.passage(marked.from, marked.to) : null;
      },
      selectionBox: () => spoken.current?.selected()?.range.getBoundingClientRect() ?? null,
      setMarks: (next) => setAsked((was) => (!was.length && !next.length ? was : next)),
      wordsAt: async (place) => words?.around(place.in === 'time' ? place.seconds : 0) ?? '',
      wordsAfter: () => null,
      key(key) {
        const a = act.current;
        switch (key) {
          case ' ':
          case 'k':
          case 'K':
            a.toggle();
            return true;
          case 'ArrowLeft':
          case 'j':
          case 'J':
            a.skip(-SKIP);
            return true;
          case 'ArrowRight':
          case 'l':
          case 'L':
            a.skip(SKIP);
            return true;
          case 'm':
          case 'M':
            setMuted((m) => !m);
            return true;
          case '<':
          case ',':
            a.faster(-1);
            return true;
          case '>':
          case '.':
            a.faster(1);
            return true;
          case 'Home':
            a.go(0);
            return true;
          case 'End':
            a.go(player.current?.duration ?? 0);
            return true;
          default:
            return false;
        }
      }
    };
  }, [words]);
  useEffect(() => {
    calls.current.onReady(handle);
    tell(true);
  }, [handle, tell]);

  // ── The drawing ────────────────────────────────────────────────────────────────────────────────────────────────────
  const [shape, setShape] = useState<Float32Array | null>(null);
  useEffect(() => {
    if (doc.video) return;
    const stop = new AbortController();
    void soundShape(file.blob, doc.seconds, 160, stop.signal).then((s) => !stop.signal.aborted && setShape(s));
    return () => stop.abort();
  }, [doc, file]);

  const media = {
    ref: player as React.RefObject<HTMLVideoElement>,
    src: doc.url,
    preload: 'metadata',
    muted,
    onPlay: () => setPlaying(true),
    onPause: () => {
      setPlaying(false);
      tell(true);
    },
    onWaiting: () => setWaiting(true),
    onPlaying: () => setWaiting(false),
    onCanPlay: () => setWaiting(false),
    onDurationChange: (e: React.SyntheticEvent<HTMLMediaElement>) => Number.isFinite(e.currentTarget.duration) && setSeconds(e.currentTarget.duration),
    onLoadedMetadata: (e: React.SyntheticEvent<HTMLMediaElement>) => {
      e.currentTarget.playbackRate = speed;
    },
    onTimeUpdate: (e: React.SyntheticEvent<HTMLMediaElement>) => {
      setAt(e.currentTarget.currentTime);
      tell();
    },
    onSeeked: () => tell(true)
  } as const;

  const beside = Boolean(words) && doc.video && box.width >= BESIDE;
  const name = file.request.about?.title || file.name;
  const facts = [file.label, seconds ? clock(seconds) : '', sizeWords(file.size)].filter(Boolean).join(' · ');
  const list = words ? <SpokenList handleRef={spoken} words={words} now={now} marks={marks} still={still} onGo={go} onMark={(id) => calls.current.onMark(id)} className={beside ? 'h-full w-[23rem] shrink-0 border-s border-[var(--ds-hairline)]' : 'mx-auto min-h-0 w-full max-w-[44rem] flex-1'} /> : null;

  return (
    <div ref={root} className="absolute inset-0 flex flex-col bg-[var(--ds-canvas)] text-[var(--ds-ink)]">
      <div data-reader-scroll="" className={cn('flex min-h-0 flex-1 overflow-hidden', beside ? 'flex-row' : 'flex-col')}>
        {doc.video ? (
          <div className={cn('relative grid min-w-0 place-items-center overflow-hidden bg-black', words && !beside ? 'max-h-[56%] shrink-0' : 'min-h-0 flex-1')}>
            <video {...media} playsInline controls={full} aria-label={name} onClick={full ? undefined : toggle} onDoubleClick={full ? undefined : fill} className={cn('block h-full w-full object-contain', !full && 'cursor-pointer')} />
            {!playing && !full ? (
              <span aria-hidden="true" className="pointer-events-none absolute inset-0 grid place-items-center">
                <span className="grid size-16 place-items-center rounded-full bg-black/60 text-white"><Icon name="play" className="size-7 translate-x-px" /></span>
              </span>
            ) : null}
          </div>
        ) : (
          <div className={cn('flex min-h-0 flex-col items-center justify-center gap-6 px-6', words ? 'shrink-0 pb-4 pt-6' : 'flex-1 py-8')}>
            <audio {...media} aria-label={name} />
            <div className="flex w-full max-w-[44rem] items-center gap-4">
              <span className="grid size-14 shrink-0 place-items-center rounded-[var(--ds-radius-panel)] bg-[var(--ds-well)]"><Icon name="headphones" className={cn('size-6', MUTED)} /></span>
              <span className="min-w-0 flex-1">
                <span dir="auto" className={cn('block text-[length:var(--ds-text-xl)] leading-7', HEADING, WRAP_TEXT)}>{name}</span>
                <span className={cn('block', WIDGET_LABEL)}>{doc.soundOnly ? `This browser can only play the sound of this video · ${sizeWords(file.size)}` : facts}</span>
              </span>
            </div>
            {shape ? <Shape shape={shape} at={seconds ? at / seconds : 0} low={Boolean(words)} onGo={(k) => go(k * seconds)} /> : null}
          </div>
        )}
        {list}
      </div>

      <div data-reader-foot="" className="shrink-0 border-t border-[var(--ds-hairline)] pb-[calc(0.375rem+var(--sa-bottom,0px))] pe-2 ps-2 pt-1.5">
        <div className="flex items-center gap-3 px-2">
          <span className={cn('min-w-9 shrink-0 text-end', WIDGET_CAPTION)}>{clock(at)}</span>
          <Slider aria-label="Where it is" value={Math.min(at, seconds || at)} min={0} max={Math.max(seconds, 0.1)} step={0.1} largeStep={SKIP} valueText={(v) => `${clockWords(v)} of ${clockWords(seconds)}`} onKeyDown={(e) => {
            // The same step as the buttons, not a tenth of a second.
            const by = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? SKIP : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -SKIP : 0;
            if (!by) return;
            e.preventDefault();
            skip(by);
          }} onValueChange={go} className="[&::-moz-range-progress]:h-1.5 [&::-moz-range-track]:h-1.5 [&::-webkit-slider-runnable-track]:h-1.5 [&::-webkit-slider-thumb]:-mt-[5px]" />
          <span className={cn('min-w-9 shrink-0', WIDGET_CAPTION)}>{seconds ? clock(seconds) : ''}</span>
        </div>
        <div className="mt-0.5 grid grid-cols-[1fr_auto_1fr] items-center gap-1">
          <span className="flex min-w-0 items-center">
            <Menu>
              <MenuTrigger asChild>
                <Button variant="ghost" size="sm" aria-label={`Speed, ${speed}`} title="Speed (, and .)" className="tabular-nums">{speed}×</Button>
              </MenuTrigger>
              <MenuContent align="start" side="top">
                <MenuLabel>Speed</MenuLabel>
                <MenuRadioGroup value={String(speed)} onValueChange={(v) => setSpeed(Number(v))}>
                  {SPEEDS.map((s) => <MenuRadioItem key={s} value={String(s)}>{s === 1 ? 'Normal' : `${s}×`}</MenuRadioItem>)}
                </MenuRadioGroup>
              </MenuContent>
            </Menu>
            {small ? null : <span aria-live="polite" className={cn('ps-1', CLIP_TEXT, WIDGET_CAPTION)}>{waiting && playing ? 'Loading' : ''}</span>}
          </span>
          <span className="flex items-center gap-1">
            <IconButton label="Back 15 seconds (J)" onClick={() => skip(-SKIP)} className="w-11"><Skip back /></IconButton>
            <IconButton label={playing ? 'Pause (Space)' : 'Play (Space)'} variant="default" size="lg" onClick={toggle} className="rounded-full"><Icon name={playing ? 'pause' : 'play'} className={cn('size-4', !playing && 'translate-x-px')} /></IconButton>
            <IconButton label="Forward 15 seconds (L)" onClick={() => skip(SKIP)} className="w-11"><Skip /></IconButton>
          </span>
          <span className="flex min-w-0 items-center justify-end">
            {small ? null : <IconButton label={muted ? 'Sound on (M)' : 'Sound off (M)'} aria-pressed={muted} onClick={() => setMuted((m) => !m)}><Icon name={muted ? 'mute' : 'volume'} className="size-4" /></IconButton>}
            <Menu>
              <MenuTrigger asChild>
                <IconButton label={captions ? `Captions, ${captions.name}` : 'Captions'}><Icon name="captions" className={cn('size-4', !captions && MUTED)} /></IconButton>
              </MenuTrigger>
              <MenuContent align="end" side="top" className="w-60">
                <MenuLabel>Captions</MenuLabel>
                {all.length ? (
                  <MenuRadioGroup value={chosen} onValueChange={setChosen}>
                    <MenuRadioItem value={OFF}>Off</MenuRadioItem>
                    {all.map((c, i) => <MenuRadioItem key={i} value={String(i)}><span dir="auto" className={CLIP_TEXT}>{c.name}</span></MenuRadioItem>)}
                  </MenuRadioGroup>
                ) : null}
                {all.length ? <MenuSeparator /> : null}
                <MenuItem onSelect={() => chooser.current?.click()}><Icon name="plus" className={cn('size-4', MUTED)} />Add from a file</MenuItem>
              </MenuContent>
            </Menu>
            {canFloat && !small ? <IconButton label="Small window over other apps" onClick={float}><Icon name="open-out" className="size-4" /></IconButton> : null}
            {doc.video ? <IconButton label="Fill the screen with the video" onClick={fill}><Icon name="expand" className="size-4" /></IconButton> : null}
            <input ref={chooser} type="file" accept=".vtt,.srt,text/vtt,application/x-subrip" className="hidden" aria-hidden="true" tabIndex={-1} onChange={(e) => {
              void addCaptions(e.target.files?.[0]);
              e.target.value = '';
            }} />
          </span>
        </div>
      </div>
    </div>
  );
};

/** An arrow around the number of seconds it goes. */
const Skip: React.FC<{ back?: boolean }> = ({ back }) => (
  <span className="relative grid size-6 place-items-center">
    <Icon name={back ? 'undo' : 'redo'} className="absolute -top-1 size-3.5" />
    <span className="mt-2.5 text-[10px] font-semibold leading-none tabular-nums">15</span>
  </span>
);

/** How loud it is from start to end; what was heard is darker. A picture of the line under it, which is what a keyboard uses. */
const Shape: React.FC<{ shape: Float32Array; at: number; low: boolean; onGo: (k: number) => void }> = ({ shape, at, low, onGo }) => {
  const path = useMemo(() => {
    let d = '';
    shape.forEach((v, i) => {
      const h = Math.max(1.5, v * 46);
      d += `M${i * 4 + 1.5} ${50 - h}V${50 + h}`;
    });
    return d;
  }, [shape]);
  const width = shape.length * 4;
  return (
    <svg
      aria-hidden="true"
      viewBox={`0 0 ${width} 100`}
      preserveAspectRatio="none"
      onClick={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        onGo((e.clientX - r.left) / r.width);
      }}
      className={cn('ds-fade-in w-full max-w-[44rem] cursor-pointer', low ? 'h-12' : 'h-24')}
    >
      <path d={path} fill="none" stroke="var(--ds-hairline)" strokeWidth={2} vectorEffect="non-scaling-stroke" />
      <svg x={0} y={0} width={Math.max(0, Math.min(1, at)) * width} height={100} viewBox={`0 0 ${Math.max(0.01, Math.min(1, at) * width)} 100`} preserveAspectRatio="none" overflow="hidden">
        <path d={path} fill="none" stroke="var(--ds-ink)" strokeWidth={2} vectorEffect="non-scaling-stroke" />
      </svg>
    </svg>
  );
};
