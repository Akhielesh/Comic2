// The Table read on the server (owner decision 23; docs/features/table-read.md; actions/tableRead.ts registers it).
//
//   table_read {lang, quotedUsd}        the edition's missing and changed lines, recorded by the cast. Only after the
//                                       person's Approve on the Table read sheet, which shows the cast, the lines, the
//                                       length and the cost: refused from a Director turn, a plan of work's step, or an
//                                       unconfirmed ask (nobody's credits are spent without that tap). The quote binds
//                                       (a price that grew past it re-asks), the budget and the balance check run
//                                       (runFeatureAction, payer: the Gemini key that records).
//   table_read_redo {lang, keys, …}     those lines recorded again (flagged lines: "Do these lines again"), a small direct
//                                       ask that states its cost and starts at once; the balance check still stops it.
//
// The run: the cast it records with is stored first (a character keeps their voice from then on), the quote is held as
// spend under way, the storage is checked once with a tenth of a second of silence (storage that refuses audio stops
// the run before any paid call), then up to TABLE_READ_CONCURRENCY lines at a time: reserve → voice (retried with
// back-off on a transient error) → settle to what the line used → store its WAV → its clip lands on the doc (a few at a
// time). The run's lease is renewed as lines land or fail, whenever less than half of it is left, so a slow or failing
// stretch never lets it lapse while the run still works. Progress is the live line ("Recording the table read — 34 of
// 120 lines", the attach stream; no timer). Stop on the sheet (table_read_stop) stops only this recording; the session's
// own Stop stops it too. Either way the lines already being voiced finish and are kept; nothing new starts, and only
// what was made is charged. A line that fails costs nothing and is named; a restart after the lease ends the run
// (session.ts recoveryOps) and keeps every line already recorded. A re-recorded line's old audio is removed, and at the
// run's end the recordings nothing reads any more (deleted lines, removed editions: staleTableReadClips) go too.
//
// Privacy: logs carry counts and enums only, never a line's words, a name or a path.

import { newId, type Card, type ComicDoc, type Msg, type NextStep } from '../../../../shared/comic/doc.js';
import type { StudioAction } from '../../../../shared/comic/ops.js';
import type { SpendEstimate } from '../../../../shared/comic/models.js';
import { PLATFORM_MARKUP } from '../../../../shared/comic/models.js';
import { estimateTableRead, TTS_AUDIO_TOKENS_PER_SECOND, TTS_PROMPT_TOKENS, TTS_SECONDS_MARGIN, ttsCallUsd } from '../../../../shared/comic/priceBook.js';
import { tableReadOn, type StudioCaps } from '../../../../shared/comic/capabilities.js';
import { i18nOf } from '../../../../shared/comic/i18n.js';
import { sameLanguage } from '../../../../shared/comic/languages.js';
import {
  NO_KEY_GOVERNED,
  NO_KEY_OWN,
  lengthWords,
  lineSeconds,
  pendingWork,
  staleTableReadClips,
  tableReadOffered,
  tableReadStatus,
  voiceOfLine,
  type TableReadClip,
  type TableReadLine,
  type TableReadStatus
} from '../../../../shared/comic/tableRead.js';
import { plainCopy } from '../../../../shared/comic/voice.js';
import { logger } from '../../lib/logger.js';
import { costFormatter, costViewFor, governCard, governDollars } from '../costText.js';
import type { SpendPayer } from '../creditCheck.js';
import { holdPendingSpend, type RunActionOptions, type StartedAction } from '../jobs.js';
import { StudioError, type BillingReservation, type ResolvedKey, type StudioContext, type StudioKeys } from '../types.js';
import { voiceFor } from '../voice.js';
import { ttsModel, VoiceError, voiceLine, type VoiceResult } from './voice.js';
import { silentWav, toWav } from './wav.js';

type TableReadAction = Extract<StudioAction, { type: 'table_read' }>;
type TableReadRedoAction = Extract<StudioAction, { type: 'table_read_redo' }>;

