// Read to me (fn-readaloud): the reader's narrator. It speaks the script (narration.ts) one line at a time through the
// app's one speech channel (services/speech.ts), on this device only, and keeps the book in step with the voice:
//
// - After the last line on the pages in view, the page turns itself (STEP +1); the next line starts once the turn has
//   settled. A wordless page holds for a moment, then turns. After the last line of the book it turns to the End card
//   and stops.
// - A turn the person makes (a swipe, a key, the scrubber) takes over: narration carries on from the first line of the
//   page they turned to.
// - Pause cancels the voice and keeps the line (pause/resume is unreliable across browsers, so Play says the line
//   again). The tab going to the background pauses it too, and so does anything else starting to speak.
// - In the scrolling column (webtoon), the column scrolls to each panel as it is read instead of turning; the column's
//   own scroll never restarts the line being read.
// - Media Session, where the browser hands the media keys to the page: play/pause, previous and next line (in a Table
//   read, next flags the line), with the comic's title while Read to me is on. Most browsers hand them only to a page
//   playing audio, which the device's speech is not, so these are a convenience, never the only way.
//
// - The cast's recordings (TR-1: the owner's Table read, and "Readers hear the cast" on a published comic): a line with a
//   current recording (`clipFor`) plays that recording instead of the device's voice, through the same one owner
//   (services/speech playClip), at the person's speed; the next line's recording is fetched ahead, and the links of the
//   next few are asked for as each line starts. A recording whose link is still on its way (`pending`: not signed yet,
//   or run out while the reader was paused) is waited for, up to CLIP_WAIT_MS, and then plays; only if it never comes
//   does that line fall back. A line with no recording (changed since, or not recorded) is read by the device's voice,
//   or skipped when this device has no voice for its language; a recording that fails to play falls back the same way
//   for that link only (a renewed link is tried again).
//
// The only timers are the wordless-page hold and the wait for a recording's link: local UI timeouts, cleared on every
// change, pause, stop and unmount.

import { useCallback, useEffect, useRef, useState } from 'react';
import { speechChunks } from '../../../services/readAloud';
import { playClip, preloadClip, preloadedClip, speak, unlockClips, type SpeechHandle } from '../../../services/speech';
import type { BookView, ReaderLayout } from './readerLayout';
import type { ReaderEvent } from './readerMachine';
import { lineVoice, type ClipRef, type NarrationLine, type NarrationVoice } from './narration';

export type NarrationStatus = 'idle' | 'playing' | 'paused';

/** How long a page with no words stays before narration turns it (ms). */
export const WORDLESS_HOLD_MS = 2000;
/** The breath between the last line on a page and the turn (ms). */
export const TURN_BREATH_MS = 450;
/** A view change within this long after narration scrolled the column is narration's own, not the person's (ms). */
const FOLLOW_GRACE_MS = 1500;
/** How long a line waits for its recording's link before it falls back to the device's voice (ms). */
export const CLIP_WAIT_MS = 8000;
/** The links of this many lines after the one in hand are asked for as it starts (signed or fetched just ahead). */
export const CLIP_AHEAD = 2;

export interface UseNarrationArgs<V extends NarrationVoice> {
  script: readonly NarrationLine[];
  voices: readonly V[];
  /** The edition's language (lines carry their own when they differ). */
  lang: string;
  /** The person's speed (0.75, 1, 1.25). */
  speed: number;
  views: readonly BookView[];
  view: number;
  layout: ReaderLayout;
  phase: 'intro' | 'reading' | 'end';
  /** The book has settled (no turn under way). */
  settled: boolean;
  dispatch(e: ReaderEvent): void;
  /** The scrolling column: bring this line's panel into view. */
  follow?(line: NarrationLine): void;
  /** Headphone "next" in a Table read flags the line instead of skipping it. */
  onMediaNext?: (line: NarrationLine) => void;
  /** Lock-screen title and artist. */
  media?: { title: string; artist?: string };
  /** The cast's recording of a line (its stable key and a playable URL, or `pending` while its link is on its way), or
   *  undefined (the device reads). Asking for one asks for its link. */
  clipFor?: (line: NarrationLine) => ClipRef | undefined;
}

