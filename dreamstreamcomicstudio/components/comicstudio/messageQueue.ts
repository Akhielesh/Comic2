// The visible message queue, "Up next" (agent-editor plan §3 A1; lead decision D1). Pure helpers, no React.
//
// While the director works, notes the creator types are queued instead of dropped. When the reply lands, the queue
// drains as ONE combined message ("(Sent while you were working:) 1. … 2. …"), split only where the focus differs (a
// different page or selection) or a size cap would be crossed (6,000 characters for joined notes, the server's
// pasted-script threshold), in order. The queue holds instead of draining while
// the last reply asks something (an unanswered options or conflict card), while a spend gate is open, after Stop,
// while a `plan_pages` action holds the turn lock, after a reload (never auto-sent), after the server said BUSY
// (another tab or device), while the creator's last message failed before the server took it (the drain must
// never replace that failed bubble: its words would be lost), and while the device is offline (ag-queue: the notes wait
// for the network instead of draining into a failure). Every hold has visible copy (`holdLine`). useStudio owns the state (studioReducer's queue
// slice) and the drain; QueuedMessages renders it.
//
// The queue is saved per project in sessionStorage. Every read and write sits in try/catch: a private window or a
// full quota only loses the reload convenience, never the notes on screen.

import { DOC_LIMITS } from '../../shared/comic/limits';
import { STEER_LIMITS, type AttachmentTarget, type StudioFocus } from '../../shared/comic/events';
import { CAST_KINDS, type ComicDoc } from '../../shared/comic/doc';
import { isOpenQuestion, type SettlePending } from '../../shared/comic/settle';

export const QUEUE_LIMITS = {
  /** Notes waiting at once (plan §3 A1). */
  notes: 10,
  /** Characters per drained message (the server's MAX_MESSAGE_CHARS, routes/comic.ts). One note: QUEUE_NOTE_MAX_CHARS. */
  chars: 60_000,
  /** Inbox photos per drained message (the server's cap; useStudio MAX_INBOX_ATTACHMENTS). */
  inboxPaths: DOC_LIMITS.imagesPerMessage,
  /** BUSY answers (another tab or device) retried automatically before the queue waits for a tap. */
  busyRetries: 3
} as const;

/** Delays before each automatic retry after BUSY (bounded: QUEUE_LIMITS.busyRetries, never an idle timer). */
export const QUEUE_RETRY_MS: readonly number[] = [8_000, 20_000, 45_000];

/** The line that opens a drained message, so the director knows these were typed while it worked (D1). */
export const QUEUE_PREFIX = '(Sent while you were working:)';

/**
 * Characters one note may hold: within the server's message cap (QUEUE_LIMITS.chars) with room for the prefix, so a
 * drained message is never refused for its length and "Try again" can always fix it. (A note this long drains as
 * typed, without the prefix: see combinedText.)
 */
export const QUEUE_NOTE_MAX_CHARS = QUEUE_LIMITS.chars - QUEUE_PREFIX.length - 1;

/** A note waiting in Up next. Photos travel as inbox paths already uploaded by the composer (plan §3 A1). */
export interface QueuedNote {
  id: string;
  text: string;
  /** Photos the composer uploaded first (`uploadRef(…, {kind:'inbox'})`). */
  inboxPaths?: string[];
  /** Quick-assign per inbox photo, aligned with `inboxPaths`. */
  attachmentTargets?: AttachmentTarget[];
  /** What the creator was looking at when they wrote it (a page, a selection). */
  focus?: StudioFocus;
  /**
   * A message typed while no turn ran and nothing waited, that joined Up next only because the device was offline
   * (ag-queue). Online it would have gone at once, so it drains the same way: by itself and exactly as typed, never
   * under "(Sent while you were working:)".
   */
  asTyped?: true;
  /** When it was queued (ms). */
  at: number;
}

/** Holds set by an event: Stop was pressed, the notes came back after a reload, or the server said BUSY. */
export type QueueEventHold = 'stopped' | 'restored' | 'elsewhere';
/**
 * Why the queue is not draining on its own right now. 'failed': the creator's last message did not go (a failed
 * bubble with Try again is showing); draining would put a new message in its place and lose its words. 'offline': the
 * device says it has no network (never a sleeping or unreachable server): the notes go when it is back.
 */
