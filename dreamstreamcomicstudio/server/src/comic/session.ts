// In-process studio sessions for Comic Studio (v4).
//
// One StudioSession per open project holds the authoritative ComicDoc in memory. Every
// change goes through commit(ops): the same pure applyOps the client runs, a rev bump,
// an `ops` event to every subscribed stream, and a debounced save (≤500 ms after the
// first unsaved change, never postponed by later commits). flush() persists right away
// and is awaited at the end of every request. A failed save is logged and retried — it
// never throws into a director turn or a render.
//
// Sessions are cached per project and verified against the requesting user on every
// lookup (a session is never handed to anyone but its owner). They are evicted after
// 20 idle minutes with no subscribers, no running turn and no running jobs; all timers
// are unref'd so an idle backend can sleep. See docs/features/comic-studio-v4.md §4.
//
// v5 (contract §12.4): every commit carries its origin/label on the ops event; a commit that
// evicted archived versions (cap 300) is followed by an info notice — never silent
// (decisions-final #8); composer uploads older than 24 h are pruned from the ref inbox on load
// and by the sweeper; a user/director edit that would grow the doc past DOC_LIMITS.docBytesMax
// is refused with 409 LIMIT (server work — renders, spend, messages — always lands).

import { respectUserSet, type UserSetTurn } from './direct/userSet.js';
import { undoOfCommit } from '../../../shared/comic/undo.js';
import { randomUUID } from 'node:crypto';
import { applyOps, type DocOp } from '../../../shared/comic/ops.js';
import { HELLO_DRAFTS_MAX, STEER_LIMITS, type OpsOrigin, type StudioEvent, type StudioFocus, type StudioLive } from '../../../shared/comic/events.js';
import { DOC_LIMITS as SHARED_DOC_LIMITS, MAX_ARCHIVE } from '../../../shared/comic/limits.js';
import { REF_LIMITS } from '../../../shared/comic/refs.js';
import {
  CHARACTER_LOOK_KEYS,
  archiveOf,
  collectAssetPaths,
  coverCastOf,
  findPage,
  isPageStale,
  legacyPlanInputHashOf,
  legacySpecHashFor,
  mapAssetRefs,
  newId,
  planInputHashOf,
  refInboxOf,
  specHashFor,
  type AssetRef,
  type ComicDoc,
  type DirectorDraft,
  type RenderState,
  type RenderTarget
} from '../../../shared/comic/doc.js';
import { canServeToOwner } from '../../../shared/comic/safety.js';
import { bookOfferStands } from '../../../shared/comic/finish.js';
import { gateClosedFor, gateStampOps } from '../../../shared/comic/settle.js';
import { logger } from '../lib/logger.js';
import { isLibraryPath, isPublicationPath, isQuarantinePath } from './storagePaths.js';
import { interruptedTurnOps } from './resumeTurn.js';
import { StudioError, type AssetStore, type DocStore, type PlanningNow, type ProjectRowSummary, type StudioErrorCode, type StudioEventListener, type StudioSessionApi } from './types.js';
// --- history (versions plan §4.1; H0 seam: no-op hooks until H2) ---
import { createHistoryHooks, type HistoryHooks } from './history/hooks.js';

/**
 * Hard size limits on a document. Every source of new entities (client patches, director
 * tools, the writer's new cast) funnels through commit(), so the caps live here: one user
 * must never be able to grow an in-memory session until the shared backend runs out of heap.
 */
export const DOC_LIMITS = {
  ...SHARED_DOC_LIMITS,
  /** Legacy alias (= refsPerCharacter). Ref caps are per owner now: REF_LIMITS.character / .place. */
  refsPerEntity: SHARED_DOC_LIMITS.refsPerCharacter
} as const;

/** Ref cap for a character or place patch that sets `refs` wholesale (shared REF_LIMITS, same as capFor). */
const refCapFor = (op: 'character' | 'place'): number => (op === 'character' ? REF_LIMITS.character : REF_LIMITS.place);

/** Drop ops that would create entities past DOC_LIMITS (edits to existing ones always pass). */
export function enforceDocLimits(doc: ComicDoc, ops: DocOp[]): DocOp[] {
  const cast = new Set(doc.cast.map((c) => c.id));
  const places = new Set(doc.places.map((p) => p.id));
  // Running set of line ids per panel, so deletes earlier in the same batch make room for
  // adds later in it (e.g. edit_panel_text replaces a full panel with N deletes then N adds).
  const panelLines = new Map<string, Set<string>>();
  const linesOf = (pageId: string, panelId: string): Set<string> | null => {
    const key = `${pageId}\u0000${panelId}`;
    let set = panelLines.get(key);
    if (!set) {
      const panel = doc.pages.find((p) => p.id === pageId)?.panels.find((p) => p.id === panelId);
      if (!panel) return null;
      set = new Set(panel.lines.map((l) => l.id));
      panelLines.set(key, set);
    }
    return set;
  };
  const out: DocOp[] = [];
  let dropped = 0;
  for (const op of ops) {
    if (op.op === 'character' && !cast.has(op.id)) {
      if (cast.size >= DOC_LIMITS.cast) { dropped += 1; continue; }
      cast.add(op.id);
    } else if (op.op === 'place' && !places.has(op.id)) {
      if (places.size >= DOC_LIMITS.places) { dropped += 1; continue; }
      places.add(op.id);
    } else if (op.op === 'character_remove') {
      cast.delete(op.id);
    } else if (op.op === 'place_remove') {
      places.delete(op.id);
    } else if (op.op === 'line') {
      const lines = linesOf(op.pageId, op.panelId);
      if (lines) {
        if (op.patch === null) {
          lines.delete(op.id);
        } else if (!lines.has(op.id)) {
          if (lines.size >= DOC_LIMITS.linesPerPanel) { dropped += 1; continue; }
          lines.add(op.id);
        }
      }
    }
    if ((op.op === 'character' || op.op === 'place') && Array.isArray(op.patch.refs) && op.patch.refs.length > refCapFor(op.op)) {
      out.push({ ...op, patch: { ...op.patch, refs: op.patch.refs.slice(0, refCapFor(op.op)) } } as DocOp);
      continue;
    }
    out.push(op);
  }
  if (dropped) logger.warn('comic_doc_limits_dropped_ops', { dropped, cast: cast.size, places: places.size });
  return out;
}

/** Debounce window for persistence after a commit. */
export const SAVE_DEBOUNCE_MS = 500;
/** A render stuck in queued/rendering longer than this (and not running here) was interrupted. */
export const INTERRUPTED_RENDER_MS = 3 * 60_000;
/** An open spend gate older than this is declined automatically. */
export const GATE_EXPIRY_MS = 24 * 60 * 60_000;
/** Idle sessions (no subscribers, turns or jobs) are dropped after this long. */
export const SESSION_IDLE_MS = 20 * 60_000;
export const INTERRUPTED_RENDER_ERROR = 'Interrupted — tap retry.';

const SWEEP_INTERVAL_MS = 60_000;
/** Composer uploads that were never sent or assigned are dropped from the inbox after this long. */
export const REF_INBOX_TTL_MS = REF_LIMITS.inboxTtlMs;
/** Re-measure the serialized doc at least every N commits (between, op sizes are added). */
const DOC_BYTES_REMEASURE_EVERY = 25;
/** Backoff for retrying a failed save when nothing else triggers one. */
const SAVE_RETRY_DELAYS_MS = [5_000, 20_000, 60_000];
/** The most of one in-flight reply the session keeps for a late attach (the tail, as the client's mirror keeps it). */
export const REPLY_DRAFT_MAX_CHARS = 32_000;

// ── Helpers ──────────────────────────────────────────────────────────────────

/** Listing summary mirrored onto the projects row on every save. */
export const projectSummary = (doc: ComicDoc): ProjectRowSummary => {
  const firstReady = [...doc.pages]
    .sort((a, b) => a.n - b.n)
    .find((p) => p.render.status === 'ready' && p.render.asset?.path);
  const coverPath = doc.cover.render.asset?.path || firstReady?.render.asset?.path;
  return {
    title: doc.brief.title || 'Untitled comic',
    ...(coverPath ? { coverPath } : {}),
    ...(doc.brief.logline ? { logline: doc.brief.logline } : {})
  };
};

/** Every render state in the doc with the target that addresses it. */
export const listRenderTargets = (doc: ComicDoc): { target: RenderTarget; render: RenderState }[] => {
  const out: { target: RenderTarget; render: RenderState }[] = [];
  doc.style.options.forEach((o) => out.push({ target: { kind: 'style_option', id: o.id }, render: o.render }));
  doc.cast.forEach((c) => out.push({ target: { kind: 'sheet', id: c.id }, render: c.sheet }));
  doc.places.forEach((p) => out.push({ target: { kind: 'place', id: p.id }, render: p.sheet }));
  doc.pages.forEach((p) => out.push({ target: { kind: 'page', id: p.id }, render: p.render }));
  out.push({ target: { kind: 'cover' }, render: doc.cover.render });
  return out;
};

