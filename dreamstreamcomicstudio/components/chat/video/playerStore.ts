import { useCallback, useRef, useSyncExternalStore } from 'react';
import { prefersReducedMotion } from '../../ds/useReducedMotion';
import { playerUrl, toVideoEmbed, type VideoEmbed } from '../videoEmbed';

// The one video player of the app. A video keeps playing while its picture moves: from the answer to the corner when the
// chat scrolls on, to the middle of the screen, back into the answer. That only works when the frame it plays in is
// never taken out of the page, so there is one frame, made here and not by React, in one holder. The holder stays where
// it was put and is lifted into the browser's top layer (`popover`) for the corner and the wide view; when its place in
// the page goes away (another chat, another tab of the studio) it is moved in one step (`moveBefore`), and where a
// browser cannot do that it starts again at the same second.
//
// The players of YouTube and Vimeo are spoken to in their own messages. Their scripts are not loaded: no code of theirs
// runs in this page. Nothing is loaded at all before a person presses play, and only one video plays at a time.
//
// A player that does not answer (blocked, or slow) still plays: the controls that need an answer are then not drawn, and
// a jump to a chapter opens the video again at that second.

export interface PlayVideo {
  url: string;
  title: string;
  publisher?: string;
  /** Its length in seconds, until the player says it. */
  seconds?: number;
}

/** `page`: in its place. `mini`: small, in a corner. `wide`: in the middle of the screen. */
export type PlayerPlace = 'page' | 'mini' | 'wide';
export type PlayerPhase = 'loading' | 'playing' | 'paused' | 'ended' | 'problem';
export type PlayerProblem = 'gone' | 'elsewhere' | 'other';

export interface PlayerState {
  video: PlayVideo | null;
  /** The slot the picture belongs to. */
  slot: string | null;
  place: PlayerPlace;
  phase: PlayerPhase;
  problem?: PlayerProblem;
  /** Whether the player answers, so time, pause and speed are known. */
  answers: boolean;
  time: number;
  length?: number;
  speed: number;
  speeds: readonly number[];
  muted: boolean;
}

const IDLE: PlayerState = { video: null, slot: null, place: 'page', phase: 'paused', answers: false, time: 0, speed: 1, speeds: [], muted: false };
let state = IDLE;
const listeners = new Set<() => void>();
const set = (patch: Partial<PlayerState>): void => {
  state = { ...state, ...patch };
  listeners.forEach((fn) => fn());
};

export const getPlayer = (): PlayerState => state;
export const onPlayer = (fn: () => void): (() => void) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

