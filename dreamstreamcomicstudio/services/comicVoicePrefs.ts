// How the Director talks to this account (docs/features/simple-creation.md § Preferences): the account's voice
// preference (Automatic, Simple, Balanced or Detailed), the retired "Start new comics the simple way" (kept so
// it round-trips; New comic is one screen now and reads nothing), typing help (KID-5's), the finger taps that undo on the page canvas (VIS-2's) and Haptics
// (fn-feel's; every write mirrors it to this device's HAPTICS_KEY, which the gesture handlers read at once). Per account: kept in this browser under the account's id (every read and write in
// try/catch: a private window or blocked storage keeps the choice for this page only) and synced to the account through
// services/cloudSync.ts as `studios.comic`, so every device the account signs in on talks the same way.
//
// `voice: 'auto'` is an explicit Automatic, kept so a device that chose Automatic is not outvoted by another device's
// older Simple when the two merge. The hint (useStudio) sends only a real choice; Automatic sends none.

import { useCallback, useSyncExternalStore } from 'react';
// The choice guard alone (shared/comic/voiceChoice.ts): cloudSync syncs this store on every page's first load, which
// must not carry the whole voice module.
import { isVoiceChoice, type VoiceChoice } from '../shared/comic/voiceChoice';

export type VoicePreference = VoiceChoice | 'auto';

export interface ComicVoicePrefs {
  /** Absent: never chosen on any device (reads as Automatic). */
  voice?: VoicePreference;
  /** Retired: New comic is one screen. Kept so an older build's choice is not lost. */
  startSimple?: boolean;
  /** Typing help (KID-5 owns it; kept here so the account's copy round-trips through every build). */
  typingHelp?: boolean;
  /**
   * VIS-2: a two-finger tap on the page canvas undoes and a three-finger tap redoes (docs/features/direct.md § Undo
   * everywhere). Absent reads as on.
   */
  fingerUndo?: boolean;
  /**
   * fn-feel: a light vibration for Comic Studio's moments (lift, snap, save, a page drawn) on phones that have one
   * (components/comicstudio/mobile/feedback.ts). Absent reads as on.
   */
  haptics?: boolean;
  /**
   * fn-coach: the first-comic coach (docs/features/first-comic-coach.md): the one-time tips already seen, by id, and
   * Skip (`off`: no trail line and no tips until the in-studio guide turns it back on). Absent reads as on, none seen.
   */
  coach?: ComicCoachPrefs;
}

/** The coach's tips (components/comicstudio/guide/guideModel.ts COACH_TIPS holds their words and order). */
export const COACH_TIP_IDS = ['first_page', 'first_balloon', 'first_read', 'first_publish'] as const;
export type CoachTipId = (typeof COACH_TIP_IDS)[number];

export interface ComicCoachPrefs {
  seen?: CoachTipId[];
  off?: true;
  /**
   * When the in-studio guide last brought the coach back ("Show the coach again", "Show the tips again"), in epoch ms.
   * A copy that has not heard of that reset (an older stamp, or none) gives way when two copies merge: its Skip and its
   * seen tips came before it, so another device signing in never undoes the reset.
   */
  resetAt?: number;
}

const isCoachTipId = (v: unknown): v is CoachTipId => typeof v === 'string' && (COACH_TIP_IDS as readonly string[]).includes(v);

/** Only known tip ids, once each, in COACH_TIP_IDS order; `off` only as a literal true; a positive whole `resetAt`. Empty = undefined. */
const normalizeCoach = (raw: unknown): ComicCoachPrefs | undefined => {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const v = raw as Record<string, unknown>;
  const listed = Array.isArray(v.seen) ? v.seen.filter(isCoachTipId) : [];
  const seen = COACH_TIP_IDS.filter((id) => listed.includes(id));
  const out: ComicCoachPrefs = {};
  if (seen.length) out.seen = seen;
  if (v.off === true) out.off = true;
  if (typeof v.resetAt === 'number' && Number.isSafeInteger(v.resetAt) && v.resetAt > 0) out.resetAt = v.resetAt;
  return Object.keys(out).length ? out : undefined;
};