/** How long a recording holds its edition before a restart may call it over (renewed as lines land; longer than one line's three tries). */
export const TABLE_READ_LEASE_MS = 5 * 60_000;
/** Lines voiced at once (the provider's per-key rate stays comfortable; a long book still moves). */
export const TABLE_READ_CONCURRENCY = 3;
/** Tries again after a transient error, with back-off. */
export const TABLE_READ_RETRIES = 2;
const BACKOFF_MS = 900;
/** Finished lines are committed together this many at a time (fewer saves; the live line moves per line). */
const FLUSH_EVERY = 4;
/** At most this many lines in one "Do these lines again". */
export const TABLE_READ_REDO_MAX = 40;

/** Test seams: the provider's fetch and the back-off sleep (never a real call in tests). */
export interface TableReadDeps {
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
}
let deps: TableReadDeps = {};
export const setTableReadDepsForTests = (next: TableReadDeps | null): void => {
  deps = next ?? {};
};

/** Storage was seen to take a recording (per process; checked before the first paid call of a run). */
let audioStoreOk = false;
export const resetAudioStoreCheckForTests = (): void => {
  audioStoreOk = false;
};

/**
 * Recordings running now, per session (a double tap or a second device never records, or pays, twice), each with its
 * own Stop: the sheet's Stop ends only the recording, never a Director turn or the pages drawing beside it.
 */
const running = new WeakMap<object, { lang: string; stop: AbortController }>();
export const tableReadRunningHere = (ctx: Pick<StudioContext, 'session'>): boolean => running.has(ctx.session);

/** Stop on the Table read sheet (table_read_stop): the recording running in this session stops (the lines already being
 *  voiced finish and count). False when nothing records here. */
export const stopTableRead = (ctx: Pick<StudioContext, 'session'>): boolean => {
  const run = running.get(ctx.session);
  if (!run) return false;
  run.stop.abort();
  return true;
};

const finished = (outcome: StartedAction['outcome']): StartedAction => ({ outcome, done: Promise.resolve() });
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const round4 = (n: number) => Math.round(n * 10000) / 10000;
const KEY_RE = /^[A-Za-z0-9_-]{1,64}$/;

/** The Gemini key that records for this person: DreamStream's allowance uses the platform's; an own-key person their own. */
export const tableReadKeyOf = (ctx: Pick<StudioContext, 'keys' | 'caps'>): ResolvedKey | null => {
  const gemini = ctx.keys.gemini;
  if (!gemini?.key) return null;
  if (!costViewFor(ctx.caps).governed && !ctx.caps?.admin && !gemini.byok) return null;
  return gemini;
};

/**
 * caps.tableReadKey for this request's keys (routes/comic.ts adds it to every caps it sends): whether anything can
 * record, so the sheet says why in one line and offers nothing paid when nothing can (the same rule as the run's).
 */
export const withTableReadKey = (caps: StudioCaps, keys: StudioKeys): StudioCaps =>
  caps.tableRead ? { ...caps, tableReadKey: tableReadKeyOf({ keys, caps }) !== null } : caps;

/** Who pays (the balance check's payer, jobs.ts textCreditShort): the Gemini key that records. */
export const tableReadPayer = (ctx: Pick<StudioContext, 'keys' | 'caps'>): SpendPayer | null => {
  const key = tableReadKeyOf(ctx);
  return key ? { route: 'gemini', byok: !!key.byok } : null;
};

/** The edition an action names: the comic's own language or one of its editions; anything else is refused. */
export const editionOf = (doc: ComicDoc, lang: unknown): string | null => {
  const source = doc.format.language || 'en';
  if (lang === undefined || lang === null || lang === '') return source;
  if (typeof lang !== 'string') return null;
  if (sameLanguage(lang, source)) return source;
  return Object.prototype.hasOwnProperty.call(i18nOf(doc).editions, lang) ? lang : null;
};

