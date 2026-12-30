// The studio's runs, told to the DreamStream iPhone app (bridge v2 `run.state`, docs/ios/README.md § 3.4;
// docs/features/ios-app-bridge.md § 7), its one notification ask after the first approved run (`notify.ask`), and the
// app's success haptic when an approval has really started work (`haptics.play`).
//
// One source of truth: the comic as the studio already holds it (the doc every stream, reload, catch-up and other tab
// converges on), plus the translate stream it has open. Nothing here opens a stream, reads the comic or sets a timer:
// it reads each new studio state (useAppRuns, called once in useStudio) and only inside a v2 app that offers the
// message. Outside the app or with a v1 app it does nothing at all.
//
// A run, and what it counts (pages and cover pictures, recorded lines, translated lines; never money):
//  - a picture run: one `renders` card (what one Approve, Draw or plan step queued; its id is the card's), live while it
//    is the newest card holding a picture still queued or drawing (settle.ts's rule, so a redraw never revives older
//    cards). It counts its pages and cover: done once drawn, withheld, kept or failed. Cast, place and look pictures
//    have no run kind in the contract and are left out. A plan of work's pages or cover row settles its run only once
//    the plan moves on (the next row, offered again, paused or done), so the settle says whether the book waits on them;
//  - a Table read recording: an edition's `tableRead.run` while its lease holds (`table_read:<lang>`). Its last lines
//    land with the run's end in one change, so its settle counts the recordings that change brought;
//  - a translation: an open `translate` action stream (the languages it was asked for), or an approved translate gate's
//    stream (the gate's languages), as `translate:<stream>`, counting the translated lines of those languages only.
// `needsYou` is the comic's: what waits on the person (attention.ts needsYouOf) or a plan of work held for them.
//
// `started` the first time a run is seen live (a reload starts afresh, so a run that outlived the page is `started`
// again with its counts once the first read lands), `progress` when its counts or needsYou change, `settled` once when
// it is no longer live (finished, stopped or failed). The memory is per comic for the page, so leaving a comic and
// opening it again never starts a run twice, and a run that ended meanwhile is settled then.

import { useEffect, useRef } from 'react';
import { getRender, renderTargetKey, type Card, type ComicDoc, type RenderTarget } from '../../../shared/comic/doc';
import { needsYouOf } from '../../../shared/comic/attention';
import { progressState } from '../../../shared/comic/renderOutcome';
import { editionProgress } from '../../../shared/comic/i18n';
import { isPaidStep } from '../../../shared/comic/workPlan';
import { askAppToNotify, playHapticFromApp, tellRunState, useAppBridge, type RunKind } from '../../../services/appBridge';
import { hapticsAllowed } from '../mobile/feedback';
import { ATTACH_ACTION, type StreamInfo, type StudioState } from '../studioReducer';

/** One live run as the app hears it (the comic and the phase are added when it is told). */
export interface RunView {
  runId: string;
  kind: RunKind;
  done: number;
  total: number;
}

type RendersCard = Extract<Card, { type: 'renders' }>;

const BUSY: ReadonlySet<string> = new Set(['queued', 'rendering']);
const isTarget = (t: unknown): t is RenderTarget => !!t && typeof t === 'object' && typeof (t as { kind?: unknown }).kind === 'string';
const list = <T>(v: readonly T[] | null | undefined): readonly T[] => (Array.isArray(v) ? v : []);
const renderOf = (doc: ComicDoc, target: RenderTarget) => {
  try {
    return getRender(doc, target);
  } catch {
    return undefined;
  }
};

/** Every renders card, in conversation order. */
const rendersCards = (doc: ComicDoc): RendersCard[] => {
  const out: RendersCard[] = [];
  for (const m of list(doc.conversation)) {
    for (const c of list(m?.cards as Card[] | undefined)) if (c && c.type === 'renders' && typeof c.id === 'string') out.push(c);
  }
  return out;
};