export type QueueHold = QueueEventHold | 'offline' | 'failed' | 'plan_pages' | 'gate' | 'question';

export type QueueAddRefusal = 'empty' | 'full' | 'too_long' | 'too_many_photos';
export interface QueueAddResult {
  notes: QueuedNote[];
  added: boolean;
  reason?: QueueAddRefusal;
}

const clean = (text: unknown): string => (typeof text === 'string' ? text.trim() : '');

/** What `send()` resolved to, as a SendOutcome (a controller that resolves void sent it). */
export const sendOutcomeOf = (result: unknown): 'sent' | 'queued' | 'held' | 'refused' =>
  result === 'queued' || result === 'held' || result === 'refused' ? result : 'sent';

// ── Editing the queue ────────────────────────────────────────────────────────

/** Append a note at the end, within QUEUE_LIMITS. A refused note leaves the queue as it was and says why. */
export const add = (notes: readonly QueuedNote[], note: QueuedNote): QueueAddResult => {
  const text = clean(note.text);
  const photos = note.inboxPaths?.length ?? 0;
  if (!text && !photos) return { notes: [...notes], added: false, reason: 'empty' };
  if (notes.length >= QUEUE_LIMITS.notes) return { notes: [...notes], added: false, reason: 'full' };
  if (text.length > QUEUE_NOTE_MAX_CHARS) return { notes: [...notes], added: false, reason: 'too_long' };
  if (photos > QUEUE_LIMITS.inboxPaths) return { notes: [...notes], added: false, reason: 'too_many_photos' };
  return { notes: [...notes, { ...note, text }], added: true };
};

/** Replace a note's text. An empty or over-long edit changes nothing (the editor keeps it open with its hint). */
export const edit = (notes: readonly QueuedNote[], id: string, text: string): QueuedNote[] => {
  const next = clean(text);
  if (!next || next.length > QUEUE_NOTE_MAX_CHARS) return [...notes];
  return notes.map((n) => (n.id === id ? { ...n, text: next } : n));
};

export const remove = (notes: readonly QueuedNote[], id: string): QueuedNote[] => notes.filter((n) => n.id !== id);

/** Move a note to another position (clamped). */
export const moveTo = (notes: readonly QueuedNote[], id: string, index: number): QueuedNote[] => {
  const from = notes.findIndex((n) => n.id === id);
  if (from === -1 || !Number.isFinite(index)) return [...notes];
  const to = Math.max(0, Math.min(notes.length - 1, Math.trunc(index)));
  if (to === from) return [...notes];
  const next = [...notes];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
};

/** Move a note one step up (-1) or down (+1); at either end nothing changes. */
export const move = (notes: readonly QueuedNote[], id: string, dir: -1 | 1): QueuedNote[] => {
  const from = notes.findIndex((n) => n.id === id);
  if (from === -1) return [...notes];
  return moveTo(notes, id, from + (dir < 0 ? -1 : 1));
};

/**
 * Put notes back that went out but never reached the director (the server said BUSY): drained notes go back at the
 * head, in their order; a message sent straight from the composer goes to the tail (it is the newest). A note
 * already queued keeps its place. Never capped: putting back never loses a note.
 */
export const requeue = (notes: readonly QueuedNote[], back: readonly QueuedNote[], at: 'head' | 'tail'): QueuedNote[] => {
  const ids = new Set(notes.map((n) => n.id));
  const fresh = back.filter((n) => n && !ids.has(n.id));
  return at === 'head' ? [...fresh, ...notes] : [...notes, ...fresh];
};

// ── Draining ─────────────────────────────────────────────────────────────────

const sortedIds = (ids?: readonly string[]) => (Array.isArray(ids) ? [...ids].filter((v) => typeof v === 'string' && v).sort().join(',') : '');

/** Notes about the same thing share a key (page, selected balloons, panel, frames, overlays); the surface does not count. */
export const focusKey = (focus?: StudioFocus | null): string => {
  if (!focus || typeof focus !== 'object') return '';
  const panel = typeof focus.panelN === 'number' ? String(focus.panelN) : '';
  return [focus.pageId || '', sortedIds(focus.lineIds), panel, sortedIds(focus.panelIds), sortedIds(focus.layerIds)].join('|').replace(/^\|+$/, '');
};