/** Why a table read cannot run at all (checked before any quote, gate or spend), or null. */
export const tableReadUnavailable = (ctx: Pick<StudioContext, 'session' | 'caps' | 'keys'>, action?: { lang?: unknown }): string | null => {
  const doc = ctx.session.doc;
  if (!tableReadOn(ctx.caps)) return 'The cast Table read isn’t available right now. Read to me still reads your comic aloud with this device’s voice, free.';
  if (!tableReadOffered(doc)) return 'A Table read comes once the story is settled: approve the page plan (or draw a page) first.';
  if (!tableReadKeyOf(ctx)) return costViewFor(ctx.caps).governed ? NO_KEY_GOVERNED : NO_KEY_OWN;
  if (action && editionOf(doc, action.lang) === null) return 'That language isn’t one of this comic’s editions.';
  return null;
};

/** The quote of the lines a run would record (the one price function: shared priceBook estimateTableRead). */
export const quoteTableRead = (ctx: Pick<StudioContext, 'session' | 'keys' | 'caps'>, lang: string, keys?: readonly string[], takes?: unknown): SpendEstimate => {
  const status = tableReadStatus(ctx.session.doc, lang);
  const key = tableReadKeyOf(ctx);
  return estimateTableRead(pendingWork(status, keys ? redoKeys(ctx.session.doc, status, keys, takes) : undefined), { byok: !!key?.byok, model: ttsModel(), ...(keys ? { redo: true } : {}) });
};

/**
 * The redo keys that are lines of this edition's script (in script order, at most TABLE_READ_REDO_MAX). With `takes`
 * (the recording each tap saw), a line whose recording changed since was already done again: it is left out, so a
 * second tap, or one made after a dropped connection hid the first one's answer, never records or pays twice.
 */
const redoKeys = (doc: ComicDoc, status: TableReadStatus, keys: readonly unknown[], takes?: unknown): string[] => {
  const want = new Set(keys.filter((k): k is string => typeof k === 'string' && KEY_RE.test(k)));
  const seen = takes && typeof takes === 'object' && !Array.isArray(takes) ? (takes as Record<string, unknown>) : null;
  const clips = doc.tableRead?.editions[status.lang]?.clips ?? {};
  const retaken = (key: string): boolean => {
    const at = seen ? seen[key] : undefined;
    return typeof at === 'number' && Number.isFinite(at) && clips[key] !== undefined && clips[key].at !== at;
  };
  return status.script.filter((l) => want.has(l.key) && !retaken(l.key)).map((l) => l.key).slice(0, TABLE_READ_REDO_MAX);
};

export async function estimateTableReadAction(ctx: StudioContext, action: TableReadAction): Promise<SpendEstimate> {
  return quoteTableRead(ctx, editionOf(ctx.session.doc, action.lang) ?? ctx.session.doc.format.language);
}

export async function estimateTableRedoAction(ctx: StudioContext, action: TableReadRedoAction): Promise<SpendEstimate> {
  return quoteTableRead(ctx, editionOf(ctx.session.doc, action.lang) ?? ctx.session.doc.format.language, Array.isArray(action.keys) ? action.keys : [], action.takes);
}

const activity = (ctx: StudioContext) => {
  const id = newId('act');
  return {
    progress: (label: string) => ctx.session.emit({ type: 'activity', id, label, phase: 'start', cost: 'text' }),
    end: (label: string, ok: boolean) => ctx.session.emit({ type: 'activity', id, label, phase: 'end', ok, cost: 'text' })
  };
};

/** The sheet opens from this chip (open_reader {tableRead}): Listen, or try the rest again. Plain words for young and
 *  simple creators. */
const sheetStep = (ctx: StudioContext): NextStep => {
  const voice = voiceFor(ctx, ctx.session.doc);
  return { label: voice === 'young' || voice === 'simple' ? 'Hear your story' : 'Open Table read', client: { type: 'open_reader', tableRead: true } };
};

