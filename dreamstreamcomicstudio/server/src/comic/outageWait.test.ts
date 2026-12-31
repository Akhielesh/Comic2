// @vitest-environment node
// "Wait and retry" (dr-resume; docs/features/reliability.md § Outages): the wait lives on the outage card, arming it is
// free and binds the price, and nothing starts until a request for the comic finds the model back: then the blocked
// action runs ONCE through the normal spend path, as the person's own tap, its messages carrying the moment they asked.
// Fakes only (no provider call, no network): the health port, images, billing and docs are synthetic.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { emptyRender, OUTAGE_WAIT_MAX_MS, type Card, type ComicDoc, type ImageModelLock } from '../../../shared/comic/doc.js';
import { DEFAULT_CAPS, type StudioCaps } from '../../../shared/comic/capabilities.js';
import { hasWaitingOutage, tryOutageWaits } from './outageWait.js';
import { JOB_TIMINGS, startAction, type RunActionOptions } from './jobs.js';
import { fakeModelHealth, type FakeModelHealth } from './models/health.fakes.js';
import { newSession, plannedDoc, testContext } from './orchestrator.fakes.js';
import { analyzePageRender } from './vision.js';
import { checkRenderSafety, onRenderVerdict } from './safety/index.js';
import { castOpsForUncast, findUncastBeings } from './castScan.js';
import { proposeWorkPlan } from './workPlan.js';
import { StudioError } from './types.js';

vi.mock('./vision.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./vision.js')>();
  return { ...actual, analyzePageRender: vi.fn(actual.analyzePageRender) };
});
vi.mock('./safety/index.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./safety/index.js')>();
  return { ...actual, onRenderVerdict: vi.fn(actual.onRenderVerdict), checkRenderSafety: vi.fn(actual.checkRenderSafety) };
});
vi.mock('./castScan.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./castScan.js')>();
  return { ...actual, findUncastBeings: vi.fn(actual.findUncastBeings), castOpsForUncast: vi.fn(actual.castOpsForUncast) };
});

const TIMINGS = { ...JOB_TIMINGS };
beforeEach(() => {
  JOB_TIMINGS.retryBackoffMs = 0;
  JOB_TIMINGS.saveRetryMs = 0;
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.mocked(analyzePageRender).mockRejectedValue(new StudioError('RATE_LIMIT', 'The page checker is busy.', { retryable: true }));
  vi.mocked(onRenderVerdict).mockResolvedValue(undefined);
  vi.mocked(checkRenderSafety).mockResolvedValue(undefined);
  vi.mocked(findUncastBeings).mockReturnValue([]);
  vi.mocked(castOpsForUncast).mockReturnValue([]);
});
afterEach(() => {
  Object.assign(JOB_TIMINGS, TIMINGS);
  vi.restoreAllMocks();
});

const PAID_CAPS: StudioCaps = { ...DEFAULT_CAPS, plan: 'paid', qualityTiers: ['draft', 'standard', 'pro'], modelOverride: true };
const UI: RunActionOptions = { confirmed: true, caps: PAID_CAPS, origin: 'user' };
const MODEL = 'nano-banana-2.1';
const ROUTE_MODEL = 'google/gemini-nano-banana-2.1';
const lockTo = (modelId: string): ImageModelLock => ({ modelId, lockedAt: 1_700_000_000_000, origin: 'first_render' });

/** plannedDoc with its sheets drawn and the comic locked to the model (pages not drawn yet). */
const drawnDoc = (): ComicDoc => {
  const doc = plannedDoc();
  doc.planStatus = 'approved';
  const sheet = (id: string) => ({ ...emptyRender(), status: 'ready' as const, model: MODEL, asset: { path: `u/user-1/p/proj-1/img/${id}.webp`, source: 'generated' as const, model: MODEL, at: 1, w: 1024, h: 1024 } });
  doc.cast = doc.cast.map((c) => ({ ...c, sheet: sheet(c.id) }));
  doc.places = doc.places.map((p) => ({ ...p, sheet: sheet(p.id) }));
  doc.imageModel = lockTo(MODEL);
  return doc;
};

type Outage = Extract<Card, { type: 'model_outage' }>;
const outageOf = (doc: ComicDoc): Outage => {
  const card = doc.conversation.flatMap((m) => m.cards || []).find((c): c is Outage => c.type === 'model_outage');
  if (!card) throw new Error('no outage card');
  return card;
};