export interface Narration {
  status: NarrationStatus;
  /** The line being read (or waiting while paused), null when idle. */
  line: NarrationLine | null;
  /**
   * Guided View may follow `line`: it is being read, or narration paused on it (the voice or a step reached it). Not a
   * page the person turned to while paused: that line only marks where Play picks up, and the camera stays home.
   */
  focused: boolean;
  play(): void;
  pause(): void;
  toggle(): void;
  /** Step to the next or previous line; returns the line stepped to (null: on to the End card). */
  next(): NarrationLine | null;
  prev(): NarrationLine | null;
  stop(): void;
}

const itemsOf = (views: readonly BookView[], view: number): readonly number[] => views[view]?.items ?? [];

/**
 * The line to read on arriving at a view: its first, else the first line after it (a wordless page, the inside cover),
 * else -1 (the End card: nothing left to read).
 */
export const lineForView = (script: readonly NarrationLine[], views: readonly BookView[], view: number): number => {
  const here = itemsOf(views, view);
  const on = script.findIndex((l) => here.includes(l.itemIndex));
  if (on >= 0) return on;
  let last = -1;
  for (let v = 0; v <= view && v < views.length; v++) for (const i of views[v].items) last = Math.max(last, i);
  return script.findIndex((l) => l.itemIndex > last);
};