/** One assistant message for the run's end (always its own: the sheet started it, never a Director turn). */
const say = (ctx: StudioContext, opts: RunActionOptions, text: string, tone: 'info' | 'warn' | 'success', runAt?: number) => {
  const view = costViewFor(opts.caps ?? ctx.caps);
  const words = governDollars(plainCopy(text, voiceFor(ctx, ctx.session.doc)), view);
  const card: Card = governCard({ type: 'notice', id: newId('card'), tone, text: words }, view);
  const msg: Msg = { id: newId('msg'), role: 'assistant', text: words, at: Date.now(), cards: [card], nextSteps: [sheetStep(ctx)], ...(runAt ? { runAt } : {}) };
  ctx.session.commit([{ op: 'message', msg }], { origin: 'job' });
  return words;
};

const sleep = (ms: number) => (deps.sleep ? deps.sleep(ms) : new Promise<void>((resolve) => setTimeout(resolve, ms)));

/** Voice one line, trying again after a transient error. */
const voiceWithRetries = async (args: Parameters<typeof voiceLine>[0]): Promise<{ result: VoiceResult; attempts: number }> => {
  let attempt = 0;
  for (;;) {
    attempt += 1;
    try {
      return { result: await voiceLine(args, deps.fetch ?? fetch), attempts: attempt };
    } catch (err) {
      if (!(err instanceof VoiceError) || !err.transient || attempt > TABLE_READ_RETRIES) throw err;
      await sleep(BACKOFF_MS * 2 ** (attempt - 1));
    }
  }
};

/** Check, once per process, that storage takes a recording (before any paid call). */
const checkAudioStore = async (ctx: StudioContext): Promise<boolean> => {
  if (audioStoreOk) return true;
  if (!ctx.assets.saveAudio) return false;
  try {
    const probe = await ctx.assets.saveAudio({ userId: ctx.userId, projectId: ctx.projectId, wav: silentWav() });
    void ctx.assets.remove([probe.path]).catch(() => undefined);
    audioStoreOk = true;
    return true;
  } catch (err) {
    logger.warn('comic_table_read_store_refused', { projectId: ctx.projectId, code: (err as StudioError)?.code ?? 'error' });
    return false;
  }
};

/**
 * Drop the recordings nothing reads any more (shared staleTableReadClips: deleted lines, removed editions; lines on
 * trashed pages keep theirs) and remove their files once the doc no longer names them. At a run's end and on a voice pick.
 */
export const tidyTableRead = (ctx: Pick<StudioContext, 'session' | 'assets' | 'projectId'>): void => {
  const { patches, paths } = staleTableReadClips(ctx.session.doc);
  if (!patches.length) return;
  ctx.session.commit(patches.map((patch) => ({ op: 'table_read' as const, patch })), { origin: 'job', label: 'Table read tidy' });
  // Counts only.
  logger.info('comic_table_read_tidy', { projectId: ctx.projectId, clips: paths.length });
  if (paths.length) void ctx.assets.remove(paths).catch(() => undefined);
};

/** Validate and refuse what only the person's Approve may start. Null = go. */
const refusal = (ctx: StudioContext, opts: RunActionOptions): StartedAction | null => {
  // The Director never starts a recording, a plan of work never carries one, and nothing runs without the person's tap.
  if (opts.collectCard) return finished({ status: 'blocked', message: 'Only you can start a Table read: it opens from Table read in the Read tab, with its cost.', code: 'NOT_AVAILABLE' });
  if (opts.planStep) return finished({ status: 'blocked', message: 'A Table read is never part of a plan of work: start it from Table read in the Read tab.', code: 'NOT_AVAILABLE' });
  if (!opts.confirmed) return finished({ status: 'blocked', message: 'A Table read starts only from its Approve, with its cost shown.', code: 'NOT_AVAILABLE' });
  return null;
};