/** One picture run's pages and cover: whether it draws a page, how many there are, how many are finished. */
const pictureCounts = (doc: ComicDoc, card: RendersCard): RunView | null => {
  const since = typeof card.since === 'number' && Number.isFinite(card.since) ? card.since : undefined;
  let total = 0;
  let done = 0;
  let pages = false;
  for (const t of list(card.targets)) {
    if (!isTarget(t) || (t.kind !== 'page' && t.kind !== 'cover')) continue;
    const render = renderOf(doc, t);
    // A page deleted since the run queued it is no longer part of it.
    if (!render) continue;
    if (t.kind === 'page') pages = true;
    total += 1;
    const state = progressState(render, since);
    if (state === 'drawn' || state === 'withheld' || state === 'kept' || state === 'failed') done += 1;
  }
  if (!total) return null;
  return { runId: card.id, kind: pages ? 'pages' : 'cover', done, total };
};

/** The picture runs drawing now: each card that is the newest one holding a picture still queued or drawing. */
const picturesLive = (doc: ComicDoc): RunView[] => {
  const cards = rendersCards(doc);
  const newest = new Map<string, RendersCard>();
  for (const card of cards) for (const t of list(card.targets)) if (isTarget(t)) newest.set(renderTargetKey(t), card);
  const out: RunView[] = [];
  for (const card of cards) {
    const live = list(card.targets).some((t) => isTarget(t) && newest.get(renderTargetKey(t)) === card && BUSY.has(renderOf(doc, t)?.status ?? ''));
    if (!live) continue;
    const view = pictureCounts(doc, card);
    if (view) out.push(view);
  }
  return out;
};

const TABLE_READ = 'table_read:';
const TRANSLATE = 'translate:';

/** The Table read recordings under way (an edition's run while its lease holds). */
const tableReadsLive = (doc: ComicDoc, now: number): RunView[] => {
  const out: RunView[] = [];
  for (const [lang, edition] of Object.entries(doc.tableRead?.editions ?? {})) {
    const run = edition?.run;
    if (!run || !(run.leaseUntil > now)) continue;
    const total = Math.max(0, Math.floor(run.total));
    out.push({ runId: `${TABLE_READ}${lang}`, kind: 'table_read', done: Math.min(total, Math.max(0, Math.floor(run.done + (run.failed || 0)))), total });
  }
  return out;
};

/** One run as last told to the app, with what its settle needs. */
interface Told extends Omit<RunView, 'runId'> {
  needsYou: boolean;
  /** A picture run a plan of work's row draws: `<plan>:<step>` (it settles once the plan moves on). */
  row?: string;
  /** A recording: the edition's clips (line → file) as they were with these counts. */
  clips?: Record<string, string>;
}

/** What the page remembers of one comic's runs. */
interface ComicRuns {
  /** Each run told to the app, as last told. */
  told: Map<string, Told>;
  /** A translate stream's languages, fixed when it is first seen. */
  translating: Map<string, string[]>;
}

const MAX_COMICS = 24;
const memory = new Map<string, ComicRuns>();
const memoryOf = (comicId: string): ComicRuns => {
  let m = memory.get(comicId);
  if (!m) {
    m = { told: new Map(), translating: new Map() };
    memory.set(comicId, m);
    if (memory.size > MAX_COMICS) memory.delete(memory.keys().next().value as string);
  }
  return m;
};

const strings = (v: unknown): string[] => (Array.isArray(v) ? [...new Set(v.filter((l): l is string => typeof l === 'string' && !!l))] : []);

/**
 * The languages a stream translates: a translate action's own (carried on its stream), or an approved translate gate's
 * for its approve. Never the comic's other editions: a complete edition or another draft is not this run's work. Null
 * for any other stream, or one whose languages are unknown (it is no run the app can count).
 */