const same = (a: unknown, b: unknown): boolean => {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((k) => Object.is((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
};
/** What a part of the page needs to know of the player; it draws again only when that changes. */
export function usePlayer<T>(read: (s: PlayerState) => T): T {
  const last = useRef<{ value: T } | null>(null);
  const snapshot = useCallback(() => {
    const value = read(state);
    if (!last.current || !same(last.current.value, value)) last.current = { value };
    return last.current.value;
  }, [read]);
  return useSyncExternalStore(onPlayer, snapshot, snapshot);
}

// ---- The holder and its frame ----

interface Slot {
  el: HTMLElement;
}
const slots = new Map<string, Slot>();
/** The slot that takes a playing video over when its own goes away: the app's corner (FloatingVideoDock). */
export const DOCK_SLOT = 'dock';
/** Where the picture came from when a second copy of the same card took it over. */
let cameFrom: string[] = [];

let holder: HTMLDivElement | null = null;
let frame: HTMLIFrameElement | null = null;
let embed: VideoEmbed | null = null;
let hello: ReturnType<typeof setInterval> | undefined;

export const getHolder = (): HTMLDivElement | null => holder;
export const canFloat = (): boolean => typeof HTMLElement !== 'undefined' && 'showPopover' in HTMLElement.prototype;
export const canFillScreen = (): boolean => typeof document !== 'undefined' && document.fullscreenEnabled === true;

const ORIGINS = { youtube: 'https://www.youtube-nocookie.com', vimeo: 'https://player.vimeo.com' } as const;

const makeHolder = (): HTMLDivElement => {
  const el = document.createElement('div');
  el.className = 'ds-player';
  if (canFloat()) el.setAttribute('popover', 'manual');
  const stage = document.createElement('div');
  stage.className = 'ds-player-stage';
  const screen = document.createElement('div');
  screen.className = 'ds-player-screen';
  const bar = document.createElement('div');
  bar.className = 'ds-player-bar';
  stage.append(screen, bar);
  el.append(stage);
  return el;
};

const makeFrame = (video: PlayVideo, at: number): HTMLIFrameElement => {
  const el = document.createElement('iframe');
  el.title = video.title;
  // YouTube plays nothing for a page that does not say who it is.
  el.referrerPolicy = 'strict-origin-when-cross-origin';
  el.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen; clipboard-write';
  el.allowFullscreen = true;
  el.src = playerUrl(embed!, at, window.location.origin);
  el.addEventListener('load', greet);
  return el;
};

const post = (message: unknown): void => {
  if (!frame?.contentWindow || !embed) return;
  frame.contentWindow.postMessage(embed.provider === 'youtube' ? JSON.stringify(message) : message, ORIGINS[embed.provider]);
};
const tell = (func: string, args: unknown[] = []): void => post({ event: 'command', func, args, id: 1, channel: 'widget' });
const ask = (method: string, value?: unknown): void => post(value === undefined ? { method } : { method, value });

const stopGreeting = (): void => {
  clearInterval(hello);
  hello = undefined;
};
/** Says hello until the player answers, for ten seconds. */
function greet(): void {
  stopGreeting();
  let tries = 0;
  const once = () => {
    if (state.answers || tries >= 40) {
      stopGreeting();
      // It never answered: it is there all the same, so it counts as playing.
      if (!state.answers && state.phase === 'loading') set({ phase: 'playing' });
      return;
    }
    tries += 1;
    if (embed?.provider === 'youtube') post({ event: 'listening', id: 1, channel: 'widget' });
    else for (const event of ['timeupdate', 'play', 'pause', 'ended', 'error', 'volumechange']) ask('addEventListener', event);
  };
  once();
  hello = setInterval(once, 250);
}

const YOUTUBE_PHASE: Record<number, PlayerPhase> = { 0: 'ended', 1: 'playing', 2: 'paused', 3: 'playing', 5: 'paused' };
/** 100: taken down or private. 2: no such video. 101 and 150: its owner does not let other sites play it. */
const youtubeProblem = (code: unknown): PlayerProblem => (code === 100 || code === 2 ? 'gone' : code === 101 || code === 150 ? 'elsewhere' : 'other');

const fail = (problem: PlayerProblem): void => {
  dropFrame();
  settle();
  holder?.remove();
  set({ phase: 'problem', problem, place: 'page', answers: false });
};

const hearYouTube = (message: { event?: string; info?: unknown }): void => {
  const { event, info } = message;
  if (!state.answers) {
    tell('addEventListener', ['onStateChange']);
    tell('addEventListener', ['onError']);
  }
  if (event === 'onError') return fail(youtubeProblem(info));
  const patch: Partial<PlayerState> = { answers: true };
  const say = (code: unknown) => {
    if (typeof code === 'number' && YOUTUBE_PHASE[code]) patch.phase = YOUTUBE_PHASE[code];
  };
  if (event === 'onStateChange') say(info);
  if ((event === 'infoDelivery' || event === 'initialDelivery') && info && typeof info === 'object') {
    const said = info as { currentTime?: number; duration?: number; playerState?: number; playbackRate?: number; availablePlaybackRates?: number[]; muted?: boolean };
    if (typeof said.currentTime === 'number') patch.time = said.currentTime;
    if (typeof said.duration === 'number' && said.duration > 0) patch.length = said.duration;
    if (typeof said.playbackRate === 'number') patch.speed = said.playbackRate;
    if (Array.isArray(said.availablePlaybackRates)) patch.speeds = said.availablePlaybackRates.filter((r) => typeof r === 'number');
    if (typeof said.muted === 'boolean') patch.muted = said.muted;
    say(said.playerState);
  }
  set(patch);
};

const hearVimeo = (message: { event?: string; data?: { seconds?: number; duration?: number; name?: string } }): void => {
  const { event, data } = message;
  if (event === 'error') {
    if (data?.name === 'PrivacyError' || data?.name === 'NotFoundError') fail(data.name === 'NotFoundError' ? 'gone' : 'elsewhere');
    return;
  }
  const patch: Partial<PlayerState> = { answers: true };
  if (typeof data?.seconds === 'number') patch.time = data.seconds;
  if (typeof data?.duration === 'number' && data.duration > 0) patch.length = data.duration;
  if (event === 'play' || event === 'timeupdate') patch.phase = 'playing';
  if (event === 'pause' && state.phase !== 'ended') patch.phase = 'paused';
  if (event === 'ended') patch.phase = 'ended';
  set(patch);
};

const onMessage = (e: MessageEvent): void => {
  // Only this frame, and only from the site it was opened on.
  if (!frame || !embed || e.source !== frame.contentWindow || e.origin !== ORIGINS[embed.provider]) return;
  let message: unknown = e.data;
  if (typeof message === 'string') {
    try {
      message = JSON.parse(message);
    } catch {
      return;
    }
  }
  if (!message || typeof message !== 'object') return;
  if (embed.provider === 'youtube') hearYouTube(message as Parameters<typeof hearYouTube>[0]);
  else hearVimeo(message as Parameters<typeof hearVimeo>[0]);
};

const dropFrame = (): void => {
  stopGreeting();
  window.removeEventListener('message', onMessage);
  frame?.remove();
  frame = null;
};

/** A new frame at this second, in the holder where it is. */
const load = (at: number): void => {
  dropFrame();
  if (!holder || !state.video) return;
  frame = makeFrame(state.video, at);
  window.addEventListener('message', onMessage);
  holder.querySelector('.ds-player-screen')!.append(frame);
  set({ phase: 'loading', answers: false, time: at, problem: undefined });
};

// ---- Where the picture is ----

const isLifted = (): boolean => Boolean(holder?.isConnected && canFloat() && holder.matches(':popover-open'));
/** Puts the holder back into its place in the page. */
function settle(): void {
  if (isLifted()) holder!.hidePopover();
  if (holder) holder.dataset.place = 'page';
}

const GLIDE = { duration: 260, easing: 'cubic-bezier(0.2, 0, 0, 1)' } as const;
/** The picture travels from where it was to where it is now, so nobody has to look for it. */
const glideFrom = (before: DOMRect | undefined): void => {
  const stage = holder?.firstElementChild as HTMLElement | null;
  if (!stage || !before || !before.width || typeof stage.animate !== 'function' || prefersReducedMotion()) return;
  const now = stage.getBoundingClientRect();
  if (!now.width) return;
  const scale = before.width / now.width;
  stage.animate([{ transformOrigin: '0 0', transform: `translate(${before.left - now.left}px, ${before.top - now.top}px) scale(${scale})` }, { transformOrigin: '0 0', transform: 'none' }], GLIDE);
};

export const movePlayer = (place: PlayerPlace): void => {
  if (!holder || !state.video || state.phase === 'problem' || (place !== 'page' && !canFloat())) return;
  if (state.place === place && holder.dataset.place === place) return;
  const before = holder.firstElementChild?.getBoundingClientRect();
  if (place === 'page') settle();
  else {
    holder.dataset.place = place;
    if (!isLifted()) holder.showPopover();
  }
  set({ place });
  glideFrom(before);
};

type MovesBefore = Element & { moveBefore?: (node: Node, child: Node | null) => void };
/** Moves the holder to another place in the page; true when the video went on playing. */
const carryTo = (el: HTMLElement): boolean => {
  const target = el as MovesBefore;
  if (holder!.isConnected && target.isConnected && typeof target.moveBefore === 'function') {
    try {
      target.moveBefore(holder!, null);
      return true;
    } catch {
      /* The browser would not: put it there the plain way. */
    }
  }
  el.append(holder!);
  return false;
};

/** Gives the playing picture to another slot. */
export const takeOver = (slot: string): void => {
  const to = slots.get(slot);
  if (!to || !holder || !state.video || state.slot === slot || state.phase === 'problem') return;
  const place: PlayerPlace = slot === DOCK_SLOT ? 'mini' : 'page';
  const from = state.slot;
  const at = state.time;
  settle();
  const went = carryTo(to.el);
  if (from && from !== DOCK_SLOT && slots.has(from)) cameFrom.push(from);
  set({ slot, place: 'page' });
  if (!went) load(at);
  if (place === 'mini') movePlayer('mini');
};

/** A place in the page where the picture can be. Returns how to take it away again. */
export const addSlot = (id: string, el: HTMLElement): (() => void) => {
  slots.set(id, { el });
  return () => {
    if (slots.get(id)?.el !== el) return;
    slots.delete(id);
    cameFrom = cameFrom.filter((s) => s !== id);
    if (state.slot !== id) return;
    const back = cameFrom.pop();
    const goesOn = state.phase === 'playing' || state.phase === 'loading' || (state.phase === 'paused' && state.place === 'mini');
    if (back && state.phase !== 'problem') takeOver(back);
    else if (goesOn && slots.has(DOCK_SLOT) && canFloat()) takeOver(DOCK_SLOT);
    else stopVideo();
  };
};

// ---- What a person can do ----

/** Plays a video in a slot, from a second. The same video in the same slot only jumps there. */
export const playVideo = (slot: string, video: PlayVideo, at?: number): boolean => {
  const next = toVideoEmbed(video.url);
  const to = slots.get(slot);
  if (!next || !to) return false;
  if (frame && state.slot === slot && embed?.id === next.id && state.phase !== 'problem') {
    if (at !== undefined) seekTo(at);
    else playPause(true);
    return true;
  }
  embed = next;
  holder ??= makeHolder();
  const lifted = state.slot === slot && state.video && state.place !== 'page' ? state.place : 'page';
  if (state.slot !== slot || holder.parentElement !== to.el) {
    dropFrame();
    settle();
    to.el.append(holder);
    cameFrom = [];
  }
  set({ ...IDLE, slot, video, length: video.seconds, place: lifted, phase: 'loading', speed: 1 });
  load(at ?? 0);
  return true;
};

export const seekTo = (seconds: number): void => {
  const end = state.length ?? Infinity;
  const at = Math.max(0, Math.min(seconds, end - 1 > 0 ? end - 1 : end));
  if (!frame) return;
  if (!state.answers) return load(at);
  if (embed!.provider === 'youtube') {
    tell('seekTo', [at, true]);
    tell('playVideo');
  } else {
    ask('setCurrentTime', at);
    ask('play');
  }
  set({ time: at, phase: 'playing' });
};

export const playPause = (play = state.phase !== 'playing'): void => {
  if (!frame || !state.answers) return;
  if (embed!.provider === 'youtube') tell(play ? 'playVideo' : 'pauseVideo');
  else ask(play ? 'play' : 'pause');
  set({ phase: play ? 'playing' : 'paused' });
};

export const setSpeed = (speed: number): void => {
  if (embed?.provider !== 'youtube' || !state.speeds.includes(speed)) return;
  tell('setPlaybackRate', [speed]);
  set({ speed });
};

export const toggleSound = (): void => {
  if (!state.answers) return;
  if (embed!.provider === 'youtube') tell(state.muted ? 'unMute' : 'mute');
  else ask('setMuted', !state.muted);
  set({ muted: !state.muted });
};

export const fillScreen = (): void => {
  if (!frame || !canFillScreen()) return;
  if (document.fullscreenElement) void document.exitFullscreen();
  else void frame.requestFullscreen().catch(() => undefined);
};

export function stopVideo(): void {
  dropFrame();
  settle();
  holder?.remove();
  holder = null;
  embed = null;
  cameFrom = [];
  if (state !== IDLE) {
    state = IDLE;
    listeners.forEach((fn) => fn());
  }
}