// ── Back-compat F1: legacy spec hashes, accepted once per load ───────────────
//
// Spec hashes are canonical now (stableStringify: key order never matters). A render stamped before that carries
// JSON.stringify of its tuple in the in-memory key order of the session that drew it, which a jsonb save/reload
// reorders. At load, for every render whose stored hash is not the canonical one, the legacy hash is recomputed over
// a few key-order variants of the doc (each look as loaded or in the writer's order; for in_art pages the line
// field order too). A match proves the spec did not change: a server-only render patch writes the canonical hash
// (the current one and every history version that matches). No match leaves the render stale, honestly — a real
// edit (an action, a look, a line) matches no variant. The writer-input hash (planInputHash) is migrated the same
// way. The investigation's corpus probe recovered 9/9 stored hashes with at most 15 variants and 0 false matches
// after a real edit.

/** At most this many key-order variants are tried per target (and for the plan input hash), once per load. */
export const LEGACY_HASH_MAX_VARIANTS = 64;
/** Every combination of looks (2^n) is tried when at most this many differ from the writer's order; beyond it only
 *  "all as loaded", "all in the writer's order" and each look alone are tried. */
const LEGACY_LOOK_FLIPS = 6;
/** Line field orders the studio has written (writer: id first; the director tools: id last; the type's order). */
const LEGACY_LINE_ORDERS: readonly (readonly string[])[] = [
  ['id', 'kind', 'text', 'speakerId'],
  ['kind', 'text', 'speakerId', 'id'],
  ['id', 'kind', 'speakerId', 'text']
];
/** Brief field orders: a new doc's {title, notes} then the fields as the sanitizer adds them; the type's order. */
const LEGACY_BRIEF_ORDERS: readonly (readonly string[])[] = [
  ['title', 'notes', 'logline', 'premise', 'genre', 'tone', 'audience', 'setting', 'themes'],
  ['title', 'logline', 'premise', 'genre', 'tone', 'audience', 'setting', 'themes', 'notes']
];

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** The object with `order`'s keys first (those it has), then its other keys in their own order. */
const withKeyOrder = <T>(value: T, order: readonly string[]): T => {
  if (!isRecord(value)) return value;
  const out: Record<string, unknown> = {};
  for (const k of order) if (Object.prototype.hasOwnProperty.call(value, k)) out[k] = value[k];
  for (const k of Object.keys(value)) if (!Object.prototype.hasOwnProperty.call(out, k)) out[k] = value[k];
  return out as T;
};
const sameKeyOrder = (a: unknown, b: unknown): boolean =>
  isRecord(a) && isRecord(b) ? Object.keys(a).join('\u0000') === Object.keys(b).join('\u0000') : true;

/**
 * Sets of cast ids whose look is put in the writer's order, in tiers of likelihood: [none, all] first (a doc loaded
 * as it was saved, or a whole drawing session's looks in the writer's order), then each look alone, then the other
 * combinations by size (only while at most LEGACY_LOOK_FLIPS looks differ). Callers try a tier for EVERY outer order
 * (brief or line field order) before the next tier, so the likely variants are never crowded out by the bound.
 */
const lookFlipTiers = (doc: ComicDoc, castIds: readonly string[]): Set<string>[][] => {
  const ids = [...new Set(castIds)].filter((id) => {
    const c = doc.cast.find((x) => x.id === id);
    return !!c && !sameKeyOrder(c.look, withKeyOrder(c.look, CHARACTER_LOOK_KEYS));
  });
  if (!ids.length) return [[new Set()]];
  const tiers: Set<string>[][] = [[new Set(), new Set(ids)]];
  if (ids.length === 1) return tiers;
  tiers.push(ids.map((id) => new Set([id])));
  if (ids.length > LEGACY_LOOK_FLIPS) return tiers;
  const rest: Set<string>[] = [];
  const full = (1 << ids.length) - 1;
  for (let mask = 1; mask < full; mask += 1) {
    const flip = new Set(ids.filter((_, i) => mask & (1 << i)));
    if (flip.size > 1) rest.push(flip);
  }
  tiers.push(rest.sort((a, b) => a.size - b.size));
  return tiers;
};

/** Every (outer order, flip set) pair, tier by tier across all outer orders, at most LEGACY_HASH_MAX_VARIANTS. */
function* boundedVariants<O>(outers: readonly O[], tiers: Set<string>[][]): Generator<[O, Set<string>]> {
  let n = 0;
  for (const tier of tiers) {
    for (const outer of outers) {
      for (const flip of tier) {
        if (n >= LEGACY_HASH_MAX_VARIANTS) return;
        n += 1;
        yield [outer, flip];
      }
    }
  }
}

/** The doc with the chosen looks in the writer's order, and (for one page) its lines in a given field order. */
const variantDoc = (doc: ComicDoc, flip: Set<string>, lines?: { pageId: string; order: readonly string[] }, briefOrder?: readonly string[]): ComicDoc => ({
  ...doc,
  ...(briefOrder ? { brief: withKeyOrder(doc.brief, briefOrder) } : {}),
  cast: flip.size ? doc.cast.map((c) => (flip.has(c.id) ? { ...c, look: withKeyOrder(c.look, CHARACTER_LOOK_KEYS) } : c)) : doc.cast,
  pages: lines
    ? doc.pages.map((p) =>
        p.id === lines.pageId ? { ...p, panels: p.panels.map((panel) => ({ ...panel, lines: panel.lines.map((l) => withKeyOrder(l, lines.order)) })) } : p
      )
    : doc.pages
});

/** Every key-order variant to try for a target, as loaded first, most likely first, at most LEGACY_HASH_MAX_VARIANTS. */
function* targetVariants(doc: ComicDoc, target: RenderTarget): Generator<ComicDoc> {
  let castIds: string[] = [];
  let lineOrders: (readonly string[] | undefined)[] = [undefined];
  if (target.kind === 'page') {
    const page = findPage(doc, target.id);
    if (!page) return;
    castIds = page.panels.flatMap((p) => p.castIds);
    if (doc.format.lettering === 'in_art' && page.panels.some((p) => p.lines.length)) lineOrders = [undefined, ...LEGACY_LINE_ORDERS];
  } else if (target.kind === 'sheet') castIds = [target.id];
  else if (target.kind === 'cover') castIds = coverCastOf(doc).map((c) => c.id);
  for (const [order, flip] of boundedVariants(lineOrders, lookFlipTiers(doc, castIds))) {
    yield variantDoc(doc, flip, order && target.kind === 'page' ? { pageId: target.id, order } : undefined);
  }
}

/**
 * Back-compat F1: render patches that re-stamp legacy (pre-canonical) spec hashes whose spec is unchanged. Pure.
 * Targets already canonical cost one hash each; only non-canonical ones are searched.
 */
export const legacySpecHashOps = (doc: ComicDoc): DocOp[] => {
  const ops: DocOp[] = [];
  for (const { target, render } of listRenderTargets(doc)) {
    if (target.kind === 'style_option') continue;
    const stored = [render.specHash, ...render.history.map((v) => v.specHash)].filter((h): h is string => typeof h === 'string' && !!h);
    if (!stored.length) continue;
    const canonical = specHashFor(doc, target);
    if (!canonical) continue;
    const wanted = new Set(stored.filter((h) => h !== canonical));
    if (!wanted.size) continue;
    const matched = new Set<string>();
    for (const variant of targetVariants(doc, target)) {
      const legacy = legacySpecHashFor(variant, target);
      if (legacy && wanted.has(legacy)) {
        matched.add(legacy);
        if (matched.size === wanted.size) break;
      }
    }
    if (!matched.size) continue;
    const patch: Partial<RenderState> = {};
    if (render.specHash && matched.has(render.specHash)) patch.specHash = canonical;
    if (render.history.some((v) => v.specHash && matched.has(v.specHash))) {
      patch.history = render.history.map((v) => (v.specHash && matched.has(v.specHash) ? { ...v, specHash: canonical } : v));
    }
    ops.push({ op: 'render', target, patch });
  }
  const plan = doc.planInputHash;
  if (plan) {
    const canonical = planInputHashOf(doc);
    if (plan !== canonical && legacyPlanMatches(doc, plan)) ops.push({ op: 'plan_input_hash', hash: canonical });
  }
  return ops;
};