export async function runTableRead(ctx: StudioContext, action: TableReadAction | TableReadRedoAction, opts: RunActionOptions): Promise<StartedAction> {
  const no = refusal(ctx, opts);
  if (no) return no;
  const why = tableReadUnavailable(ctx, action);
  const key = tableReadKeyOf(ctx);
  if (why || !key) return finished({ status: 'blocked', message: why ?? NO_KEY_OWN, code: 'NOT_AVAILABLE' });
  const lang = editionOf(ctx.session.doc, action.lang) as string;
  // Thrown, so the sheet hears it (a UI tap's outcome message is not shown).
  const live = ctx.session.doc.tableRead?.editions[lang]?.run;
  if (running.has(ctx.session) || (live && live.leaseUntil > Date.now())) {
    throw new StudioError('CONFLICT', 'The table read is recording right now. It carries on in the Read tab.', { status: 409, retryable: true });
  }
  const status = tableReadStatus(ctx.session.doc, lang);
  const redo = action.type === 'table_read_redo';
  const asked = redo && Array.isArray(action.keys) ? action.keys : [];
  const keys = redo ? redoKeys(ctx.session.doc, status, asked, action.takes) : [...status.changed, ...status.missing];
  if (!keys.length) {
    // Up to date (a line was only deleted, say): what nothing reads any more goes now.
    tidyTableRead(ctx);
    const already = redo && redoKeys(ctx.session.doc, status, asked).length > 0;
    return finished({
      status: 'nothing',
      message: !redo
        ? 'Your table read is up to date. Nothing was spent.'
        : already
          ? 'Those lines were already recorded again. Nothing was spent.'
          : 'Those lines aren’t in this edition’s script any more. Nothing was spent.',
      nextSteps: []
    });
  }
  const model = ttsModel();
  const byok = !!key.byok;
  const fmt = costFormatter(costViewFor(opts.caps ?? ctx.caps));
  const quote = estimateTableRead(pendingWork(status, keys), { byok, model, ...(redo ? { redo: true } : {}) });
  const want = new Set(keys);
  const lines = status.script.filter((l) => want.has(l.key));
  const runAt = opts.runAt ?? Date.now();
  const own = new AbortController();
  running.set(ctx.session, { lang, stop: own });
  // The cast it records with is the cast from now on (a character keeps their voice), with the run's lease.
  const castPatch: Record<string, string> = {};
  for (const m of status.cast) castPatch[m.id] = m.voice;
  const total = lines.length;
  const counts = { done: 0, failed: 0, attempts: 0, ms: 0 };
  let leaseUntil = 0;
  const lease = () => {
    leaseUntil = Date.now() + TABLE_READ_LEASE_MS;
    return { total, done: counts.done, failed: counts.failed, leaseUntil };
  };
  /** Less than half the lease is left: the next line outcome renews it (no timer). */
  const leaseLow = () => leaseUntil - Date.now() < TABLE_READ_LEASE_MS / 2;
  ctx.session.commit([{ op: 'table_read', patch: { cast: castPatch, lang, run: lease() } }], { origin: 'job', label: 'Start the table read' });
  const release = holdPendingSpend(ctx.session, quote.usd);
  // The session's Stop (cancel with no turn in flight) or the sheet's own Stop (table_read_stop).
  const sessionSignal = ctx.session.abort.signal;
  const stopped = () => sessionSignal.aborted || own.signal.aborted;
  const charged = { usd: 0, estimated: false };
  type Ended = 'done' | 'stopped' | 'billing' | 'store' | 'failed';
  let ended: Ended = 'done' as Ended;
  const pending: Record<string, TableReadClip> = {};
  const replaced: string[] = [];
  const started = Date.now();
  const live$ = activity(ctx);
  const progressLabel = () => `Recording the table read — ${counts.done} of ${plural(total, 'line')}`;

  /** Commit the lines that landed with the run's progress and a fresh lease (always at the end; mid-run when a few lines
   *  wait or the lease runs low). */
  const flush = (final = false) => {
    const clips = { ...pending };
    for (const k of Object.keys(pending)) delete pending[k];
    if (!Object.keys(clips).length && !final && !leaseLow()) return;
    const before = ctx.session.doc.tableRead?.editions[lang]?.clips ?? {};
    for (const [k, c] of Object.entries(clips)) if (before[k] && before[k].path !== c.path) replaced.push(before[k].path);
    ctx.session.commit([{ op: 'table_read', patch: { lang, clips, run: final ? null : lease() } }], { origin: 'job', label: 'Table read lines' });
    if (replaced.length) void ctx.assets.remove(replaced.splice(0)).catch(() => undefined);
  };

  const recordOne = async (line: TableReadLine): Promise<void> => {
    const voice = voiceOfLine(line, status.cast);
    const seconds = lineSeconds(line.text);
    const promptGuess = Math.ceil((line.text.length + line.direction.length) / 4) + TTS_PROMPT_TOKENS;
    const audioGuess = Math.ceil(seconds * TTS_SECONDS_MARGIN * TTS_AUDIO_TOKENS_PER_SECOND);
    const reserved = await ctx.billing.reserve({ operation: 'comic.table_read.line', provider: 'gemini', model, stage: 'table_read', inputTokens: promptGuess, outputTokens: audioGuess });
    if (reserved.ok === false) throw new StudioError('BILLING_DENIED', reserved.message, { status: 402 });
    const reservation: BillingReservation = reserved.reservation;
    let result: VoiceResult;
    try {
      // Never aborted by Stop once sent: a line already being voiced is finished, kept and charged.
      const out = await voiceWithRetries({ text: line.text, direction: line.direction, voice, model, key: key.key });
      counts.attempts += out.attempts;
      result = out.result;
    } catch (err) {
      await reservation.release(err instanceof VoiceError ? 'voice_failed' : 'voice_error');
      throw err;
    }
    const sound = toWav(result.audio, result.mime);
    const audioTokens = result.audioTokens ?? (sound ? Math.ceil((sound.ms / 1000) * TTS_AUDIO_TOKENS_PER_SECOND) : audioGuess);
    const promptTokens = result.promptTokens ?? promptGuess;
    if (result.audioTokens === undefined || result.promptTokens === undefined) charged.estimated = true;
    const provider = ttsCallUsd(model, promptTokens, audioTokens);
    // The voice was made, so it counts, even if storing it fails below (said so in the end message).
    await reservation.settle({ costUsd: provider, promptTokens, completionTokens: audioTokens });
    charged.usd = round4(charged.usd + provider * (byok ? 1 : PLATFORM_MARKUP));
    if (!sound) throw new VoiceError('The voice model sent no usable audio.', false);
    const stored = await ctx.assets.saveAudio!({ userId: ctx.userId, projectId: ctx.projectId, wav: sound.wav });
    pending[line.key] = { hash: status.hashes[line.key], path: stored.path, ms: sound.ms, at: Date.now() };
    counts.done += 1;
    counts.ms += sound.ms;
    live$.progress(progressLabel());
  };

  const work = (async () => {
    try {
      live$.progress(progressLabel());
      if (!(await checkAudioStore(ctx))) {
        ended = 'store';
        return;
      }
      let next = 0;
      const worker = async () => {
        while (next < lines.length && ended === 'done') {
          if (stopped()) {
            ended = 'stopped';
            return;
          }
          const line = lines[next++];
          try {
            await recordOne(line);
          } catch (err) {
            if (err instanceof StudioError && err.code === 'BILLING_DENIED') {
              ended = 'billing';
              return;
            }
            counts.failed += 1;
            logger.warn('comic_table_read_line_failed', { projectId: ctx.projectId, transient: err instanceof VoiceError ? err.transient : undefined, status: err instanceof VoiceError ? err.status : undefined, code: (err as StudioError)?.code });
          }
          // Every line outcome, landed or failed: a few clips waiting, or the lease running low, commit (and renew).
          if (Object.keys(pending).length >= FLUSH_EVERY || leaseLow()) flush();
        }
      };
      await Promise.all(Array.from({ length: Math.min(TABLE_READ_CONCURRENCY, lines.length) }, worker));
      if (ended === 'done' && stopped() && counts.done + counts.failed < total) ended = 'stopped';
      if (ended === 'done' && counts.failed && !counts.done) ended = 'failed';
    } finally {
      running.delete(ctx.session);
      release();
      try {
        flush(true);
        tidyTableRead(ctx);
      } catch (err) {
        logger.warn('comic_table_read_flush_failed', { projectId: ctx.projectId, code: (err as StudioError)?.code ?? 'error' });
      }
      if (counts.attempts) {
        ctx.session.commit(
          [
            {
              op: 'spend',
              entry: {
                id: newId('sp'),
                at: Date.now(),
                kind: 'table_read',
                label: redo ? `Table read: ${plural(counts.done, 'line')} again` : `Table read: ${plural(counts.done, 'line')}`,
                usd: charged.usd,
                model,
                byok,
                estimated: charged.estimated
              }
            }
          ],
          { origin: 'job' }
        );
      }
      const outcome = ended as Ended;
      live$.end(progressLabel(), outcome === 'done' && !counts.failed);
      // Counts and enums only.
      logger.info('comic_table_read', { projectId: ctx.projectId, byok, redo, outcome, total, done: counts.done, failed: counts.failed, attempts: counts.attempts, audioMs: counts.ms, ms: Date.now() - started });
      const cost = counts.attempts ? fmt.approx(charged.usd) : '';
      const missedNote = counts.failed ? ` ${plural(counts.failed, 'line')} could not be recorded just now; Table read offers ${counts.failed === 1 ? 'it' : 'them'} again.` : '';
      const status2 = tableReadStatus(ctx.session.doc, lang);
      if (outcome === 'store') say(ctx, opts, 'The Table read can’t save its recordings yet, so nothing was recorded and nothing was spent.', 'warn', runAt);
      else if (outcome === 'billing') say(ctx, opts, `Stopped: there was no more credit after ${counts.done} of ${plural(total, 'line')}${cost ? ` (${cost})` : ''}. What was recorded is kept.`, 'warn', runAt);
      else if (outcome === 'stopped') say(ctx, opts, `Stopped after ${counts.done} of ${plural(total, 'line')}${cost ? ` (${cost})` : '. Nothing was spent'}. What was recorded is kept; Table read offers the rest.`, 'info', runAt);
      else if (outcome === 'failed') say(ctx, opts, `None of the ${plural(total, 'line')} could be recorded just now${cost ? ` (the attempts still count: ${cost})` : '. Nothing was spent'}. Try again from Table read.`, 'warn', runAt);
      else if (redo) say(ctx, opts, `Recorded ${plural(counts.done, 'line')} again${cost ? ` (${cost})` : ''}.${missedNote}`, counts.failed ? 'warn' : 'success', runAt);
      else say(ctx, opts, `Your table read is ready: ${plural(status2.current.length, 'line')}, ${lengthWords(status2.seconds)}${cost ? ` (${cost})` : ''}. Listen from Table read in the Read tab.${missedNote}`, counts.failed ? 'warn' : 'success', runAt);
    }
  })();
  const done = ctx.track(work).then(
    () => undefined,
    () => undefined
  );
  const message = governDollars(`Recording ${plural(total, 'line')} (${fmt.approx(quote.usd)}).`, costViewFor(opts.caps ?? ctx.caps));
  return { outcome: { status: 'started', message, estimate: quote }, done, stoppedOnCredit: () => ended === 'billing' };
}