const translateLangs = (doc: ComicDoc, s: StreamInfo): string[] | null => {
  if (s.actionType === 'translate') return strings(s.languages);
  if (s.actionType !== 'approve_gate') return null;
  const gate = doc.gate;
  const action = gate?.action as { type?: unknown; languages?: unknown } | undefined;
  if (!gate || gate.status !== 'approved' || action?.type !== 'translate') return null;
  return strings(action.languages);
};

/** The translations under way, from the streams this studio has open (a translation keeps no record on the comic). */
const translationsLive = (doc: ComicDoc, streams: Record<string, StreamInfo>, mem: ComicRuns): RunView[] => {
  const out: RunView[] = [];
  const open = new Set<string>();
  for (const s of Object.values(streams)) {
    if (!s || s.kind !== 'action') continue;
    let langs = mem.translating.get(s.id);
    if (!langs) {
      const asked = translateLangs(doc, s);
      if (!asked?.length) continue;
      langs = asked;
      mem.translating.set(s.id, langs);
    }
    open.add(s.id);
    // A language the comic has no edition of yet counts all its lines, none translated.
    let done = 0;
    let total = 0;
    for (const lang of langs) {
      try {
        const p = editionProgress(doc, lang);
        done += p.done;
        total += p.total;
      } catch {
        /* a language the comic cannot count: left out of the counts */
      }
    }
    out.push({ runId: `${TRANSLATE}${s.id}`, kind: 'translate', done: Math.min(done, total), total });
  }
  for (const id of [...mem.translating.keys()]) if (!open.has(id)) mem.translating.delete(id);
  return out;
};

/** A plan of work held for the person (a checkpoint, a style check, the price or the balance): not their Stop, not a failure. */
const planHeld = (doc: ComicDoc): boolean => {
  const plan = doc.workPlan;
  return plan?.status === 'paused' && plan.stop?.reason !== 'stopped' && plan.stop?.reason !== 'failed';
};

/** The comic waits on the person: an approval, a question, a top-up, a plan or looks to pick, or a held plan step. */
export const comicNeedsYou = (doc: ComicDoc): boolean => !!needsYouOf(doc) || planHeld(doc);

/** Every run live now (pictures, Table read recordings, translations). Pure but for the translate memory. */
export const liveRunsOf = (doc: ComicDoc, streams: Record<string, StreamInfo>, now: number, comicId = doc.id): RunView[] => [
  ...picturesLive(doc),
  ...tableReadsLive(doc, now),
  ...translationsLive(doc, streams, memoryOf(comicId))
];

/** A finished picture run's last counts (the card is still in the comic), or null. */
const finalPictureCounts = (doc: ComicDoc, runId: string): RunView | null => {
  for (const card of rendersCards(doc)) if (card.id === runId) return pictureCounts(doc, card);
  return null;
};

/** The plan of work's pages or cover row drawing now, as `<plan>:<step>`, or undefined. */
const pictureRowOf = (doc: ComicDoc): string | undefined => {
  const plan = doc.workPlan;
  if (plan?.status !== 'running') return undefined;
  const step = list(plan.steps).find((s) => s?.status === 'running');
  return step && (step.kind === 'pages' || step.kind === 'cover') ? `${plan.id}:${step.id}` : undefined;
};

/**
 * The plan of work whose row drew a picture run has not moved on yet: still running, on that row or between rows (the
 * server marks the row, then starts the next one, offers the rest again or pauses: separate changes). Its run settles
 * once it moves on, so the settle carries whether the book then waits on the person.
 */
const rowNotOver = (doc: ComicDoc, row: string): boolean => {
  const plan = doc.workPlan;
  if (plan?.status !== 'running' || !row.startsWith(`${plan.id}:`)) return false;
  const running = list(plan.steps).filter((s) => s?.status === 'running');
  return !running.length || running.some((s) => `${plan.id}:${s.id}` === row);
};