/** Whether a stored pre-F1 planInputHash matches this doc under some key-order variant (bounded, most likely first). */
const legacyPlanMatches = (doc: ComicDoc, stored: string): boolean => {
  const briefOrders: (readonly string[] | undefined)[] = [undefined, ...LEGACY_BRIEF_ORDERS];
  for (const [briefOrder, flip] of boundedVariants(briefOrders, lookFlipTiers(doc, doc.cast.map((c) => c.id)))) {
    if (legacyPlanInputHashOf(variantDoc(doc, flip, undefined, briefOrder)) === stored) return true;
  }
  return false;
};

/**
 * Ops that repair a freshly loaded doc: renders left queued/rendering by a previous
 * process (or for longer than INTERRUPTED_RENDER_MS) become failed so the user can
 * retry, an open gate older than a day is declined, and spec hashes stamped before the
 * canonical serialisation are re-stamped when their spec is unchanged (back-compat F1).
 */
// A planning draft is fenced by its owner, not a long clock. claimDirectorDraft stamps the process that runs it
// (ownerBoot), and the session that plans it holds it while it runs (StudioSession.holdDirectorDraft: an in-memory flag,
// no timer, no save, no request). A planning draft is abandoned when another boot owns it (a restart or a deploy ended
// that process), or when this process owns it but no session here is running it (a reload after a failed save): both
// are interrupted at once, on load and by the sweeper, so a restart no longer locks the comic. The 15-minute lease stays
// only as the backstop for a draft claimed before owners existed (an overlapping rollout of the release that added them),
// and it still outlasts the planning deadline, so such a draft never grants a second paid run.
export const DIRECTOR_DRAFT_LEASE_MS = 15 * 60_000;
/** This process (one per boot): the owner a draft it claims carries. */
export const PROCESS_BOOT_ID: string = randomUUID();

/**
 * A 'planning' draft nothing runs any more: older than the lease, owned by another boot, or owned by this process and not
 * running in this session (`runningHere`: StudioSession.directorDraftRunning; a freshly loaded doc runs nothing).
 */
export const draftAbandoned = (draft: DirectorDraft | undefined, now: number, runningHere = false): boolean => {
  if (draft?.status !== 'planning') return false;
  if (now - (draft.startedAt ?? 0) >= DIRECTOR_DRAFT_LEASE_MS) return true;
  if (!draft.ownerBoot) return false;
  return draft.ownerBoot !== PROCESS_BOOT_ID || !runningHere;
};

/** The op that marks an abandoned draft interrupted (its idea kept; the owner goes with the run). */
const interruptDraftOp = (draft: DirectorDraft): DocOp => {
  const { ownerBoot: _owner, ...rest } = draft;
  return { op: 'director_draft', draft: { ...rest, status: 'interrupted' } };
};

/** The line a plan of work paused by a restart leaves in the conversation. */
export const WORK_PLAN_RESTART_TEXT =
  'I stopped when the studio restarted. What is already drawn is kept. Tap Resume to carry on.';

/** The line beside an offer whose card was not up when the studio restarted (recoveryOps). */
export const WORK_PLAN_CARD_AGAIN_TEXT = 'Here is your book. Nothing is spent until you approve.';

export const recoveryOps = (doc: ComicDoc, opts: { now: number; allInFlight: boolean }): DocOp[] => {
  const ops: DocOp[] = [];
  if (draftAbandoned(doc.directorDraft, opts.now) && doc.directorDraft) ops.push(interruptDraftOp(doc.directorDraft));
  // Handmade Books: a read whose lease ran out was interrupted (its finished pages stay; "Pick up where it stopped"
  // reads only the rest). A live lease may belong to another process finishing the read, so it is left alone.
  if (doc.handmade?.status === 'reading' && (doc.handmade.read?.leaseUntil ?? 0) <= opts.now) {
    ops.push({ op: 'handmade_status', status: 'interrupted', read: null });
  }
  // Your drawings lead: a style read whose lease ran out failed (the card offers Read again). It is never re-run here and
  // never billed twice: an unfinished call settled nothing. A live lease may be another process finishing it.
  const profile = doc.style.profile;
  if (profile?.status === 'reading' && (profile.leaseUntil ?? 0) <= opts.now) {
    const { leaseUntil: _lease, ...rest } = profile;
    ops.push({ op: 'style_profile', fps: [], profile: { ...rest, status: 'failed' } });
  }
  // Table read: a recording whose lease ran out ended (its recorded lines stay; the sheet offers the rest again, priced).
  // Never re-run here: an unfinished line settled nothing.
  for (const [lang, edition] of Object.entries(doc.tableRead?.editions ?? {})) {
    if (edition.run && edition.run.leaseUntil <= opts.now) ops.push({ op: 'table_read', patch: { lang, run: null } });
  }
  for (const { target, render } of listRenderTargets(doc)) {
    if (render.status !== 'queued' && render.status !== 'rendering') continue;
    const age = opts.now - (render.updatedAt || 0);
    if (!opts.allInFlight && age < INTERRUPTED_RENDER_MS) continue;
    ops.push({ op: 'render', target, patch: { status: 'failed', error: INTERRUPTED_RENDER_ERROR, updatedAt: opts.now } });
  }
  // A plan of work still running when the comic loads afresh (a restart): nothing carries it on, so it waits, paused,
  // with Resume and End plan on its card (a restart never resumes spend by itself). One line says why, as part of the
  // run (runAt: its approval), so it settles no question asked since.
  if (opts.allInFlight && doc.workPlan?.status === 'running') {
    const plan = doc.workPlan;
    const steps = plan.steps.map((s) => (s.status === 'running' ? { ...s, status: 'todo' as const } : s));
    ops.push({ op: 'work_plan', plan: { ...plan, status: 'paused', steps, stop: { reason: 'stopped', at: opts.now } } });
    ops.push({ op: 'message', msg: { id: newId('msg'), role: 'assistant', text: WORK_PLAN_RESTART_TEXT, at: opts.now, ...(typeof plan.approvedAt === 'number' ? { runAt: plan.approvedAt } : {}) } });
  }
  // An offer whose card never came up: the studio restarted between pricing the book and showing it (offerAfterPages). The
  // card is put up now, so the comic never waits for an Approve nobody can see.
  const offer = doc.workPlan;
  if (opts.allInFlight && offer && bookOfferStands(doc) && !doc.conversation.some((m) => m.cards?.some((c) => c.type === 'work_plan' && c.planId === offer.id))) {
    ops.push({
      op: 'message',
      msg: { id: newId('msg'), role: 'assistant', text: WORK_PLAN_CARD_AGAIN_TEXT, at: opts.now, cards: [{ type: 'work_plan', id: offer.cardId ?? newId('card'), planId: offer.id, kind: offer.kind, steps: offer.steps }] }
    });
  }
  // A Director turn still 'running' died with the process (RES-1): it becomes 'failed' with one line and a Try again that
  // continues it (resumeTurn.ts). What it did is in the comic already; nothing restarts by itself.
  if (opts.allInFlight) ops.push(...interruptedTurnOps(doc, opts.now));
  if (doc.gate && doc.gate.status === 'open' && opts.now - (doc.gate.createdAt || 0) > GATE_EXPIRY_MS) {
    ops.push({ op: 'gate', gate: { ...doc.gate, status: 'declined' } });
    // Settled cards: the card says the approval lapsed ("Closed after a day"), never the creator's "Not now".
    ops.push(...gateStampOps(doc, doc.gate.id, gateClosedFor(doc.gate, 'expired', 'system', opts.now)));
  }
  // A comic drawn to the end has settled on its pages: the plan kept behind them goes (it is only weight then).
  if (doc.keptPlan && doc.pages.length && doc.pages.every((p) => p.render.status === 'ready' && !!p.render.asset && !isPageStale(doc, p))) {
    ops.push({ op: 'kept_plan', plan: null });
  }
  try {
    ops.push(...legacySpecHashOps(doc));
  } catch (err) {
    // Never block a load: without the migration a legacy page just reads "Out of date" (and costs nothing).
    logger.warn('comic_legacy_hash_failed', { message: (err as Error)?.message });
  }
  return ops;
};

/** `ref_remove` ops for composer-inbox uploads older than REF_INBOX_TTL_MS (the storage GC removes the files). */
export const pruneRefInboxOps = (doc: ComicDoc, now: number): DocOp[] =>
  refInboxOf(doc)
    .filter((r) => r?.path && typeof r.at === 'number' && now - r.at > REF_INBOX_TTL_MS)
    .map((r): DocOp => ({ op: 'ref_remove', owner: { kind: 'inbox' }, path: r.path }));

/**
 * Archive paths a commit evicted (§5.3.1 step 5): gone from the archive AND referenced nowhere
 * else afterwards (a version restored out of the archive is not an eviction).
 */