/** A note's words without a prefix it already carries (a drained message that came back through "Try again"). */
export const withoutQueuePrefix = (text: string): string => (text.startsWith(QUEUE_PREFIX) ? text.slice(QUEUE_PREFIX.length).trim() : text);
const unprefixed = withoutQueuePrefix;

/**
 * The server saves any message longer than this as the comic's source script (a pasted script: routes/comic.ts
 * LONG_MESSAGE_CHARS, the same number as STEER_LIMITS.noteChars). A drained message that joins notes must stay at or
 * under it, or two ordinary notes would replace the source script; a single note past it goes exactly as typed.
 */
export const QUEUE_PASTE_CHARS = STEER_LIMITS.noteChars;

/**
 * The text a batch drains as: one note keeps its words after the prefix; several are numbered (D1). A single note
 * whose prefixed text would pass QUEUE_PASTE_CHARS (a deliberate long paste, or a full message sent straight from the
 * composer that met BUSY) goes without the prefix, exactly as it would outside the queue: the server then saves the
 * creator's own words as the source script, never the queue's prefix, and never past the server's cap.
 */
export const combinedText = (batch: readonly QueuedNote[]): string => {
  const texts = batch.map((n) => unprefixed(clean(n.text)));
  if (!texts.length) return '';
  if (texts.length === 1) {
    if (!texts[0]) return '';
    // Typed on a free turn while offline: it goes as the message it was (no turn was running while it was written).
    if (batch[0].asTyped) return texts[0];
    const prefixed = `${QUEUE_PREFIX} ${texts[0]}`;
    return prefixed.length <= QUEUE_PASTE_CHARS ? prefixed : texts[0];
  }
  return [QUEUE_PREFIX, ...texts.map((t, i) => `${i + 1}. ${t || '(photos)'}`)].join('\n');
};

/**
 * The queue as the messages it drains into, in order: consecutive notes with the same focus share one message; a
 * different focus starts a new one (D1), and so does a message that would pass the server's text or photo cap. Two or
 * more notes never join past QUEUE_PASTE_CHARS: the server would save that message as the source script.
 */
export const batchesForDrain = (notes: readonly QueuedNote[]): QueuedNote[][] => {
  const batches: QueuedNote[][] = [];
  let current: QueuedNote[] = [];
  let key = '';
  const fits = (batch: QueuedNote[], note: QueuedNote) => {
    const next = [...batch, note];
    const photos = next.reduce((n, x) => n + (x.inboxPaths?.length ?? 0), 0);
    // Only asked with a batch already started, so `next` joins two or more notes: it stays at or under the
    // pasted-script threshold (well under the server's QUEUE_LIMITS.chars cap too).
    return combinedText(next).length <= QUEUE_PASTE_CHARS && photos <= QUEUE_LIMITS.inboxPaths;
  };
  for (const note of notes) {
    const k = focusKey(note.focus);
    // A message typed on a free turn while offline (`asTyped`) goes by itself, as it would have online.
    if (current.length && (k !== key || note.asTyped || current[0].asTyped || !fits(current, note))) {
      batches.push(current);
      current = [];
    }
    if (!current.length) key = k;
    current.push(note);
  }
  if (current.length) batches.push(current);
  return batches;
};

/** What one batch sends: the combined text, every photo in order, its quick-assigns aligned, and the shared focus. */
export interface DrainRequest {
  text: string;
  inboxPaths?: string[];
  attachmentTargets?: AttachmentTarget[];
  focus?: StudioFocus;
}

export const drainRequest = (batch: readonly QueuedNote[]): DrainRequest => {
  const inboxPaths: string[] = [];
  const targets: AttachmentTarget[] = [];
  for (const n of batch) {
    const paths = n.inboxPaths ?? [];
    paths.forEach((p, i) => {
      inboxPaths.push(p);
      targets.push(n.attachmentTargets?.[i] ?? null);
    });
  }
  const focus = batch.find((n) => n.focus)?.focus;
  return {
    text: combinedText(batch),
    ...(inboxPaths.length ? { inboxPaths } : {}),
    ...(targets.some(Boolean) ? { attachmentTargets: targets } : {}),
    ...(focus ? { focus } : {})
  };
};