/** A comic whose page run was refused by the preflight (the model is down): one outage card with its blocked action. */
const pausedComic = async (health: FakeModelHealth = fakeModelHealth()) => {
  health.forceRoute('openrouter', ROUTE_MODEL, 'down', 'Every provider reports a problem');
  const session = newSession(drawnDoc());
  const ctx = testContext(session, { health, caps: PAID_CAPS });
  const blocked = await startAction(ctx, { type: 'render_pages', pageIds: ['pg_1', 'pg_2'] }, UI);
  expect(blocked.outcome.status).toBe('blocked');
  expect(ctx.imagesFake.calls).toHaveLength(0);
  return { session, ctx, health, card: outageOf(session.doc) };
};

describe('arming "Wait and retry" (outage_wait)', () => {
  it('stamps the wait on the card with the moment and the price now; nothing runs, nothing is reserved', async () => {
    const { session, ctx, card } = await pausedComic();
    const before = Date.now();
    const armed = await startAction(ctx, { type: 'outage_wait', cardId: card.id }, UI);
    expect(armed.outcome.status).toBe('done');
    const wait = outageOf(session.doc).wait!;
    expect(wait.state).toBe('waiting');
    expect(wait.runAt).toBeGreaterThanOrEqual(before);
    expect(wait.quotedUsd).toBeGreaterThan(0);
    expect(hasWaitingOutage(session.doc)).toBe(true);
    expect(ctx.imagesFake.calls).toHaveLength(0);
    expect(ctx.billingFake.reserves).toHaveLength(0);
    // Again is a no-op; Don't retry stops it; a stopped wait can be asked for again.
    await startAction(ctx, { type: 'outage_wait', cardId: card.id }, UI);
    expect(outageOf(session.doc).wait!.runAt).toBe(wait.runAt);
    await startAction(ctx, { type: 'outage_wait', cardId: card.id, stop: true }, UI);
    expect(outageOf(session.doc).wait).toMatchObject({ state: 'stopped', runAt: wait.runAt });
    expect(hasWaitingOutage(session.doc)).toBe(false);
    await startAction(ctx, { type: 'outage_wait', cardId: card.id }, UI);
    expect(outageOf(session.doc).wait!.state).toBe('waiting');
  });

  it('keeps the quote the blocked action already carried', async () => {
    const { session, ctx, card } = await pausedComic();
    const msg = session.doc.conversation.find((m) => m.cards?.some((c) => c.id === card.id))!;
    const quoted = { ...card, blockedAction: { type: 'render_pages', pageIds: ['pg_1'], quotedUsd: 0.07 } } as Outage;
    session.commit([{ op: 'message_patch', id: msg.id, patch: { cards: [quoted] } }]);
    await startAction(ctx, { type: 'outage_wait', cardId: card.id }, UI);
    expect(outageOf(session.doc).wait).toMatchObject({ state: 'waiting', quotedUsd: 0.07 });
  });

  it('refuses a card that is gone, has nothing to retry, already started, or an account that cannot spend', async () => {
    const { session, ctx, card } = await pausedComic();
    expect((await startAction(ctx, { type: 'outage_wait', cardId: 'card_nope' }, UI)).outcome.status).toBe('blocked');
    await expect(startAction(ctx, { type: 'outage_wait', cardId: '' }, UI)).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    const msg = session.doc.conversation.find((m) => m.cards?.some((c) => c.id === card.id))!;
    const { blockedAction: _b, ...bare } = card;
    session.commit([{ op: 'message_patch', id: msg.id, patch: { cards: [bare as Outage] } }]);
    expect((await startAction(ctx, { type: 'outage_wait', cardId: card.id }, UI)).outcome.status).toBe('blocked');
    session.commit([{ op: 'message_patch', id: msg.id, patch: { cards: [{ ...card, wait: { state: 'started', runAt: 1, at: 2 } }] } }]);
    expect((await startAction(ctx, { type: 'outage_wait', cardId: card.id }, UI)).outcome).toMatchObject({ status: 'blocked' });
    expect(outageOf(session.doc).wait!.state).toBe('started');
    session.commit([{ op: 'message_patch', id: msg.id, patch: { cards: [card] } }]);
    const restricted = Object.assign(ctx, { spendBlocked: 'Your account is limited right now.' });
    expect((await startAction(restricted, { type: 'outage_wait', cardId: card.id }, UI)).outcome).toMatchObject({ status: 'blocked', message: 'Your account is limited right now.' });
    expect(outageOf(session.doc).wait).toBeUndefined();
  });
});