export const evictedArchivePaths = (before: ComicDoc, after: ComicDoc): string[] => {
  const prev = archiveOf(before);
  const next = archiveOf(after);
  if (next === prev || next.length < MAX_ARCHIVE) return [];
  const kept = new Set(next.map((a) => a.path));
  const gone = prev.filter((a) => !kept.has(a.path)).map((a) => a.path);
  if (!gone.length) return [];
  const used = new Set(collectAssetPaths(after));
  return [...new Set(gone.filter((p) => !used.has(p)))];
};

/** The info notice for an archive eviction (never silent — decisions-final #8). `history`: Comic History is
 *  recording, so the removed versions are still in History (said only when true). */
export const archiveEvictionNotice = (count: number, now: number, opts: { history?: boolean } = {}) => {
  const text = `Version archive is full (${MAX_ARCHIVE}): removed ${count} oldest unstarred ${count === 1 ? 'version' : 'versions'} that nothing uses. Star a version to keep it forever.${
    opts.history ? ' History still keeps them.' : ''
  }`;
  return {
    op: 'message' as const,
    msg: { id: newId('msg'), role: 'assistant' as const, text, at: now, cards: [{ type: 'notice' as const, id: newId('card'), tone: 'info' as const, text }] }
  };
};

// ── Live agent (agent-editor plan §3 A2): the turn reservation, the steer inbox and the recent-commit ring ──

/** A note the creator sent while the director was working (POST /steer), waiting for the director's next round. */
export interface SteerNote {
  /** The user message it was committed as (marked `steered`). */
  msgId: string;
  text: string;
  focus?: StudioFocus;
  at: number;
  /** The safety screen's note for the director (an adapt verdict or an IP steer), said with the note. */
  safetyNote?: string;
}

/** Why the steer inbox takes no note right now: no director turn is reading it (NOT_RUNNING), or it is full (BUSY). */
export type SteerRefusal = Extract<StudioErrorCode, 'NOT_RUNNING' | 'BUSY'>;

/** One committed batch, as the recent-commit ring keeps it (A2): what the conflict guard (A3) reads after a turn's startRev. */
export interface RecentCommit {
  rev: number;
  origin?: OpsOrigin;
  ops: DocOp[];
  at: number;
}

/** Ring-buffer bound of recentCommits (plan §3 A2: last 300 commits, size-bounded). */
export const RECENT_COMMITS_MAX = 300;
/**
 * The ring's size bound: the serialized ops it may hold (≈ bytes of JSON). The newest commit is always kept, however
 * big; older ones leave first. recentCommitsComplete says when a gap means the ring no longer covers a turn.
 * LEAD TO CONFIRM: the plan says only "size-bounded"; 1 MB is a sixth of DOC_LIMITS.docBytesMax, held per cached
 * session (evicted after SESSION_IDLE_MS idle).
 */
export const RECENT_COMMITS_BYTES = 1_000_000;

/**
 * Message text longer than this is a pasted script: the stream route saves it as the source script instead of keeping
 * it in the conversation (routes/comic.ts prepareMessage). One number for the three places that must agree: that
 * threshold, the longest steer note (routes/comic.ts MAX_STEER_CHARS) and the longest text a "Send my note" chip says
 * (director.ts unreadSteerReply), so a note sent again is always an ordinary message, never a pasted script.
 */
export const LONG_MESSAGE_CHARS = STEER_LIMITS.noteChars;

/** Steer notes waiting for `session`'s running turn (empty for a session without an inbox, e.g. a test double). */
export const takeSteerOf = (session: StudioSessionApi): SteerNote[] =>
  session instanceof StudioSession ? session.takeSteer() : [];

/** Commits after `sinceRev` on `session` (empty for a session without the ring, e.g. a test double). */
export const recentCommitsOf = (session: StudioSessionApi, sinceRev: number): RecentCommit[] =>
  session instanceof StudioSession ? session.recentCommits(sinceRev) : [];

/**
 * A commit the studio made on its own that changes nothing a draft is planned from: the measure of the drawings in
 * Style (style/measure.ts, one job-origin style_profile op), which lands after the upload that started it has answered.
 */
const measureOnly = (c: RecentCommit): boolean => c.origin === 'job' && c.ops.length > 0 && c.ops.every((op) => op.op === 'style_profile');

/**
 * The revision a draft start's `expectedRev` stands for on `session` now: the live revision when every commit since it
 * was the drawings' measure (New comic's drawings, measured after their upload answered and the client read the comic),
 * else `expectedRev` unchanged, and a real change is refused as before. A session double: `expectedRev`.
 */
export const draftBaseRevOf = (session: StudioSessionApi, expectedRev: number): number =>
  session instanceof StudioSession ? session.draftBaseRev(expectedRev) : expectedRev;

/**
 * Open `session`'s steer inbox for a director turn (the director, right before its first model call). Returns the close,
 * which hands back the notes the turn never read (the director answers for them, never silently). A session double
 * has no inbox: nothing opens and the close returns [].
 */
export const openSteerOf = (session: StudioSessionApi): (() => SteerNote[]) =>
  session instanceof StudioSession ? session.openSteer() : () => [];

// ── Session ──────────────────────────────────────────────────────────────────

/**
 * Which abort controllers a Stop can reach, per session (routes/comic.ts opens and closes it per stream request; see
 * StopScope there). A queued render, a plan run and a translation capture the controller they started under, so every
 * message request swaps in a fresh one: `turns` are the controllers of director turns still in flight, `earlier` the
 * ones a later turn swapped out while work started under them may still run. Kept on the session so that stopping a
 * whole account (stopStudioWorkFor) reaches every one of them, not only the newest.
 */
export interface StopScope {
  /** Controllers of message requests whose director turn has not ended. */
  turns: Set<AbortController>;
  /** Controllers a later turn swapped out while work started under them may still run. */
  earlier: Set<AbortController>;
  /** Open stream requests. Each stays open until the work it started has settled, so at 0 nothing uses `earlier`. */
  open: number;
}

export interface StudioSessionOptions {
  projectId: string;
  userId: string;
  doc: ComicDoc;
  store: DocStore;
  saveDebounceMs?: number;
  now?: () => number;
  /** Comic History hooks (default: createHistoryHooks, a no-op until H2). */
  history?: HistoryHooks;
}

/** Run a history hook: a failure is logged and swallowed — it never reaches a save, a turn or a render (§4.1). */
const runHistoryHook = (projectId: string, hook: string, call: () => void | Promise<void>): Promise<void> | undefined => {
  const fail = (err: unknown) => logger.warn('comic_history_capture_failed', { projectId, hook, message: (err as Error)?.message });
  try {
    const out = call();
    if (out && typeof (out as Promise<void>).then === 'function') return (out as Promise<void>).then(undefined, fail);
  } catch (err) {
    fail(err);
  }
  return undefined;
};

export class StudioSession implements StudioSessionApi {
  readonly projectId: string;
  readonly userId: string;
  /** Comic History seam (versions plan §4.1). */
  readonly history: HistoryHooks;
  /** Every controller a Stop can reach (StopScope; routes/comic.ts keeps it, stopStudioWorkFor reads all of it). */
  readonly stopScope: StopScope = { turns: new Set(), earlier: new Set(), open: 0 };

  private current: ComicDoc;
  private readonly store: DocStore;
  private readonly listeners = new Set<StudioEventListener>();
  private controller = new AbortController();
  private readonly saveDebounceMs: number;
  private readonly now: () => number;

  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private saving: Promise<void> | null = null;
  /** Revision of the last doc the store accepted. */
  private savedRev: number;
  private saveFailures = 0;
  /** Set when a save failed with a terminal error (doc deleted / ownership lost); no more retries. */
  private gone = false;
  /** Serialized size estimate of the doc (exact on re-measure, op sizes added between). */
  private approxBytes = -1;
  private commitsSinceMeasure = 0;
  private warnedBytes = false;