/** What a note is about, in the focus chip's words ("Page 3 · 2 balloons"), or null when it names no page. */
export const noteFocusLabel = (doc: Pick<ComicDoc, 'pages'> | null | undefined, focus?: StudioFocus | null): string | null => {
  if (!focus?.pageId || !Array.isArray(doc?.pages)) return null;
  const page = doc.pages.find((p) => p.id === focus.pageId);
  if (!page) return 'A page that was removed';
  const n = focus.lineIds?.length || 0;
  const detail = n ? ` · ${n} ${n === 1 ? 'balloon' : 'balloons'}` : typeof focus.panelN === 'number' ? ` · panel ${focus.panelN}` : '';
  return `Page ${page.n}${detail}`;
};

// ── Holds ────────────────────────────────────────────────────────────────────

/**
 * The last reply asks something the creator has not answered: an options card with no answer, or a conflict card
 * with an item not yet resolved. Its answer belongs to that question, so queued notes wait (plan §3 A1).
 *
 * Settled cards (PROGRAM3 SETTLE-UI; settle.md §5.10): the one rule is shared/comic/settle.ts isOpenQuestion. A card
 * the creator has moved past — their message committed after it, or this tab's message (`pending`) sending — is not
 * open, so it no longer holds the queue (a director turn that ended without a reply used to leave it holding forever).
 * On a reply nobody has answered or passed, it is exactly A1's rule.
 */
export const openQuestion = (doc: ComicDoc | null | undefined, pending?: SettlePending | null): boolean => isOpenQuestion(doc, pending);

export interface QueueHoldInput {
  doc: ComicDoc | null | undefined;
  /** The event hold, if any (Stop, a reload, BUSY). */
  held?: QueueEventHold | null;
  /** A `plan_pages` action holds the turn lock. */
  planning?: boolean;
  /** The creator's last message failed before the server took it (its bubble offers Try again). */
  failed?: boolean;
  /** This tab's message on its way (studio.pendingMessage): a sending one passes the question it follows. */
  pending?: SettlePending | null;
  /** The device is offline (components/ds/useOnline.ts reason 'offline'): nothing can go until it is back. */
  offline?: boolean;
}

/** Why the queue waits instead of draining, most binding first; null = it drains as soon as the turn is free. */
export const holdReason = (input: QueueHoldInput): QueueHold | null => {
  if (input.held === 'stopped' || input.held === 'restored') return input.held;
  if (input.offline) return 'offline';
  if (input.failed) return 'failed';
  if (input.planning) return 'plan_pages';
  if (input.held === 'elsewhere') return 'elsewhere';
  if (input.doc?.gate && input.doc.gate.status === 'open') return 'gate';
  if (openQuestion(input.doc, input.pending)) return 'question';
  return null;
};

/**
 * What "Send now" does with a note right now (ag-queue). One rule for the button's words ("Add to this" exactly when it
 * is 'steer') and for useStudio.sendNow, so they never drift:
 * - 'wait_online': the device is offline; the note goes first, by itself, once it is back (nothing steers or stops);
 * - 'send': the turn is free; it goes now;
 * - 'steer': it joins the Director's running step (steering on, text only, short enough for a step);
 * - 'next': steering is on but the note is too long for a step (STEER_LIMITS.noteChars): it goes first, as its own
 *   message, once the step ends; the Director is never stopped for it;
 * - 'stop_then_send': the Director stops, then it goes (D2: steering off, or a note with photos);
 * - 'after_plan': a plan_pages run holds the turn (never stopped from here); it goes first once the plan is in.
 */
export type SendNowAction = 'wait_online' | 'send' | 'steer' | 'next' | 'stop_then_send' | 'after_plan';

export interface SendNowContext {
  /** The device says it is offline (components/ds/useOnline.ts reason 'offline'). */
  offline: boolean;
  /** A message is in flight or the server's turn lock is (or may be) held. */
  locked: boolean;
  /** A director turn is running (a message, not a plan_pages run). */
  busy: boolean;
  /** Steering is on and wired (caps.liveAgent.steer and a steer call). */
  steer: boolean;
}