/** An edition's recorded lines (line key → file). */
const clipsOf = (doc: ComicDoc, lang: string): Record<string, string> => {
  const out: Record<string, string> = {};
  for (const [key, clip] of Object.entries(doc.tableRead?.editions?.[lang]?.clips ?? {})) if (clip && typeof clip.path === 'string') out[key] = clip.path;
  return out;
};

/**
 * A recording's final count. The server commits its lines a few at a time with the counts, and the last lines with the
 * run's end in one change (no counts then): the lines recorded, new or again, since the counts were last told add to
 * them. Never below them, never past the total.
 */
const finalRecordingDone = (doc: ComicDoc, runId: string, was: Told): number => {
  if (!was.clips) return was.done;
  let added = 0;
  for (const [key, path] of Object.entries(clipsOf(doc, runId.slice(TABLE_READ.length)))) if (was.clips[key] !== path) added += 1;
  return Math.max(was.done, Math.min(was.total, was.done + added));
};

/**
 * Tell the app what changed in this comic's runs since it was last told: `started`, `progress`, `settled` (each run's
 * own moment, once). `send` is the bridge (tellRunState) in the studio, a recorder in tests.
 */
export const reportRuns = (
  comicId: string,
  doc: ComicDoc,
  streams: Record<string, StreamInfo>,
  now: number,
  send: (run: Parameters<typeof tellRunState>[0]) => unknown = tellRunState
): void => {
  const mem = memoryOf(comicId);
  const live = liveRunsOf(doc, streams, now, comicId);
  const needsYou = comicNeedsYou(doc);
  const seen = new Set<string>();
  for (const run of live) {
    seen.add(run.runId);
    const was = mem.told.get(run.runId);
    // The plan of work's row drawing it as last seen live (a Stop that paused the plan while it finishes clears it).
    const row = run.kind === 'pages' || run.kind === 'cover' ? pictureRowOf(doc) : undefined;
    const told = { kind: run.kind, done: run.done, total: run.total, needsYou };
    // Kept on every look (what the settle needs), but said only when the counts or needsYou change.
    mem.told.set(run.runId, { ...told, ...(row ? { row } : {}), ...(run.kind === 'table_read' ? { clips: clipsOf(doc, run.runId.slice(TABLE_READ.length)) } : {}) });
    if (was && was.done === told.done && was.total === told.total && was.needsYou === told.needsYou && was.kind === told.kind) continue;
    send({ comicId, runId: run.runId, ...told, state: was ? 'progress' : 'started' });
  }
  for (const [runId, was] of [...mem.told]) {
    if (seen.has(runId)) continue;
    // A plan of work's row that drew it has not moved on: the settle waits for the plan's next state.
    if (was.row && rowNotOver(doc, was.row)) continue;
    // A picture run's card stays in the comic: its last counts. A recording counts the lines its end brought; a
    // translation's stream leaves no trace (its last counts).
    const last = finalPictureCounts(doc, runId) ?? (was.kind === 'table_read' ? { done: finalRecordingDone(doc, runId, was), total: was.total } : was);
    send({ comicId, runId, kind: was.kind, state: 'settled', done: last.done, total: last.total, needsYou });
    mem.told.delete(runId);
  }
};

// ── notify.ask: after the first approved run ─────────────────────────────────────────────────────────────────────────

/** What a page watching one comic remembers between two of its states, to see an Approve start paid work. */
export interface ApprovalWatch {
  prev: ComicDoc | null;
  /** A spend gate approved in this page whose work has not shown yet. */
  gate: string | null;
  /** The translations (`translate:<stream>` runs) under way in the last state. */
  translations: ReadonlySet<string>;
}
export const createApprovalWatch = (): ApprovalWatch => ({ prev: null, gate: null, translations: new Set() });

/** What approvedRunStarted reads beside the comic: the studio's open streams and the translations under way. */
export interface ApprovalLook {
  now: number;
  streams: Record<string, StreamInfo>;
  /** The `translate:<stream>` runs live now (liveRunsOf). */
  translations: readonly string[];
}