  /** Turn mutex: the tail of the queue of exclusive work. */
  private lockTail: Promise<void> = Promise.resolve();
  private exclusiveDepth = 0;
  /** A message request that passed the BUSY check and has not reached the turn lock yet (reserveTurn, G19). */
  private reserved = false;
  /** The running director turn's steer inbox; null while no director turn reads it (POST /steer → NOT_RUNNING). */
  private steerInbox: SteerNote[] | null = null;
  /** Notes POST /steer is screening right now, each holding an inbox seat (holdSteerSeat). */
  private steerPending = 0;
  /** The last commits, oldest first (≤ RECENT_COMMITS_MAX entries, ≤ RECENT_COMMITS_BYTES of ops). */
  private readonly recent: { commit: RecentCommit; bytes: number }[] = [];
  private recentBytes = 0;
  /** Jobs/turns in flight (eviction guard). */
  private activeWork = 0;
  /** This session is running its claimed director draft (holdDirectorDraft). */
  private draftRunning = false;
  /** Stops the draft this session is running (its turn's abort), for shutdown (stopDirectorDraft). */
  private draftStop: (() => void) | null = null;
  /** Of those, the jobs the person started (renders, translations): `live.jobs`. Turns and upkeep are not counted. */
  private jobsInFlight = 0;
  /** Stream requests still running (their closing notice and save included): settling waits for them; `live` does not show them. */
  private requestsInFlight = 0;
  /** Attach streams waiting for the turn and every job to settle (whenSettled). */
  private readonly settleWaiters = new Set<() => void>();
  /**
   * The reply each running director turn has streamed so far (msgId → text; one turn holds the lock at a time), so an
   * attach that joins mid-reply starts it from its first word (replyDrafts, liveAttach `hello.drafts`). A reply leaves
   * when it commits with its text, and every one leaves when the turn lock is released.
   */
  private readonly replies = new Map<string, string>();
  private lastActiveAt: number;

  constructor(opts: StudioSessionOptions) {
    this.projectId = opts.projectId;
    this.userId = opts.userId;
    this.current = opts.doc;
    this.store = opts.store;
    this.saveDebounceMs = opts.saveDebounceMs ?? SAVE_DEBOUNCE_MS;
    this.now = opts.now || (() => Date.now());
    this.savedRev = opts.doc.rev;
    this.lastActiveAt = this.now();
    this.history = opts.history ?? createHistoryHooks({ projectId: opts.projectId, userId: opts.userId });
  }

  get doc(): ComicDoc {
    return this.current;
  }

  get abort(): AbortController {
    return this.controller;
  }

  /** True while a director turn (or other exclusive work) holds the turn lock, or a message request reserved it. */
  get turnRunning(): boolean {
    return this.exclusiveDepth > 0 || this.reserved;
  }

  get subscriberCount(): number {
    return this.listeners.size;
  }

  /** True when every committed revision has been persisted (a gone session never saves again, so nothing waits on it). */
  get persisted(): boolean {
    return this.gone || (this.savedRev >= this.current.rev && !this.saving);
  }

  /** True while a director turn or render is in flight (shutdown drain / eviction guard). */
  get busy(): boolean {
    return this.activeWork > 0 || this.exclusiveDepth > 0;
  }

  /**
   * What runs on this comic right now (GET /projects/:id `live`, fx-sleep): the turn lock, and the jobs in flight. A
   * tab with no stream of its own attaches while either is set, so work started elsewhere reaches it by stream.
   */
  get live(): StudioLive {
    return { turn: this.turnRunning, jobs: this.jobsInFlight, ...(this.planning ? { planning: true as const } : {}) };
  }

  /** The replies the running director turn is writing, as streamed so far (msgId → text), or undefined when none is. */
  get replyDrafts(): Record<string, string> | undefined {
    if (!this.replies.size) return undefined;
    return Object.fromEntries([...this.replies].slice(-HELLO_DRAFTS_MAX));
  }

  /** No turn, no job and no stream request runs (whenSettled). */
  private get settledNow(): boolean {
    return !this.turnRunning && this.jobsInFlight === 0 && this.requestsInFlight === 0;
  }

  /**
   * Resolves once no turn, no job and no stream request runs (at once when none does): a request's tail (the closing
   * allowance notice it commits after its renders) reaches an attach before its `done`. Upkeep (the variant backfill)
   * is not waited for. `signal`: the waiter leaves when it aborts (an attach whose browser went), so nothing is kept.
   */
  whenSettled(signal?: AbortSignal): Promise<void> {
    if (this.settledNow || signal?.aborted) return Promise.resolve();
    return new Promise<void>((resolve) => {
      const done = () => {
        this.settleWaiters.delete(done);
        signal?.removeEventListener('abort', done);
        resolve();
      };
      this.settleWaiters.add(done);
      signal?.addEventListener('abort', done, { once: true });
    });
  }

  /** Wake the attach streams once the turn, every job and every stream request are done. */
  private noteSettled(): void {
    if (!this.settledNow || !this.settleWaiters.size) return;
    const waiters = [...this.settleWaiters];
    this.settleWaiters.clear();
    for (const resolve of waiters) resolve();
  }

  /** True once a save failed terminally (the comic was deleted or ownership moved). */
  get isGone(): boolean {
    return this.gone;
  }

  /**
   * Apply ops atomically, bump rev, emit an `ops` event (with origin/label), schedule the save.
   * Throws StudioError LIMIT (409) only for a user/director edit that would push the doc past
   * DOC_LIMITS.docBytesMax; job commits (paid renders, spend, messages) always land.
   */
  commit(rawOps: DocOp[], opts?: { origin?: OpsOrigin; label?: string; undo?: true | { forward: DocOp[]; inverse: DocOp[]; note?: string } }): ComicDoc {
    if (!Array.isArray(rawOps) || !rawOps.length) return this.current;
    const ops = enforceDocLimits(this.current, opts?.origin === 'director' ? this.keepUserSet(rawOps) : rawOps);
    if (!ops.length) return this.current;
    const at = this.now();
    const before = this.current;
    // VIS-2: a change the person can undo although the server made it (a free action they started, a directed take):
    // the ops event carries its Undo only when it is exact (shared/comic/undo.ts undoOfCommit).
    const undo = opts?.undo ? undoOfCommit(before, ops, opts.undo, opts.label ?? '') : null;
    const next = applyOps(before, ops, at);
    const opsBytes = JSON.stringify(ops).length;
    this.checkSize(next, opsBytes, opts?.origin);
    this.current = { ...next, rev: before.rev + 1, updatedAt: at };
    this.remember({ rev: this.current.rev, ...(opts?.origin ? { origin: opts.origin } : {}), ops, at }, opsBytes);
    this.touch();
    if (this.replies.size) this.forgetLandedReplies(ops);
    this.emit({
      type: 'ops',
      rev: this.current.rev,
      ops,
      ...(opts?.origin ? { origin: opts.origin } : {}),
      ...(opts?.label ? { label: opts.label } : {}),
      ...(undo ? { undo } : {})
    });
    this.scheduleSave(this.saveDebounceMs);
    // History bookkeeping (synchronous; never throws into the commit).
    const committed = this.current;
    void runHistoryHook(this.projectId, 'onCommit', () => this.history.onCommit(before, committed, ops, opts?.origin, opts?.label));
    // Archive eviction is never silent (decisions-final #8).
    const evicted = evictedArchivePaths(before, this.current);
    if (evicted.length) {
      logger.info('comic_archive_evicted', { projectId: this.projectId, count: evicted.length });
      this.commit([archiveEvictionNotice(evicted.length, at, { history: this.history.recording })], { origin: 'job' });
    }
    return this.current;
  }

  /** VIS-1 USER-SET: a Director commit keeps the person's picks on panels its turn did not name. */
  directing?: UserSetTurn;
  /** The pages being written right now (types.ts PlanningNow): in memory only. */
  planning: PlanningNow | null = null;

  private keepUserSet(ops: DocOp[]): DocOp[] {
    const { ops: kept, kept: n } = respectUserSet(ops, this.current, this.directing);
    if (n) logger.info('comic_userset_kept', { projectId: this.projectId, n });
    return kept;
  }

  /** Doc size guard (DOC_LIMITS.docBytesWarn / docBytesMax), cheap between periodic re-measures. `opsBytes`: the
   *  commit's serialized ops (measured once in commit(), shared with the recent-commit ring). */
  private checkSize(next: ComicDoc, opsBytes: number, origin?: OpsOrigin): void {
    const measure = () => {
      this.approxBytes = JSON.stringify(next).length;
      this.commitsSinceMeasure = 0;
    };
    this.commitsSinceMeasure += 1;
    if (this.approxBytes < 0 || this.commitsSinceMeasure >= DOC_BYTES_REMEASURE_EVERY) measure();
    else this.approxBytes += opsBytes;
    if (this.approxBytes > SHARED_DOC_LIMITS.docBytesMax && (origin === 'user' || origin === 'director')) {
      measure();
      if (this.approxBytes > SHARED_DOC_LIMITS.docBytesMax) {
        logger.warn('comic_doc_too_large', { projectId: this.projectId, bytes: this.approxBytes });
        this.approxBytes = -1; // the refused doc is not the current one: measure afresh next time
        throw new StudioError('LIMIT', 'This comic has grown too large to save more changes. Delete unused pages or versions, or shorten the pasted script, then try again.', {
          status: 409
        });
      }
    }
    if (this.approxBytes > SHARED_DOC_LIMITS.docBytesWarn && !this.warnedBytes) {
      this.warnedBytes = true;
      logger.warn('comic_doc_bytes', { projectId: this.projectId, bytes: this.approxBytes });
    }
  }

