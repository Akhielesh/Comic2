// Trying a "Wait and retry" (dr-resume; docs/features/reliability.md § Outages): the engine the routes call on the next
// natural request for a comic. The wait itself, its card helpers and the free `outage_wait` action live in
// actions/outageWait.ts (the action registry loads that file, so it never imports this one's jobs.ts at load).

import { OUTAGE_WAIT_MAX_MS, type ComicDoc, type OutageWait } from '../../../shared/comic/doc.js';
import type { StudioCaps } from '../../../shared/comic/capabilities.js';
import type { HealthState, ModelHealth } from '../../../shared/comic/modelHealth.js';
import { getImageModel, type ImageModelSpec } from '../../../shared/comic/models.js';
import type { StudioAction } from '../../../shared/comic/ops.js';
import { logger } from '../lib/logger.js';
import { findOutage, nicknameOf, spendBlockedOf, stampWait, waitingCards } from './actions/outageWait.js';
import { isGatedSpend, spendModelIds, startAction, type StartedAction } from './jobs.js';
import { getModelHealth } from './models/health.js';
import { StudioError, type StudioContext, type StudioKeys } from './types.js';

export { hasWaitingOutage, waitingCards } from './actions/outageWait.js';

/** The health states a wait starts on (the preflight never blocks them either). */
const READY: ReadonlySet<HealthState> = new Set<HealthState>(['ok', 'unknown']);

/**
 * An approval the person has not answered yet: an open gate, or a plan of work waiting for its one Approve. A retry that
 * re-gates would take the one gate slot and close theirs ("a newer approval replaced it"), so a wait leaves it to them
 * first and keeps waiting. Not the comic's Book card: it stays up until the comic is drawn, and a question beside it only
 * makes it wait (jobs.ts commitGate), so what the person already asked for is tried as before.
 */
const approvalOpen = (doc: ComicDoc): boolean =>
  doc.gate?.status === 'open' || (doc.workPlan?.status === 'proposed' && doc.workPlan.kind !== 'book');

export interface OutageTryOptions {
  /** This request's caps (the spend path reads them). */
  caps?: StudioCaps;
  /** The spend this request itself asks for: a wait for the same work is the person doing it now, so it stops waiting. */
  asked?: StudioAction;
  /** Tests: the clock and the health read. */
  now?: () => number;
  health?: (spec: ImageModelSpec, opts: { keys?: StudioKeys }) => Promise<ModelHealth>;
}

/** A value with every object's keys sorted (a stable JSON form). */
const stable = (v: unknown): unknown =>
  Array.isArray(v)
    ? v.map(stable)
    : v && typeof v === 'object'
      ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, stable((v as Record<string, unknown>)[k])]))
      : v;
/** A spend without its quote: two asks for the same work compare equal whatever price they carried. */
const workKey = (action: StudioAction): string => {
  const { quotedUsd: _q, ...rest } = action as StudioAction & { quotedUsd?: number };
  return JSON.stringify(stable(rest));
};

/** One try at a time per comic: a second request while one runs shares its answer (nothing starts twice). */
const trying = new WeakMap<object, Promise<number>>();

/**
 * Try every waiting wait on this comic (see the header). Never throws. Resolves with how many really started (a claimed
 * wait the spend path then refused, by a stale price or a balance, is not counted). The started run is
 * tracked by `ctx` (a `live` job: a tab that opens the comic attaches to it; a stream request waits for it like any run it
 * starts).
 */
export function tryOutageWaits(ctx: StudioContext, opts: OutageTryOptions = {}): Promise<number> {
  const session = ctx.session as object;
  const running = trying.get(session);
  if (running) return running;
  const work = runTries(ctx, opts)
    .catch((err: unknown) => {
      logger.warn('comic_wait_try_failed', { projectId: ctx.projectId, message: (err as Error)?.message });
      return 0;
    })
    .finally(() => trying.delete(session));
  trying.set(session, work);
  return work;
}