export function useNarration<V extends NarrationVoice>(args: UseNarrationArgs<V>): Narration {
  const { script, views, view, layout, phase, settled, dispatch } = args;
  const [status, setStatus] = useState<NarrationStatus>('idle');
  const [index, setIndex] = useState(-1);
  /** Bumped to read the line at `index` again from its start (Previous on the first line). */
  const [take, setTake] = useState(0);
  /** Paused on a page the person turned to: the line marks where Play picks up; Guided View stays home. */
  const [parked, setParked] = useState(false);
  const live = useRef(args);
  live.current = args;
  const handle = useRef<SpeechHandle | null>(null);
  const hold = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** The view narration is turning to (a view change to it is narration's own). */
  const expectView = useRef<number | null>(null);
  /** A turn narration asked for to reach a line (next/previous, Play on the End card): nothing speaks until it lands. */
  const awaitView = useRef<number | null>(null);
  const followedAt = useRef(0);
  const lastView = useRef(view);
  /** Links that failed to play (by URL: a renewed link for the same recording is tried again). */
  const badClips = useRef(new Set<string>());
  /** The line whose recording's link did not come in time (it falls back to the device's voice this once). */
  const waitedOut = useRef(-1);

  const clearHold = () => {
    if (hold.current) clearTimeout(hold.current);
    hold.current = null;
  };
  // Our own stop: the handle is let go first, so its 'stopped' is not taken for someone else taking the voice.
  const silence = () => {
    clearHold();
    const h = handle.current;
    handle.current = null;
    h?.stop();
  };

  // A turn the person made: carry on from the page they turned to.
  useEffect(() => {
    if (lastView.current === view) return;
    lastView.current = view;
    const ours = expectView.current === view || (layout === 'scroll' && Date.now() - followedAt.current < FOLLOW_GRACE_MS);
    expectView.current = null;
    if (awaitView.current !== view) awaitView.current = null;
    if (ours || status === 'idle') return;
    const to = lineForView(script, views, view);
    // Already the line in hand (the column scrolled by hand to the page being read): read on, uncut.
    if (to === index) return;
    silence();
    setIndex(to);
    if (status === 'paused') setParked(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view]);

  // The script changed under us (the language, Skip sound effects): keep the place by page.
  const prevScript = useRef(script);
  useEffect(() => {
    if (prevScript.current === script) return;
    const was = prevScript.current[index];
    prevScript.current = script;
    if (status === 'idle') return;
    silence();
    const same = was ? script.findIndex((l) => l.lineId === was.lineId && l.itemIndex === was.itemIndex) : -1;
    setIndex(same >= 0 ? same : lineForView(script, views, view));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [script]);

  // The engine: speak the line when its page is in view and the book has settled; otherwise turn toward it.
  const voiceKey = args.voices.length;
  // The scrolling column never decides by the view: its view moves as it follows the voice (onVisibleItem), and that
  // must not cut off and restart the line being read. Only the cover intro matters of the phase.
  const viewKey = layout === 'scroll' ? -1 : view;
  const intro = phase === 'intro';
  // The cast's recording of the line in hand: asking for it asks for its link, and the next few lines' links are asked
  // for too (signed or fetched just ahead). The engine runs again when the line's link arrives (pending → ready), never
  // when a link it is already playing is renewed.
  const clipFor = args.clipFor;
  const inHand = status === 'playing' && !intro && index >= 0 ? script[index] : undefined;
  const clipNow = inHand && clipFor ? clipFor(inHand) : undefined;
  if (inHand && clipFor) for (let k = 1; k <= CLIP_AHEAD && script[index + k]; k += 1) clipFor(script[index + k]);
  const clipState = !clipNow ? 'none' : clipNow.url ? 'ready' : 'pending';
  useEffect(() => {
    if (status !== 'playing' || intro) return;
    if (awaitView.current !== null) {
      if (awaitView.current !== view) return;
      awaitView.current = null;
    }
    const a = live.current;
    const line = script[index];
    if (!line) {
      // Past the last line: on to the End card, and stop.
      if (view < views.length - 1 && layout !== 'scroll') {
        expectView.current = view + 1;
        dispatch({ type: 'STEP', delta: 1 });
      }
      setStatus('idle');
      setIndex(-1);
      return;
    }
    const here = itemsOf(views, view).includes(line.itemIndex);
    if (layout === 'scroll') {
      followedAt.current = Date.now();
      a.follow?.(line);
    } else if (!here) {
      if (!settled) return;
      const target = views.findIndex((bv) => bv.items.includes(line.itemIndex));
      if (target < 0) {
        // Not on any view (cannot happen with the reader's own script): skip it.
        setIndex(index + 1);
        return;
      }
      if (target < view) {
        // Behind the page in view (a turn the person made, the script changed): read on from this page; narration
        // never turns the book back by itself.
        setIndex(lineForView(script, views, view));
        return;
      }
      // The line is further on: this page is read (or has no words). A breath, then turn.
      const wordless = !script.some((l) => itemsOf(views, view).includes(l.itemIndex));
      clearHold();
      hold.current = setTimeout(() => {
        hold.current = null;
        expectView.current = view + 1;
        dispatch({ type: 'STEP', delta: 1 });
      }, wordless ? WORDLESS_HOLD_MS : TURN_BREATH_MS);
      return clearHold;
    } else if (!settled) return;
    // The cast's recording when the line has a current one (and this link has not failed to play).
    const clip = a.clipFor?.(line);
    if (clip?.pending && waitedOut.current !== index) {
      // Its link is on its way (signed just ahead, renewed after a long pause, fetched): wait for it rather than skip
      // the line or read it with another voice. Only if it never comes does this line fall back.
      clearHold();
      hold.current = setTimeout(() => {
        hold.current = null;
        waitedOut.current = index;
        setTake((n) => n + 1);
      }, CLIP_WAIT_MS);
      return clearHold;
    }
    if (clip?.url && !badClips.current.has(clip.url)) {
      waitedOut.current = -1;
      const ahead = script[index + 1] ? a.clipFor?.(script[index + 1]) : undefined;
      if (ahead?.url) void preloadClip(ahead.key, ahead.url);
      const url = clip.url;
      let ch: SpeechHandle | null = null;
      ch = playClip(preloadedClip(clip.key) ?? url, {
        rate: a.speed,
        onDone: (reason) => {
          if (ch !== null && handle.current !== ch) return;
          handle.current = null;
          if (reason === 'end') setIndex((i) => i + 1);
          else if (reason === 'error' || reason === 'failed') {
            // This link would not play (a refused play, a link that ran out): the line goes to the device's voice. A
            // renewed link for it is tried again.
            badClips.current.add(url);
            setTake((n) => n + 1);
          } else setStatus((st) => (st === 'playing' ? 'paused' : st));
        }
      });
      const mineClip = ch;
      if (mineClip.active) handle.current = mineClip;
      return () => {
        if (handle.current === mineClip) {
          handle.current = null;
          mineClip.stop();
        }
      };
    }
    const sound = lineVoice(line, a.voices, a.lang, a.speed);
    // No recording and no device voice for this line's language (an edition the device cannot speak): the line is
    // skipped, never read by a voice of another language; the cast reads the rest.
    if (a.clipFor && !sound.voice) {
      setIndex(index + 1);
      return;
    }
    const pieces = speechChunks(line.text, 220, line.lang || a.lang).map((text) => ({
      text,
      lang: sound.lang,
      voice: (sound.voice as unknown as SpeechSynthesisVoice | null) ?? null,
      rate: sound.rate,
      pitch: sound.pitch,
      volume: sound.volume
    }));
    // speak() can end before it returns (the device refused the words): `h` is still null then, and that end counts.
    let h: SpeechHandle | null = null;
    h = speak(pieces, {
      onDone: (reason) => {
        if (h !== null && handle.current !== h) return;
        handle.current = null;
        if (reason === 'end') setIndex((i) => i + 1);
        // A voice error, or someone else took the voice (Listen, the mic, a speaker on choices): pause on this line.
        else setStatus((s) => (s === 'playing' ? 'paused' : s));
      }
    });
    const mine = h;
    if (mine.active) handle.current = mine;
    return () => {
      if (handle.current === mine) {
        handle.current = null;
        mine.stop();
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, index, take, script, viewKey, views, layout, settled, intro, args.speed, voiceKey, clipState]);

  // The tab went to the background: pause (the voice must not read on to nobody).
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const onVis = () => {
      if (document.visibilityState === 'hidden') {
        silence();
        setStatus((s) => (s === 'playing' ? 'paused' : s));
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Leaving the reader stops the voice.
  useEffect(
    () => () => {
      silence();
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  const statusRef = useRef(status);
  statusRef.current = status;
  const indexRef = useRef(index);
  indexRef.current = index;
  const play = useCallback(() => {
    const a = live.current;
    // Play is a tap (the bar, Space): with the cast's recordings it unlocks the clip player if an earlier tap could not.
    if (a.clipFor) unlockClips();
    if (a.phase === 'intro') a.dispatch({ type: 'INTRO_DONE' });
    let to = indexRef.current;
    if (!(to >= 0 && to < a.script.length)) {
      const at = lineForView(a.script, a.views, a.view);
      to = at >= 0 ? at : 0;
      // Play on the End card (nothing left to read): from the beginning.
      const first = a.script[0];
      if (at < 0 && first && a.layout !== 'scroll') {
        const v = a.views.findIndex((bv) => bv.items.includes(first.itemIndex));
        if (v >= 0 && v !== a.view) {
          expectView.current = v;
          awaitView.current = v;
          a.dispatch({ type: 'GOTO', view: v });
        }
      }
    }
    setIndex(to);
    setParked(false);
    setStatus('playing');
  }, []);
  const pause = useCallback(() => {
    silence();
    setStatus((s) => (s === 'playing' ? 'paused' : s));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const stop = useCallback(() => {
    silence();
    awaitView.current = null;
    setStatus('idle');
    setIndex(-1);
    setParked(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const toggle = useCallback(() => (statusRef.current === 'playing' ? pause() : play()), [pause, play]);
  // Previous and next line: a line on another page turns to it (as narration's own turn). Previous on the first line
  // reads it again from its start; next on the last line while reading goes on to the End card, as the voice would.
  const jump = useCallback((delta: 1 | -1): NarrationLine | null => {
    const a = live.current;
    silence();
    const i = indexRef.current;
    awaitView.current = null;
    setParked(false);
    if (delta === 1 && i >= 0 && i === a.script.length - 1 && statusRef.current === 'playing') {
      setIndex(a.script.length);
      return null;
    }
    const from = i >= 0 && i < a.script.length ? i : lineForView(a.script, a.views, a.view);
    const to = Math.min(a.script.length - 1, Math.max(0, (from < 0 ? 0 : from) + (i >= 0 ? delta : 0)));
    const target = a.script[to];
    if (target && a.layout !== 'scroll' && !itemsOf(a.views, a.view).includes(target.itemIndex)) {
      const v = a.views.findIndex((bv) => bv.items.includes(target.itemIndex));
      if (v >= 0) {
        expectView.current = v;
        awaitView.current = v;
        a.dispatch({ type: 'GOTO', view: v });
      }
    }
    setIndex(to);
    // The same line again (the first or the last): the engine reads it anew rather than leaving the voice silent.
    setTake((n) => n + 1);
    if (statusRef.current === 'idle') setStatus('paused');
    return target ?? null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const next = useCallback(() => jump(1), [jump]);
  const prev = useCallback(() => jump(-1), [jump]);

  // Media Session: the media keys, where the browser hands them to the page (see the top of the file).
  const line = status === 'idle' ? null : script[index] ?? null;
  const lineRef = useRef(line);
  lineRef.current = line;
  const active = status !== 'idle';
  // The comic's title and creator while Read to me is on; cleared when it stops or the reader closes (set once per
  // session, so pausing never flickers it).
  useEffect(() => {
    const ms = typeof navigator !== 'undefined' ? (navigator as Navigator & { mediaSession?: MediaSession }).mediaSession : undefined;
    if (!ms || !active) return;
    try {
      const m = live.current.media;
      if (m && typeof MediaMetadata === 'function') ms.metadata = new MediaMetadata({ title: m.title, artist: m.artist ?? '' });
    } catch {
      // Metadata is optional.
    }
    return () => {
      try {
        ms.metadata = null;
      } catch {
        // Nothing to clear.
      }
    };
  }, [active]);
  useEffect(() => {
    const ms = typeof navigator !== 'undefined' ? (navigator as Navigator & { mediaSession?: MediaSession }).mediaSession : undefined;
    if (!ms || status === 'idle') return;
    const set = (action: MediaSessionAction, fn: MediaSessionActionHandler | null) => {
      try {
        ms.setActionHandler(action, fn);
      } catch {
        // An action this browser does not know.
      }
    };
    try {
      ms.playbackState = status === 'playing' ? 'playing' : 'paused';
    } catch {
      // The state is optional.
    }
    set('play', () => play());
    set('pause', () => pause());
    set('stop', () => stop());
    set('previoustrack', () => prev());
    set('nexttrack', () => {
      const onNext = live.current.onMediaNext;
      if (onNext && lineRef.current) onNext(lineRef.current);
      else next();
    });
    return () => {
      for (const action of ['play', 'pause', 'stop', 'previoustrack', 'nexttrack'] as const) set(action, null);
      try {
        ms.playbackState = 'none';
      } catch {
        // Nothing to reset.
      }
    };
  }, [status, play, pause, stop, prev, next]);

  const focused = status === 'playing' || (status === 'paused' && !parked);
  return { status, line, focused, play, pause, toggle, next, prev, stop };
}