  /** A reply that committed with its text is in the doc now: a late attach reads it there, not as a draft. */
  private forgetLandedReplies(ops: readonly DocOp[]): void {
    for (const op of ops) {
      if (op.op === 'message' && (op.msg.text || '').trim()) this.replies.delete(op.msg.id);
      else if (op.op === 'message_patch' && typeof op.patch.text === 'string' && op.patch.text.trim()) this.replies.delete(op.id);
    }
  }

  emit(event: StudioEvent): void {
    // A director reply's words (only while a turn holds the lock, which clears them on release).
    if (event.type === 'delta' && this.exclusiveDepth > 0 && event.msgId && event.text) {
      const text = (this.replies.get(event.msgId) ?? '') + event.text;
      this.replies.set(event.msgId, text.length > REPLY_DRAFT_MAX_CHARS ? text.slice(-REPLY_DRAFT_MAX_CHARS) : text);
    }
    for (const listener of [...this.listeners]) {
      try {
        listener(event);
      } catch (err) {
        logger.warn('comic_session_listener_failed', { projectId: this.projectId, message: (err as Error)?.message });
      }
    }
  }

  subscribe(listener: StudioEventListener): () => void {
    this.listeners.add(listener);
    this.touch();
    return () => {
      this.listeners.delete(listener);
      this.touch();
    };
  }

  /** Persist now: waits for an in-flight save, then saves anything newer; then the history capture (awaited).
   *  `final`: the session is being evicted or the server is shutting down. Never throws. */
  async flush(opts?: { final?: boolean }): Promise<void> {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    await this.persist();
    const capture = runHistoryHook(this.projectId, 'onFlush', () => this.history.onFlush(this.current, { final: opts?.final === true }));
    if (capture) await capture;
  }

  /**
   * Win an owner/revision-guarded write before allowing a director draft to call its planner. `fromChat`: the idea came
   * from the conversation (the chat's draft offer), so a later resume of this draft never saves it as the source script.
   */
  async claimDirectorDraft(expectedRev: number, idea: string, opts: { fromChat?: boolean } = {}): Promise<void> {
    const stale = () => new StudioError('CONFLICT', 'This comic changed. Reopen it before starting a draft.', { status: 409 });
    await this.flush();
    // The drawings' own measure since the client read the comic changes nothing the draft plans from (draftBaseRev).
    const base = this.draftBaseRev(expectedRev);
    if (!this.persisted || this.gone || this.current.rev !== base) throw stale();
    const at = this.now();
    const draft: DirectorDraft = { status: 'planning', idea, startedAt: at, ownerBoot: PROCESS_BOOT_ID, ...(opts.fromChat ? { fromChat: true as const } : {}) };
    const next = { ...this.current, directorDraft: draft, rev: base + 1, updatedAt: at };
    this.checkSize(next, JSON.stringify(draft).length, 'user');
    await this.store.save({ projectId: this.projectId, userId: this.userId, doc: next, summary: projectSummary(next), expectedRev: base });
    if (this.draftBaseRev(base) !== this.current.rev) {
      // A manual edit landed while the database was claiming the revision. Keep the edit;
      // do not even start the planner on the earlier document.
      this.commit([{ op: 'director_draft', draft: { ...draft, status: 'interrupted' } }], { origin: 'job' });
      throw stale();
    }
    this.commit([{ op: 'director_draft', draft }], { origin: 'user', label: 'Start a director draft' });
    this.savedRev = Math.max(this.savedRev, base + 1);
  }

  /** See draftBaseRevOf: the live revision when only the drawings' measure landed since `expectedRev`, else `expectedRev`. */
  draftBaseRev(expectedRev: number): number {
    const rev = this.current.rev;
    if (rev <= expectedRev || !this.recentCommitsComplete(expectedRev)) return expectedRev;
    return this.recentCommits(expectedRev).every(measureOnly) ? rev : expectedRev;
  }

  /** True while this session runs its claimed director draft (holdDirectorDraft): the draft is live here. */
  get directorDraftRunning(): boolean {
    return this.draftRunning;
  }