describe('trying a waiting wait (the next request for the comic)', () => {
  it('nothing starts without a request: time passing and the model coming back change nothing until a try', async () => {
    const { session, ctx, health, card } = await pausedComic();
    await startAction(ctx, { type: 'outage_wait', cardId: card.id }, UI);
    health.forceRoute('openrouter', ROUTE_MODEL, 'ok');
    await new Promise((r) => setTimeout(r, 30));
    expect(ctx.imagesFake.calls).toHaveLength(0);
    expect(outageOf(session.doc).wait!.state).toBe('waiting');
  });

  it('a model still down or half-open leaves it waiting (one health read per model, nothing spent)', async () => {
    const { session, ctx, health, card } = await pausedComic();
    await startAction(ctx, { type: 'outage_wait', cardId: card.id }, UI);
    const reads: string[] = [];
    const read = (spec: { id: string }) => {
      reads.push(spec.id);
      return health.getModelHealth(spec as never, { keys: ctx.keys });
    };
    expect(await tryOutageWaits(ctx, { caps: PAID_CAPS, health: read as never })).toBe(0);
    health.forceRoute('openrouter', ROUTE_MODEL, 'degraded');
    expect(await tryOutageWaits(ctx, { caps: PAID_CAPS, health: read as never })).toBe(0);
    expect(reads).toEqual([MODEL, MODEL]);
    expect(outageOf(session.doc).wait!.state).toBe('waiting');
    expect(ctx.imagesFake.calls).toHaveLength(0);
  });

  it('a model back starts the blocked action ONCE, as the person’s tap, its messages carrying the moment they asked', async () => {
    const { session, ctx, health, card } = await pausedComic();
    await startAction(ctx, { type: 'outage_wait', cardId: card.id }, UI);
    const { runAt } = outageOf(session.doc).wait!;
    const before = session.doc.conversation.length;
    health.forceRoute('openrouter', ROUTE_MODEL, 'ok');
    // Two requests at once (a reload and a message) share one try: one start between them.
    const [a, b] = await Promise.all([tryOutageWaits(ctx, { caps: PAID_CAPS }), tryOutageWaits(ctx, { caps: PAID_CAPS })]);
    expect([a, b]).toEqual([1, 1]);
    const queued = ctx.events.flatMap((e) => (e.type === 'ops' ? e.ops : [])).filter((o) => o.op === 'render' && o.target.kind === 'page' && o.target.id === 'pg_1' && o.patch?.status === 'queued');
    expect(queued).toHaveLength(1);
    expect(outageOf(session.doc).wait).toMatchObject({ state: 'started', runAt, at: expect.any(Number) });
    await ctx.settled();
    expect(ctx.imagesFake.calls.length).toBeGreaterThan(0);
    expect(session.doc.pages.filter((p) => ['pg_1', 'pg_2'].includes(p.id)).every((p) => p.render.status === 'ready')).toBe(true);
    const added = session.doc.conversation.slice(before).filter((m) => m.role === 'assistant');
    expect(added.length).toBeGreaterThan(0);
    for (const m of added) expect(m.runAt, m.text).toBe(runAt);
    // Done: a later request starts nothing again.
    const calls = ctx.imagesFake.calls.length;
    expect(await tryOutageWaits(ctx, { caps: PAID_CAPS })).toBe(0);
    await ctx.settled();
    expect(ctx.imagesFake.calls).toHaveLength(calls);
  });

  it('no live data either way (a woken container, a key-only route) is not trouble: it starts', async () => {
    const { session, ctx, health, card } = await pausedComic();
    await startAction(ctx, { type: 'outage_wait', cardId: card.id }, UI);
    health.forceRoute('openrouter', ROUTE_MODEL, undefined);
    expect(await tryOutageWaits(ctx, { caps: PAID_CAPS })).toBe(1);
    await ctx.settled();
    expect(outageOf(session.doc).wait!.state).toBe('started');
  });

  it('a price that went up waits for Approve (the bound quote re-gates); the card says it needs an OK', async () => {
    const { session, ctx, health, card } = await pausedComic();
    const msg = session.doc.conversation.find((m) => m.cards?.some((c) => c.id === card.id))!;
    session.commit([{ op: 'message_patch', id: msg.id, patch: { cards: [{ ...card, wait: { state: 'waiting', runAt: Date.now(), quotedUsd: 0.0001 } }] } }]);
    health.forceRoute('openrouter', ROUTE_MODEL, 'ok');
    expect(await tryOutageWaits(ctx, { caps: PAID_CAPS })).toBe(0);
    await ctx.settled();
    expect(ctx.imagesFake.calls).toHaveLength(0);
    expect(session.doc.gate?.status).toBe('open');
    expect(outageOf(session.doc).wait).toMatchObject({ state: 'refused', note: 'It waits for your OK in the chat.' });
  });

  it('expires after a day, and a comic that moved to another model refuses it, with no health read and nothing spent', async () => {
    const { session, ctx, card } = await pausedComic();
    const msg = session.doc.conversation.find((m) => m.cards?.some((c) => c.id === card.id))!;
    const read = vi.fn();
    session.commit([{ op: 'message_patch', id: msg.id, patch: { cards: [{ ...card, wait: { state: 'waiting', runAt: Date.now() - OUTAGE_WAIT_MAX_MS - 1 } }] } }]);
    await tryOutageWaits(ctx, { caps: PAID_CAPS, health: read });
    expect(outageOf(session.doc).wait!.state).toBe('expired');
    session.commit([
      { op: 'message_patch', id: msg.id, patch: { cards: [{ ...card, wait: { state: 'waiting', runAt: Date.now() } }] } },
      { op: 'image_model', lock: lockTo('nano-banana-pro') }
    ]);
    await tryOutageWaits(ctx, { caps: PAID_CAPS, health: read });
    expect(outageOf(session.doc).wait).toMatchObject({ state: 'refused', note: expect.stringMatching(/^The comic draws with .+ now, so nothing started\.$/) });
    expect(read).not.toHaveBeenCalled();
    expect(ctx.imagesFake.calls).toHaveLength(0);
  });

  it('an account that cannot spend leaves its waits as they are', async () => {
    const { session, ctx, health, card } = await pausedComic();
    await startAction(ctx, { type: 'outage_wait', cardId: card.id }, UI);
    health.forceRoute('openrouter', ROUTE_MODEL, 'ok');
    const restricted = Object.assign(ctx, { spendBlocked: 'Your account is limited right now.' });
    expect(await tryOutageWaits(restricted, { caps: PAID_CAPS })).toBe(0);
    expect(outageOf(session.doc).wait!.state).toBe('waiting');
  });

  it('an approval the person has not answered keeps it waiting (no health read, their Approve untouched); answered, it starts', async () => {
    const { session, ctx, health, card } = await pausedComic();
    await startAction(ctx, { type: 'outage_wait', cardId: card.id }, UI);
    health.forceRoute('openrouter', ROUTE_MODEL, 'ok');
    // An open Approve: the cover, clicked at a price that has since moved.
    const gated = await startAction(ctx, { type: 'render_cover', quotedUsd: 0.0001 }, UI);
    expect(gated.outcome.status).toBe('gated');
    const gate = session.doc.gate!;
    const read = vi.fn();
    expect(await tryOutageWaits(ctx, { caps: PAID_CAPS, health: read })).toBe(0);
    expect(read).not.toHaveBeenCalled();
    expect(session.doc.gate).toMatchObject({ id: gate.id, status: 'open' });
    expect(outageOf(session.doc).wait!.state).toBe('waiting');
    expect(ctx.imagesFake.calls).toHaveLength(0);
    // "Not now" answers it: the next request starts the wait.
    await startAction(ctx, { type: 'decline_gate', gateId: gate.id }, UI);
    expect(await tryOutageWaits(ctx, { caps: PAID_CAPS })).toBe(1);
    await ctx.settled();
    expect(outageOf(session.doc).wait!.state).toBe('started');
  });

  it('the Book card, up until the comic is drawn, never holds a wait back; what the wait draws leaves the card', async () => {
    const { session, ctx, health, card } = await pausedComic();
    await startAction(ctx, { type: 'outage_wait', cardId: card.id }, UI);
    const book = await proposeWorkPlan(ctx, 'book', { origin: 'job', minSteps: 1 });
    expect(book.ok).toBe(true);
    health.forceRoute('openrouter', ROUTE_MODEL, 'ok');
    expect(await tryOutageWaits(ctx, { caps: PAID_CAPS })).toBe(1);
    await ctx.settled();
    expect(outageOf(session.doc).wait!.state).toBe('started');
    expect(ctx.imagesFake.calls.length).toBeGreaterThan(0);
  });

  it('the person asking for the same work now stops the wait (it never runs twice)', async () => {
    const { session, ctx, health, card } = await pausedComic();
    await startAction(ctx, { type: 'outage_wait', cardId: card.id }, UI);
    health.forceRoute('openrouter', ROUTE_MODEL, 'ok');
    const asked = { ...card.blockedAction!, quotedUsd: 9 } as never;
    expect(await tryOutageWaits(ctx, { caps: PAID_CAPS, asked })).toBe(0);
    expect(outageOf(session.doc).wait!.state).toBe('stopped');
    expect(ctx.imagesFake.calls).toHaveLength(0);
  });
});