export const sendNowAction = (note: Pick<QueuedNote, 'text' | 'inboxPaths'>, ctx: SendNowContext): SendNowAction => {
  if (ctx.offline) return 'wait_online';
  if (!ctx.locked) return 'send';
  // A steer carries text only: a note with photos stops the Director instead.
  if (ctx.busy && ctx.steer && !note.inboxPaths?.length) return note.text.length > STEER_LIMITS.noteChars ? 'next' : 'steer';
  return ctx.busy ? 'stop_then_send' : 'after_plan';
};

/** The one-tap way out of a hold, shown beside its line. */
export type QueueHoldAction = 'send_anyway' | 'send' | 'retry';

/** The visible line for the queue's state (never silent). `retriesLeft` false = BUSY retries are used up. */
export const holdLine = (hold: QueueHold | null, count: number, opts: { retriesLeft?: boolean } = {}): { text: string; action?: QueueHoldAction; clear?: boolean } => {
  const notes = count === 1 ? '1 note is' : `${count} notes are`;
  switch (hold) {
    case 'stopped':
      return { text: `Stopped. ${notes} waiting.`, action: 'send', clear: true };
    case 'restored':
      return { text: `${count === 1 ? '1 note was' : `${count} notes were`} waiting.`, action: 'send', clear: true };
    case 'failed':
      return { text: 'Your last message didn’t go. Try again or dismiss it first, or', action: 'send_anyway' };
    case 'plan_pages':
      return { text: 'Planning the pages — these go once the plan is in.' };
    case 'offline':
      return { text: 'You’re offline. These go when you’re back online.' };
    case 'elsewhere':
      return opts.retriesLeft === false
        ? { text: 'Still busy in another tab or on another device.', action: 'retry', clear: true }
        : { text: 'The director is busy in another tab or on another device. Trying again shortly.', action: 'retry', clear: true };
    // One string for an unanswered options card and an open spend gate (plan §3 A1).
    case 'gate':
    case 'question':
      return { text: 'Answer the question above first, or', action: 'send_anyway' };
    default:
      return { text: 'The director reads these when it finishes this step.' };
  }
};

// ── Saved per project (sessionStorage) ───────────────────────────────────────

export const QUEUE_STORAGE_PREFIX = 'comicstudio.queue.v1.';
/** Size guard for one stored queue (text only; photos are paths). */
const MAX_STORED_CHARS = 700_000;
const MAX_FOCUS_IDS = 80;

const strings = (v: unknown, max: number): string[] | undefined => {
  if (!Array.isArray(v)) return undefined;
  const out = v.filter((s): s is string => typeof s === 'string' && s.length > 0 && s.length <= 512).slice(0, max);
  return out.length ? out : undefined;
};

const targetOf = (v: unknown): AttachmentTarget => {
  if (!v || typeof v !== 'object') return null;
  const t = v as { kind?: unknown; id?: unknown; name?: unknown; castKind?: unknown };
  if (t.kind === 'new_character' && typeof t.name === 'string' && t.name.trim()) {
    const castKind = CAST_KINDS.find((k) => k === t.castKind);
    return { kind: 'new_character', name: t.name.trim().slice(0, 80), ...(castKind ? { castKind } : {}) };
  }
  if ((t.kind === 'character' || t.kind === 'place') && typeof t.id === 'string' && t.id) return { kind: t.kind, id: t.id };
  if (t.kind === 'style') return { kind: 'style' };
  return null;
};

const focusOf = (v: unknown): StudioFocus | undefined => {
  if (!v || typeof v !== 'object') return undefined;
  const f = v as Record<string, unknown>;
  const surface = f.surface === 'board' || f.surface === 'page_editor' || f.surface === 'reader' || f.surface === 'timeline' ? f.surface : undefined;
  const out: StudioFocus = {
    ...(typeof f.pageId === 'string' && f.pageId ? { pageId: f.pageId } : {}),
    ...(strings(f.lineIds, MAX_FOCUS_IDS) ? { lineIds: strings(f.lineIds, MAX_FOCUS_IDS) } : {}),
    ...(typeof f.panelN === 'number' && Number.isInteger(f.panelN) && f.panelN >= 0 ? { panelN: f.panelN } : {}),
    ...(strings(f.panelIds, MAX_FOCUS_IDS) ? { panelIds: strings(f.panelIds, MAX_FOCUS_IDS) } : {}),
    ...(strings(f.layerIds, MAX_FOCUS_IDS) ? { layerIds: strings(f.layerIds, MAX_FOCUS_IDS) } : {}),
    ...(surface ? { surface } : {})
  };
  return Object.keys(out).length ? out : undefined;
};