  /**
   * While this session plans the draft it claimed: mark it running here, so the sweeper and Take over can tell a live draft
   * from one a restart left 'planning'. In memory only (no commit, no save, no timer). `stop` ends the run (the draft's
   * turn abort): shutdown calls it (stopDirectorDraft). Returns the release (idempotent).
   */
  holdDirectorDraft(stop?: () => void): () => void {
    this.draftRunning = true;
    this.draftStop = stop ?? null;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.draftRunning = false;
      this.draftStop = null;
    };
  }

  /**
   * Shutdown: stop the director draft this session is running (true the first time, for each run). The draft commits
   * 'interrupted' and its turn ends at once, so the final flush carries that, never a plan written after another process
   * may own the comic (a new process interrupts a draft another boot owned as soon as it loads the comic).
   */
  stopDirectorDraft(): boolean {
    const stop = this.draftRunning ? this.draftStop : null;
    if (!stop) return false;
    this.draftStop = null;
    stop();
    return true;
  }

  resetAbort(): AbortController {
    this.controller = new AbortController();
    return this.controller;
  }

  /**
   * Run `fn` while holding this session's turn lock (one director turn at a time per
   * project). Waiters queue in arrival order; a failure never poisons the queue.
   */
  async runExclusive<T>(fn: () => Promise<T>): Promise<T> {
    const previous = this.lockTail;
    let release!: () => void;
    this.lockTail = new Promise<void>((resolve) => {
      release = resolve;
    });
    this.exclusiveDepth += 1;
    const done = this.retain('turn');
    try {
      await previous;
      return await fn();
    } finally {
      this.exclusiveDepth -= 1;
      if (this.exclusiveDepth === 0) this.replies.clear();
      done();
      release();
    }
  }

  /**
   * Mark work in flight (keeps the session from being evicted). Returns the release. `kind`: a 'job' the person started
   * (the default: renders, translations and a UI action's run through ctx.track) counts in `live.jobs`; the 'turn' lock
   * and 'upkeep' (the variant backfill) do not. A 'request' (one stream request, start to `done`) is not shown in `live`
   * either, but whenSettled waits for it.
   */
  retain(kind: 'job' | 'turn' | 'upkeep' | 'request' = 'job'): () => void {
    this.activeWork += 1;
    if (kind === 'job') this.jobsInFlight += 1;
    if (kind === 'request') this.requestsInFlight += 1;
    this.touch();
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.activeWork = Math.max(0, this.activeWork - 1);
      if (kind === 'job') this.jobsInFlight = Math.max(0, this.jobsInFlight - 1);
      if (kind === 'request') this.requestsInFlight = Math.max(0, this.requestsInFlight - 1);
      this.touch();
      this.noteSettled();
    };
  }

  // ── Live agent (agent-editor plan §3 A2) ──

  /**
   * Drain the steer inbox (≤ STEER_LIMITS.inbox notes, oldest first). The director calls it after each tool round and
   * before its next model call, and once more when its model has finished (one extra round, ≤ STEER_LIMITS.extraRounds).
   * Empty while no director turn has the inbox open.
   */
  takeSteer(): SteerNote[] {
    if (!this.steerInbox?.length) return [];
    return this.steerInbox.splice(0, this.steerInbox.length);
  }

  /**
   * Why a new steer note would be refused right now, or null when it may go ahead: NOT_RUNNING while no director turn
   * reads the inbox, BUSY when the notes waiting plus the notes being screened (holdSteerSeat) already fill
   * STEER_LIMITS.inbox. POST /steer asks before its (async) safety screen, so a note nobody will read is refused for free.
   */
  steerRefusal(): SteerRefusal | null {
    if (!this.steerInbox) return 'NOT_RUNNING';
    return this.steerInbox.length + this.steerPending >= STEER_LIMITS.inbox ? 'BUSY' : null;
  }

  /**
   * Hold an inbox seat for a note POST /steer is about to screen (the screen may call the capped safety classifier):
   * null when steerRefusal() refuses (ask it why), else the release, which is idempotent. The route releases the seat
   * once the screen is over and before pushSteer. So however many steer requests arrive at once, at most
   * STEER_LIMITS.inbox notes are being screened or waiting for the turn.
   */
  holdSteerSeat(): (() => void) | null {
    if (this.steerRefusal()) return null;
    this.steerPending += 1;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.steerPending -= 1;
    };
  }

  /**
   * Queue a note for the running director turn: false when no director turn reads the inbox or STEER_LIMITS.inbox notes
   * already wait (the hard bound; seats only bound the screens). POST /steer commits the note only when this says true.
   */
  pushSteer(note: SteerNote): boolean {
    if (!this.steerInbox || this.steerInbox.length >= STEER_LIMITS.inbox) return false;
    this.steerInbox.push(note);
    return true;
  }

  /**
   * Open the steer inbox for the director turn that is about to call its model (one inbox per session: the turn lock
   * runs one director turn at a time). The returned close is idempotent; it closes the inbox and hands back the notes
   * the turn never read, so the director can answer for them (a steered note is never stranded silently).
   */
  openSteer(): () => SteerNote[] {
    const inbox: SteerNote[] = [];
    this.steerInbox = inbox;
    let closed = false;
    return () => {
      if (closed) return [];
      closed = true;
      if (this.steerInbox === inbox) this.steerInbox = null;
      return inbox.splice(0, inbox.length);
    };
  }

  /**
   * Reserve the turn synchronously, before the stream route's first await (closes the BUSY race, G19): returns the
   * release, or null when a turn already runs or is reserved (→ BUSY). While held, `turnRunning` is true and the session
   * counts as busy (never evicted). The release is idempotent; the route calls it once the turn has the lock and ended,
   * or on any refusal or failure before that.
   */
  reserveTurn(): (() => void) | null {
    if (this.turnRunning) return null;
    this.reserved = true;
    const done = this.retain('turn');
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.reserved = false;
      done();
    };
  }

  /**
   * Commits after `sinceRev`, oldest first, from a ring of the last RECENT_COMMITS_MAX commits (filled in commit(),
   * bounded by RECENT_COMMITS_BYTES too). The conflict guard reads the creator's (origin 'user') commits after a turn's
   * startRev. When the ring has dropped some of them, recentCommitsComplete(sinceRev) is false.
   */
  recentCommits(sinceRev: number): RecentCommit[] {
    const out: RecentCommit[] = [];
    for (const entry of this.recent) if (entry.commit.rev > sinceRev) out.push(entry.commit);
    return out;
  }

  /** True when recentCommits(sinceRev) holds EVERY commit after `sinceRev` (none was dropped from the ring). */
  recentCommitsComplete(sinceRev: number): boolean {
    if (this.current.rev <= sinceRev) return true;
    const oldest = this.recent[0]?.commit.rev;
    return oldest !== undefined && oldest <= sinceRev + 1;
  }

  /** Add one commit to the ring, then drop the oldest past the count or size bound (the newest always stays). */
  private remember(commit: RecentCommit, bytes: number): void {
    this.recent.push({ commit, bytes });
    this.recentBytes += bytes;
    while (this.recent.length > 1 && (this.recent.length > RECENT_COMMITS_MAX || this.recentBytes > RECENT_COMMITS_BYTES)) {
      this.recentBytes -= this.recent.shift()!.bytes;
    }
  }

  /** Whether the cache may drop this session. */
  isIdle(now = this.now()): boolean {
    return (
      this.listeners.size === 0 &&
      this.activeWork === 0 &&
      this.exclusiveDepth === 0 &&
      now - this.lastActiveAt >= SESSION_IDLE_MS
    );
  }

  /** Stop timers (eviction / tests). Pending changes should be flushed first. */
  dispose(): void {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = null;
    this.listeners.clear();
  }

  /** Mark recent use (pushes back idle eviction). Callable on a cache hit so a looked-up session isn't swept. */
  touch(): void {
    this.lastActiveAt = this.now();
  }

  private scheduleSave(delayMs: number): void {
    if (this.saveTimer) return;
    const timer = setTimeout(() => {
      this.saveTimer = null;
      void this.persist();
    }, delayMs);
    timer.unref?.();
    this.saveTimer = timer;
  }

  private async persist(): Promise<void> {
    // Coalesce: wait for the save in flight, then save once more only if needed.
    while (this.saving) await this.saving;
    if (this.gone) return; // doc is gone — stop trying to save it
    if (this.savedRev >= this.current.rev) return;
    const doc = this.current;
    const run = (async () => {
      try {
        await this.store.save({ projectId: this.projectId, userId: this.userId, doc, summary: projectSummary(doc) });
        this.savedRev = Math.max(this.savedRev, doc.rev);
        this.saveFailures = 0;
      } catch (err) {
        this.saveFailures += 1;
        const code = (err as StudioError)?.code;
        logger.error('comic_session_save_failed', {
          projectId: this.projectId,
          rev: doc.rev,
          failures: this.saveFailures,
          code,
          message: (err as Error)?.message
        });
        // NOT_FOUND / FORBIDDEN are terminal: the comic was deleted or ownership moved, so
        // retrying can never succeed. Stop retrying, abort any renders, and tell the user.
        if (code === 'NOT_FOUND' || code === 'FORBIDDEN') {
          this.gone = true;
          this.controller.abort();
          this.emit({ type: 'error', code, message: "This comic no longer exists, so your latest changes couldn't be saved." });
          return;
        }
        // Retry on a backoff (a later commit or flush retries sooner).
        const delay = SAVE_RETRY_DELAYS_MS[this.saveFailures - 1];
        if (delay !== undefined) this.scheduleSave(delay);
      }
    })();
    this.saving = run;
    try {
      await run;
    } finally {
      if (this.saving === run) this.saving = null;
    }
  }
}

// ── Cache ────────────────────────────────────────────────────────────────────

const sessions = new Map<string, StudioSession>();
const loading = new Map<string, Promise<StudioSession>>();
let sweeper: ReturnType<typeof setInterval> | null = null;

const notFound = () => new StudioError('NOT_FOUND', "This comic doesn't exist or you don't have access to it.", { status: 404 });

const ensureSweeper = () => {
  if (sweeper) return;
  sweeper = setInterval(() => {
    void sweepIdleSessions();
  }, SWEEP_INTERVAL_MS);
  sweeper.unref?.();
};

/** Flush and drop idle sessions. Exported for tests. */
export const sweepIdleSessions = async (now = Date.now()): Promise<number> => {
  let evicted = 0;
  for (const [projectId, session] of [...sessions]) {
    if (session.isGone) {
      // Terminal save failure: drop it right away so it stops reloading and leaking heap.
      sessions.delete(projectId);
      session.dispose();
      evicted += 1;
      continue;
    }
    // Old composer uploads leave the inbox on every sweep, idle or not (never during a turn).
    if (!session.turnRunning) {
      if (draftAbandoned(session.doc.directorDraft, now, session.directorDraftRunning) && session.doc.directorDraft) {
        session.commit([interruptDraftOp(session.doc.directorDraft)], { origin: 'job' });
      }
      const pruned = pruneRefInboxOps(session.doc, now);
      if (pruned.length) {
        try {
          session.commit(pruned, { origin: 'job', label: 'Clear old uploads' });
          logger.info('comic_ref_inbox_pruned', { projectId, count: pruned.length });
        } catch (err) {
          logger.warn('comic_ref_inbox_prune_failed', { projectId, message: (err as Error)?.message });
        }
      }
    }
    if (!session.isIdle(now)) continue;
    await session.flush({ final: true });
    // Something may have started while flushing.
    if (!session.isIdle(now) || sessions.get(projectId) !== session) continue;
    if (!session.persisted) continue; // keep unsaved work in memory; retried next sweep
    sessions.delete(projectId);
    session.dispose();
    evicted += 1;
  }
  if (!sessions.size && sweeper) {
    clearInterval(sweeper);
    sweeper = null;
  }
  return evicted;
};

/**
 * Shutdown (SIGTERM/SIGINT): wait, bounded, for running turns/renders to settle — an image
 * call is paid for once started, so it is drained rather than aborted — then persist every
 * cached session. flush() never throws; the outer race keeps a hung store from blocking exit.
 * A running Director draft is the exception: it is stopped first (it reads 'interrupted', resumable), because the next
 * process interrupts it on load and may hand the comic to the creator or a new draft while this one drains; a plan
 * written here after that would save over the newer state.
 */
export const hasActiveStudioWork = (): boolean => [...sessions.values()].some(session => session.busy);
/** A completed render still needs its final database save before a planned replacement. */
export const studioSessionsReadyForRelease = (): boolean =>
  [...sessions.values()].every(session => !session.busy && session.persisted);

export const drainStudioSessions = async (timeoutMs = 25_000): Promise<void> => {
  const deadline = Date.now() + timeoutMs;
  const stopDrafts = () => {
    for (const [projectId, session] of sessions) {
      if (session.stopDirectorDraft()) logger.info('comic_draft_stopped_for_shutdown', { projectId });
    }
  };
  stopDrafts();
  while (hasActiveStudioWork() && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 250));
    // A draft claimed by a request already in flight when the drain began is stopped as well.
    stopDrafts();
  }
  await Promise.race([
    Promise.allSettled([...sessions.values()].map((s) => s.flush({ final: true }))),
    new Promise((r) => setTimeout(r, Math.max(1_000, deadline - Date.now())))
  ]);
};