async function runTries(ctx: StudioContext, opts: OutageTryOptions): Promise<number> {
  // A restricted account cannot spend: its waits stay as they are (they expire after a day).
  if (spendBlockedOf(ctx)) return 0;
  const now = opts.now ?? Date.now;
  const read = opts.health ?? getModelHealth;
  const healthOf = new Map<string, Promise<HealthState | null>>();
  let started = 0;
  for (const { id } of waitingCards(ctx.session.doc)) {
    const found = findOutage(ctx.session.doc, id);
    const wait = found?.card.wait;
    if (!found || wait?.state !== 'waiting') continue;
    const settle = (state: OutageWait['state'], note?: string) => stampWait(ctx, found, { ...wait, state, at: now(), ...(note ? { note } : {}) });
    const action = found.card.blockedAction;
    if (!action || !isGatedSpend(action)) {
      settle('refused', 'There was nothing left to retry.');
      continue;
    }
    if (opts.asked && workKey(opts.asked) === workKey(action)) {
      settle('stopped');
      continue;
    }
    if (now() - wait.runAt > OUTAGE_WAIT_MAX_MS) {
      settle('expired');
      continue;
    }
    const spec = getImageModel(found.card.modelId);
    if (!spec) {
      settle('refused', 'That model is no longer offered, so nothing started.');
      continue;
    }
    const models = spendModelIds(ctx.session.doc, action);
    if (models.length && !models.includes(spec.id)) {
      settle('refused', `The comic draws with ${nicknameOf(models[0])} now, so nothing started.`);
      continue;
    }
    // The person has an approval to answer first: it stays waiting (no health read), and the next request after they
    // answer tries it.
    if (approvalOpen(ctx.session.doc)) continue;
    let state = healthOf.get(spec.id);
    if (!state) {
      state = read(spec, { keys: ctx.keys }).then(
        (h) => h.state,
        (err: unknown) => {
          logger.warn('comic_wait_health_failed', { projectId: ctx.projectId, modelId: spec.id, message: (err as Error)?.message });
          return null;
        }
      );
      healthOf.set(spec.id, state);
    }
    const health = await state;
    if (!health || !READY.has(health)) continue;
    // Claim it on the card before anything awaits again: a second request (or a Don't retry) sees it started. An approval
    // that opened during the health read (an earlier wait's retry re-gated) still comes first.
    const claim = findOutage(ctx.session.doc, id);
    const claimed = claim?.card.wait;
    if (!claim || claimed?.state !== 'waiting' || approvalOpen(ctx.session.doc)) continue;
    stampWait(ctx, claim, { ...claimed, state: 'started', at: now() });
    const refuse = (note: string) => {
      const after = findOutage(ctx.session.doc, id);
      if (after?.card.wait) stampWait(ctx, after, { ...after.card.wait, state: 'refused', at: now(), note });
    };
    const sent = { ...action, ...(claimed.quotedUsd !== undefined ? { quotedUsd: claimed.quotedUsd } : {}) } as StudioAction;
    let run: StartedAction;
    try {
      run = await startAction(ctx, sent, { confirmed: true, origin: 'user', runAt: claimed.runAt, ...(opts.caps ? { caps: opts.caps } : {}) });
    } catch (err) {
      logger.warn('comic_wait_start_failed', { projectId: ctx.projectId, action: action.type, code: (err as { code?: string })?.code, message: (err as Error)?.message });
      refuse(err instanceof StudioError && err.userMessage ? err.userMessage.slice(0, 200) : "It couldn't start. You can try again.");
      continue;
    }
    void ctx.track(run.done);
    const outcome = run.outcome;
    if (outcome.status === 'gated') refuse('It waits for your OK in the chat.');
    else if (outcome.status === 'blocked') refuse("It didn't start. The newest message says why.");
    else if (outcome.status === 'nothing') refuse('Everything it would draw is already drawn.');
    else started += 1;
    logger.info('comic_wait_tried', { projectId: ctx.projectId, action: action.type, modelId: spec.id, outcome: outcome.status });
  }
  return started;
}
