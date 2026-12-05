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
// - In the scrolling column (webtoon), the column scrolls to each panel as it is read instead of turning.
// - Media Session: headphone and lock-screen play/pause, previous and next line (in a Table read, next flags the line).
//
// The only timer is the wordless-page hold: a local UI timeout, cleared on every change, pause, stop and unmount.

import { useCallback, useEffect, useRef, useState } from 'react';
import { speechChunks } from '../../../services/readAloud';
import { speak, type SpeechHandle } from '../../../services/speech';
import type { BookView, ReaderLayout } from './readerLayout';
import type { ReaderEvent } from './readerMachine';
import { lineVoice, type NarrationLine, type NarrationVoice } from './narration';

export type NarrationStatus = 'idle' | 'playing' | 'paused';

/** How long a page with no words stays before narration turns it (ms). */
export const WORDLESS_HOLD_MS = 2000;
/** The breath between the last line on a page and the turn (ms). */
export const TURN_BREATH_MS = 450;
/** A view change within this long after narration scrolled the column is narration's own, not the person's (ms). */
const FOLLOW_GRACE_MS = 1500;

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
}

export interface Narration {
  status: NarrationStatus;
  /** The line being read (or waiting while paused), null when idle. */
  line: NarrationLine | null;
  play(): void;
  pause(): void;
  toggle(): void;
  next(): void;
  prev(): void;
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
    silence();
    setIndex(lineForView(script, views, view));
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
  useEffect(() => {
    if (status !== 'playing' || phase === 'intro') return;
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
    const sound = lineVoice(line, a.voices, a.lang, a.speed);
    const pieces = speechChunks(line.text, 220, line.lang || a.lang).map((text) => ({
      text,
      lang: sound.lang,
      voice: (sound.voice as unknown as SpeechSynthesisVoice | null) ?? null,
      rate: sound.rate,
      pitch: sound.pitch,
      volume: sound.volume
    }));
    const h = speak(pieces, {
      onDone: (reason) => {
        if (handle.current !== h) return;
        handle.current = null;
        if (reason === 'end') setIndex((i) => i + 1);
        // A voice error, or someone else took the voice (Listen, the mic, a speaker on choices): pause on this line.
        else setStatus((s) => (s === 'playing' ? 'paused' : s));
      }
    });
    handle.current = h;
    return () => {
      if (handle.current === h) {
        handle.current = null;
        h.stop();
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, index, script, view, views, layout, settled, phase, args.speed, voiceKey]);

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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const toggle = useCallback(() => (statusRef.current === 'playing' ? pause() : play()), [pause, play]);
  // Previous and next line: a line on another page turns to it (as narration's own turn).
  const jump = useCallback((delta: 1 | -1) => {
    const a = live.current;
    silence();
    const i = indexRef.current;
    const from = i >= 0 && i < a.script.length ? i : lineForView(a.script, a.views, a.view);
    const to = Math.min(a.script.length - 1, Math.max(0, (from < 0 ? 0 : from) + (i >= 0 ? delta : 0)));
    const target = a.script[to];
    awaitView.current = null;
    if (target && a.layout !== 'scroll' && !itemsOf(a.views, a.view).includes(target.itemIndex)) {
      const v = a.views.findIndex((bv) => bv.items.includes(target.itemIndex));
      if (v >= 0) {
        expectView.current = v;
        awaitView.current = v;
        a.dispatch({ type: 'GOTO', view: v });
      }
    }
    setIndex(to);
    if (statusRef.current === 'idle') setStatus('paused');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const next = useCallback(() => jump(1), [jump]);
  const prev = useCallback(() => jump(-1), [jump]);

  // Media Session: the headphones' and the lock screen's buttons.
  const line = status === 'idle' ? null : script[index] ?? null;
  const lineRef = useRef(line);
  lineRef.current = line;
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
      const m = live.current.media;
      if (m && typeof MediaMetadata === 'function') ms.metadata = new MediaMetadata({ title: m.title, artist: m.artist ?? '' });
      ms.playbackState = status === 'playing' ? 'playing' : 'paused';
    } catch {
      // Metadata is optional.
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

  return { status, line, play, pause, toggle, next, prev, stop };
}