/** Pictures queued or drawing (every kind: a gate may draw cast pictures too). */
const busyKeys = (doc: ComicDoc): Set<string> => {
  const out = new Set<string>();
  const add = (key: string, status: string | undefined) => status && BUSY.has(status) && out.add(key);
  for (const p of list(doc.pages)) if (p?.id) add(`page:${p.id}`, p.render?.status);
  add('cover', doc.cover?.render?.status);
  for (const c of list(doc.cast)) if (c?.id) add(`sheet:${c.id}`, c.sheet?.status);
  for (const p of list(doc.places)) if (p?.id) add(`place:${p.id}`, p.sheet?.status);
  for (const o of list(doc.style?.options)) if (o?.id) add(`style_option:${o.id}`, o.render?.status);
  return out;
};
const recording = (doc: ComicDoc, now: number): Set<string> => new Set(tableReadsLive(doc, now).map((r) => r.runId));

/**
 * Whether, between the last fresh state of this comic and this one, an Approve the person tapped started paid work:
 *  - a plan of work went from proposed to running, with a paid row;
 *  - a spend gate went from open to approved, and then new work showed (a picture newly queued or drawing, a recording
 *    or a translation newly under way) while that gate stayed approved (the server reopens a gate whose spend never
 *    started; the watch ends there, or once no stream is open any more);
 *  - a Table read recording started from the sheet's Approve (this page's `table_read` action; never "Do these lines
 *    again", a small paid step asked for directly).
 * Never a direct small paid step (no Approve), a free step, or work already running when the page loaded or before the
 * Approve.
 */
export const approvedRunStarted = (watch: ApprovalWatch, doc: ComicDoc, look: ApprovalLook): boolean => {
  const prev = watch.prev;
  const translationsBefore = watch.translations;
  watch.prev = doc;
  watch.translations = new Set(look.translations);
  if (!prev || prev.id !== doc.id) {
    watch.gate = null;
    return false;
  }
  const streams = Object.values(look.streams).filter((s): s is StreamInfo => !!s);
  let started = false;
  const plan = doc.workPlan;
  const was = prev.workPlan;
  if (plan?.status === 'running' && was?.id === plan.id && was.status === 'proposed' && list(plan.steps).some((s) => isPaidStep(s))) started = true;
  const before = recording(prev, look.now);
  const newRecording = [...recording(doc, look.now)].some((run) => !before.has(run));
  if (newRecording && streams.some((s) => s.kind === 'action' && s.actionType === 'table_read')) started = true;
  const gate = doc.gate;
  if (gate && prev.gate && gate.id === prev.gate.id && prev.gate.status === 'open' && gate.status === 'approved') watch.gate = gate.id;
  if (watch.gate) {
    if (!gate || gate.id !== watch.gate || gate.status !== 'approved') watch.gate = null;
    else {
      const busyBefore = busyKeys(prev);
      const newWork =
        [...busyKeys(doc)].some((k) => !busyBefore.has(k)) || newRecording || look.translations.some((id) => !translationsBefore.has(id));
      if (newWork) {
        started = true;
        watch.gate = null;
      } else if (!streams.some((s) => s.kind !== 'patch')) watch.gate = null;
    }
  }
  return started;
};

/** Per account on this device: how many times the app was asked, and whether that is over. */
export const NOTIFY_ASK_KEY = 'ds.notifyAsk.';
/** EXPERIENCE.md § 7.5: Not now waits until the next approved run, asks once more, then never again. */
export const NOTIFY_ASKS_MAX = 2;
interface AskRecord {
  asks: number;
  done: boolean;
}