/** Fired on window when a preference changes on this page (cloudSync pushes it; open studios re-read it). */
export const COMIC_VOICE_PREFS_CHANGED = 'dreamstream:comic-voice-prefs:changed';

const KEY_PREFIX = 'ds.comic-voice.v1:';
const keyFor = (userId: string | null | undefined): string => `${KEY_PREFIX}${(userId || 'guest').toLowerCase()}`;

/** Only the fields this build knows, each valid (junk from storage or the cloud is dropped, never thrown). */
export const normalizeComicVoicePrefs = (raw: unknown): ComicVoicePrefs => {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const v = raw as Record<string, unknown>;
  const out: ComicVoicePrefs = {};
  if (v.voice === 'auto' || isVoiceChoice(v.voice)) out.voice = v.voice;
  if (typeof v.startSimple === 'boolean') out.startSimple = v.startSimple;
  if (typeof v.typingHelp === 'boolean') out.typingHelp = v.typingHelp;
  if (typeof v.fingerUndo === 'boolean') out.fingerUndo = v.fingerUndo;
  if (typeof v.haptics === 'boolean') out.haptics = v.haptics;
  const coach = normalizeCoach(v.coach);
  if (coach) out.coach = coach;
  return out;
};

/**
 * Two copies of the preferences made one (cloudSync's sign-in merge): the account's copy wins field by field and a field
 * only this device has fills the gap, except the coach's seen tips, which are the union of both (a tip seen on any device
 * stays seen). Skip (`off`) follows the account's copy like every other field. A reset in the guide wins over a copy
 * that has not heard of it: the copy with the older `resetAt` (or none) brings neither its seen tips nor its Skip.
 */
export const mergeComicVoicePrefs = (local: unknown, cloud: unknown): ComicVoicePrefs => {
  const l = normalizeComicVoicePrefs(local);
  const c = normalizeComicVoicePrefs(cloud);
  const merged: ComicVoicePrefs = { ...l, ...c };
  const resetAt = Math.max(l.coach?.resetAt ?? 0, c.coach?.resetAt ?? 0);
  const current = (p: ComicVoicePrefs): ComicCoachPrefs | undefined => (p.coach && (p.coach.resetAt ?? 0) === resetAt ? p.coach : undefined);
  const lc = current(l);
  const cc = current(c);
  const seen = COACH_TIP_IDS.filter((id) => !!lc?.seen?.includes(id) || !!cc?.seen?.includes(id));
  const off = cc ? cc.off : lc?.off;
  const coach = normalizeCoach({ seen, off, resetAt: resetAt || undefined });
  if (coach) merged.coach = coach;
  else delete merged.coach;
  return merged;
};

const EMPTY: ComicVoicePrefs = Object.freeze({}) as ComicVoicePrefs;
/** In-memory copy per key: the snapshot useSyncExternalStore reads must stay the same object until it changes. */
const memory = new Map<string, { raw: string | null; prefs: ComicVoicePrefs }>();

/** The stored text, and whether storage could be read at all (blocked, or no storage: `ok` false). */
const readRaw = (key: string): { ok: boolean; raw: string | null } => {
  try {
    return typeof localStorage === 'undefined' ? { ok: false, raw: null } : { ok: true, raw: localStorage.getItem(key) };
  } catch {
    return { ok: false, raw: null };
  }
};

/** This account's preferences on this device ({} when none). */
export const loadComicVoicePrefs = (userId: string | null | undefined): ComicVoicePrefs => {
  const key = keyFor(userId);
  const { ok, raw } = readRaw(key);
  const cached = memory.get(key);
  // Storage that cannot be read keeps what this page set; readable storage is the truth (cleared site data reads as none).
  if (cached && (!ok || cached.raw === raw)) return cached.prefs;
  let prefs = EMPTY;
  if (raw) {
    try {
      const parsed = normalizeComicVoicePrefs(JSON.parse(raw));
      prefs = Object.keys(parsed).length ? parsed : EMPTY;
    } catch {
      prefs = EMPTY;
    }
  }
  memory.set(key, { raw, prefs });
  return prefs;
};