/**
 * The session for a project, loading it (owner-scoped) on first use. Throws
 * StudioError NOT_FOUND when the project is missing or belongs to someone else.
 */
export async function getStudioSession(
  projectId: string,
  userId: string,
  store: DocStore,
  opts: { now?: () => number; saveDebounceMs?: number } = {}
): Promise<StudioSession> {
  if (!projectId || !userId) throw notFound();
  const cached = sessions.get(projectId);
  if (cached?.isGone) {
    // A terminal save failure retired this session; drop it and load fresh (which re-checks the store).
    sessions.delete(projectId);
    cached.dispose();
  } else if (cached) {
    // Refresh the idle clock on every hit so the sweeper can't evict a session a request just looked up.
    if (cached.userId === userId) {
      cached.touch();
      return cached;
    }
    // Never share a session across users. The store decides whether this user owns it.
    const doc = await store.load(projectId, userId).catch(() => null);
    if (!doc) throw notFound();
    // Ownership moved (e.g. the project was transferred): retire the old session.
    await cached.flush();
    sessions.delete(projectId);
    cached.dispose();
  }

  // Keyed by caller too: store.load is owner-scoped, so a non-owner's load always fails — and that
  // failure (NOT_FOUND, or a transient store error) must never become the owner's answer. Concurrent
  // loads by the same caller still share one promise (one session).
  const loadKey = `${projectId}\u0000${userId}`;
  const pending = loading.get(loadKey);
  if (pending) {
    const session = await pending;
    if (session.userId !== userId) throw notFound(); // defensive: cannot trigger with the per-caller key
    return session;
  }

  const load = (async () => {
    const now = opts.now || (() => Date.now());
    const doc = await store.load(projectId, userId);
    if (!doc) throw notFound();
    const session = new StudioSession({ projectId, userId, doc, store, now, saveDebounceMs: opts.saveDebounceMs });
    // Nothing can be rendering for this project in this process yet, so anything
    // queued/rendering was interrupted (restart, deploy, crash).
    const repair = recoveryOps(doc, { now: now(), allInFlight: true });
    if (repair.length) {
      session.commit(repair, { origin: 'job' });
      logger.info('comic_session_recovered', { projectId, ops: repair.length });
    }
    const pruned = pruneRefInboxOps(session.doc, now());
    if (pruned.length) {
      session.commit(pruned, { origin: 'job', label: 'Clear old uploads' });
      logger.info('comic_ref_inbox_pruned', { projectId, count: pruned.length });
    }
    // Comic History: the load moment ("History starts here" for a comic with no rows; H2). Never awaited, never throws.
    void runHistoryHook(projectId, 'onLoad', () => session.history.onLoad(session.doc));
    sessions.set(projectId, session);
    ensureSweeper();
    return session;
  })();
  loading.set(loadKey, load);
  try {
    return await load;
  } finally {
    if (loading.get(loadKey) === load) loading.delete(loadKey);
  }
}

// ── Size-variant backfill (contract §12.4) ───────────────────────────────────

/** Images per session load that get their missing 480w/1080w variants (one at a time, in the background). */
const SMALLEST_VARIANT_W = 480;
export const VARIANT_BACKFILL_MAX = 40;
const backfilled = new WeakSet<StudioSession>();

/**
 * Images on screen first that still have no size variants: current pages, the cover, sheets, style
 * options and the style board, then refs, then older versions. Never a blocked/quarantined image,
 * never a pub/, library/ or q/ object (ensureVariants would skip those anyway), each path once.
 */
export const variantBackfillTargets = (doc: ComicDoc, max = VARIANT_BACKFILL_MAX): AssetRef[] => {
  const seen = new Set<string>();
  const out: AssetRef[] = [];
  const want = (a?: AssetRef) => {
    if (out.length >= max || !a?.path || seen.has(a.path)) return;
    seen.add(a.path);
    if (a.variants?.length || !canServeToOwner(a) || a.safety?.pending) return;
    // Already small (≤ assets.ts VARIANT_WIDTHS[0] = 480; not imported — assets.ts pulls in sharp):
    // ensureVariants would answer [] without work, so don't spend one of the 40 slots on it.
    if (typeof a.w === 'number' && a.w > 0 && a.w <= SMALLEST_VARIANT_W) return;
    if (isPublicationPath(a.path) || isLibraryPath(a.path) || isQuarantinePath(a.path) || /_w\d{2,4}\.webp$/.test(a.path)) return;
    out.push(a);
  };
  const current = (r?: RenderState) => want(r?.asset);
  [...doc.pages].sort((a, b) => a.n - b.n).forEach((p) => current(p.render));
  current(doc.cover.render);
  doc.cast.forEach((c) => current(c.sheet));
  doc.places.forEach((p) => current(p.sheet));
  doc.style.options.forEach((o) => current(o.render));
  want(doc.style.board);
  [...doc.style.refs, ...doc.cast.flatMap((c) => c.refs), ...doc.places.flatMap((p) => p.refs)].forEach(want);
  // Everything else the doc holds (history, archive, trash): mapAssetRefs walks every lane.
  mapAssetRefs(doc, (a) => {
    want(a);
    return a;
  });
  return out;
};

/**
 * On session load: create the missing size variants of up to VARIANT_BACKFILL_MAX images, ONE at a time
 * (sharp shares the 3-slot gate with uploads and renders), then record them with `asset_meta {variants}`
 * so grids and filmstrips stop loading full-size originals. Idempotent and once per session; a failure
 * only logs. `onUrls` signs the new variant paths for the open tabs. Never on a timer.
 */
export function scheduleVariantBackfill(
  session: StudioSession,
  assets: Pick<AssetStore, 'ensureVariants'>,
  opts: { max?: number; onUrls?: (paths: string[]) => Promise<unknown> } = {}
): Promise<number> | null {
  if (backfilled.has(session) || session.isGone) return null;
  backfilled.add(session);
  const targets = variantBackfillTargets(session.doc, opts.max ?? VARIANT_BACKFILL_MAX);
  if (!targets.length) return null;
  const done = session.retain('upkeep');
  return (async () => {
    let made = 0;
    for (const asset of targets) {
      if (session.isGone) break;
      try {
        const variants = await assets.ensureVariants(asset);
        // The image may have been removed or replaced while we worked: only record what is still there.
        const still = collectAssetPaths(session.doc).includes(asset.path);
        if (!variants?.length || !still) continue;
        session.commit([{ op: 'asset_meta', path: asset.path, patch: { variants } }], { origin: 'job' });
        made += 1;
        if (opts.onUrls) await opts.onUrls(variants.map((v) => v.path)).catch(() => undefined);
      } catch (err) {
        logger.warn('comic_variant_backfill_failed', { projectId: session.projectId, message: (err as Error)?.message });
      }
    }
    if (made) logger.info('comic_variant_backfill', { projectId: session.projectId, count: made, checked: targets.length });
    return made;
  })().finally(done);
}

/** Cached session for a project if one exists (no load, no ownership check). */
export const peekStudioSession = (projectId: string): StudioSession | undefined => sessions.get(projectId);

/**
 * Delete my account (docs/features/account-deletion.md): stop everything running for one account, on each of its
 * comics: the director turns in flight, the work earlier requests started under the controllers they swapped out (a
 * plan approved before the latest message keeps drawing under its own), the current controller, and a Director draft.
 * That is Stop the director and Stop drawing at once. A picture already being drawn finishes and is kept (it was paid
 * for once it started); steps not yet started never start, so they are never charged. Returns how many comics had
 * something stopped.
 *
 * The aborted controller stays in place, as after Stop: a director turn still reading `session.abort` must see it
 * aborted. The next stream request starts under a fresh one (routes/comic.ts), so a comic opened after Keep my
 * account starts clean. An idle comic is not touched at all.
 */
export function stopStudioWorkFor(userId: string): number {
  let stopped = 0;
  for (const session of sessions.values()) {
    if (session.userId !== userId) continue;
    const scope = session.stopScope;
    const running = session.busy || session.turnRunning || scope.turns.size > 0 || scope.earlier.size > 0;
    if (running) {
      for (const c of scope.turns) c.abort();
      for (const c of scope.earlier) c.abort();
      scope.earlier.clear();
      session.abort.abort();
    }
    const draft = session.stopDirectorDraft();
    if (running || draft) stopped += 1;
  }
  return stopped;
}

/** Test hook: drop every cached session and stop the sweeper. */
export function __resetSessionsForTests(): void {
  for (const session of sessions.values()) session.dispose();
  sessions.clear();
  loading.clear();
  if (sweeper) clearInterval(sweeper);
  sweeper = null;
}
