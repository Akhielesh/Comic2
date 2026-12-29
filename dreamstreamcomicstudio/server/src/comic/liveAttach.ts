// Live work without polling (fx-sleep; docs/features/live-agent.md §11).
//
// POST /projects/:id/stream with `{ kind: 'attach' }` is a stream that only listens. A tab that has no stream of its
// own for a comic (a reload mid-render, a second tab, a phone coming back, a connection that dropped) opens one when
// GET /projects/:id says `live` work is running, instead of reading the comic on a timer. Its `hello` carries the reply
// the director is writing so far (`drafts`), so a tab that joins mid-reply shows it from its first word. Then it hears
// the comic's events as every other stream of the session does (ops, urls, activity, deltas, history) and runs nothing:
// no turn is reserved, nothing is screened, priced or spent. It ends with `done` once the turn, every job and every
// stream request (its closing notice included) have settled (StudioSession.whenSettled), at once when nothing runs, when
// the browser goes (also before the stream opened), or after ATTACH_MAX_MS as a backstop.
// A `done` that leaves work running (the backstop) says so (`live`), and the tab attaches again.
// The same SSE framing and heartbeat as a turn's stream; the route's own middleware (requireActive, the owner check in
// sessionFor) decides who may open it.

import type { Response } from 'express';
import { encodeStudioEvent, hasLiveWork, type StudioEvent } from '../../../shared/comic/events.js';
import { newId } from '../../../shared/comic/doc.js';
import { runningPlanProgress } from './planProgress.js';
import type { StudioSession } from './session.js';

/** The longest an attach stays open (a backstop: work that never settles must not hold a stream, or the container). */
export const ATTACH_MAX_MS = 30 * 60_000;

const round4 = (n: number) => Math.round(n * 10000) / 10000;

export interface AttachOptions {
  heartbeatMs: number;
  /** Override ATTACH_MAX_MS (tests). */
  maxMs?: number;
}

/** Stream the session's running work to `res` until it settles. Never throws once the stream has opened. */
export async function streamLiveWork(session: StudioSession, res: Response, opts: AttachOptions): Promise<void> {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no'
  });
  const send = (event: StudioEvent) => {
    if (res.writableEnded || res.destroyed) return;
    try {
      res.write(`event: ${event.type}\ndata: ${encodeStudioEvent(event)}\n\n`);
    } catch {
      /* socket already closed */
    }
  };
  const startSpend = session.doc.spend.totalUsd;
  // A reply the director is writing right now goes out whole, then its next words as deltas: the catch-up and the
  // subscription happen in one tick, so no word is lost or doubled.
  const drafts = session.replyDrafts;
  send({ type: 'hello', rev: session.doc.rev, turnId: newId('attach'), ...(drafts ? { drafts } : {}) });
  // A page plan being written: every page finished so far, then the next ones as they come.
  const plan = runningPlanProgress(session);
  if (plan) send({ type: 'plan_progress', ...plan });
  const unsubscribe = session.subscribe(send);
  const heartbeat = setInterval(() => {
    if (res.writableEnded || res.destroyed) return;
    try {
      res.write(': keep-alive\n\n');
    } catch {
      /* socket already closed */
    }
  }, opts.heartbeatMs);
  heartbeat.unref?.();
  // One signal for "stop waiting": the browser went, or the backstop passed. The settle waiter leaves with it.
  const stop = new AbortController();
  const onClose = () => stop.abort();
  res.once('close', onClose);
  // The browser may have gone while the route was still loading the comic: that 'close' fired before this listener.
  if (res.destroyed) stop.abort();
  const backstop = setTimeout(() => stop.abort(), opts.maxMs ?? ATTACH_MAX_MS);
  backstop.unref?.();
  try {
    await session.whenSettled(stop.signal);
  } finally {
    stop.abort();
    unsubscribe();
    clearInterval(heartbeat);
    clearTimeout(backstop);
    res.off('close', onClose);
    // What the work spent while this tab watched (the stream that started it reports its own total too), and what still
    // runs when the attach stopped before it settled (the backstop): the tab attaches again instead of going quiet.
    const live = session.live;
    send({ type: 'done', rev: session.doc.rev, spentUsd: round4(Math.max(0, session.doc.spend.totalUsd - startSpend)), ...(hasLiveWork(live) ? { live } : {}) });
    if (!res.writableEnded) res.end();
  }
}