const store = (): Storage | null => {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
};
export const readAskRecord = (account: string): AskRecord => {
  try {
    const raw = JSON.parse(store()?.getItem(NOTIFY_ASK_KEY + account) ?? 'null') as Partial<AskRecord> | null;
    const asks = typeof raw?.asks === 'number' && Number.isFinite(raw.asks) ? Math.max(0, Math.floor(raw.asks)) : 0;
    return { asks, done: raw?.done === true };
  } catch {
    return { asks: 0, done: false };
  }
};
const writeAskRecord = (account: string, record: AskRecord): boolean => {
  try {
    const s = store();
    if (!s) return false;
    s.setItem(NOTIFY_ASK_KEY + account, JSON.stringify(record));
    return s.getItem(NOTIFY_ASK_KEY + account) === JSON.stringify(record);
  } catch {
    return false;
  }
};

let asking = false;

/**
 * Ask the app to offer its notifications (`notify.ask`), if this account on this device may still be asked: never after
 * Notify me (`success`), an earlier answer (`unavailable`) or `denied`; after Not now (`cancelled`) once more, at a later
 * approved run. The ask is counted before it goes, so a page that ends while the app's sheet is up never asks twice; a
 * device that cannot keep the count is never asked. One ask at a time.
 */
export const askToNotifyOnce = async (account: string, ask: () => Promise<string> = askAppToNotify): Promise<void> => {
  if (!account || asking) return;
  const record = readAskRecord(account);
  if (record.done || record.asks >= NOTIFY_ASKS_MAX) return;
  const counted = { asks: record.asks + 1, done: false };
  if (!writeAskRecord(account, counted)) return;
  asking = true;
  try {
    const answer = await ask();
    if (answer === 'skipped') writeAskRecord(account, record);
    else if (answer !== 'cancelled') writeAskRecord(account, { ...counted, done: true });
  } finally {
    asking = false;
  }
};

/** The person's own request is still open here: work found running on a return (a re-attached stream) is not a moment. */
const askedHere = (streams: Record<string, StreamInfo>): boolean =>
  Object.values(streams).some((s) => !!s && s.kind !== 'patch' && s.actionType !== ATTACH_ACTION);

// ── The studio's hook ────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * Called once in useStudio with its state. Inside a v2 app that offers `run.state` it tells the app about this comic's
 * runs; one that offers `notify.ask` gets the ask after the person's first approved run; one that offers `haptics.play`
 * plays one success for each approval that started work, under the studio's own Haptics switch. Only fresh states
 * count: not while the first read is pending (a recalled snapshot may be on screen) or a catch-up revalidates with no
 * stream open.
 * Outside the app and with a v1 app it does nothing (useAppBridge is a constant there).
 */
export function useAppRuns(projectId: string, accountId: string, state: Pick<StudioState, 'doc' | 'streams' | 'loading' | 'refreshing'>): void {
  const bridge = useAppBridge();
  const runs = bridge.version === 2 && bridge.actions.has('run.state');
  const ask = bridge.version === 2 && bridge.actions.has('notify.ask');
  const haptic = bridge.version === 2 && bridge.actions.has('haptics.play');
  const watch = useRef<ApprovalWatch>(createApprovalWatch());
  const { doc, streams, loading, refreshing } = state;
  useEffect(() => {
    if (!runs && !ask && !haptic) return;
    const open = Object.values(streams).some((s) => !!s && s.kind !== 'patch');
    if (!doc || doc.id !== projectId || loading || (refreshing && !open)) return;
    const now = Date.now();
    if (runs) reportRuns(projectId, doc, streams, now);
    if (!ask && !haptic) return;
    const translations = translationsLive(doc, streams, memoryOf(projectId)).map((r) => r.runId);
    if (!approvedRunStarted(watch.current, doc, { now, streams, translations })) return;
    if (haptic && hapticsAllowed() && askedHere(streams)) playHapticFromApp('success');
    if (ask) void askToNotifyOnce(accountId);
  }, [runs, ask, haptic, projectId, accountId, doc, streams, loading, refreshing]);
}

/** Tests only: forget every comic's runs and the ask in flight. */
export const resetAppRunsForTests = (): void => {
  memory.clear();
  asking = false;
};