const notify = (): void => {
  try {
    if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(COMIC_VOICE_PREFS_CHANGED));
  } catch {
    /* no window (tests, SSR) */
  }
};

/**
 * This device's copy of Haptics, read at once by the gesture handlers (components/comicstudio/mobile/touch/
 * pointerPolicy.ts hapticsEnabled, re-exported there): 'off', or nothing when on.
 */
export const HAPTICS_KEY = 'cs.haptics';

const mirrorHaptics = (prefs: ComicVoicePrefs): void => {
  try {
    if (typeof localStorage === 'undefined') return;
    if (prefs.haptics === false) localStorage.setItem(HAPTICS_KEY, 'off');
    else localStorage.removeItem(HAPTICS_KEY);
  } catch {
    /* blocked storage: the vibration keeps its default */
  }
};

const write = (userId: string | null | undefined, prefs: ComicVoicePrefs): void => {
  const key = keyFor(userId);
  const clean = normalizeComicVoicePrefs(prefs);
  const raw = JSON.stringify(clean);
  let stored = false;
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(key, raw);
      stored = true;
    }
  } catch {
    /* storage full or blocked: this page still holds the choice */
  }
  mirrorHaptics(clean);
  // Not stored: remember it against what storage still holds, so the next read keeps this page's choice.
  memory.set(key, { raw: stored ? raw : readRaw(key).raw, prefs: Object.keys(clean).length ? clean : EMPTY });
  notify();
};

/** Change some of this account's preferences (the rest stay). */
export const setComicVoicePrefs = (userId: string | null | undefined, patch: ComicVoicePrefs): void => {
  write(userId, { ...loadComicVoicePrefs(userId), ...normalizeComicVoicePrefs(patch) });
};

/**
 * The first-comic coach's own field, replaced whole (fn-coach): a tip seen, Skip, or the guide's "Show the tips again"
 * (`{}` or undefined clears it, which setComicVoicePrefs's merge cannot do). The other preferences stay.
 */
export const setComicCoachPrefs = (userId: string | null | undefined, coach: ComicCoachPrefs | undefined): void => {
  const rest = { ...loadComicVoicePrefs(userId) };
  delete rest.coach;
  const next = normalizeCoach(coach);
  write(userId, next ? { ...rest, coach: next } : rest);
};

/** Replace them all (cloudSync applying the account's copy). */
export const replaceComicVoicePrefs = (userId: string | null | undefined, prefs: unknown): void => {
  write(userId, normalizeComicVoicePrefs(prefs));
};

/** The choice the hint carries: a real voice, never Automatic. */
export const voicePreferenceOf = (prefs: ComicVoicePrefs | null | undefined): VoiceChoice | undefined =>
  isVoiceChoice(prefs?.voice) ? prefs!.voice : undefined;

const subscribe = (onChange: () => void): (() => void) => {
  if (typeof window === 'undefined') return () => undefined;
  const onStorage = (e: StorageEvent) => {
    if (!e.key || e.key.startsWith(KEY_PREFIX)) onChange();
  };
  window.addEventListener(COMIC_VOICE_PREFS_CHANGED, onChange);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(COMIC_VOICE_PREFS_CHANGED, onChange);
    window.removeEventListener('storage', onStorage);
  };
};

/** This account's preferences and a setter, following changes from anywhere on the page and from other tabs. */
export function useComicVoicePrefs(userId: string | null | undefined): [ComicVoicePrefs, (patch: ComicVoicePrefs) => void] {
  const prefs = useSyncExternalStore(
    subscribe,
    () => loadComicVoicePrefs(userId),
    () => EMPTY
  );
  const set = useCallback((patch: ComicVoicePrefs) => setComicVoicePrefs(userId, patch), [userId]);
  return [prefs, set];
}