/** A stored note as a valid QueuedNote, or null (anything malformed is dropped on read, never trusted). */
export const sanitizeNote = (raw: unknown): QueuedNote | null => {
  if (!raw || typeof raw !== 'object') return null;
  const n = raw as Record<string, unknown>;
  if (typeof n.id !== 'string' || !n.id || n.id.length > 80) return null;
  const text = clean(n.text).slice(0, QUEUE_NOTE_MAX_CHARS);
  const inboxPaths = strings(n.inboxPaths, QUEUE_LIMITS.inboxPaths);
  if (!text && !inboxPaths) return null;
  const targets = inboxPaths && Array.isArray(n.attachmentTargets) ? inboxPaths.map((_, i) => targetOf((n.attachmentTargets as unknown[])[i])) : undefined;
  const focus = focusOf(n.focus);
  return {
    id: n.id,
    text,
    ...(inboxPaths ? { inboxPaths } : {}),
    ...(targets && targets.some(Boolean) ? { attachmentTargets: targets } : {}),
    ...(focus ? { focus } : {}),
    ...(n.asTyped === true ? { asTyped: true as const } : {}),
    at: typeof n.at === 'number' && Number.isFinite(n.at) ? n.at : 0
  };
};

const storage = (): Storage | null => {
  try {
    return typeof window !== 'undefined' && window.sessionStorage ? window.sessionStorage : null;
  } catch {
    return null;
  }
};

/** The notes saved for this project in this tab (empty when none, unreadable or storage is blocked). */
export const readStoredQueue = (projectId: string): QueuedNote[] => {
  if (!projectId) return [];
  try {
    const raw = storage()?.getItem(QUEUE_STORAGE_PREFIX + projectId);
    if (!raw || raw.length > MAX_STORED_CHARS) return [];
    const parsed = JSON.parse(raw) as { v?: unknown; notes?: unknown; splitPhotos?: boolean };
    if (!parsed || parsed.v !== 1 || !Array.isArray(parsed.notes)) return [];
    const seen = new Set<string>();
    const out: QueuedNote[] = [];
    let accepted = 0;
    const storedLimit = parsed.splitPhotos === true ? QUEUE_LIMITS.notes * 2 : QUEUE_LIMITS.notes;
    for (const item of parsed.notes) {
      const note = sanitizeNote(item);
      if (!note || seen.has(note.id)) continue;
      seen.add(note.id);
      out.push(note);
      // The previous version saved up to twelve photos on one held note. Keep the surplus and
      // its assignments in a following held note so reopening a project never drops photos.
      if (Array.isArray(item?.inboxPaths) && item.inboxPaths.length > QUEUE_LIMITS.inboxPaths) {
        const continuation = sanitizeNote({
          ...item, id: `photos-${accepted}-${note.id.slice(0, 60)}`, text: '',
          inboxPaths: item.inboxPaths.slice(QUEUE_LIMITS.inboxPaths, 12),
          attachmentTargets: Array.isArray(item.attachmentTargets) ? item.attachmentTargets.slice(QUEUE_LIMITS.inboxPaths, 12) : undefined
        });
        if (continuation && !seen.has(continuation.id)) { seen.add(continuation.id); out.push(continuation); }
      }
      if (++accepted >= storedLimit) break;
    }
    return out;
  } catch {
    return [];
  }
};

/** Save (or, when empty, forget) this project's queue. Fails quietly: the notes on screen are the source of truth. */
export const writeStoredQueue = (projectId: string, notes: readonly QueuedNote[]): void => {
  if (!projectId) return;
  try {
    const store = storage();
    if (!store) return;
    const key = QUEUE_STORAGE_PREFIX + projectId;
    if (!notes.length) {
      store.removeItem(key);
      return;
    }
    const raw = JSON.stringify({ v: 1, notes, ...(notes.length > QUEUE_LIMITS.notes ? { splitPhotos: true } : {}) });
    if (raw.length > MAX_STORED_CHARS) return;
    store.setItem(key, raw);
  } catch {
    /* private mode or a full quota: the queue still works for this page */
  }
};
