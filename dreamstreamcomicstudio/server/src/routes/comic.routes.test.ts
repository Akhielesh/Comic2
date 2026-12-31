import http from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';
import sharp from 'sharp';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { MAX_CONFIRMED_AGO_MS, type StudioEvent } from '../../../shared/comic/events.js';
import { needsYouOf } from '../../../shared/comic/attention.js';
import { createEmptyDoc, DIRECTOR_DRAFT_IDEA_LIMIT, emptyRender, normalizeDoc, pageSpecHash, type Card, type ComicDoc, type OutageWait, type RefAsset } from '../../../shared/comic/doc.js';
import { goldenBook } from '../../../shared/comic/handmade/__fixtures__/synthStory.js';
import { quoteHandmadePlan } from '../../../shared/comic/handmade/planQuote.js';
import { HANDMADE_DRAFT_WAIT } from '../../../shared/comic/handmade/step.js';
import { NON_SPEND_ACTION_TYPES, SPEND_ACTION_TYPES, type StudioAction } from '../../../shared/comic/ops.js';
import type { PublicComicPayload, PublicPublicationInfo } from '../../../shared/comic/publication.js';
import type { StudioUsage } from '../../../shared/comic/capabilities.js';
import { SAFE_TAKE_LINE, type ContentRating, type SafetyVerdict } from '../../../shared/comic/safety.js';
import { __resetSessionsForTests, drainStudioSessions, peekStudioSession, stopStudioWorkFor } from '../comic/session.js';
import { __resetAccessCacheForTests } from '../comic/access.js';
import { runDirectorDraft } from '../comic/directorDraft.js';
import { recoveryOps, DIRECTOR_DRAFT_LEASE_MS, StudioSession } from '../comic/session.js';
import { sanitizePublicDoc } from '../comic/store.js';
import { runDirectorTurn } from '../comic/director.js';
import { closingSteps } from '../comic/closingSteps.js';
import { lineVariants, variantIndex } from '../comic/voice/lines/index.js';
import { respondBlocked, screenTurnInput as realScreenTurnInput, type ScreenResult } from '../comic/safety/index.js';
import { expand, installSafetyFakes, resetSafety, type SafetyFakes } from '../comic/safety/testkit.js';
import type { RoutedIntent } from '../comic/intents.js';
import {
  KEYS,
  fakeAssetStore,
  fakeBilling,
  fakeDocStore,
  fakeImages,
  plannedDoc,
  scriptedLlm,
  type FakeAssetStore,
  type FakeDocStore,
  type FakeImages,
  type ScriptedLlm
} from '../comic/orchestrator.fakes.js';
import { JOB_TIMINGS, MAX_STYLE_DIRECTIONS, estimateSpendAction, noticeCard, planPagesUsd, spendIsByok } from '../comic/jobs.js';
import { PLAN_WRITER_PASSES } from '../comic/writer.js';
import { textRatesOf } from '../../../shared/comic/priceBook.js';
import { actionHandlerFor } from '../comic/actions/index.js';
import type { ActionHandler } from '../comic/extensions.js';
import { CONSISTENCY_NOT_AVAILABLE } from '../comic/actions/consistency.js';
import { FLATTEN_NOT_AVAILABLE } from '../comic/actions/editor.js';
import { __setModelHealthForTests, type ModelHealthPort } from '../comic/models/health.js';
import { fakeModelHealth } from '../comic/models/health.fakes.js';
import { resolveImageJob } from '../../../shared/comic/models.js';
import { deriveLock } from '../../../shared/comic/modelLock.js';
import { registryPriceBook } from '../comic/models/index.js';
import { setImageCallRecorder, type ImageCallRecorder } from '../comic/billing.js';
import { StudioError, type CreditPort, type StudioKeys } from '../comic/types.js';
import { encodeUploadBuffer as realEncodeUploadBuffer } from '../comic/assets.js';
import {
  HANDS_ON_DRAFT_MESSAGE,
  HIDDEN_MESSAGE_TEXT,
  RESTRICTED_SPEND_MESSAGE,
  STREAM_ACTION_TYPES,
  actionInputText,
  blockedAssetPaths,
  createComicPublicRouter,
  createComicRouter,
  isCostlyRequest,
  legacyImportOps,
  parseFocus,
  parseOptionAnswer,
  parseStreamRequest,
  rehomeLegacyRefs,
  restrictedRefusal
} from './comic.js';

// Wrap the real director so tests can see what the route handed it (focus, safety note).
vi.mock('../comic/director.js', async (importOriginal) => {
  const mod = await importOriginal<typeof import('../comic/director.js')>();
  return { ...mod, runDirectorTurn: vi.fn(mod.runDirectorTurn) };
});

const draftExecutor = vi.fn<typeof runDirectorDraft>();
let store: FakeDocStore;
let assets: FakeAssetStore;
let llm: ScriptedLlm;
let images: FakeImages;
let server: http.Server;
let base: string;
/** Moderation state the fake requireActiveUser() reports for every request. */
let moderation: 'active' | 'restricted' | 'suspended';
let cooldown: { until: number } | null;
let screen: (input: { text: string; attachments: RefAsset[]; sourceText?: string; rating: ContentRating }, ctx?: Parameters<typeof realScreenTurnInput>[0]) => Promise<ScreenResult>;
let screenCalls: { text: string; attachments: RefAsset[]; sourceText?: string; rating: ContentRating }[];
let blockedResponses: string[];
let intent: ((text: string) => RoutedIntent | null) | null;
let plans: Map<string, string>;
let publications: Map<string, PublicComicPayload>;
let publicLoads: string[];
/** caps.usage the router reports (P2-SERVER); undefined = the usage lookup is off. */
let usage: StudioUsage | undefined;
/** COMIC_FAST_INTENTS for the router under test. */
let fast: boolean;
/** The process-wide model-health port and image-call recorder the run wiring reads, swapped for fakes per test. */
let realHealth: ModelHealthPort;
let realRecorder: ImageCallRecorder | null;
/** A usage notice the billing settle would raise on a GET's request (a wait started on open); null = none. */
let openNotice: string | null;
/** The keys a request draws with, and what the owner's own key has left (undefined: no reading, nothing blocks). */
let keys: StudioKeys;
let credit: CreditPort | undefined;

const ALLOW: ScreenResult = { decision: 'allow', categories: [], strike: 0, blockedAttachmentPaths: [] };

const app = express();
app.use(express.json({ limit: '25mb' }));
app.use((req, _res, next) => {
  const user = req.header('x-test-user');
  if (user) req.user = { id: user };
  if (openNotice && req.method === 'GET') req.allowanceNotices = [{ level: 'warn', message: openNotice }] as never;
  next();
});
app.use('/api/comic/public', (req, res, next) =>
  createComicPublicRouter({
    store,
    assets,
    loadPublicByProjectId: async (id) => {
      publicLoads.push(id);
      return publications.get(id) ?? null;
    }
  })(req, res, next)
);
app.use('/api/comic', (req, res, next) =>
  createComicRouter({
    store,
    assets,
    // A real context (context.ts), so spends run the money-safe preflight and price with the request's PriceBook
    // (M1-LOCK-SERVER): registry prices here, and the process health port is a fake (beforeEach) — no test reaches
    // openrouter.ai, whose live status would otherwise decide whether these spends start.
    draftExecutor,
    contextDeps: () => ({ keys, ...(credit ? { credit } : {}), llm, images: images.generate, billing: fakeBilling(), prices: async () => registryPriceBook() }),
    qualityAccess: async () => ({ ok: true }),
    capsDeps: {
      billingEnabled: true,
      planFor: async (userId) => plans.get(userId) ?? 'free',
      isAdminFor: async (r) => r.user?.id === 'admin-1',
      accountCeilingFor: async () => 'PG-13'
    },
    requireActive: (_req, res, next) => {
      if (moderation === 'suspended') {
        res.status(403).json({ error: { message: 'This account is suspended.', code: 'FORBIDDEN' } });
        return;
      }
      res.locals.moderationStatus = moderation;
      next();
    },
    safety: {
      cooldownFor: async () => cooldown,
      screenTurnInput: async (ctx, input) => {
        screenCalls.push(input);
        return screen(input, ctx);
      },
      respondBlocked: async (ctx, prepared, result) => {
        blockedResponses.push(prepared.userMsgId);
        await respondBlocked(ctx, prepared, result);
      }
    },
    ...(intent ? { routeIntent: (_doc, text) => intent!(text) } : {}),
    usageFor: async () => usage,
    fastIntents: fast,
    heartbeatMs: 20
  })(req, res, next)
);

beforeAll(async () => {
  server = app.listen(0);
  await new Promise<void>((r) => server.once('listening', () => r()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>((r) => server.close(() => r())));

beforeEach(() => {
  JOB_TIMINGS.retryBackoffMs = 0;
  draftExecutor.mockReset().mockResolvedValue({});
  store = fakeDocStore();
  assets = fakeAssetStore();
  llm = scriptedLlm();
  images = fakeImages();
  moderation = 'active';
  cooldown = null;
  screen = async () => ALLOW;
  screenCalls = [];
  blockedResponses = [];
  intent = null;
  plans = new Map();
  publications = new Map();
  publicLoads = [];
  usage = undefined;
  fast = false;
  openNotice = null;
  keys = KEYS;
  credit = undefined;
  __resetAccessCacheForTests();
  realHealth = __setModelHealthForTests(fakeModelHealth());
  realRecorder = setImageCallRecorder({ record() {} });
  vi.mocked(runDirectorTurn).mockClear();
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => {
  __resetSessionsForTests();
  __setModelHealthForTests(realHealth);
  setImageCallRecorder(realRecorder);
  vi.restoreAllMocks();
});

const api = (path: string, init: { method?: string; user?: string; body?: unknown } = {}) =>
  fetch(`${base}${path}`, {
    method: init.method || (init.body !== undefined ? 'POST' : 'GET'),
    headers: { 'content-type': 'application/json', ...(init.user ? { 'x-test-user': init.user } : {}) },
    ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {})
  });

/** Parse a complete SSE body into events (comments skipped), checking the framing. */
const parseSse = (body: string): StudioEvent[] =>
  body
    .split('\n\n')
    .filter((block) => block.trim() && !block.startsWith(':'))
    .map((block) => {
      const lines = block.split('\n');
      expect(lines[0]).toMatch(/^event: [a-z]+$/);
      expect(lines[1]).toMatch(/^data: /);
      const event = JSON.parse(lines[1].slice(6)) as StudioEvent;
      expect(lines[0]).toBe(`event: ${event.type}`);
      return event;
    });

const stream = async (projectId: string, body: unknown, user = 'user-1') => {
  const res = await api(`/api/comic/projects/${projectId}/stream`, { user, body });
  return { res, events: res.headers.get('content-type')?.includes('text/event-stream') ? parseSse(await res.text()) : [], raw: res };
};

const seed = (doc = plannedDoc(), userId = 'user-1') => {
  store.docs.set(doc.id, { userId, doc });
  return doc;
};

/** Every structured log line printed to console.info, parsed. */
const infoLines = (): Record<string, unknown>[] =>
  vi
    .mocked(console.info)
    .mock.calls.map((c) => {
      try {
        return JSON.parse(String(c[0])) as Record<string, unknown>;
      } catch {
        return {};
      }
    });
const refusals = () => infoLines().filter((l) => l.event === 'comic_stream_refused');

const BLOCKED: SafetyVerdict = { assessed: 'X', categories: ['graphic_gore'], by: 'qc', at: 1 };
const ref = (path: string, extra: Partial<RefAsset> = {}): RefAsset => ({ path, source: 'upload', at: Date.now(), ...extra });

// "You decide" on a new comic is the Book card with the voices on (comic.simpleStart.test.ts). The draft offer below is what
// it brings with them off, and what a comic that already has one keeps.
describe('owner-selected private director drafts', () => {
  beforeEach(() => vi.stubEnv('COMIC_SIMPLE', 'off'));
  afterEach(() => vi.unstubAllEnvs());
  const create = (body: unknown, user = 'user-1') => api('/api/comic/projects', { user, body });
  const start = (id: string, idea: string, expectedRev: number) =>
    stream(id, { kind: 'action', action: { type: 'start_director_draft', idea, expectedRev } });
  const takeover = (id: string) => stream(id, { kind: 'action', action: { type: 'take_over_director_draft' } });
  const idea = 'The moon sends postcards to an astronaut.';

  it('persists a private, resumable intent and deduplicates create retries scoped to the owning account', async () => {
    const creationId = 'deadcafe-aaaa-4bbb-8ddd-0123456789ab';
    const payload = { title: 'Postcards', directorIdea: idea, creationId };
    const first = await (await create(payload)).json();
    expect(first).toMatchObject({ projectId: creationId, doc: { rev: 0, directorDraft: { status: 'ready', idea } } });
    expect((await (await create(payload)).json()).projectId).toBe(creationId);
    expect(store.docs.size).toBe(1);
    expect((await create(payload, 'another')).status).toBe(409);
    expect((await create({ ...payload, directorIdea: 'A different idea' })).status).toBe(409);
    expect((await create({ directorIdea: '' })).status).toBe(400);
    expect((await create({ directorIdea: idea, importFromProjectId: 'other' })).status).toBe(400);
    expect(sanitizePublicDoc(first.doc).directorDraft).toBeUndefined();
    expect(draftExecutor).not.toHaveBeenCalled();
    expect((await (await create({ title: 'Manual' })).json()).doc.directorDraft).toBeUndefined();
  });

  it('validates the full script boundary without truncating the creator’s input', () => {
    const parse = (text: string, rev: number) => parseStreamRequest({ kind: 'action',
      action: { type: 'start_director_draft', idea: text, expectedRev: rev } });
    const idea = 'x'.repeat(DIRECTOR_DRAFT_IDEA_LIMIT);
    expect(parse(idea, 0)).toMatchObject({ action: { idea } });
    expect(() => parse(idea + 'x', 0)).toThrow();
    expect(() => parse('story', -1)).toThrow();
  });

  // code-recent-you-decide-draft: a typed delegation asks first; only the creator's tap on the offer starts the writer.
  const offerOf = (id: string) => {
    const conversation = store.docs.get(id)?.doc.conversation ?? peekStudioSession(id)?.doc.conversation ?? [];
    const msg = [...conversation].reverse().find(m => m.cards?.some(c => c.type === 'draft_offer'));
    const card = msg?.cards?.find(c => c.type === 'draft_offer') as Extract<Card, { type: 'draft_offer' }> | undefined;
    return { msg, card };
  };

  it('a typed “U decide” answers with a priced offer card and runs no writer and no draft', async () => {
    const doc = seed(createEmptyDoc('delegated-message'));
    doc.conversation.push({ id: 'm1', role: 'user', text: idea, at: 10 }, { id: 'm2', role: 'assistant', text: 'Should the astronaut be a cat or a dog?', at: 11 });
    const response = await stream(doc.id, { kind: 'message', text: 'U decide the rest.' });
    expect(response.events.filter(e => e.type === 'error')).toEqual([]);
    expect(draftExecutor).not.toHaveBeenCalled();
    expect(llm.calls).toHaveLength(0);
    const saved = peekStudioSession(doc.id)!.doc;
    expect(saved.directorDraft).toBeUndefined();
    expect(saved.source.script ?? '').toBe('');
    expect(saved.spend.totalUsd).toBe(0);
    const { msg, card } = offerOf(doc.id);
    expect(msg?.role).toBe('assistant');
    expect(msg?.text).toMatch(/^Draft the whole comic for you\?/);
    expect(msg?.text).toMatch(/Planning uses .+ for 6 pages/);
    expect(card).toMatchObject({ type: 'draft_offer', idea });
    expect(card?.answer).toBeUndefined();
    expect(saved.conversation.at(-2)).toMatchObject({ role: 'user', text: 'U decide the rest.' });
  });

  it('a governed creator reads the planning price as a share of their usage, never dollars', async () => {
    usage = { governed: true, pctPerStandardPage: 2 } as StudioUsage;
    const doc = seed(createEmptyDoc('delegated-governed'));
    doc.conversation.push({ id: 'm1', role: 'user', text: idea, at: 10 });
    await stream(doc.id, { kind: 'message', text: 'you decide' });
    const text = offerOf(doc.id).msg?.text ?? '';
    expect(text).toMatch(/of your usage/);
    expect(text).not.toMatch(/\$/);
  });

  // Handmade Books: a book's draft arranges its confirmed words (the verbatim storyboard); before they are confirmed, a
  // draft would write a new story over the child's, so nothing is offered and the claim is refused.
  const handmadeDoc = (id: string, confirmed: boolean) => {
    const book = goldenBook();
    if (!confirmed) book.text = { spelling: 'as_written', tags: 'keep', words: 0 };
    const base = createEmptyDoc(id);
    return seed(normalizeDoc({ ...base, handmade: book, format: { ...base.format, pageAspect: '3:4', lettering: 'overlay' } }));
  };

  it('a handmade book whose words are not confirmed is never offered, or given, a draft that writes over them', async () => {
    const doc = handmadeDoc('handmade-unconfirmed', false);
    const asked = await stream(doc.id, { kind: 'message', text: 'you decide' });
    expect(asked.events.filter(e => e.type === 'error')).toEqual([]);
    expect(draftExecutor).not.toHaveBeenCalled();
    expect(llm.calls).toHaveLength(0);
    expect(offerOf(doc.id).card).toBeUndefined();
    const saved = peekStudioSession(doc.id)!.doc;
    expect(saved.conversation.at(-1)).toMatchObject({ role: 'assistant', text: HANDMADE_DRAFT_WAIT });
    expect(saved.spend.totalUsd).toBe(0);
    // The Drafting mode sheet's (or any) claim is refused in the same words, before anything is claimed.
    const refused = await start(doc.id, 'A dragon who is afraid of the dark.', saved.rev);
    expect(refused.res.status).toBe(409);
    expect((await refused.res.json()).error.message).toBe(HANDMADE_DRAFT_WAIT);
    expect(draftExecutor).not.toHaveBeenCalled();
    expect(peekStudioSession(doc.id)!.doc.directorDraft).toBeUndefined();
  });

  it('a confirmed handmade book is offered its storyboard, every word kept, at the storyboard’s own price', async () => {
    const doc = handmadeDoc('handmade-confirmed', true);
    await stream(doc.id, { kind: 'message', text: 'you decide' });
    expect(draftExecutor).not.toHaveBeenCalled();
    expect(llm.calls).toHaveLength(0);
    const { msg, card } = offerOf(doc.id);
    expect(card).toMatchObject({ type: 'draft_offer' });
    const quote = quoteHandmadePlan(peekStudioSession(doc.id)!.doc, { byok: false });
    expect(msg?.text).toMatch(/^Make the storyboard from your book\?/);
    expect(msg?.text).toMatch(new RegExp(`The storyboard uses .+ for ${quote.pages} pages\\. Tap Make the storyboard to start\\.$`));
    // Never the writer's promise to choose a cast, a look and every page: those are the child's.
    expect(msg?.text).not.toMatch(/choose the cast/);
  });

  // The offer's Make the storyboard is the same paid step as the Book bench's (handmade_plan, a small direct ask): it waits
  // for Approve exactly when that button does, and starts at once (stating its cost) when it doesn't.
  it('a handmade book’s Make the storyboard waits for Approve under confirm always or past the big-spend line, as on the bench', async () => {
    for (const [name, settings] of [['always', { confirm: 'always' as const }], ['big', { bigSpendUsd: 0.01 }]] as const) {
      const doc = handmadeDoc(`handmade-gated-${name}`, true);
      Object.assign(doc.settings, settings);
      await stream(doc.id, { kind: 'message', text: 'you decide' });
      const { card } = offerOf(doc.id);
      expect(card, name).toMatchObject({ type: 'draft_offer' });
      const rev = peekStudioSession(doc.id)!.doc.rev;
      const tapped = await stream(doc.id, { kind: 'action', action: { type: 'start_director_draft', idea: card!.idea, expectedRev: rev, offerId: card!.id } });
      expect(tapped.events.filter(e => e.type === 'error'), name).toEqual([]);
      const saved = peekStudioSession(doc.id)!.doc;
      // The storyboard's own approval card, as the bench's button opens it: no draft claimed, nothing planned or spent.
      expect(saved.gate, name).toMatchObject({ status: 'open', action: { type: 'handmade_plan' } });
      expect(saved.gate!.estimateUsd).toBeCloseTo(quoteHandmadePlan(saved, { byok: false }).estimate.usd, 6);
      expect(saved.directorDraft).toBeUndefined();
      expect(saved.pages).toHaveLength(0);
      expect(saved.spend.totalUsd).toBe(0);
      // The offer stays open: its card reads "Answer the open approval first" while the approval waits.
      expect(offerOf(doc.id).card?.answer).toBeUndefined();
    }
    expect(draftExecutor).not.toHaveBeenCalled();
    expect(llm.calls).toHaveLength(0);
    // Within the line (the default: big spends only): the tap is the ask, and the draft starts at once.
    const doc = handmadeDoc('handmade-direct', true);
    await stream(doc.id, { kind: 'message', text: 'you decide' });
    const { card } = offerOf(doc.id);
    const rev = peekStudioSession(doc.id)!.doc.rev;
    await stream(doc.id, { kind: 'action', action: { type: 'start_director_draft', idea: card!.idea, expectedRev: rev, offerId: card!.id } });
    expect(draftExecutor).toHaveBeenCalledTimes(1);
    expect(peekStudioSession(doc.id)!.doc.gate?.status).not.toBe('open');
    expect(offerOf(doc.id).card?.answer).toBe('draft');
  });

  it('accepting the offer runs the draft once through the normal path and stamps the card; Not now spends nothing', async () => {
    const doc = seed(createEmptyDoc('delegated-accept'));
    doc.conversation.push({ id: 'm1', role: 'user', text: idea, at: 10 });
    await stream(doc.id, { kind: 'message', text: 'U decide' });
    const { card } = offerOf(doc.id);
    const rev = peekStudioSession(doc.id)!.doc.rev;
    draftExecutor.mockImplementationOnce(async (ctx, source, _note, opts) => {
      expect(source).toBe(idea);
      expect(opts).toEqual({ fromChat: true });
      expect(ctx.session.doc.directorDraft?.status).toBe('planning');
      return {};
    });
    const accepted = await stream(doc.id, { kind: 'action', action: { type: 'start_director_draft', idea: card!.idea, expectedRev: rev, offerId: card!.id } });
    expect(accepted.events.some(e => e.type === 'error')).toBe(false);
    expect(draftExecutor).toHaveBeenCalledTimes(1);
    expect(screenCalls.at(-1)?.text).toBe(idea);
    expect(offerOf(doc.id).card?.answer).toBe('draft');

    const other = seed(createEmptyDoc('delegated-decline'));
    other.conversation.push({ id: 'm1', role: 'user', text: idea, at: 10 });
    await stream(other.id, { kind: 'message', text: 'you decide' });
    const offered = offerOf(other.id).card!;
    const declined = await stream(other.id, { kind: 'action', action: { type: 'decline_draft_offer', cardId: offered.id } });
    expect(declined.events.some(e => e.type === 'error')).toBe(false);
    expect(offerOf(other.id).card?.answer).toBe('not_now');
    expect(peekStudioSession(other.id)!.doc.directorDraft).toBeUndefined();
    expect(peekStudioSession(other.id)!.doc.spend.totalUsd).toBe(0);
    expect(draftExecutor).toHaveBeenCalledTimes(1);
    expect(llm.calls).toHaveLength(0);
  });

  it('a draft started from the Drafting mode sheet answers the chat’s open offer, so it is never an open question while planning', async () => {
    const doc = seed(createEmptyDoc('delegated-sheet'));
    doc.conversation.push({ id: 'm1', role: 'user', text: idea, at: 10 });
    await stream(doc.id, { kind: 'message', text: 'you decide' });
    const offered = offerOf(doc.id).card!;
    expect(offered.answer).toBeUndefined();
    // The sheet's Draft page plan sends no offer id. The offer's idea unchanged is still the chat's idea.
    draftExecutor.mockImplementationOnce(async (ctx, _source, _note, opts) => {
      expect(opts).toEqual({ fromChat: true });
      const live = ctx.session.doc;
      expect(live.directorDraft?.status).toBe('planning');
      const card = live.conversation.flatMap(m => m.cards ?? []).find(c => c.type === 'draft_offer') as Extract<Card, { type: 'draft_offer' }> | undefined;
      expect(card?.answer).toBe('draft');
      expect(needsYouOf(live)).toBeNull();
      return {};
    });
    const started = await start(doc.id, offered.idea, peekStudioSession(doc.id)!.doc.rev);
    expect(started.events.filter(e => e.type === 'error')).toEqual([]);
    expect(draftExecutor).toHaveBeenCalledTimes(1);
    expect(offerOf(doc.id).card?.answer).toBe('draft');

    // An idea the creator typed in the sheet answers the offer too, as an ordinary (not chat-born) draft.
    const typed = seed(createEmptyDoc('delegated-sheet-typed'));
    typed.conversation.push({ id: 'm1', role: 'user', text: idea, at: 10 });
    await stream(typed.id, { kind: 'message', text: 'you decide' });
    draftExecutor.mockImplementationOnce(async (_ctx, _source, _note, opts) => {
      expect(opts).toEqual({});
      return {};
    });
    await start(typed.id, 'A lighthouse keeper befriends a storm.', peekStudioSession(typed.id)!.doc.rev);
    expect(draftExecutor).toHaveBeenCalledTimes(2);
    expect(offerOf(typed.id).card?.answer).toBe('draft');

    // A refused start (a stale revision) leaves the offer open.
    const stale = seed(createEmptyDoc('delegated-sheet-stale'));
    stale.conversation.push({ id: 'm1', role: 'user', text: idea, at: 10 });
    await stream(stale.id, { kind: 'message', text: 'you decide' });
    const refused = await start(stale.id, idea, peekStudioSession(stale.id)!.doc.rev - 1);
    expect(refused.res.status).toBe(409);
    expect(offerOf(stale.id).card?.answer).toBeUndefined();
    expect(draftExecutor).toHaveBeenCalledTimes(2);
  });

  it('a hands-on comic is never handed back without the creator confirming the switch', async () => {
    const doc = seed(createEmptyDoc('hands-on'));
    doc.directorDraft = { status: 'hands_on', idea };
    await stream(doc.id, { kind: 'message', text: 'You decide.' });
    expect(offerOf(doc.id).msg?.text).toMatch(/hands-on/);
    expect(peekStudioSession(doc.id)!.doc.directorDraft?.status).toBe('hands_on');
    const rev = peekStudioSession(doc.id)!.doc.rev;
    const refused = await stream(doc.id, { kind: 'action', action: { type: 'start_director_draft', idea, expectedRev: rev } });
    expect(refused.res.status).toBe(409);
    // In the studio's own words: the Drafting mode sheet's Draft page plan is the way back.
    expect((await refused.res.json()).error.message).toBe(HANDS_ON_DRAFT_MESSAGE);
    expect(HANDS_ON_DRAFT_MESSAGE).toMatch(/Drafting mode.*Draft page plan/);
    expect(draftExecutor).not.toHaveBeenCalled();
    const confirmed = await stream(doc.id, { kind: 'action', action: { type: 'start_director_draft', idea, expectedRev: rev, confirmSwitch: true } });
    expect(confirmed.events.some(e => e.type === 'error')).toBe(false);
    expect(draftExecutor).toHaveBeenCalledTimes(1);
  });

  it('a chat-born draft resumed after a restart stays chat-born: its idea is never saved as the source script', async () => {
    // The offer was accepted, then a deploy ended the process mid-plan: the load interrupts it (another boot owned it).
    const doc = seed(createEmptyDoc('delegated-resume'));
    doc.directorDraft = { status: 'planning', idea, startedAt: Date.now() - 60_000, ownerBoot: 'a-previous-process', fromChat: true };
    const loaded = (await (await api(`/api/comic/projects/${doc.id}`, { user: 'user-1' })).json()).doc;
    expect(loaded.directorDraft).toMatchObject({ status: 'interrupted', idea, fromChat: true });
    // The Drafting mode sheet resumes it with the saved idea and no offer id.
    draftExecutor.mockImplementationOnce(async (ctx, source, _note, opts) => {
      expect(source).toBe(idea);
      expect(opts).toEqual({ fromChat: true });
      expect(ctx.session.doc.directorDraft).toMatchObject({ status: 'planning', fromChat: true });
      return {};
    });
    const resumed = await start(doc.id, idea, loaded.rev);
    expect(resumed.events.some(e => e.type === 'error')).toBe(false);
    expect(draftExecutor).toHaveBeenCalledTimes(1);
    expect(peekStudioSession(doc.id)!.doc.directorDraft).toMatchObject({ status: 'review', fromChat: true });
    expect(peekStudioSession(doc.id)!.doc.source.script ?? '').toBe('');

    // An idea the creator edited in the sheet is their own typing: an ordinary draft.
    const edited = seed(createEmptyDoc('delegated-resume-edited'));
    edited.directorDraft = { status: 'interrupted', idea, fromChat: true };
    draftExecutor.mockImplementationOnce(async (_ctx, _source, _note, opts) => {
      expect(opts).toEqual({});
      return {};
    });
    await start(edited.id, 'A lighthouse keeper befriends a storm.', 0);
    expect(draftExecutor).toHaveBeenCalledTimes(2);
  });

  it('a typed yes to the offer points at its button again, free, and starts nothing', async () => {
    const doc = seed(createEmptyDoc('delegated-yes'));
    doc.conversation.push({ id: 'm1', role: 'user', text: idea, at: 10 });
    await stream(doc.id, { kind: 'message', text: 'you decide' });
    const first = offerOf(doc.id).card!;
    const response = await stream(doc.id, { kind: 'message', text: 'yes please' });
    expect(response.events.filter(e => e.type === 'error')).toEqual([]);
    expect(llm.calls).toHaveLength(0);
    expect(draftExecutor).not.toHaveBeenCalled();
    const saved = peekStudioSession(doc.id)!.doc;
    const { msg, card } = offerOf(doc.id);
    expect(card?.id).not.toBe(first.id);
    expect(card).toMatchObject({ type: 'draft_offer', idea: first.idea });
    expect(msg?.text).toMatch(/^Tap Draft the whole comic below to start\. Nothing is planned until you do\. Planning uses /);
    expect(saved.conversation.at(-2)).toMatchObject({ role: 'user', text: 'yes please' });
    expect(saved.directorDraft).toBeUndefined();
    expect(saved.spend.totalUsd).toBe(0);
    // The stage strip and My comics read the open offer as waiting on the creator.
    expect(needsYouOf(saved)).toEqual({ why: 'question', key: `card:${msg!.id}:${card!.id}` });
  });

  it('offers no draft the comic’s budget cap would refuse, and a tap on an older offer starts nothing', async () => {
    const doc = seed(createEmptyDoc('delegated-budget'));
    doc.conversation.push({ id: 'm1', role: 'user', text: idea, at: 10 });
    await stream(doc.id, { kind: 'message', text: 'you decide' });
    const older = offerOf(doc.id).card!;
    // The creator lowers the comic's budget below the planning estimate (the pass and its repairs, PLAN_WRITER_PASSES).
    peekStudioSession(doc.id)!.commit([{ op: 'settings', patch: { budgetUsd: 0.0001 } }]);
    const asked = await stream(doc.id, { kind: 'message', text: 'U decide the rest.' });
    expect(asked.events.filter(e => e.type === 'error')).toEqual([]);
    const reply = peekStudioSession(doc.id)!.doc.conversation.at(-1)!;
    expect(reply).toMatchObject({ role: 'assistant', text: expect.stringMatching(/^Planning this draft can use .+ for 6 pages.+, more than this comic’s budget has left\./) });
    expect(reply.cards ?? []).toEqual([]);
    expect(offerOf(doc.id).card?.id).toBe(older.id);
    // The older card's button: refused before the claim, so the offer stays open and no draft reads paused.
    const rev = peekStudioSession(doc.id)!.doc.rev;
    const tapped = await stream(doc.id, { kind: 'action', action: { type: 'start_director_draft', idea: older.idea, expectedRev: rev, offerId: older.id } });
    expect(tapped.events.find(e => e.type === 'error')).toMatchObject({ code: 'BUDGET_EXCEEDED', message: expect.stringMatching(/Raise the budget in Settings/) });
    expect(offerOf(doc.id).card?.answer).toBeUndefined();
    expect(peekStudioSession(doc.id)!.doc.directorDraft).toBeUndefined();
    expect(peekStudioSession(doc.id)!.doc.spend.totalUsd).toBe(0);
    expect(draftExecutor).not.toHaveBeenCalled();
    expect(llm.calls).toHaveLength(0);
  });

  it('offers a draft only within the bound its claim checks: the pass, its repair round and the page-count repair', async () => {
    const onePass = (doc: ComicDoc) =>
      planPagesUsd({ ...doc, format: { ...doc.format, pageCount: 6 } }, spendIsByok(KEYS), { text: textRatesOf(registryPriceBook()) });
    // Room for two writer passes but not PLAN_WRITER_PASSES: the claim would refuse this budget, so no offer is made.
    const tight = seed(createEmptyDoc('delegated-bound-tight'));
    tight.conversation.push({ id: 'm1', role: 'user', text: idea, at: 10 });
    tight.settings = { ...tight.settings, budgetUsd: (PLAN_WRITER_PASSES - 0.5) * onePass(tight) };
    await stream(tight.id, { kind: 'message', text: 'you decide' });
    expect(offerOf(tight.id).card).toBeUndefined();
    expect(peekStudioSession(tight.id)!.doc.conversation.at(-1)!.text).toMatch(/more than this comic’s budget has left\./);
    // Room for every pass: the offer is made, and its tap reaches the claim's own check without a budget refusal.
    const roomy = seed(createEmptyDoc('delegated-bound-roomy'));
    roomy.conversation.push({ id: 'm1', role: 'user', text: idea, at: 10 });
    roomy.settings = { ...roomy.settings, budgetUsd: (PLAN_WRITER_PASSES + 0.2) * onePass(roomy) };
    await stream(roomy.id, { kind: 'message', text: 'you decide' });
    expect(offerOf(roomy.id).card).toMatchObject({ type: 'draft_offer', idea });
    expect(llm.calls).toHaveLength(0);
    expect(draftExecutor).not.toHaveBeenCalled();
  });

  it('a deploy stops a running draft at once: the draining process saves it interrupted, never a plan written after', async () => {
    const doc = seed(createEmptyDoc('p-draining'));
    let started!: () => void;
    const running = new Promise<void>((resolve) => (started = resolve));
    // Left alone, this draft writes its plan 3 s in (inside the drain window); stopped, it ends as the real one does.
    draftExecutor.mockImplementationOnce(async (ctx) => {
      started();
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(resolve, 3_000);
        ctx.signal.addEventListener('abort', () => {
          clearTimeout(timer);
          reject(new StudioError('CANCELLED', 'AI-led drafting stopped.', { status: 409 }));
        }, { once: true });
      });
      ctx.session.commit([{ op: 'pages', pages: plannedDoc().pages }], { origin: 'job' });
      return { pageId: plannedDoc().pages[0].id };
    });
    const request = start(doc.id, idea, 0);
    await running;
    expect(peekStudioSession(doc.id)!.directorDraftRunning).toBe(true);
    const began = Date.now();
    await drainStudioSessions(10_000);
    expect(Date.now() - began).toBeLessThan(2_500);
    await request;
    const saved = store.docs.get(doc.id)!.doc;
    expect(saved.directorDraft).toMatchObject({ status: 'interrupted', idea });
    expect(saved.directorDraft?.ownerBoot).toBeUndefined();
    expect(saved.pages).toEqual([]);
  });

  it('offers no draft where the claim would refuse one, and says why, free', async () => {
    // Every page of a Director draft deleted: the card would only ever answer 409.
    const reviewed = seed(createEmptyDoc('delegated-emptied'));
    reviewed.planStatus = 'draft';
    reviewed.directorDraft = { status: 'review', idea };
    await stream(reviewed.id, { kind: 'message', text: 'you decide' });
    expect(offerOf(reviewed.id).card).toBeUndefined();
    expect(peekStudioSession(reviewed.id)!.doc.conversation.at(-1)).toMatchObject({ role: 'assistant', text: expect.stringMatching(/no longer has pages/) });
    // A planned comic whose pages were all deleted.
    const planned = seed(createEmptyDoc('delegated-empty-plan'));
    planned.planStatus = 'draft';
    await stream(planned.id, { kind: 'message', text: 'you decide' });
    expect(offerOf(planned.id).card).toBeUndefined();
    expect(peekStudioSession(planned.id)!.doc.conversation.at(-1)?.text).toMatch(/page plan has no pages left/);
    const rev = peekStudioSession(planned.id)!.doc.rev;
    const refused = await start(planned.id, idea, rev);
    expect(refused.res.status).toBe(409);
    expect((await refused.res.json()).error.message).toMatch(/page plan has no pages left/);
    expect(draftExecutor).not.toHaveBeenCalled();
    expect(llm.calls).toHaveLength(0);
  });

  it('taking over a draft a restart left planning succeeds at once and spends nothing', async () => {
    const doc = seed(createEmptyDoc('p-restarted'));
    // Claimed before owners existed and within the lease: the load keeps it 'planning', nothing runs it here.
    doc.directorDraft = { status: 'planning', idea, startedAt: Date.now() - 60_000 };
    const response = await takeover(doc.id);
    expect(response.events.some(e => e.type === 'error')).toBe(false);
    expect(peekStudioSession(doc.id)!.doc.directorDraft?.status).toBe('hands_on');
    expect(llm.calls).toHaveLength(0);
    // A draft another process owned is interrupted on load: the comic opens ready to resume or take over.
    const owned = seed(createEmptyDoc('p-owned'));
    owned.directorDraft = { status: 'planning', idea, startedAt: Date.now() - 60_000, ownerBoot: 'a-previous-process' };
    expect((await (await api(`/api/comic/projects/${owned.id}`, { user: 'user-1' })).json()).doc.directorDraft).toMatchObject({ status: 'interrupted', idea });
  });

  it('claims before planning, screens once, rejects a replay, and allows hands-on return', async () => {
    const doc = seed(createEmptyDoc('p-director'));
    screen = async () => ({ ...ALLOW, decision: 'adapt', note: 'Choose a gentle, original depiction.' });
    draftExecutor.mockImplementationOnce(async (ctx, source, guidance) => {
      expect((await store.load(doc.id, 'user-1'))?.directorDraft?.status).toBe('planning');
      expect(ctx.session.doc.directorDraft?.idea).toBe(idea);
      expect(source).toBe(idea);
      expect(guidance).toBe('Choose a gentle, original depiction.');
      return { pageId: 'page-one' };
    });
    const first = await start(doc.id, idea, 0);
    expect(first.events.some(e => e.type === 'error')).toBe(false);
    expect(screenCalls[0].text).toBe(idea);
    expect(store.docs.get(doc.id)?.doc.directorDraft).toMatchObject({ status: 'review', pageId: 'page-one' });
    expect((await start(doc.id, idea, 0)).res.status).toBe(409);
    expect(draftExecutor).toHaveBeenCalledTimes(1);
    await takeover(doc.id);
    expect(store.docs.get(doc.id)?.doc.directorDraft?.status).toBe('hands_on');
  });

  it('a concurrent request cannot run another plan; taking over during planning cancels the first run', async () => {
    const doc = seed(createEmptyDoc('p-busy-draft'));
    let started!: () => void;
    const startedOnce = new Promise<void>(resolve => { started = resolve; });
    draftExecutor.mockImplementationOnce(async (ctx) => {
      started();
      await new Promise<void>(resolve => ctx.signal.addEventListener('abort', () => resolve(), { once: true }));
      return {};
    });
    const first = start(doc.id, idea, 0);
    await startedOnce;
    expect((await start(doc.id, idea, 0)).res.status).toBe(409);
    await takeover(doc.id);
    await first;
    expect(draftExecutor).toHaveBeenCalledTimes(1);
    expect(store.docs.get(doc.id)?.doc.directorDraft?.status).toBe('hands_on');
  });

  it('a refused or failed claim cannot start provider work or overwrite existing pages', async () => {
    const doc = seed(createEmptyDoc('p-draft-refuse'));
    moderation = 'restricted';
    expect((await start(doc.id, idea, 0)).events).toEqual(expect.arrayContaining([expect.objectContaining({ type: 'error', code: 'FORBIDDEN' })]));
    moderation = 'active';
    screen = async () => ({ ...ALLOW, decision: 'block', categories: ['graphic_gore'], strike: 1 });
    expect((await start(doc.id, idea, 0)).events).toEqual(expect.arrayContaining([expect.objectContaining({ type: 'error', code: 'CONTENT_POLICY' })]));
    screen = async () => ALLOW;
    store.failSaves = 1;
    expect((await start(doc.id, idea, 0)).events.some(e => e.type === 'error')).toBe(true);
    expect(store.docs.get(doc.id)?.doc.directorDraft).toBeUndefined();
    const planned = seed(plannedDoc());
    expect((await start(planned.id, idea, planned.rev)).res.status).toBe(409);
    expect(draftExecutor).not.toHaveBeenCalled();
  });

  it('two independent sessions at the same revision can claim only one paid planning turn', async () => {
    const doc = seed(createEmptyDoc('two-process-claim'));
    const session = () => new StudioSession({ userId: 'user-1', projectId: doc.id, doc: structuredClone(doc), store });
    const first = session(), second = session();
    try {
      const claims = await Promise.allSettled([first.claimDirectorDraft(0, idea), second.claimDirectorDraft(0, idea)]);
      expect(claims.filter(r => r.status === 'fulfilled')).toHaveLength(1);
      expect(claims.filter(r => r.status === 'rejected')).toHaveLength(1);
      expect(store.docs.get(doc.id)?.doc).toMatchObject({ rev: 1, directorDraft: { status: 'planning', idea } });
    } finally { first.dispose(); second.dispose(); }
  });

  it('a fresh process respects another instance’s lease and never automatically re-runs a stale plan', () => {
    const doc = createEmptyDoc('lease');
    doc.directorDraft = { status: 'planning', idea, startedAt: 1000 };
    expect(recoveryOps(doc, { now: 1100, allInFlight: true })).toEqual([]);
    expect(recoveryOps(doc, { now: 1000 + DIRECTOR_DRAFT_LEASE_MS, allInFlight: true }))
      .toEqual([{ op: 'director_draft', draft: { ...doc.directorDraft, status: 'interrupted' } }]);
  });
});

describe('auth and ownership', () => {
  it('requires a user', async () => {
    const res = await api('/api/comic/projects', { body: {} });
    expect(res.status).toBe(401);
  });

  it('creates a project and only its owner can open it', async () => {
    const res = await api('/api/comic/projects', { user: 'user-1', body: { title: 'Spice Run' } });
    expect(res.status).toBe(201);
    const { projectId, doc, urls } = await res.json();
    expect(projectId).toMatch(/^[0-9a-f-]{36}$/);
    expect(doc).toMatchObject({ id: projectId, rev: 0, brief: { title: 'Spice Run' }, conversation: [] });
    expect(urls).toEqual({});
    expect(store.docs.get(projectId)?.userId).toBe('user-1');

    const mine = await api(`/api/comic/projects/${projectId}`, { user: 'user-1' });
    expect(mine.status).toBe(200);
    expect((await mine.json()).doc.brief.title).toBe('Spice Run');
    const theirs = await api(`/api/comic/projects/${projectId}`, { user: 'intruder' });
    expect(theirs.status).toBe(404);
    expect((await theirs.json()).error.code).toBe('NOT_FOUND');
    const streamed = await stream(projectId, { kind: 'message', text: 'hi' }, 'intruder');
    expect(streamed.res.status).toBe(404);
    const cancel = await api(`/api/comic/projects/${projectId}/cancel`, { user: 'intruder', body: {} });
    expect(cancel.status).toBe(404);
  });

  it('GET /models lists the registry, tiers and presets', async () => {
    const body = await (await api('/api/comic/models', { user: 'user-1' })).json();
    expect(body.models.map((m: { id: string }) => m.id)).toContain('nano-banana-2.1');
    expect(Object.keys(body.tiers)).toEqual(['draft', 'standard', 'pro']);
    expect(body.presets.length).toBeGreaterThan(5);
  });

  it('POST /urls signs only paths that belong to the doc', async () => {
    const doc = plannedDoc();
    doc.pages[0].render = { ...emptyRender(), status: 'ready', asset: { path: 'u/user-1/p/proj-1/img/p1.webp', source: 'generated', at: 1 } };
    seed(doc);
    const res = await api('/api/comic/projects/proj-1/urls', { user: 'user-1', body: { paths: ['u/user-1/p/proj-1/img/p1.webp', 'u/other/secret.webp', 42] } });
    expect(await res.json()).toEqual({ urls: { 'u/user-1/p/proj-1/img/p1.webp': 'https://signed.test/u/user-1/p/proj-1/img/p1.webp' } });
    expect((await api('/api/comic/projects/proj-1/urls', { user: 'user-1', body: {} })).status).toBe(400);
  });

  it('POST /cancel aborts the session; the next request starts with a fresh controller', async () => {
    seed();
    expect(await (await api('/api/comic/projects/proj-1/cancel', { user: 'user-1', body: {} })).json()).toEqual({ ok: true });
    expect(peekStudioSession('proj-1')?.abort.signal.aborted).toBe(true);
    llm.script.director = [{ text: 'Back at it.' }];
    const { events } = await stream('proj-1', { kind: 'message', text: 'continue' });
    expect(events.some((e) => e.type === 'delta' && e.text === 'Back at it.')).toBe(true);
    expect(peekStudioSession('proj-1')?.abort.signal.aborted).toBe(false);
  });
});

describe('POST /projects/:id/stream', () => {
  it('rejects invalid requests with JSON before streaming', async () => {
    seed();
    for (const body of [{}, { kind: 'message', text: '' }, { kind: 'action', action: { type: 'hack' } }, { kind: 'message', text: 'x'.repeat(60_001) }]) {
      const { res } = await stream('proj-1', body);
      expect(res.status).toBe(400);
      expect((await res.json()).error.code).toBe('BAD_REQUEST');
    }
  });

  it('streams hello → ops/deltas → done for a director turn, with chat-style SSE framing', async () => {
    seed();
    llm.script.director = [
      { toolCalls: [{ id: 't1', name: 'upsert_character', arguments: JSON.stringify({ name: 'Nani', tier: 'support', look: { summary: 'tiny grandmother' } }) }] },
      { text: 'Added Nani.' }
    ];
    const { res, events } = await stream('proj-1', { kind: 'message', text: 'Add Nani, a tiny grandmother.' });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('text/event-stream; charset=utf-8');
    expect(res.headers.get('cache-control')).toBe('no-cache, no-transform');
    expect(res.headers.get('x-accel-buffering')).toBe('no');
    expect(events[0]).toMatchObject({ type: 'hello', rev: 0, turnId: expect.any(String) });
    const done = events[events.length - 1];
    expect(done.type).toBe('done');
    const ops = events.filter((e) => e.type === 'ops');
    expect(ops.length).toBeGreaterThan(0);
    expect(done).toMatchObject({ rev: (ops[ops.length - 1] as { rev: number }).rev, spentUsd: expect.any(Number) });
    expect((done as { spentUsd: number }).spentUsd).toBeGreaterThan(0);
    expect(events.some((e) => e.type === 'delta' && e.text === 'Added Nani.')).toBe(true);
    // Persisted at the end of the request.
    const saved = store.docs.get('proj-1')!.doc;
    expect(saved.cast.map((c) => c.name)).toContain('Nani');
    expect(saved.rev).toBe((done as { rev: number }).rev);
  });

  it('a UI spend click is confirmed, renders server-side and keeps the stream open until done', async () => {
    const doc = seed();
    doc.settings.confirm = 'always';
    const { events } = await stream('proj-1', { kind: 'action', action: { type: 'render_cover' } });
    expect(images.calls).toHaveLength(1);
    const urls = events.find((e) => e.type === 'urls');
    expect(urls).toBeTruthy();
    const done = events[events.length - 1] as Extract<StudioEvent, { type: 'done' }>;
    expect(done.spentUsd).toBeGreaterThan(0);
    expect(store.docs.get('proj-1')!.doc.cover.render.status).toBe('ready');
  });

  it('a click whose bound price went stale opens Approve at the fresh price and starts nothing; the right price starts', async () => {
    // docs/features/cost-optimization.md § Every spend binds its quote: the button sends the price it showed.
    const doc = seed();
    doc.settings.confirm = 'never';
    const fresh = estimateSpendAction(doc, { type: 'render_cover' }, false, registryPriceBook()).usd;
    const stale = 0.001;
    expect(fresh).toBeGreaterThan(stale * 1.15 + 0.01);
    const { events } = await stream('proj-1', { kind: 'action', action: { type: 'render_cover', quotedUsd: stale } });
    expect(images.calls).toHaveLength(0);
    const gated = store.docs.get('proj-1')!.doc;
    expect(gated.gate).toMatchObject({ status: 'open', reason: 'policy', action: { type: 'render_cover' } });
    expect(gated.gate!.estimateUsd).toBeCloseTo(fresh, 4);
    expect(gated.cover.render.status).not.toBe('ready');
    // Both amounts read "a little of your usage" to this person, so the card asks for the go-ahead and never says a price
    // moved from those words to the same words (amounts that do read differently: jobs.models.test.ts). The wording is the
    // one this gate's own id picks from the voice's lines (simple-creation.md § Studio lines: a line rotates by a seed).
    const shapeOf = (key: 'gate_stale' | 'gate_ready') => {
      const lines = lineVariants(key, 'balanced');
      const line = lines[variantIndex(key, lines.length, gated.gate!.id)];
      return new RegExp(line.split(/\{\w+\}/).map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*'));
    };
    expect(gated.conversation.some((m) => shapeOf('gate_ready').test(m.text))).toBe(true);
    expect(gated.conversation.some((m) => shapeOf('gate_stale').test(m.text))).toBe(false);
    expect((events[events.length - 1] as Extract<StudioEvent, { type: 'done' }>).spentUsd ?? 0).toBe(0);

    // The same click carrying the price that holds runs at once.
    store.docs.set('proj-1', { userId: 'user-1', doc: { ...plannedDoc(), settings: { ...plannedDoc().settings, confirm: 'never' } } });
    await stream('proj-1', { kind: 'action', action: { type: 'render_cover', quotedUsd: fresh } });
    expect(images.calls).toHaveLength(1);
    expect(store.docs.get('proj-1')!.doc.gate?.status).not.toBe('open');
    expect(store.docs.get('proj-1')!.doc.cover.render.status).toBe('ready');
  });

  it('an older tab’s re-sent "wait and retry" (confirmedAgoMs) posts as confirmed when the person armed it', async () => {
    const doc = seed();
    doc.settings.confirm = 'always';
    // The person armed the retry 3 minutes ago; the Director asked something 2 minutes ago.
    const asked = Date.now() - 120_000;
    doc.conversation.push(
      { id: 'u1', role: 'user', text: 'Wait for the model and draw the cover.', at: asked - 120_000 },
      { id: 'a1', role: 'assistant', text: 'Which mood for the cover?', at: asked, cards: [{ type: 'options', id: 'c1', question: 'Mood?', choices: [{ id: 'calm', label: 'Calm' }, { id: 'storm', label: 'Storm' }] }] }
    );
    const before = Date.now();
    await stream('proj-1', { kind: 'action', action: { type: 'render_cover' }, confirmedAgoMs: 180_000 });
    const after = Date.now();
    expect(images.calls).toHaveLength(1);
    const saved = store.docs.get('proj-1')!.doc;
    const posted = saved.conversation.slice(saved.conversation.findIndex((m) => m.id === 'a1') + 1);
    expect(posted.length).toBeGreaterThan(0);
    for (const m of posted) {
      expect(m.runAt).toBeGreaterThanOrEqual(before - 180_000);
      expect(m.runAt).toBeLessThanOrEqual(after - 180_000);
    }
    // The cover landed under the question, so it is over (questions.ts).
    expect(needsYouOf(saved)?.why).not.toBe('question');
  });

  it('the same click sent at once is a fresh turn: it moves the chat past the question', async () => {
    const doc = seed();
    doc.settings.confirm = 'always';
    const asked = Date.now() - 120_000;
    doc.conversation.push({ id: 'a1', role: 'assistant', text: 'Which mood for the cover?', at: asked, cards: [{ type: 'options', id: 'c1', question: 'Mood?', choices: [{ id: 'calm', label: 'Calm' }, { id: 'storm', label: 'Storm' }] }] });
    await stream('proj-1', { kind: 'action', action: { type: 'render_cover' } });
    expect(needsYouOf(store.docs.get('proj-1')!.doc)).toBeNull();
  });

  it('patch actions apply instantly; invalid ones become an error event', async () => {
    seed();
    const ok = await stream('proj-1', { kind: 'action', action: { type: 'patch', ops: [{ op: 'brief', patch: { title: 'Renamed' } }] } });
    expect(ok.events.map((e) => e.type)).toEqual(['hello', 'ops', 'done']);
    const bad = await stream('proj-1', { kind: 'action', action: { type: 'patch', ops: [{ op: 'spend', entry: {} }] } });
    expect(bad.events.map((e) => e.type)).toEqual(['hello', 'error', 'done']);
    expect(bad.events[1]).toMatchObject({ code: 'BAD_REQUEST' });
    expect(store.docs.get('proj-1')!.doc.brief.title).toBe('Renamed');
  });

  it('rejects a second concurrent message with a BUSY event', async () => {
    seed();
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    let markStarted!: () => void;
    const started = new Promise<void>((r) => (markStarted = r));
    llm.script.director = [
      async () => {
        markStarted();
        await held;
        return { text: 'First done.' };
      }
    ];
    const first = stream('proj-1', { kind: 'message', text: 'one' });
    await started;
    const second = await stream('proj-1', { kind: 'message', text: 'two' });
    expect(second.events.map((e) => e.type)).toEqual(['hello', 'error', 'done']);
    expect(second.events[1]).toMatchObject({ code: 'BUSY' });
    expect(refusals()).toEqual([expect.objectContaining({ code: 'BUSY', stage: 'stream', kind: 'message', userId: 'user-1' })]);
    expect(JSON.stringify(refusals())).not.toContain('two');
    release();
    const firstResult = await first;
    expect(firstResult.events.some((e) => e.type === 'delta')).toBe(true);
    expect(store.docs.get('proj-1')!.doc.conversation.map((m) => m.text)).toEqual(['one', 'First done.']);
  });

  it('a follow-up sent while the conversation memory folds is accepted: the fold runs after the turn lock', async () => {
    const doc = plannedDoc();
    doc.conversation = Array.from({ length: 45 }, (_, i) => ({ id: `m${i}`, role: i % 2 ? ('assistant' as const) : ('user' as const), text: `msg ${i}`, at: i }));
    seed(doc);
    let releaseFold!: () => void;
    const foldHeld = new Promise<void>((r) => (releaseFold = r));
    let markFolding!: () => void;
    const folding = new Promise<void>((r) => (markFolding = r));
    llm.script.director = [
      { text: 'Noted.' },
      async () => {
        markFolding();
        await foldHeld;
        return { text: '- Likes short pages.' };
      },
      { text: 'Busier it is.' }
    ];
    const first = stream('proj-1', { kind: 'message', text: 'keep pages short' });
    await folding;
    // The reply has landed (the client unlocks the composer); the fold's model call is still out.
    const second = await stream('proj-1', { kind: 'message', text: 'Make the market busier.' });
    // Before: the fold ran inside the turn lock and this was refused with BUSY.
    expect(second.events.filter((e) => e.type === 'error')).toEqual([]);
    expect(second.events.some((e) => e.type === 'delta' && e.text === 'Busier it is.')).toBe(true);
    releaseFold();
    const firstResult = await first;
    expect(firstResult.events[firstResult.events.length - 1].type).toBe('done');
    const saved = store.docs.get('proj-1')!.doc;
    expect(saved.conversation.slice(-4).map((m) => m.text)).toEqual(['keep pages short', 'Noted.', 'Make the market busier.', 'Busier it is.']);
    expect(saved.memory).toMatch(/^- Likes short pages\.\n⟦through:m\d+⟧$/);
  });

  it('a client disconnect is not a Stop: the director turn finishes, commits its reply and persists', async () => {
    seed();
    let markWaiting!: () => void;
    const waiting = new Promise<void>((r) => (markWaiting = r));
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    let abortedDuringCall = false;
    llm.script.director = [
      async (req) => {
        markWaiting();
        // Like the real client: an aborted signal ends the call; otherwise the answer arrives.
        await Promise.race([held, new Promise<void>((r) => req.signal!.addEventListener('abort', () => r(), { once: true }))]);
        if (req.signal!.aborted) {
          abortedDuringCall = true;
          return new StudioError('CANCELLED', 'Cancelled.');
        }
        return { text: 'Here is the plan.' };
      }
    ];
    const client = new AbortController();
    const pending = fetch(`${base}/api/comic/projects/proj-1/stream`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-test-user': 'user-1' },
      body: JSON.stringify({ kind: 'message', text: 'draw something' }),
      signal: client.signal
    }).then((r) => r.text()).catch(() => 'closed');
    await waiting;
    // The phone's network blinks (or the app is backgrounded): the socket closes mid-turn.
    client.abort();
    await pending;
    await new Promise((r) => setTimeout(r, 30));
    // Before the fix this was a Stop: the model call was cancelled and no reply was ever committed.
    expect(abortedDuringCall).toBe(false);
    // RES-1: coming back mid-turn, the studio's catch-up finds the turn still running (and the comic knows it is under
    // way, so a restart now would offer Try again instead of losing it).
    const rev = peekStudioSession('proj-1')!.doc.rev;
    const back = await (await api(`/api/comic/projects/proj-1?since=${rev}`, { user: 'user-1' })).json();
    expect(back).toMatchObject({ unchanged: true, rev, live: { turn: true } });
    expect(peekStudioSession('proj-1')!.doc.lastTurn).toMatchObject({ status: 'running', text: 'draw something' });
    release();
    const docOf = () => store.docs.get('proj-1')!.doc;
    for (let i = 0; i < 100 && docOf().conversation.length < 2; i += 1) await new Promise((r) => setTimeout(r, 20));
    const session = peekStudioSession('proj-1')!;
    expect(session.abort.signal.aborted).toBe(false); // the session was never stopped
    expect(docOf().conversation.map((m) => m.text)).toEqual(['draw something', 'Here is the plan.']);
    expect(docOf().conversation[1].text).not.toContain('(stopped)');
    // The reply went through: nothing is left to continue.
    expect(docOf().lastTurn).toBeUndefined();
  });

  describe('Stop is scoped to what it says it stops', () => {
    /** Four planned pages with their sheets drawn: while page 1's image is held, pages 2–4 wait in the queue. */
    const fourPageDoc = () => {
      const doc = plannedDoc();
      doc.planStatus = 'approved';
      const p3 = doc.pages[2];
      doc.pages.push({
        ...p3,
        id: 'pg_4',
        n: 4,
        summary: 'Page 4 beat',
        panels: p3.panels.map((p) => ({
          ...p,
          id: p.id.replace('pn_3', 'pn_4'),
          action: `Action 4.${p.n}`,
          lines: p.lines.map((l) => ({ ...l, id: l.id.replace('ln_3', 'ln_4'), text: 'Line on page 4' }))
        })),
        render: emptyRender(),
        balloons: []
      });
      doc.format = { ...doc.format, pageCount: 4 };
      // The person turned off the first-drawing review: under "never ask" the director's draw starts at once (the
      // first drawing otherwise still asks, ag-plan never-ask fix).
      doc.settings = { ...doc.settings, reviewFirstRender: false };
      // Sheets already drawn: the run goes straight to the pages.
      const drawn = (path: string) => ({ ...emptyRender(), status: 'ready' as const, asset: { path, source: 'generated' as const, at: 1 } });
      doc.cast = doc.cast.map((c) => ({ ...c, sheet: drawn(`u/user-1/p/proj-1/img/${c.id}.webp`) }));
      doc.places = doc.places.map((p) => ({ ...p, sheet: drawn(`u/user-1/p/proj-1/img/${p.id}.webp`) }));
      return doc;
    };
    const tick = (ms = 10) => new Promise((r) => setTimeout(r, ms));
    const live = () => peekStudioSession('proj-1')!.doc;
    const statuses = (doc: ComicDoc) => doc.pages.map((p) => p.render.status);

    /** Turn 1 asks the director to draw every page; images are held, so pages 2–4 stay queued after the reply. */
    const drawEverything = async () => {
      seed(fourPageDoc());
      let releaseImages!: () => void;
      const imagesHeld = new Promise<void>((r) => (releaseImages = r));
      images.behave = async () => {
        await imagesHeld;
        return undefined;
      };
      llm.script.director = [{ toolCalls: [{ id: 'r', name: 'render_pages', arguments: '{}' }] }, { text: 'Drawing all four pages.' }];
      const drawing = stream('proj-1', { kind: 'message', text: 'draw all the pages' });
      for (let i = 0; i < 300 && !(images.calls.length >= 1 && live().conversation.some((m) => m.text === 'Drawing all four pages.')); i += 1) await tick();
      expect(statuses(live())).toEqual(['rendering', 'queued', 'queued', 'queued']);
      return { drawing, releaseImages };
    };

    it('"Stop the director" during turn 2 stops turn 2 only: pages turn 1 queued keep drawing', async () => {
      const { drawing, releaseImages } = await drawEverything();
      let markWaiting!: () => void;
      const waiting = new Promise<void>((r) => (markWaiting = r));
      let directorStopped = false;
      llm.script.director = [
        async (req) => {
          markWaiting();
          await new Promise<void>((r) => req.signal!.addEventListener('abort', () => r(), { once: true }));
          directorStopped = true;
          return new StudioError('CANCELLED', 'Cancelled.');
        }
      ];
      const turn2 = stream('proj-1', { kind: 'message', text: 'Make Maya taller.' });
      await waiting;
      expect(await (await api('/api/comic/projects/proj-1/cancel', { user: 'user-1', body: {} })).json()).toEqual({ ok: true });
      await turn2;
      expect(directorStopped).toBe(true);
      // Before: one session-wide abort — the pages turn 1 queued were dropped by turn 2's Stop.
      expect(statuses(live())).toEqual(['rendering', 'queued', 'queued', 'queued']);
      releaseImages();
      await drawing;
      expect(statuses(store.docs.get('proj-1')!.doc)).toEqual(['ready', 'ready', 'ready', 'ready']);
      expect(images.calls).toHaveLength(4);
    });

    it('"Stop the director" still stops what that turn itself queued', async () => {
      seed(fourPageDoc());
      let releaseImages!: () => void;
      const imagesHeld = new Promise<void>((r) => (releaseImages = r));
      images.behave = async () => {
        await imagesHeld;
        return undefined;
      };
      let markWaiting!: () => void;
      const waiting = new Promise<void>((r) => (markWaiting = r));
      llm.script.director = [
        { toolCalls: [{ id: 'r', name: 'render_pages', arguments: '{}' }] },
        async (req) => {
          markWaiting();
          await new Promise<void>((r) => req.signal!.addEventListener('abort', () => r(), { once: true }));
          return new StudioError('CANCELLED', 'Cancelled.');
        }
      ];
      const turn = stream('proj-1', { kind: 'message', text: 'draw all the pages' });
      await waiting;
      for (let i = 0; i < 300 && images.calls.length < 1; i += 1) await tick();
      expect(statuses(live())).toEqual(['rendering', 'queued', 'queued', 'queued']);
      await api('/api/comic/projects/proj-1/cancel', { user: 'user-1', body: {} });
      releaseImages();
      await turn;
      const saved = statuses(store.docs.get('proj-1')!.doc);
      expect(saved[0]).toBe('ready');
      expect(saved.slice(1).some((s) => s === 'ready' || s === 'queued' || s === 'rendering')).toBe(false);
      expect(images.calls).toHaveLength(1);
    });

    it('with no director turn in flight, Stop is "Stop drawing": queued pages are dropped, the one drawing is kept', async () => {
      const { drawing, releaseImages } = await drawEverything();
      // The reply has landed; the next message came and went (its controller replaced turn 1's).
      llm.script.director = [{ text: 'Sure.' }];
      await stream('proj-1', { kind: 'message', text: 'Make Maya taller.' });
      expect(await (await api('/api/comic/projects/proj-1/cancel', { user: 'user-1', body: {} })).json()).toEqual({ ok: true });
      releaseImages();
      await drawing;
      const saved = statuses(store.docs.get('proj-1')!.doc);
      expect(saved[0]).toBe('ready');
      expect(saved.slice(1).some((s) => s === 'ready' || s === 'queued' || s === 'rendering')).toBe(false);
      expect(images.calls).toHaveLength(1);
    });
  });

  it('stores image attachments and turns a long text file into the source script', async () => {
    seed();
    const script = 'PAGE 1. Maya runs. '.repeat(120);
    const textFile = `data:text/plain;base64,${Buffer.from(script).toString('base64')}`;
    const image = 'data:image/png;base64,iVBORw0KGgo=';
    llm.script.director = [{ text: 'Got your script and photo.' }];
    const { events } = await stream('proj-1', {
      kind: 'message',
      text: 'Here is my script and Maya',
      attachments: [
        { name: 'script.txt', mimeType: 'text/plain', dataUrl: textFile },
        { name: 'maya.png', mimeType: 'image/png', dataUrl: image }
      ]
    });
    expect(events[events.length - 1].type).toBe('done');
    const doc = store.docs.get('proj-1')!.doc;
    expect(doc.source.script).toBe(script.trim());
    const userMsg = doc.conversation.find((m) => m.role === 'user')!;
    expect(userMsg.attachments).toHaveLength(1);
    // Legacy data URLs are stored as PRIVATE refs (saveRef → u/<user>/p/<project>/ref/…), never the public lane.
    expect(userMsg.attachments![0].path).toMatch(/^u\/user-1\/p\/proj-1\/ref\/.+\.webp$/);
    // …and measured for free (dHash for near-duplicates, quality flags) like an inbox upload.
    expect(userMsg.attachments![0].dhash).toMatch(/^[0-9a-f]{16}$/);
    expect(userMsg.text).toContain('[Attached “script.txt” —');
    const lastTurn = llm.calls[0].messages[llm.calls[0].messages.length - 1].content;
    expect(JSON.stringify(lastTurn)).toContain('image_url');
    // The safety screen saw the stored image and the long script.
    expect(screenCalls[0].attachments.map((a) => a.path)).toEqual([userMsg.attachments![0].path]);
    expect(screenCalls[0].sourceText).toBe(script.trim());

    // An unsupported file is a plain 400 and nothing is stored, even next to a valid image.
    const before = assets.files.size;
    const unsupported = await stream('proj-1', {
      kind: 'message',
      text: 'pdf',
      attachments: [
        { name: 'ok.png', mimeType: 'image/png', dataUrl: image },
        { name: 'a.pdf', mimeType: 'application/pdf', dataUrl: 'data:application/pdf;base64,AAAA' }
      ]
    });
    expect(unsupported.res.status).toBe(400);
    expect(assets.files.size).toBe(before);
    // A non-base64 image data URL can't be read.
    const notBase64 = await stream('proj-1', { kind: 'message', text: 'x', attachments: [{ name: 'a.png', mimeType: 'image/png', dataUrl: 'data:image/png,abc' }] });
    expect(notBase64.res.status).toBe(400);
  });
});

describe('legacy import', () => {
  it('maps a classic project into the doc with a welcome message', async () => {
    const original = {
      userId: 'user-1',
      name: 'Old Comic',
      state: {
        script: 'Maya meets Arjun at the market.',
        overview: 'A market caper.',
        creativeDirection: '  Stay close to Maya’s point of view.  ',
        continuitySummary: 'Maya wears a red scarf throughout the market chase.',
        storyPlanning: { approved: true, approvedPageCount: 12 },
        panels: [{ id: 'classic-panel', imageId: 'u/user-1/p/old-1/img/market.webp' }],
        stylePrompt: 'Bold inks and flat colors',
        styleCategory: 'Pop',
        styleAspectRatio: '3:4',
        characters: [
          {
            id: 'x',
            name: 'Maya',
            bio: 'Brave',
            description: 'Young courier',
            structured: { ageBand: 'teen', genderPresentation: 'girl', physicalTraits: 'wiry', outfit: 'red scarf', distinguishingFeatures: 'scar on chin' },
            imageId: 'u/user-1/p/old-1/img/maya.webp',
            referenceImageIds: ['u/other-user/p/x/img/stolen.webp']
          },
          { id: 'y', name: 'Arjun', bio: '', description: 'Vendor', castTier: 'extra', referenceImageIds: [] }
        ],
        locations: [{ id: 'l', name: 'Market', description: 'Busy lanes', structured: { lighting: 'noon sun' }, referenceImageIds: [] }]
      }
    };
    const originalSnapshot = structuredClone(original);
    store.legacy.set('old-1', original);
    const res = await api('/api/comic/projects', { user: 'user-1', body: { importFromProjectId: 'old-1' } });
    expect(res.status).toBe(201);
    const { doc } = await res.json();
    expect(doc.brief).toMatchObject({
      title: 'Old Comic',
      logline: 'A market caper.',
      notes: [
        'Original creative direction: Stay close to Maya’s point of view.',
        'Continuity from the classic edition: Maya wears a red scarf throughout the market chase.'
      ]
    });
    expect(doc.source.script).toBe('Maya meets Arjun at the market.');
    expect(doc.cast.map((c: { name: string; tier: string }) => [c.name, c.tier])).toEqual([
      ['Maya', 'lead'],
      ['Arjun', 'extra']
    ]);
    expect(doc.cast[0].look).toMatchObject({ summary: 'Young courier. wiry', age: 'teen', gender: 'girl', outfit: 'red scarf', marks: 'scar on chin' });
    // S6: the classic photo is re-encoded into this comic's private ref lane; the foreign one is never read.
    const importedId = doc.id as string;
    expect(doc.cast[0].refs.map((r: { path: string }) => r.path)).toEqual([expect.stringMatching(new RegExp(`^u/user-1/p/${importedId}/ref/[^/]+\\.webp$`))]);
    expect(JSON.stringify(doc)).not.toContain('stolen.webp');
    expect(doc.places[0]).toMatchObject({ name: 'Market', look: 'Busy lanes. noon sun' });
    expect(doc.style).toMatchObject({ status: 'drafted', name: 'Pop', spec: 'Bold inks and flat colors' });
    expect(doc.format).toMatchObject({ pageAspect: '3:4', pageCount: 12 });
    expect(doc.pages).toEqual([]);
    expect(importedId).not.toBe('old-1');
    expect(store.legacy.get('old-1')).toEqual(originalSnapshot);
    expect(doc.conversation).toHaveLength(1);
    expect(doc.conversation[0].text).toContain('the script (6 words), 2 characters (MAYA, ARJUN), 1 location and your style');

    expect((await api('/api/comic/projects', { user: 'intruder', body: { importFromProjectId: 'old-1' } })).status).toBe(404);
  });

  it.each([
    [{ pageCount: 8, storyPlanning: { approved: true, approvedPageCount: 12 } }, 8],
    [{ pageCount: '8', storyPlanning: { approved: true, approvedPageCount: 12 } }, 12],
    [{ storyPlanning: { approved: false, approvedPageCount: 12 } }, undefined],
    [{ storyPlanning: { approved: true, approvedPageCount: 41 } }, undefined],
    [{ pageCount: 2.5 }, undefined]
  ])('only carries valid, explicitly chosen page counts (%j)', (state, pageCount) => {
    const { ops } = legacyImportOps({ name: 'Classic', state }, 'u');
    const format = ops.find((op) => op.op === 'format');
    expect(format?.patch.pageCount).toBe(pageCount);
  });

  it('legacyImportOps ignores junk safely', () => {
    const { ops, summary } = legacyImportOps({ name: '', state: { characters: [null, { name: '' }, 'x'], styleAspectRatio: '99:1' } }, 'u');
    expect(summary).toMatchObject({ title: 'Untitled comic', cast: [], places: 0, style: false });
    expect(ops).toEqual([{ op: 'brief', patch: { title: 'Untitled comic' } }]);
  });
});

describe('public reader (GET /api/comic/public/:id)', () => {
  const publication = (over: Partial<PublicPublicationInfo> = {}): PublicPublicationInfo => ({
    slug: 'AbCdEfGhIjKlMnOpQ',
    visibility: 'public',
    languages: ['en'],
    allowDownload: true,
    allowEmbed: false,
    publishedAt: 1,
    updatedAt: 2,
    card: {} as PublicPublicationInfo['card'],
    ...over
  });
  const snapshot = (): ComicDoc => {
    const doc = plannedDoc();
    doc.conversation = [];
    doc.pages[0].render = { ...emptyRender(), status: 'ready', asset: { path: 'pub/AAAAAAAAAAAAAAAAAAAAAA/p1-0123456789ab.webp', source: 'generated', at: 1 } };
    return doc;
  };

  const privateDoc = () => {
    const doc = plannedDoc();
    doc.conversation = [{ id: 'm', role: 'user', text: 'secret', at: 1, attachments: [{ path: 'u/user-1/p/proj-1/ref/photo.webp', source: 'upload', at: 1 }] }];
    doc.spend = { totalUsd: 1.2, byKind: { page: 1.2 }, entries: [{ id: 's', at: 1, kind: 'page', label: 'Page 1', usd: 1.2, byok: false, estimated: false }] };
    doc.source = { script: 'private script' };
    doc.memory = 'private memory';
    doc.settings.budgetUsd = 10;
    doc.cast[0].refs = [{ path: 'u/user-1/p/proj-1/ref/face.webp', source: 'upload', at: 1 }];
    doc.pages[0].render = { ...emptyRender(), status: 'ready', asset: { path: 'u/user-1/p/proj-1/img/page1.webp', source: 'generated', at: 1 } };
    doc.cover.render = { ...emptyRender(), status: 'ready', asset: { path: 'u/user-1/p/proj-1/img/cover.webp', source: 'generated', at: 1 } };
    return doc;
  };

  it('a comic with no live PUBLIC publication is a 404 for anonymous readers and other users — even if the old is_public flag is set', async () => {
    store.docs.set('proj-1', { userId: 'user-1', doc: privateDoc(), isPublic: true });
    const anon = await api('/api/comic/public/proj-1');
    const other = await api('/api/comic/public/proj-1', { user: 'intruder' });
    const missing = await api('/api/comic/public/does-not-exist', { user: 'intruder' });
    const malformed = await api('/api/comic/public/bad%20id!', { user: 'intruder' });
    const bodies = await Promise.all([anon, other, missing, malformed].map((r) => r.text()));
    for (const r of [anon, other, missing, malformed]) {
      expect(r.status).toBe(404);
      expect(r.headers.get('cache-control')).toBe('no-store');
    }
    // One canonical body: nothing distinguishes private, unknown and malformed ids.
    expect(new Set(bodies).size).toBe(1);
    expect(JSON.parse(bodies[0])).toEqual({ error: { message: "This comic isn't available.", code: 'NOT_FOUND' } });
    // Same lookups for an existing private comic and an unknown id (no timing oracle by short-circuit).
    expect(publicLoads).toEqual(['proj-1', 'proj-1', 'does-not-exist']);
  });

  it('an UNLISTED publication is never reachable by project id (only by its slug)', async () => {
    seed(privateDoc());
    publications.set('proj-1', { publication: publication({ visibility: 'unlisted' }), doc: snapshot(), urls: {} });
    expect((await api('/api/comic/public/proj-1')).status).toBe(404);
    expect((await api('/api/comic/public/proj-1', { user: 'intruder' })).status).toBe(404);
  });

  it('serves the live public snapshot as-is (no live doc), with publication.slug for the legacy replaceState', async () => {
    seed(privateDoc());
    const snap = snapshot();
    publications.set('proj-1', { publication: publication(), doc: snap, urls: { [snap.pages[0].render.asset!.path]: 'https://cdn.test/p1.webp' } });
    for (const user of [undefined, 'intruder']) {
      const res = await api('/api/comic/public/proj-1', { user });
      expect(res.status).toBe(200);
      // Never cached: an unpublish must stop the comic being served at once.
      expect(res.headers.get('cache-control')).toBe('no-store');
      expect(res.headers.get('vary')).toMatch(/authorization/i);
      const body = await res.json();
      expect(body.publication.slug).toBe('AbCdEfGhIjKlMnOpQ');
      expect(body.doc).toEqual(JSON.parse(JSON.stringify(snap)));
      expect(body.urls).toEqual({ [snap.pages[0].render.asset!.path]: 'https://cdn.test/p1.webp' });
      const json = JSON.stringify(body);
      for (const secret of ['private script', 'private memory', '/ref/', 'u/user-1/']) expect(json).not.toContain(secret);
      expect(body.languages).toEqual([{ code: 'en', endonym: 'English', english: 'English', complete: true, isSource: true }]);
    }
    expect(assets.signed).toEqual([]); // public copies are never re-signed from the private lanes
  });

  it('the owner previews the live doc sanitized, with no-store and page/cover urls only', async () => {
    store.docs.set('proj-1', { userId: 'user-1', doc: privateDoc(), isPublic: false });
    const res = await api('/api/comic/public/proj-1', { user: 'user-1' });
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    expect(res.headers.get('vary')).toMatch(/authorization/i);
    const body = await res.json();
    expect(body.preview).toBe(true);
    expect(body.doc.conversation).toEqual([]);
    expect(body.doc.spend).toEqual({ totalUsd: 0, byKind: {}, entries: [] });
    expect(body.doc.source).toEqual({});
    expect(body.doc.memory).toBeUndefined();
    expect(body.doc.gate).toBeNull();
    expect(body.doc.settings.budgetUsd).toBeUndefined();
    expect(body.doc.cast[0].refs).toEqual([]);
    expect(Object.keys(body.urls).sort()).toEqual(['u/user-1/p/proj-1/img/cover.webp', 'u/user-1/p/proj-1/img/page1.webp']);
    expect(publicLoads).toEqual([]); // the owner never needs the publication lookup
  });

  it('owner preview carries no render history, archive/trash/inbox, sheets, board or private text (P0-SEC)', async () => {
    const doc = plannedDoc();
    const draft = { path: 'u/user-1/p/proj-1/img/discarded.webp', source: 'generated' as const, at: 1 };
    doc.style = { ...doc.style, spec: 'SECRET STYLE SPEC', board: { path: 'u/user-1/p/proj-1/img/board.webp', source: 'generated', at: 1 } };
    doc.cast[0].look = { ...doc.cast[0].look, summary: 'SECRET LOOK' };
    doc.cast[0].sheet = { ...emptyRender(), status: 'ready', asset: { path: 'u/user-1/p/proj-1/img/sheet.webp', source: 'generated', at: 1 }, history: [draft] };
    doc.pages[0].summary = 'SECRET SUMMARY';
    if (doc.pages[0].panels[0]) doc.pages[0].panels[0].action = 'SECRET ACTION';
    doc.pages[0].render = { ...emptyRender(), status: 'ready', asset: { path: 'u/user-1/p/proj-1/img/page1.webp', source: 'generated', at: 2 }, history: [draft], qc: { score: 0.3, issues: ['SECRET QC'], checkedAt: 1 } };
    doc.cover.render = { ...emptyRender(), status: 'ready', asset: { path: 'u/user-1/p/proj-1/img/cover.webp', source: 'generated', at: 2 }, history: [draft] };
    Object.assign(doc as unknown as Record<string, unknown>, {
      archive: [{ id: 'a1', asset: draft }],
      trash: [{ page: { id: 'pg_gone', summary: 'SECRET TRASH' } }],
      refInbox: [{ path: 'u/user-1/p/proj-1/ref/photo.webp' }]
    });
    seed(doc);
    const res = await api('/api/comic/public/proj-1', { user: 'user-1' });
    expect(res.status).toBe(200);
    const body = await res.json();
    const json = JSON.stringify(body);
    for (const secret of ['SECRET', 'discarded.webp', 'board.webp', 'sheet.webp', '/ref/']) expect(json).not.toContain(secret);
    expect(body.doc.archive).toBeUndefined();
    expect(body.doc.trash).toBeUndefined();
    expect(body.doc.refInbox).toBeUndefined();
    expect(body.doc.pages[0].render.history).toEqual([]);
    expect(body.doc.style.board).toBeUndefined();
    expect(Object.keys(body.urls).sort()).toEqual(['u/user-1/p/proj-1/img/cover.webp', 'u/user-1/p/proj-1/img/page1.webp']);
  });

  it('owner preview withholds blocked art (no url, withheld placeholder) and localizes with ?lang', async () => {
    const doc = privateDoc();
    doc.pages[0].render.asset = { ...doc.pages[0].render.asset!, safety: BLOCKED };
    doc.format = { ...doc.format, language: 'en' };
    const line = doc.pages[0].panels[1].lines[0];
    doc.i18n = {
      editions: { te: { lang: 'te', lines: { [line.id]: { text: 'తెలుగు పంక్తి', status: 'machine', sourceHash: 'x', at: 1 } }, balloons: {} } },
      glossary: []
    } as unknown as ComicDoc['i18n'];
    seed(doc);
    const res = await api('/api/comic/public/proj-1?lang=te', { user: 'user-1' });
    const body = await res.json();
    expect(body.lang).toBe('te');
    expect(body.doc.format.language).toBe('te');
    expect(body.doc.pages[0].panels[1].lines[0].text).toBe('తెలుగు పంక్తి');
    expect(body.languages.map((l: { code: string; isSource: boolean }) => [l.code, l.isSource])).toEqual([
      ['en', true],
      ['te', false]
    ]);
    expect(body.doc.pages[0].render.asset).toBeUndefined();
    expect(body.doc.pages[0].render.withheld).toBe('safety');
    expect(Object.keys(body.urls)).toEqual(['u/user-1/p/proj-1/img/cover.webp']);
    // An unknown language is ignored (source shown), never an error.
    const plain = await (await api('/api/comic/public/proj-1?lang=xx', { user: 'user-1' })).json();
    expect(plain.lang).toBeUndefined();
    expect(plain.doc.format.language).toBe('en');
  });
});

describe('parseStreamRequest', () => {
  it('validates message limits and action names', () => {
    expect(parseStreamRequest({ kind: 'message', text: '  hi  ' })).toEqual({ kind: 'message', text: 'hi' });
    const image = { dataUrl: 'data:image/png;base64,AA' };
    expect(parseStreamRequest({ kind: 'message', text: 'x', attachments: Array(10).fill(image) })).toMatchObject({ attachments: Array(10).fill(image) });
    expect(() => parseStreamRequest({ kind: 'message', text: 'x', attachments: Array(11).fill(image) })).toThrow('up to 10');
    expect(() => parseStreamRequest({ kind: 'message', text: 'x', attachments: Array(7).fill({ dataUrl: 'data:text/plain;base64,WA==' }) })).toThrow('at most 6');
    expect(() => parseStreamRequest({ kind: 'message', text: 'x', attachments: [{ dataUrl: 'https://evil' }] })).toThrow('could not be read');
    expect(parseStreamRequest({ kind: 'action', action: { type: 'approve_plan' } })).toEqual({ kind: 'action', action: { type: 'approve_plan' } });
    expect(() => parseStreamRequest({ kind: 'action', action: { type: 'drop_tables' } })).toThrow('Unknown action');
  });

  it('accepts exactly the shared spend + non-spend action sets (single source in shared/comic/ops.ts)', () => {
    expect([...STREAM_ACTION_TYPES].sort()).toEqual([...SPEND_ACTION_TYPES, ...NON_SPEND_ACTION_TYPES].sort());
    for (const type of ['fit_render', 'show_breakdown', 'use_preset', 'ref_crop', 'publish', 'unpublish', 'safety_recheck', 'swap_source_language', 'accept_translation_issue', 'library_use']) {
      expect(NON_SPEND_ACTION_TYPES.has(type)).toBe(true);
      expect(parseStreamRequest({ kind: 'action', action: { type } })).toEqual({ kind: 'action', action: { type } });
    }
    for (const type of ['translate', 'render_pages', 'render_cover']) expect(() => parseStreamRequest({ kind: 'action', action: { type } })).not.toThrow();
    for (const type of ['', '__proto__', 'constructor', 'render_everything', 'restore_render ']) expect(() => parseStreamRequest({ kind: 'action', action: { type } })).toThrow('Unknown action');
  });

  it('parseOptionAnswer keeps a valid card reference and drops anything malformed (never failing the message)', () => {
    expect(parseOptionAnswer({ id: 'card_1', choiceIds: ['opt_1', 'opt_1', 'bad id!', 4, 'opt_2'] })).toEqual({ id: 'card_1', choiceIds: ['opt_1', 'opt_2'] });
    expect(parseOptionAnswer({ id: 'card_1', custom: '  half   of it ' })).toEqual({ id: 'card_1', custom: 'half of it' });
    expect(parseOptionAnswer({ id: 'card_1', choiceIds: Array.from({ length: 40 }, (_, i) => `o${i}`) })!.choiceIds).toHaveLength(24);
    for (const raw of [undefined, 'card_1', { id: '<x>', choiceIds: ['a'] }, { id: 'card_1' }, { id: 'card_1', choiceIds: [], custom: '   ' }]) expect(parseOptionAnswer(raw)).toBeUndefined();
    // The shared request shape is untouched: the reference rides beside it.
    expect(parseStreamRequest({ kind: 'message', text: 'Yes', card: { id: 'card_1', choiceIds: ['opt_1'] } })).toEqual({ kind: 'message', text: 'Yes' });
  });

  it('keeps a re-sent action’s confirmedAgoMs when it is a sane wait, and drops anything else (never a 400)', () => {
    const action = { type: 'render_cover' };
    expect(parseStreamRequest({ kind: 'action', action, confirmedAgoMs: 90_000.7 })).toEqual({ kind: 'action', action, confirmedAgoMs: 90_000 });
    for (const confirmedAgoMs of [0, -5, Number.NaN, '90000', null, MAX_CONFIRMED_AGO_MS + 1, Infinity]) {
      expect(parseStreamRequest({ kind: 'action', action, confirmedAgoMs }), String(confirmedAgoMs)).toEqual({ kind: 'action', action });
    }
    // A message never carries one.
    expect(parseStreamRequest({ kind: 'message', text: 'hi', confirmedAgoMs: 5_000 })).toEqual({ kind: 'message', text: 'hi' });
    // RES-1: Try again on a turn that stopped part-way says so; only a literal true counts.
    expect(parseStreamRequest({ kind: 'message', text: 'hi', resume: true })).toEqual({ kind: 'message', text: 'hi', resume: true });
    for (const resume of ['true', 1, {}, false]) expect(parseStreamRequest({ kind: 'message', text: 'hi', resume })).toEqual({ kind: 'message', text: 'hi' });
  });

  it('passes focus through, keeping only valid parts', () => {
    const lineIds = Array.from({ length: 90 }, (_, i) => `ln_${i}`);
    const parsed = parseStreamRequest({ kind: 'message', text: 'make these red', focus: { pageId: 'pg_2', lineIds: [...lineIds, 'bad id!', 4], panelN: 3, surface: 'page_editor', extra: 'x' } });
    expect(parsed).toEqual({ kind: 'message', text: 'make these red', focus: { pageId: 'pg_2', lineIds: lineIds.slice(0, 80), panelN: 3, surface: 'page_editor' } });
    expect(parseFocus({ pageId: '<script>', panelN: 99, surface: 'kitchen' })).toBeUndefined();
    expect(parseFocus('nope')).toBeUndefined();
  });

  it('accepts {inboxPath} items up to 10 images, de-duplicated, mixed with legacy data URLs', () => {
    const inbox = Array.from({ length: 10 }, (_, i) => ({ inboxPath: `u/user-1/p/proj-1/ref/r${i}.webp` }));
    expect(parseStreamRequest({ kind: 'message', text: '', attachments: inbox })).toEqual({ kind: 'message', text: '', attachments: inbox });
    expect(() => parseStreamRequest({ kind: 'message', text: 'x', attachments: [...inbox, { inboxPath: 'u/user-1/p/proj-1/ref/r10.webp' }] })).toThrow('up to 10 images');
    // 9 inbox + 2 legacy images = 11 images → refused; a duplicate path counts once.
    const legacy = { name: 'a.png', mimeType: 'image/png', dataUrl: 'data:image/png;base64,AA' };
    expect(() => parseStreamRequest({ kind: 'message', text: 'x', attachments: [...inbox.slice(0, 9), legacy, legacy] })).toThrow('up to 10 images');
    const dup = parseStreamRequest({ kind: 'message', text: 'x', attachments: [inbox[0], inbox[0], legacy] }) as { attachments: unknown[] };
    expect(dup.attachments).toHaveLength(2);
    expect(() => parseStreamRequest({ kind: 'message', text: 'x', attachments: [{ inboxPath: '' }] })).toThrow('could not be read');
    expect(() => parseStreamRequest({ kind: 'message', text: 'x', attachments: [{ inboxPath: 'a\nb' }] })).toThrow('could not be read');
    expect(() => parseStreamRequest({ kind: 'message', text: 'x', attachments: [{ inboxPath: 'x'.repeat(600) }] })).toThrow('could not be read');
  });

  it('validates attachment targets', () => {
    const attachments = [{ inboxPath: 'u/user-1/p/proj-1/ref/a.webp' }, { inboxPath: 'u/user-1/p/proj-1/ref/b.webp' }];
    expect(
      parseStreamRequest({ kind: 'message', text: '', attachments, attachmentTargets: [{ kind: 'new_character', name: '  Biscuit  ', castKind: 'animal' }, { kind: 'character', id: 'c_maya' }] })
    ).toMatchObject({ attachmentTargets: [{ kind: 'new_character', name: 'Biscuit', castKind: 'animal' }, { kind: 'character', id: 'c_maya' }] });
    // All-null targets are dropped; an inbox "target" means "leave it".
    expect(parseStreamRequest({ kind: 'message', text: 'x', attachments, attachmentTargets: [null, { kind: 'inbox' }] })).not.toHaveProperty('attachmentTargets');
    for (const bad of [[{ kind: 'character' }], [{ kind: 'new_character', name: '   ' }], [{ kind: 'villain', id: 'x' }], 'x', Array.from({ length: 13 }, () => null)]) {
      expect(() => parseStreamRequest({ kind: 'message', text: 'x', attachments, attachmentTargets: bad })).toThrow('photo assignment');
    }
  });
});

describe('caps (GET/POST projects)', () => {
  it('GET and POST carry caps resolved from the plan, own key, admin role and ceiling', async () => {
    const created = await (await api('/api/comic/projects', { user: 'user-1', body: { title: 'Caps' } })).json();
    expect(created.caps).toMatchObject({ plan: 'free', qualityTiers: ['draft', 'standard'], modelOverride: false, maxPages: 40, proEditor: true, ratingCeiling: 'PG-13', admin: false });
    plans.set('user-1', 'creator');
    __resetAccessCacheForTests();
    const res = await api(`/api/comic/projects/${created.projectId}`, { user: 'user-1' });
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    expect((await res.json()).caps).toMatchObject({ plan: 'paid', qualityTiers: ['draft', 'standard', 'pro'], modelOverride: true, defaultMode: 'pro' });
    const admin = await (await api('/api/comic/projects', { user: 'admin-1', body: {} })).json();
    expect(admin.caps).toMatchObject({ plan: 'admin', admin: true });
  });

  it('a conditional read (RES-1): the same revision answers in one small line, with caps and what runs; any other gets the comic', async () => {
    seed();
    const full = await (await api('/api/comic/projects/proj-1', { user: 'user-1' })).json();
    const rev = full.doc.rev as number;
    const res = await api(`/api/comic/projects/proj-1?since=${rev}`, { user: 'user-1' });
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    const same = await res.json();
    expect(same).toEqual({ unchanged: true, rev, caps: expect.objectContaining({ plan: 'free' }), live: expect.any(Object) });
    expect(same).not.toHaveProperty('doc');
    expect(same).not.toHaveProperty('urls');
    // An older revision (or a newer one after a restart), or a malformed `since`, gets the whole comic as always.
    for (const since of [String(rev + 1), 'abc', '-1', '1e3']) {
      const other = await (await api(`/api/comic/projects/proj-1?since=${since}`, { user: 'user-1' })).json();
      expect(other.doc?.id, since).toBe('proj-1');
      expect(other.unchanged, since).toBeUndefined();
    }
    // Another account's comic is never answered, conditional or not.
    expect((await api(`/api/comic/projects/proj-1?since=${rev}`, { user: 'user-2' })).status).toBe(404);
  });

  it('a storybook starts with its free title and end plates; an unknown kind is ignored', async () => {
    const storybook = await (await api('/api/comic/projects', { user: 'user-1', body: { title: 'Bedtime', kind: 'storybook' } })).json();
    expect(storybook.doc.format.kind).toBe('storybook');
    expect(storybook.doc.book).toMatchObject({ titlePage: true, endPage: true });
    const plain = await (await api('/api/comic/projects', { user: 'user-1', body: { title: 'Plain', kind: 'hologram' } })).json();
    expect(plain.doc.format.kind).not.toBe('hologram');
    expect(plain.doc.book?.titlePage ?? false).toBe(false);
  });

  it('a new comic starts as a whole book, and only a new comic: The End, a back cover and page numbers, still automatic', async () => {
    const made = await (await api('/api/comic/projects', { user: 'user-1', body: { title: 'The Tin Lantern' } })).json();
    expect(made.doc.book).toEqual({ titlePage: false, endPage: true, backCover: 'auto', firstPageRight: true, uniformTrim: true, pageNumbers: true, auto: ['titlePage', 'endPage', 'backCover'] });
    vi.stubEnv('COMIC_COMPOSED_LAYOUTS', 'off');
    const plainLayouts = await (await api('/api/comic/projects', { user: 'user-1', body: { title: 'Rows', kind: 'strip' } })).json();
    vi.unstubAllEnvs();
    expect(plainLayouts.doc.book.auto).toEqual(['titlePage', 'endPage', 'backCover']);
    const handmade = await (await api('/api/comic/projects', { user: 'user-1', body: { start: 'handmade' } })).json();
    expect(handmade.doc.book?.auto).toBeUndefined();
    expect(handmade.doc.book?.pageNumbers).toBeUndefined();
  });

  it('a new comic gets a page family for everyone; with page layouts switched off, it stays Classic as before', async () => {
    usage = { governed: true, pctLeft: 64, exhausted: false, pctPerStandardPage: 1.5 };
    const plain = await (await api('/api/comic/projects', { user: 'user-1', body: { title: 'Rows' } })).json();
    expect(plain.doc.format).toMatchObject({ layoutFamily: 'cinematic', layoutVariety: 'varied' });
    expect(plain.caps).toMatchObject({ composedLayouts: true, composedPages: false });
    vi.stubEnv('COMIC_COMPOSED_LAYOUTS', 'off');
    const off = await (await api('/api/comic/projects', { user: 'user-1', body: { title: 'Off' } })).json();
    vi.unstubAllEnvs();
    expect(off.doc.format.layoutFamily).toBeUndefined();
    expect(off.doc.format.layoutVariety).toBeUndefined();
    const composed = await (await api('/api/comic/projects', { user: 'admin-1', body: { title: 'Moments' } })).json();
    expect(composed.doc.format).toMatchObject({ layoutFamily: 'cinematic', layoutVariety: 'varied' });
    const bedtime = await (await api('/api/comic/projects', { user: 'admin-1', body: { title: 'Bedtime', kind: 'storybook' } })).json();
    expect(bedtime.doc.format).toMatchObject({ layoutFamily: 'picturebook', layoutVariety: 'steady' });
    // LAY-4: composed pages give a new comic a page design too (Studio; a storybook gets Picture book). Without: none.
    expect(plain.doc.pageDesign).toBeUndefined();
    expect(composed.doc.pageDesign).toEqual({ id: 'studio' });
    expect(bedtime.doc.pageDesign).toEqual({ id: 'picturebook' });
    // The usage read still reaches the answer's caps (it runs beside the store write, not before it).
    expect(composed.caps).toMatchObject({ admin: true, usage: { pctLeft: 64 } });
    expect(plain.caps).toMatchObject({ admin: false, usage: { pctLeft: 64 } });
  });

  it('"From a handmade book" starts a private, 3:4, overlay-lettered kids comic collecting photos', async () => {
    const made = await (await api('/api/comic/projects', { user: 'user-1', body: { start: 'handmade' } })).json();
    expect(made.doc.handmade).toEqual({ v: 1, status: 'collecting', photos: [], order: [], share: { hideByline: true } });
    expect(made.doc.format).toMatchObject({ pageAspect: '3:4', lettering: 'overlay' });
    expect(made.doc.brief.audience).toBe('kids');
    expect(made.doc.publication).toBeUndefined();
    const bad = await api('/api/comic/projects', { user: 'user-1', body: { start: 'hologram' } });
    expect(bad.status).toBe(400);
  });

  it('the stream context carries caps and the effective rating', async () => {
    seed();
    plans.set('user-1', 'studio');
    llm.script.director = [{ text: 'Hi.' }];
    await stream('proj-1', { kind: 'message', text: 'hello there' });
    const ctx = vi.mocked(runDirectorTurn).mock.calls[0][0];
    expect(ctx.caps).toMatchObject({ plan: 'paid', qualityTiers: ['draft', 'standard', 'pro'] });
    expect(ctx.rating).toBe('PG-13');
  });
});

describe('POST /projects/:id/urls', () => {
  it('signs only servable paths of this doc; private paths get the 300 s TTL', async () => {
    const doc = plannedDoc();
    doc.pages[0].render = { ...emptyRender(), status: 'ready', asset: { path: 'u/user-1/p/proj-1/img/p1.webp', source: 'generated', at: 1 } };
    doc.pages[1].render = { ...emptyRender(), status: 'ready', asset: { path: 'u/user-1/p/proj-1/img/bad.webp', source: 'generated', at: 1, safety: BLOCKED, variants: [{ path: 'u/user-1/p/proj-1/img/bad_w480.webp', w: 480, h: 600 }] } as never };
    doc.cast[0].refs = [ref('u/user-1/p/proj-1/ref/face.webp')];
    seed(doc);
    const res = await api('/api/comic/projects/proj-1/urls', {
      user: 'user-1',
      body: { paths: ['u/user-1/p/proj-1/img/p1.webp', 'u/user-1/p/proj-1/ref/face.webp', 'u/user-1/p/proj-1/img/bad.webp', 'u/user-1/p/proj-1/img/bad_w480.webp', 'u/other/secret.webp', 'u/other/p/x/ref/r.webp', 42] }
    });
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    expect(Object.keys((await res.json()).urls).sort()).toEqual(['u/user-1/p/proj-1/img/p1.webp', 'u/user-1/p/proj-1/ref/face.webp']);
    const privateCall = assets.signed.findIndex((paths) => paths.includes('u/user-1/p/proj-1/ref/face.webp'));
    expect(assets.signed[privateCall]).toEqual(['u/user-1/p/proj-1/ref/face.webp']);
    expect(assets.signedTtl[privateCall]).toBe(300);
    const publicCall = assets.signed.findIndex((paths) => paths.includes('u/user-1/p/proj-1/img/p1.webp'));
    expect(assets.signedTtl[publicCall]).toBeUndefined();
    expect((await api('/api/comic/projects/proj-1/urls', { user: 'user-1', body: {} })).status).toBe(400);
  });

  it("never signs a handmade page's paper-free sibling (server-only), and hides a blocked version's sibling", async () => {
    const doc = plannedDoc();
    doc.pages[0].render = { ...emptyRender(), status: 'ready', asset: { path: 'u/user-1/p/proj-1/img/p1.webp', source: 'generated', at: 2 }, paperless: 'u/user-1/p/proj-1/img/p1-art.webp' };
    doc.pages[1].render = {
      ...emptyRender(),
      status: 'ready',
      asset: { path: 'u/user-1/p/proj-1/img/p2.webp', source: 'generated', at: 2 },
      history: [{ path: 'u/user-1/p/proj-1/img/p2-old.webp', source: 'generated', at: 1, safety: BLOCKED, paperless: 'u/user-1/p/proj-1/img/p2-old-art.webp' } as never]
    };
    doc.cover.render = { ...emptyRender(), status: 'ready', asset: { path: 'u/user-1/p/proj-1/img/cover.webp', source: 'generated', at: 2, safety: BLOCKED }, paperless: 'u/user-1/p/proj-1/img/cover-art.webp' };
    seed(doc);
    const res = await api('/api/comic/projects/proj-1/urls', {
      user: 'user-1',
      body: { paths: ['u/user-1/p/proj-1/img/p1.webp', 'u/user-1/p/proj-1/img/p1-art.webp', 'u/user-1/p/proj-1/img/p2-old-art.webp', 'u/user-1/p/proj-1/img/cover-art.webp'] }
    });
    expect(Object.keys((await res.json()).urls)).toEqual(['u/user-1/p/proj-1/img/p1.webp']);
    const blocked = blockedAssetPaths(doc);
    for (const path of ['u/user-1/p/proj-1/img/p2-old.webp', 'u/user-1/p/proj-1/img/p2-old-art.webp', 'u/user-1/p/proj-1/img/cover.webp', 'u/user-1/p/proj-1/img/cover-art.webp']) expect(blocked.has(path)).toBe(true);
    expect(blocked.has('u/user-1/p/proj-1/img/p1-art.webp')).toBe(false);
  });

  it('checks an owned comic revision without signing art or loading model capabilities', async () => {
    const doc = plannedDoc();
    seed(doc);
    const response = await api('/api/comic/projects/proj-1/revision', { user: 'user-1' });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ rev: doc.rev });
    expect(assets.signed).toHaveLength(0);
    expect(llm.calls).toHaveLength(0);
  });

  it('GET /projects/:id signs display paths only (no history) and never a blocked asset', async () => {
    const doc = plannedDoc();
    const old = { path: 'u/user-1/p/proj-1/img/old.webp', source: 'generated' as const, at: 1 };
    doc.pages[0].render = { ...emptyRender(), status: 'ready', asset: { path: 'u/user-1/p/proj-1/img/p1.webp', source: 'generated', at: 2 }, history: [old] };
    doc.cover.render = { ...emptyRender(), status: 'ready', asset: { path: 'u/user-1/p/proj-1/img/cover.webp', source: 'generated', at: 2, safety: BLOCKED } };
    seed(doc);
    const body = await (await api('/api/comic/projects/proj-1', { user: 'user-1' })).json();
    expect(Object.keys(body.urls)).toEqual(['u/user-1/p/proj-1/img/p1.webp']);
    expect([...blockedAssetPaths(doc)]).toEqual(['u/user-1/p/proj-1/img/cover.webp']);
  });
});

describe('IDOR: every /projects/:id route needs the JWT owner', () => {
  const routes: { name: string; method: 'GET' | 'POST'; path: string; body?: unknown }[] = [
    { name: 'GET project', method: 'GET', path: '/api/comic/projects/proj-1' },
    { name: 'GET project revision', method: 'GET', path: '/api/comic/projects/proj-1/revision' },
    { name: 'cancel', method: 'POST', path: '/api/comic/projects/proj-1/cancel', body: {} },
    { name: 'urls', method: 'POST', path: '/api/comic/projects/proj-1/urls', body: { paths: ['u/user-1/p/proj-1/img/p1.webp'] } },
    { name: 'stream message', method: 'POST', path: '/api/comic/projects/proj-1/stream', body: { kind: 'message', text: 'rename it to Owned', userId: 'user-1' } },
    { name: 'stream patch', method: 'POST', path: '/api/comic/projects/proj-1/stream', body: { kind: 'action', action: { type: 'patch', ops: [{ op: 'brief', patch: { title: 'Owned' } }] }, userId: 'user-1' } },
    { name: 'stream spend', method: 'POST', path: '/api/comic/projects/proj-1/stream', body: { kind: 'action', action: { type: 'render_cover' } } },
    { name: 'stream publish', method: 'POST', path: '/api/comic/projects/proj-1/stream', body: { kind: 'action', action: { type: 'unpublish' } } }
  ];

  it.each(routes)('$name: anonymous → 401, another user → the same 404 as a missing project, nothing changes', async ({ method, path, body }) => {
    const doc = seed();
    doc.pages[0].render = { ...emptyRender(), status: 'ready', asset: { path: 'u/user-1/p/proj-1/img/p1.webp', source: 'generated', at: 1 } };
    const init = { method, ...(body !== undefined ? { body } : {}) };
    const anon = await api(path, init);
    expect(anon.status).toBe(401);
    const intruder = await api(path, { ...init, user: 'intruder' });
    const missing = await api(path.replace('proj-1', 'proj-404'), { ...init, user: 'intruder' });
    expect(intruder.status).toBe(404);
    expect(missing.status).toBe(404);
    expect(await intruder.text()).toBe(await missing.text());
    expect(llm.calls).toHaveLength(0);
    expect(images.calls).toHaveLength(0);
    expect(assets.signed).toHaveLength(0);
    expect(store.saves).toHaveLength(0);
    expect(store.docs.get('proj-1')!.doc.brief.title).toBe('Spice Run');
    expect(peekStudioSession('proj-1')?.abort.signal.aborted ?? false).toBe(false);
  });

  it('the owner id comes from the token, never the body', async () => {
    seed(plannedDoc(), 'victim');
    const res = await stream('proj-1', { kind: 'action', action: { type: 'patch', ops: [{ op: 'brief', patch: { title: 'Pwned' } }] }, userId: 'victim', user: 'victim' }, 'attacker');
    expect(res.res.status).toBe(404);
    expect(store.docs.get('proj-1')!.doc.brief.title).toBe('Spice Run');
  });
});

describe('refusals before anything is persisted', () => {
  it('a cooldown refuses messages and spend with a COOLDOWN event; free edits still work', async () => {
    seed();
    cooldown = { until: Date.now() + 9 * 60_000 };
    const image = { name: 'a.png', mimeType: 'image/png', dataUrl: 'data:image/png;base64,iVBORw0KGgo=' };
    const msg = await stream('proj-1', { kind: 'message', text: 'draw a dragon', attachments: [image] });
    expect(msg.events.map((e) => e.type)).toEqual(['hello', 'error', 'done']);
    expect(msg.events[1]).toMatchObject({ code: 'COOLDOWN', message: expect.stringContaining('9 min') });
    const spend = await stream('proj-1', { kind: 'action', action: { type: 'render_cover' } });
    expect(spend.events[1]).toMatchObject({ code: 'COOLDOWN' });
    expect(llm.calls).toHaveLength(0);
    expect(images.calls).toHaveLength(0);
    expect(assets.files.size).toBe(0); // the upload was never stored
    expect(store.docs.get('proj-1')!.doc.conversation).toEqual([]);
    const edit = await stream('proj-1', { kind: 'action', action: { type: 'patch', ops: [{ op: 'brief', patch: { title: 'Still editable' } }] } });
    expect(edit.events.map((e) => e.type)).toEqual(['hello', 'ops', 'done']);
    // Each refusal left one structured log line with codes only — never the user's text.
    const lines = refusals();
    expect(lines.map((l) => l.code)).toEqual(['COOLDOWN', 'COOLDOWN']);
    expect(lines[0]).toMatchObject({ projectId: 'proj-1', userId: 'user-1', stage: 'stream', kind: 'message' });
    expect(lines[1]).toMatchObject({ kind: 'action', action: 'render_cover' });
    expect(JSON.stringify(lines)).not.toContain('dragon');
    // An expired cooldown no longer applies.
    cooldown = { until: Date.now() - 1 };
    llm.script.director = [{ text: 'Back.' }];
    expect((await stream('proj-1', { kind: 'message', text: 'hi' })).events.some((e) => e.type === 'delta')).toBe(true);
  });

  it('a restricted account cannot spend, upload or publish, but can read, edit and chat', async () => {
    const doc = seed();
    doc.settings.confirm = 'never';
    moderation = 'restricted';
    const spend = await stream('proj-1', { kind: 'action', action: { type: 'render_cover' } });
    expect(spend.events[1]).toMatchObject({ code: 'FORBIDDEN', message: RESTRICTED_SPEND_MESSAGE });
    const gate = await stream('proj-1', { kind: 'action', action: { type: 'approve_gate', gateId: 'g1' } });
    expect(gate.events[1]).toMatchObject({ code: 'FORBIDDEN' });
    const publish = await stream('proj-1', { kind: 'action', action: { type: 'publish', request: { visibility: 'public' } } });
    expect(publish.events[1]).toMatchObject({ code: 'FORBIDDEN', message: expect.stringContaining('publishing is paused') });
    const upload = await stream('proj-1', { kind: 'message', text: 'here', attachments: [{ name: 'a.png', mimeType: 'image/png', dataUrl: 'data:image/png;base64,iVBORw0KGgo=' }] });
    expect(upload.events[1]).toMatchObject({ code: 'FORBIDDEN', message: expect.stringContaining('uploads are paused') });
    expect(assets.files.size).toBe(0);
    expect(images.calls).toHaveLength(0);
    expect(refusals().map((l) => l.code)).toEqual(['FORBIDDEN', 'FORBIDDEN', 'FORBIDDEN', 'FORBIDDEN']);

    const edit = await stream('proj-1', { kind: 'action', action: { type: 'patch', ops: [{ op: 'brief', patch: { title: 'Edited' } }] } });
    expect(edit.events.map((e) => e.type)).toEqual(['hello', 'ops', 'done']);
    expect((await api('/api/comic/projects/proj-1', { user: 'user-1' })).status).toBe(200);

    // A chat turn runs, but the director's draw request can't reserve image spend.
    llm.script.director = [
      { toolCalls: [{ id: 't1', name: 'render_cover', arguments: '{}' }] },
      { text: 'I tried the cover.' }
    ];
    const chat = await stream('proj-1', { kind: 'message', text: 'draw the cover now please' });
    expect(chat.events[chat.events.length - 1].type).toBe('done');
    expect(images.calls).toHaveLength(0);
    expect(vi.mocked(runDirectorTurn).mock.calls[0][0]).toMatchObject({ spendBlocked: RESTRICTED_SPEND_MESSAGE });
  });

  it('pre-stream refusals (401, 400, 404, stale inbox path) are logged without user text', async () => {
    seed();
    expect((await stream('proj-1', { kind: 'message', text: 'secret plot' }, '')).res.status).toBe(401);
    expect((await stream('proj-1', { kind: 'message', text: 'x'.repeat(60_001) })).res.status).toBe(400);
    expect((await stream('proj-404', { kind: 'message', text: 'secret plot' })).res.status).toBe(404);
    expect((await stream('proj-1', { kind: 'message', text: 'see', attachments: [{ inboxPath: 'u/user-1/p/proj-1/ref/not-in-inbox.webp' }] })).res.status).toBe(400);
    const lines = refusals();
    expect(lines.map((l) => [l.code, l.status, l.stage])).toEqual([
      ['FORBIDDEN', 401, 'pre_stream'],
      ['BAD_REQUEST', 400, 'pre_stream'],
      ['NOT_FOUND', 404, 'pre_stream'],
      ['BAD_REQUEST', 400, 'pre_stream']
    ]);
    expect(lines[2]).toMatchObject({ projectId: 'proj-404', userId: 'user-1', kind: 'message' });
    expect(JSON.stringify(lines)).not.toContain('secret plot');
    expect(JSON.stringify(lines)).not.toContain('not-in-inbox');
    expect(store.docs.get('proj-1')!.doc.conversation).toEqual([]);
  });

  it('a suspended account is refused by the moderation gate, and the refusal is logged (codes only)', async () => {
    seed();
    moderation = 'suspended';
    const res = await api('/api/comic/projects/proj-1/stream', { user: 'user-1', body: { kind: 'message', text: 'secret plot' } });
    expect(res.status).toBe(403);
    await res.text();
    const created = await api('/api/comic/projects', { user: 'user-1', body: { title: 'Secret title' } });
    expect(created.status).toBe(403);
    await created.text();
    expect(store.docs.size).toBe(1); // no project was created
    expect(refusals()).toEqual([expect.objectContaining({ code: 'FORBIDDEN', status: 403, stage: 'pre_stream', reason: 'moderation', kind: 'message', projectId: 'proj-1', userId: 'user-1' })]);
    const created403 = infoLines().filter((l) => l.event === 'comic_request_refused');
    expect(created403).toEqual([expect.objectContaining({ code: 'FORBIDDEN', status: 403, reason: 'moderation', method: 'POST', userId: 'user-1' })]);
    expect(JSON.stringify(infoLines())).not.toMatch(/secret plot|Secret title/);
  });

  it('non-stream studio refusals (open, sign, cancel, import) leave one structured line with the route pattern', async () => {
    seed();
    expect((await api('/api/comic/projects/proj-1', { user: 'intruder' })).status).toBe(404);
    expect((await api('/api/comic/projects/proj-1/urls', { user: 'user-1', body: {} })).status).toBe(400);
    expect((await api('/api/comic/projects/proj-1/cancel', { body: {} })).status).toBe(401);
    expect((await api('/api/comic/projects', { user: 'user-1', body: { importFromProjectId: 'someone-elses' } })).status).toBe(404);
    const lines = infoLines().filter((l) => l.event === 'comic_request_refused');
    expect(lines.map((l) => [l.method, l.route, l.code, l.status, l.userId])).toEqual([
      ['GET', '/projects/:id', 'NOT_FOUND', 404, 'intruder'],
      ['POST', '/projects/:id/urls', 'BAD_REQUEST', 400, 'user-1'],
      ['POST', '/projects/:id/cancel', 'FORBIDDEN', 401, null],
      ['POST', '/projects', 'NOT_FOUND', 404, 'user-1']
    ]);
    expect(lines[0].projectId).toBe('proj-1');
    expect(JSON.stringify(lines)).not.toContain('someone-elses');
  });

  it('isCostlyRequest / restrictedRefusal classify requests', () => {
    expect(isCostlyRequest({ kind: 'message', text: 'hi' })).toBe(true);
    expect(isCostlyRequest({ kind: 'action', action: { type: 'patch', ops: [] } })).toBe(false);
    expect(isCostlyRequest({ kind: 'action', action: { type: 'plan_pages' } })).toBe(true);
    expect(isCostlyRequest({ kind: 'action', action: { type: 'relayout_balloons', pageId: 'p' } })).toBe(false);
    expect(isCostlyRequest({ kind: 'action', action: { type: 'relayout_balloons', pageId: 'p', useVision: true } })).toBe(true);
    expect(restrictedRefusal({ kind: 'message', text: 'hi', attachments: [{ inboxPath: 'u/x/p/y/ref/a.webp' }] })).toBeNull();
    expect(restrictedRefusal({ kind: 'action', action: { type: 'unpublish' } })).toBeNull();
    // A new link re-publishes the comic: refused like publish (the REST route refuses it too).
    expect(restrictedRefusal({ kind: 'action', action: { type: 'regenerate_link' } })).toContain('publishing is paused');
    expect(restrictedRefusal({ kind: 'action', action: { type: 'translate', languages: ['te'] } })).toBe(RESTRICTED_SPEND_MESSAGE);
    // The paid page re-check (lettering.md §9) and its legacy alias are spends; the free re-layout is not.
    expect(restrictedRefusal({ kind: 'action', action: { type: 'recheck_page', pageId: 'p' } })).toBe(RESTRICTED_SPEND_MESSAGE);
    expect(restrictedRefusal({ kind: 'action', action: { type: 'relayout_balloons', pageId: 'p', useVision: true } })).toBe(RESTRICTED_SPEND_MESSAGE);
    expect(restrictedRefusal({ kind: 'action', action: { type: 'relayout_balloons', pageId: 'p' } })).toBeNull();
    expect(isCostlyRequest({ kind: 'action', action: { type: 'recheck_page', pageId: 'p' } })).toBe(true);
    // A plan of work's Approve and Resume start paid steps; "Not now" is free.
    expect(isCostlyRequest({ kind: 'action', action: { type: 'approve_work_plan', planId: 'wp_1', quotedUsd: 0.5 } })).toBe(true);
    expect(isCostlyRequest({ kind: 'action', action: { type: 'resume_work_plan', planId: 'wp_1' } })).toBe(true);
    expect(isCostlyRequest({ kind: 'action', action: { type: 'decline_work_plan', planId: 'wp_1' } })).toBe(false);
    expect(restrictedRefusal({ kind: 'action', action: { type: 'approve_work_plan', planId: 'wp_1', quotedUsd: 0.5 } })).toBe(RESTRICTED_SPEND_MESSAGE);
    expect(restrictedRefusal({ kind: 'action', action: { type: 'resume_work_plan', planId: 'wp_1' } })).toBe(RESTRICTED_SPEND_MESSAGE);
    expect(restrictedRefusal({ kind: 'action', action: { type: 'decline_work_plan', planId: 'wp_1' } })).toBeNull();
  });
});

describe('message pipeline: screen → intent router → director', () => {
  it('"Review my comic" ends on one fix with its price: the words cost nothing, the tap draws that page and no other', async () => {
    const doc = plannedDoc();
    doc.planStatus = 'approved';
    doc.cast.forEach((c) => (c.sheet = { ...emptyRender(), status: 'ready', asset: { path: `${c.id}.webp`, source: 'generated', at: 1 } }));
    for (const p of doc.pages) p.render = { ...emptyRender(), status: 'ready', asset: { path: `${p.id}.webp`, source: 'generated', at: 1 }, specHash: pageSpecHash(doc, p) };
    doc.pages[1].render.qc = { score: 0.6, issues: [], checkedAt: 2, findings: [{ id: 'f1', kind: 'identity', panel: 1, severity: 'major', note: 'the parcel is in the wrong hand' }] };
    seed(doc);
    await stream('proj-1', { kind: 'message', text: 'Review my comic' });
    const session = peekStudioSession('proj-1')!;
    const step = session.doc.conversation.at(-1)!.nextSteps![0];
    const action = { type: 'render_pages' as const, pageIds: ['pg_2'], force: true };
    const { usd } = estimateSpendAction(session.doc, action, spendIsByok(keys), registryPriceBook());
    expect(step).toEqual({ label: 'Redraw page 2', action: { ...action, quotedUsd: usd }, usd });
    expect(images.calls).toHaveLength(0);
    await stream('proj-1', { kind: 'action', action: step.action });
    await drainStudioSessions(5_000);
    expect(session.doc.gate?.status).not.toBe('open');
    expect(images.calls).toHaveLength(1);
    expect(session.doc.pages.map((p) => p.render.asset?.path)).toEqual(['pg_1.webp', expect.not.stringMatching(/^pg_2\.webp$/), 'pg_3.webp']);
  });

  it('a blocked message gets the deterministic reply: hidden text, no model call, nothing of it kept', async () => {
    seed();
    screen = async () => ({ decision: 'block', categories: ['graphic_gore'], strike: 1, blockedAttachmentPaths: [] });
    const long = 'GORY SCRIPT '.repeat(600);
    const { events } = await stream('proj-1', { kind: 'message', text: long });
    expect(events[events.length - 1].type).toBe('done');
    expect(llm.calls).toHaveLength(0);
    expect(runDirectorTurn).not.toHaveBeenCalled();
    const doc = store.docs.get('proj-1')!.doc;
    expect(doc.conversation[0]).toMatchObject({ role: 'user', text: HIDDEN_MESSAGE_TEXT });
    expect(doc.conversation[0].id).toBe(blockedResponses[0]);
    expect(doc.conversation[1]).toMatchObject({ role: 'assistant' });
    expect(doc.conversation[1].text.length).toBeGreaterThan(0);
    expect(doc.source.script).toBeUndefined();
    expect(JSON.stringify(doc)).not.toContain('GORY');
    const line = refusals().find((l) => l.code === 'CONTENT_POLICY');
    expect(line).toMatchObject({ categories: ['graphic_gore'], strike: 1 });
    expect(JSON.stringify(line)).not.toContain('GORY');
  });

  it('adapt passes the safety note to the director; blocked images are dropped from the turn', async () => {
    const doc = plannedDoc();
    doc.refInbox = [ref('u/user-1/p/proj-1/ref/ok.webp'), ref('u/user-1/p/proj-1/ref/bad.webp'), ref('u/user-1/p/proj-1/ref/keep.webp')];
    seed(doc);
    screen = async () => ({ decision: 'adapt', categories: ['violence'], note: 'SAFETY NOTE: keep it spooky, not gory.', strike: 0, blockedAttachmentPaths: ['u/user-1/p/proj-1/ref/bad.webp'] });
    llm.script.director = [{ text: 'Spooky, not gory.' }];
    await stream('proj-1', { kind: 'message', text: 'zombie ambush', attachments: [{ inboxPath: 'u/user-1/p/proj-1/ref/ok.webp' }, { inboxPath: 'u/user-1/p/proj-1/ref/bad.webp' }] });
    const input = vi.mocked(runDirectorTurn).mock.calls[0][1];
    expect(input.safetyNote).toBe('SAFETY NOTE: keep it spooky, not gory.');
    expect(input.attachments.map((a) => a.path)).toEqual(['u/user-1/p/proj-1/ref/ok.webp']);
    expect(input.text).toContain("One image was removed");
    const saved = store.docs.get('proj-1')!.doc;
    // Both sent images left the inbox; the untouched one stays.
    expect((saved.refInbox || []).map((r) => r.path)).toEqual(['u/user-1/p/proj-1/ref/keep.webp']);
  });

  it('a crashing screen fails open for the owner turn (logged), never silently', async () => {
    seed();
    screen = async () => {
      throw new Error('classifier down');
    };
    llm.script.director = [{ text: 'On it.' }];
    const { events } = await stream('proj-1', { kind: 'message', text: 'hello' });
    expect(events.some((e) => e.type === 'delta')).toBe(true);
    expect(vi.mocked(console.warn).mock.calls.some((c) => String(c[0]).includes('comic_screen_failed_open'))).toBe(true);
  });

  it('the intent router answers read-only requests for $0 with no model call', async () => {
    seed();
    intent = (text) =>
      /show me the pages/i.test(text)
        ? { kind: 'show_pages', reply: '3 pages, 9 panels.', cards: [noticeCard('info', 'breakdown')], nextSteps: [] }
        : null;
    const { events } = await stream('proj-1', { kind: 'message', text: 'show me the pages' });
    expect(events.map((e) => e.type)).toEqual(['hello', 'ops', 'done']);
    expect(llm.calls).toHaveLength(0);
    expect(runDirectorTurn).not.toHaveBeenCalled();
    expect((events[2] as { spentUsd: number }).spentUsd).toBe(0);
    const convo = store.docs.get('proj-1')!.doc.conversation;
    expect(convo.map((m) => [m.role, m.text])).toEqual([
      ['user', 'show me the pages'],
      ['assistant', '3 pages, 9 panels.']
    ]);
    expect(convo[1].cards).toHaveLength(1);
    // It ends with the comic's own next step, as every reply does.
    expect(convo[1].nextSteps).toEqual(closingSteps({ after: store.docs.get('proj-1')!.doc, shown: store.docs.get('proj-1')!.doc, cards: convo[1].cards!, voice: 'balanced', byok: false }));
    expect(convo[1].nextSteps!.length).toBeGreaterThan(0);
    expect(infoLines().some((l) => l.event === 'comic_intent_routed' && l.kind === 'show_pages')).toBe(true);
    // Anything else goes to the director.
    llm.script.director = [{ text: 'Sure.' }];
    await stream('proj-1', { kind: 'message', text: 'make Maya taller' });
    expect(runDirectorTurn).toHaveBeenCalledTimes(1);
  });

  it('Try again on a turn that stopped part-way goes back to the Director, never to a free answer (RES-1)', async () => {
    const doc = plannedDoc();
    doc.conversation = [
      { id: 'u0', role: 'user', text: 'show me the pages', at: 1 },
      { id: 'a0', role: 'assistant', text: "Sorry — I couldn't finish that just now.", at: 2, nextSteps: [{ label: 'Try again', say: 'show me the pages', resume: true }] }
    ];
    doc.lastTurn = { status: 'failed', text: 'show me the pages', msgId: 'u0', at: 1, done: ['Planned the pages'] };
    seed(doc);
    intent = (text) => (/show me the pages/i.test(text) ? { kind: 'show_pages', reply: '3 pages, 9 panels.', cards: [], nextSteps: [] } : null);
    llm.script.director = [{ text: 'The pages are planned; here they are.' }];
    await stream('proj-1', { kind: 'message', text: 'show me the pages', resume: true });
    expect(runDirectorTurn).toHaveBeenCalledTimes(1);
    expect(vi.mocked(runDirectorTurn).mock.calls[0][1]).toMatchObject({ text: 'show me the pages', resume: true });
    const system = String(llm.calls[0].messages[0].content);
    expect(system).toContain('RESUME: this message is Try again');
    expect(system).toContain('RESUME, already done and kept: Planned the pages.');
    // The turn went through: nothing is left to continue.
    expect(peekStudioSession('proj-1')!.doc.lastTurn).toBeUndefined();
  });

  it('a resume flag on other words (or with no failed turn) is an ordinary message: free answers still answer', async () => {
    seed();
    intent = (text) => (/show me the pages/i.test(text) ? { kind: 'show_pages', reply: '3 pages, 9 panels.', cards: [], nextSteps: [] } : null);
    await stream('proj-1', { kind: 'message', text: 'show me the pages', resume: true });
    expect(runDirectorTurn).not.toHaveBeenCalled();
    expect(llm.calls).toHaveLength(0);
  });

  it('a tapped option is recorded on its card even when the free intent router answers it (no director turn)', async () => {
    const doc = plannedDoc();
    doc.conversation = [
      {
        id: 'a0',
        role: 'assistant',
        text: 'What next?',
        at: 1,
        cards: [{ type: 'options', id: 'card_next', question: 'What next?', choices: [{ id: 'opt_pages', label: 'See the pages', reply: 'Show me the pages' }, { id: 'opt_draw', label: 'Draw page 1' }] }]
      }
    ];
    seed(doc);
    intent = (text) => (/show me the pages/i.test(text) ? { kind: 'show_pages', reply: '3 pages, 9 panels.', cards: [], nextSteps: [] } : null);
    await stream('proj-1', { kind: 'message', text: 'Show me the pages' });
    expect(runDirectorTurn).not.toHaveBeenCalled();
    const card = store.docs.get('proj-1')!.doc.conversation[0].cards![0] as Extract<Card, { type: 'options' }>;
    // Before: only the director recorded answers, so a chip the router answered stayed open after a reload.
    expect(card.answered).toEqual(['opt_pages']);
  });

  it('the client can name the card it answers: the tapped card among same labels, and a typed custom answer', async () => {
    const yesNo = (id: string): Card => ({
      type: 'options',
      id,
      question: 'Keep it?',
      choices: [
        { id: `${id}_y`, label: 'Yes' },
        { id: `${id}_n`, label: 'No' }
      ],
      allowCustom: true
    });
    const doc = plannedDoc();
    doc.conversation = [
      { id: 'a0', role: 'assistant', text: 'Keep the market?', at: 1, cards: [yesNo('card_old')] },
      { id: 'a1', role: 'assistant', text: 'Keep the chase?', at: 2, cards: [yesNo('card_new')] }
    ];
    seed(doc);
    llm.script.director = [{ text: 'Keeping the market.' }, { text: 'Noted.' }];
    await stream('proj-1', { kind: 'message', text: 'Yes', card: { id: 'card_old', choiceIds: ['card_old_y'] } });
    const answered = (id: string) =>
      (store.docs.get('proj-1')!.doc.conversation.flatMap((m) => m.cards || []).find((c) => c.id === id) as Extract<Card, { type: 'options' }>).answered;
    // The text alone ("Yes") would have answered the newest card.
    expect(answered('card_old')).toEqual(['card_old_y']);
    expect(answered('card_new')).toBeUndefined();
    // The director's turn did not record a second time (the route already matched the message).
    expect(vi.mocked(runDirectorTurn).mock.calls.every(([, input]) => input.optionAnswerHandled === true)).toBe(true);
    // "Yes" moved the chat past card_new, so it is settled (SETTLED_CARDS 'all', R00): a late custom answer changes nothing.
    await stream('proj-1', { kind: 'message', text: 'Only the first half', card: { id: 'card_new', custom: 'Only the first half' } });
    expect(answered('card_new')).toBeUndefined();
  });

  it('a typed custom answer is recorded on the open card the client names', async () => {
    const doc = plannedDoc();
    doc.conversation = [
      {
        id: 'a1',
        role: 'assistant',
        text: 'Keep the chase?',
        at: 2,
        cards: [{ type: 'options', id: 'card_new', question: 'Keep it?', choices: [{ id: 'card_new_y', label: 'Yes' }, { id: 'card_new_n', label: 'No' }], allowCustom: true }]
      }
    ];
    seed(doc);
    llm.script.director = [{ text: 'Half the chase, then.' }];
    await stream('proj-1', { kind: 'message', text: 'Only the first half', card: { id: 'card_new', custom: 'Only the first half' } });
    const card = store.docs.get('proj-1')!.doc.conversation[0].cards![0] as Extract<Card, { type: 'options' }>;
    expect(card.answered).toEqual(['Only the first half']);
    expect(vi.mocked(runDirectorTurn).mock.calls.every(([, input]) => input.optionAnswerHandled === true)).toBe(true);
  });

  it("SETTLED_CARDS is on for everyone (R00 SF-1): a late tap on a passed card is kept, an admin's or anyone else's", async () => {
    const passed = (owner: string) => {
      const doc = plannedDoc();
      doc.conversation = [
        { id: 'a0', role: 'assistant', text: 'Which ink?', at: 1, cards: [{ type: 'options', id: 'card_ink', question: 'Which ink?', choices: [{ id: 'ink_noir', label: 'Noir ink' }, { id: 'ink_bright', label: 'Bright ink' }] }] },
        { id: 'u1', role: 'user', text: 'something else', at: 2 },
        { id: 'a1', role: 'assistant', text: 'Sure.', at: 3 }
      ];
      return seed(doc, owner);
    };
    const inkCard = () => store.docs.get('proj-1')!.doc.conversation[0].cards![0] as Extract<Card, { type: 'options' }>;
    passed('admin-1');
    llm.script.director = [{ text: 'Noted.' }];
    await stream('proj-1', { kind: 'message', text: 'Noir ink', card: { id: 'card_ink', choiceIds: ['ink_noir'] } }, 'admin-1');
    expect(inkCard().answered).toBeUndefined();
    passed('user-1');
    llm.script.director = [{ text: 'Noted.' }];
    await stream('proj-1', { kind: 'message', text: 'Noir ink', card: { id: 'card_ink', choiceIds: ['ink_noir'] } });
    expect(inkCard().answered).toBeUndefined();
  });

  it('the real intent hook makes no LLM call for "show me the pages"', async () => {
    seed();
    const { events } = await stream('proj-1', { kind: 'message', text: 'show me the pages' });
    expect(events[events.length - 1].type).toBe('done');
    expect(llm.calls).toHaveLength(0);
    const convo = store.docs.get('proj-1')!.doc.conversation;
    expect(convo[convo.length - 1].role).toBe('assistant');
    expect(convo[convo.length - 1].text.length).toBeGreaterThan(0);
  });

  it('the intent router is skipped when images are attached', async () => {
    const doc = plannedDoc();
    doc.refInbox = [ref('u/user-1/p/proj-1/ref/a.webp')];
    seed(doc);
    intent = () => ({ kind: 'show_pages', reply: 'nope', cards: [], nextSteps: [] });
    llm.script.director = [{ text: 'Nice photo.' }];
    await stream('proj-1', { kind: 'message', text: 'show me the pages', attachments: [{ inboxPath: 'u/user-1/p/proj-1/ref/a.webp' }] });
    expect(runDirectorTurn).toHaveBeenCalledTimes(1);
  });

  it('focus reaches the director', async () => {
    seed();
    llm.script.director = [{ text: 'Done.' }];
    await stream('proj-1', { kind: 'message', text: 'make these balloons red', focus: { pageId: 'pg_1', lineIds: ['ln_1_2'], surface: 'page_editor' } });
    expect(vi.mocked(runDirectorTurn).mock.calls[0][1].focus).toEqual({ pageId: 'pg_1', lineIds: ['ln_1_2'], surface: 'page_editor' });
  });
});

describe('inbox attachments and quick-assign', () => {
  it('takes images from the inbox into the message and assigns them to the cast', async () => {
    const doc = plannedDoc();
    doc.refInbox = [ref('u/user-1/p/proj-1/ref/dog.webp'), ref('u/user-1/p/proj-1/ref/maya.webp')];
    seed(doc);
    llm.script.director = [{ text: 'Got Biscuit and Maya.' }];
    const { events } = await stream('proj-1', {
      kind: 'message',
      text: 'these are my characters',
      attachments: [{ inboxPath: 'u/user-1/p/proj-1/ref/dog.webp' }, { inboxPath: 'u/user-1/p/proj-1/ref/maya.webp' }],
      attachmentTargets: [{ kind: 'new_character', name: 'Biscuit', castKind: 'animal' }, { kind: 'character', id: 'c_maya' }]
    });
    expect(events[events.length - 1].type).toBe('done');
    const saved = store.docs.get('proj-1')!.doc;
    expect(saved.refInbox || []).toEqual([]);
    const biscuit = saved.cast.find((c) => c.name === 'Biscuit')!;
    expect(biscuit.kind).toBe('animal');
    expect(biscuit.refs.map((r) => r.path)).toEqual(['u/user-1/p/proj-1/ref/dog.webp']);
    expect(saved.cast.find((c) => c.id === 'c_maya')!.refs.map((r) => r.path)).toEqual(['u/user-1/p/proj-1/ref/maya.webp']);
    const userMsg = saved.conversation.find((m) => m.role === 'user')!;
    expect(userMsg.attachments!.map((a) => a.path)).toEqual(['u/user-1/p/proj-1/ref/dog.webp', 'u/user-1/p/proj-1/ref/maya.webp']);
    expect(userMsg.text).toContain('[Photos assigned:');
  });

  it("a path that isn't in this project's inbox is a 400 and nothing is committed", async () => {
    const doc = plannedDoc();
    doc.refInbox = [ref('u/user-1/p/proj-1/ref/mine.webp')];
    seed(doc);
    const res = await stream('proj-1', { kind: 'message', text: 'x', attachments: [{ inboxPath: 'u/user-1/p/proj-1/ref/mine.webp' }, { inboxPath: 'u/victim/p/other/ref/theirs.webp' }] });
    expect(res.res.status).toBe(400);
    const saved = store.docs.get('proj-1')!.doc;
    expect((saved.refInbox || []).map((r) => r.path)).toEqual(['u/user-1/p/proj-1/ref/mine.webp']);
    expect(saved.conversation).toEqual([]);
    expect(llm.calls).toHaveLength(0);
  });
});

describe('allowance notices', () => {
  it('commit an assistant message with text, never an empty bubble', async () => {
    seed();
    const local = express();
    local.use(express.json());
    local.use((req, _res, next) => {
      req.user = { id: 'user-1' };
      req.allowanceNotices = [{ level: 'warn', message: "You've used 80% of your monthly DreamStream allowance — resets Nov 1." }] as never;
      next();
    });
    local.use('/api/comic', createComicRouter({
      store,
      assets,
      draftExecutor,
    contextDeps: () => ({ keys: KEYS, llm, images: images.generate, billing: fakeBilling(), prices: async () => registryPriceBook() }),
      qualityAccess: async () => ({ ok: true }),
      capsDeps: { billingEnabled: false, isAdminFor: async () => false, accountCeilingFor: async () => 'PG-13' },
      requireActive: (_req, _res, next) => next(),
      safety: { cooldownFor: async () => null, screenTurnInput: async () => ALLOW },
      heartbeatMs: 20
    }));
    const srv = local.listen(0);
    await new Promise<void>((r) => srv.once('listening', () => r()));
    try {
      const port = (srv.address() as AddressInfo).port;
      const res = await fetch(`http://127.0.0.1:${port}/api/comic/projects/proj-1/stream`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ kind: 'action', action: { type: 'patch', ops: [{ op: 'brief', patch: { title: 'T' } }] } })
      });
      await res.text();
    } finally {
      await new Promise<void>((r) => srv.close(() => r()));
    }
    const convo = store.docs.get('proj-1')!.doc.conversation;
    const last = convo[convo.length - 1];
    expect(last).toMatchObject({ role: 'assistant', text: expect.stringContaining('80% of your monthly') });
    expect(convo.every((m) => m.text.trim().length > 0)).toBe(true);
  });
});

describe('P2-SERVER route integration', () => {
  it('UI actions commit with origin "user" (their own undo); caps carry usage (percentages only) and governed text has no dollars', async () => {
    usage = { governed: true, pctLeft: 64, exhausted: false, pctPerStandardPage: 1.5 };
    const doc = seed();
    doc.settings.confirm = 'always';
    doc.planStatus = 'approved';
    const body = await (await api('/api/comic/projects/proj-1', { user: 'user-1' })).json();
    expect(body.caps.usage).toEqual(usage);
    expect(JSON.stringify(body.caps)).not.toMatch(/usd|\$/i);
    const edit = await stream('proj-1', { kind: 'action', action: { type: 'patch', ops: [{ op: 'brief', patch: { title: 'Renamed' } }] } });
    expect(edit.events.find((e) => e.type === 'ops')).toMatchObject({ origin: 'user' });
    // A click on "Draw the cover": the progress and completion messages word the price as usage.
    const drawn = await stream('proj-1', { kind: 'action', action: { type: 'render_cover' } });
    expect(drawn.events.at(-1)).toMatchObject({ type: 'done', spentUsd: expect.any(Number) });
    const saved = store.docs.get('proj-1')!.doc;
    const said = saved.conversation.filter((m) => m.role === 'assistant').map((m) => m.text);
    expect(said.length).toBeGreaterThan(0);
    for (const t of said) expect(t).not.toMatch(/\$/);
    expect(said.join(' ')).toMatch(/% of your usage/);
  });

  it('COMIC_FAST_INTENTS: "swap pages 2 and 3" runs its one free tool — no model call, an Undo chip, one user + one reply', async () => {
    fast = true;
    seed();
    const { events } = await stream('proj-1', { kind: 'message', text: 'swap pages 2 and 3' });
    expect(events.at(-1)!.type).toBe('done');
    expect(vi.mocked(runDirectorTurn)).not.toHaveBeenCalled();
    expect(llm.calls).toHaveLength(0);
    const doc = store.docs.get('proj-1')!.doc;
    expect(doc.pages.find((p) => p.id === 'pg_3')!.n).toBe(2);
    const [user, reply] = doc.conversation.slice(-2);
    expect(user).toMatchObject({ role: 'user', text: 'swap pages 2 and 3' });
    expect(reply.role).toBe('assistant');
    expect(reply.text).toMatch(/\S/);
    expect(reply.nextSteps?.[0]).toEqual({ label: 'Undo', client: { type: 'undo' } });
    // Off (the default): the same words go to the director.
    fast = false;
    llm.script.director = [{ text: 'Done.' }];
    await stream('proj-1', { kind: 'message', text: 'swap pages 2 and 3' });
    expect(vi.mocked(runDirectorTurn)).toHaveBeenCalledTimes(1);
  });

  it('opening a project backfills missing size variants in the background (≤ 40, once per session) and publishes their urls', async () => {
    const doc = plannedDoc();
    doc.pages[0].render = { ...emptyRender(), status: 'ready', asset: { path: 'u/user-1/p/proj-1/img/p1.webp', source: 'generated', at: 2, w: 2048, h: 3072 } };
    seed(doc);
    await api('/api/comic/projects/proj-1', { user: 'user-1' });
    await vi.waitFor(() => expect(peekStudioSession('proj-1')!.doc.pages[0].render.asset!.variants?.map((v) => v.w)).toEqual([480, 1080]));
    // Once per session: a second open does not re-run it.
    const signedBefore = assets.signed.length;
    await api('/api/comic/projects/proj-1', { user: 'user-1' });
    expect(assets.signed.length).toBe(signedBefore + 1); // only the display signing
  });
});

// ── Ship 2 (K2b): the six new actions are sendable; the stubs refuse them, and so does fix_panel on a panel without
// verified edges: nothing is quoted, drawn or spent ──────
/** panelEditBounds' words for a panel the check never measured and the person never confirmed. */
const UNVERIFIED_PANEL = 'This panel has no verified rectangular boundary yet. Mark an area inside the panel to edit it safely.';
describe('Ship 2 actions through the route parser and the stream (refused before any quote; zero spend, zero provider calls)', () => {
  const PANEL_CUTS = {
    status: 'ok' as const,
    by: 'detect' as const,
    at: 1,
    cuts: [1, 2, 3].map((k) => ({ panelId: `pn_1_${k}`, drawn: k, box: k === 1 ? { x: 0, y: 0, w: 1, h: 0.5 } : { x: k === 2 ? 0 : 0.5, y: 0.5, w: 0.5, h: 0.5 }, conf: 0.9 }))
  };
  /** Page 1 drawn (checked, with detector cuts), the cast drawn, the plan approved; the strictest confirm policy. */
  const ship2Doc = () => {
    const doc = plannedDoc();
    doc.planStatus = 'approved';
    doc.settings = { ...doc.settings, confirm: 'always' };
    const art = (name: string) => ({ path: `u/user-1/p/proj-1/img/${name}.webp`, source: 'generated' as const, at: 1, w: 800, h: 1200, safety: { assessed: 'G' as const, at: 1 } });
    doc.cast = doc.cast.map((c) => ({ ...c, sheet: { ...emptyRender(), status: 'ready' as const, asset: art(`sheet-${c.id}`) } }));
    doc.pages[0].render = { ...emptyRender(), status: 'ready', asset: art('p1'), qc: { score: 0.9, issues: [], checkedAt: 1 }, cuts: PANEL_CUTS };
    return seed(doc);
  };
  const SHIP2_ACTIONS: { action: Record<string, unknown>; says: string }[] = [
    { action: { type: 'fix_panel', pageId: 'pg_1', panelId: 'pn_1_2', mode: 'fix', instruction: 'Make the scarf red', region: { x: 0.1, y: 0.6, w: 0.2, h: 0.2 } }, says: UNVERIFIED_PANEL },
    { action: { type: 'enrich_pages', pageIds: ['pg_1', 'pg_2'] }, says: CONSISTENCY_NOT_AVAILABLE },
    { action: { type: 'rebind_panels', pageId: 'pg_1', order: [2, 1, 3] }, says: CONSISTENCY_NOT_AVAILABLE },
    { action: { type: 'apply_finding', pageId: 'pg_1', findingId: 'f_1' }, says: CONSISTENCY_NOT_AVAILABLE },
    { action: { type: 'flatten_page', pageId: 'pg_1' }, says: FLATTEN_NOT_AVAILABLE }
  ];

  it('the parser accepts each new type and keeps the action whole (followFrames, pasteBack and anchors included)', () => {
    for (const { action } of SHIP2_ACTIONS) expect(parseStreamRequest({ kind: 'action', action }), String(action.type)).toEqual({ kind: 'action', action });
    const redraw = { type: 'render_pages', pageIds: ['pg_1'], force: true, followFrames: true, anchors: 'none' };
    expect(parseStreamRequest({ kind: 'action', action: redraw })).toEqual({ kind: 'action', action: redraw });
    const edit = { type: 'edit_page', pageId: 'pg_1', instruction: 'Red scarf', region: { x: 0.1, y: 0.1, w: 0.2, h: 0.2 }, pasteBack: 'page' };
    expect(parseStreamRequest({ kind: 'action', action: edit })).toEqual({ kind: 'action', action: edit });
  });

  it('the two paid ones are spends: refused for restricted accounts and during a cooldown like every spend', () => {
    for (const action of [SHIP2_ACTIONS[0].action, SHIP2_ACTIONS[1].action]) {
      const request = parseStreamRequest({ kind: 'action', action });
      expect(restrictedRefusal(request), String(action.type)).toBe(RESTRICTED_SPEND_MESSAGE);
      expect(isCostlyRequest(request), String(action.type)).toBe(true);
    }
    for (const { action } of SHIP2_ACTIONS.slice(2)) expect(restrictedRefusal(parseStreamRequest({ kind: 'action', action })), String(action.type)).toBeNull();
  });

  it.each(SHIP2_ACTIONS.map((a) => [a.action.type as string, a] as const))('%s: a UI click is refused before any quote (its stub, or a panel without verified edges); nothing drawn, written or spent; no "$" for a governed user', async (_type, { action, says }) => {
    usage = { governed: true, pctLeft: 64, exhausted: false, pctPerStandardPage: 1.5 };
    const doc = ship2Doc();
    const pagesBefore = structuredClone(doc.pages);
    const { res, events } = await stream('proj-1', { kind: 'action', action });
    expect(res.status).toBe(200);
    expect(events.some((e) => e.type === 'error')).toBe(false);
    expect(events.at(-1)).toMatchObject({ type: 'done', spentUsd: 0 });
    const saved = store.docs.get('proj-1')!.doc;
    // Refused in plain words, as a notice — before any gate (no quote is ever shown for work that can't run).
    const last = saved.conversation.at(-1)!;
    expect(last).toMatchObject({ role: 'assistant', text: says });
    expect(last.cards?.[0]).toMatchObject({ type: 'notice', text: says });
    expect(saved.gate ?? null).toBeNull();
    // Zero spend entries, zero provider calls (image, writer, vision), nothing changed on the pages.
    expect(saved.spend.entries).toEqual([]);
    expect(saved.spend.totalUsd).toBe(0);
    expect(images.calls).toHaveLength(0);
    expect(llm.calls).toHaveLength(0);
    expect(saved.pages).toEqual(pagesBefore);
    // A governed user never reads a price in dollars: not in the conversation, not in any streamed event.
    for (const m of saved.conversation) expect(m.text).not.toContain('$');
    expect(JSON.stringify(events.filter((e) => e.type !== 'done'))).not.toContain('$');
  });

  it('a quick fix the server blocks reports it on the closing done, so the tap’s line says why (the stubs stay notices only)', async () => {
    ship2Doc();
    const fix = await stream('proj-1', { kind: 'action', action: SHIP2_ACTIONS[0].action });
    expect(fix.events.some((e) => e.type === 'error')).toBe(false);
    expect(fix.events.at(-1)).toMatchObject({ type: 'done', spentUsd: 0, refused: { message: UNVERIFIED_PANEL } });
    // An action outside the one-tap set keeps its notice and closes plainly.
    ship2Doc();
    const stub = await stream('proj-1', { kind: 'action', action: SHIP2_ACTIONS[2].action });
    expect(stub.events.at(-1)).toMatchObject({ type: 'done' });
    expect(stub.events.at(-1)).not.toHaveProperty('refused');
  });

  it('a drawing of pages that can’t start reports it on the closing done, in words for the person: not enough credit, a model that is down', async () => {
    const draw = { kind: 'action', action: { type: 'render_pages', pageIds: ['pg_1'], force: true } };
    const refusedOn = async (events: StudioEvent[]) => {
      expect(events.some((e) => e.type === 'error')).toBe(false);
      const done = events.at(-1) as Extract<StudioEvent, { type: 'done' }>;
      expect(done).toMatchObject({ type: 'done', spentUsd: 0, refused: { message: expect.any(String), code: expect.any(String) } });
      // The words the Director is told ("Do not say …") never reach the screen: it is the message the chat shows.
      expect(done.refused!.message).not.toMatch(/do not say|the (outage )?card offers|the user\b/i);
      expect(done.refused!.message).toBe(store.docs.get('proj-1')!.doc.conversation.at(-1)!.text);
      expect(images.calls).toHaveLength(0);
      return done.refused!;
    };
    keys = { openrouter: { key: 'sk-or-synthetic-owner', byok: true } };
    credit = {
      ownKeyBalance: async () => ({ provider: 'openrouter', status: 'reported', checkedAt: Date.now(), accountBalances: null, keyQuotaUsd: { limit: 20, remaining: 0.0001, usage: 19.9999 } })
    };
    seed();
    const short = await refusedOn((await stream('proj-1', draw)).events);
    expect(short).toMatchObject({ code: 'BILLING_DENIED', message: expect.stringMatching(/^Not enough credit, so I haven't started /) });

    credit = undefined;
    const health = fakeModelHealth();
    const spec = resolveImageJob('page', 'standard').spec;
    for (const [route, model] of Object.entries(spec.routes)) health.forceRoute(route as 'openrouter', model as string, 'down', 'every provider is failing');
    __setModelHealthForTests(health);
    seed();
    const down = await refusedOn((await stream('proj-1', draw)).events);
    expect(down.message).toMatch(/Nothing was charged/);

    // One that starts closes plainly.
    __setModelHealthForTests(fakeModelHealth());
    seed();
    const ok = await stream('proj-1', draw);
    expect(ok.events.at(-1)).toMatchObject({ type: 'done' });
    expect(ok.events.at(-1)).not.toHaveProperty('refused');
    expect(images.calls.length).toBeGreaterThan(0);
  });

  it('a page taken out by hand while the plan waits for its Approve: the card is priced again for the pages left, and nothing is drawn', async () => {
    const doc = plannedDoc();
    doc.gate = {
      id: 'gate_plan', action: { type: 'render_pages', includeCover: true, pageIds: doc.pages.map((p) => p.id) }, estimateUsd: 9, imageCount: doc.pages.length + 1, model: 'Standard',
      title: 'Draw the comic?', summary: 'Every page and the cover.', reason: 'plan_review', status: 'open', createdAt: Date.now()
    };
    doc.conversation = [{ id: 'm_plan', role: 'assistant', text: 'Here is the plan.', at: 1, cards: [{ type: 'breakdown', id: 'card_b', view: 'plan', gateId: 'gate_plan' }, { type: 'gate', id: 'card_g', gateId: 'gate_plan' }] }];
    seed(doc);
    const left = doc.pages.slice(0, -1).map((p) => p.id);
    const res = await stream('proj-1', { kind: 'action', action: { type: 'patch', ops: [{ op: 'page_delete', id: doc.pages.at(-1)!.id, deletedAt: 1 }] } });
    expect(res.events.at(-1)).toMatchObject({ type: 'done', spentUsd: 0 });
    const now = store.docs.get('proj-1')!.doc;
    expect(now.gate).toMatchObject({ status: 'open', reason: 'plan_review', action: { type: 'render_pages', includeCover: true, pageIds: left } });
    expect(now.gate!.id).not.toBe('gate_plan');
    expect(now.conversation).toHaveLength(1);
    expect(now.conversation[0].cards!.filter((c) => c.type === 'gate')).toEqual([expect.objectContaining({ gateId: now.gate!.id })]);
    // An edit that leaves the pages as they are leaves the card.
    await stream('proj-1', { kind: 'action', action: { type: 'patch', ops: [{ op: 'page', id: left[0], patch: { summary: 'A quieter start.' } }] } });
    expect(store.docs.get('proj-1')!.doc.gate!.id).toBe(now.gate!.id);
    expect(images.calls).toHaveLength(0);
  });

  it('the Table read’s Approve and its redo report a refusal on the closing done, so the sheet says why; caps say no voice key can record', async () => {
    usage = { governed: true, pctLeft: 64, exhausted: false, pctPerStandardPage: 1.5 };
    // A plan not yet approved, nothing drawn: the story is not settled, so nothing records and nothing is spent.
    seed();
    for (const action of [{ type: 'table_read', lang: 'en', quotedUsd: 0.01 }, { type: 'table_read_redo', lang: 'en', keys: ['ln_1_2'], quotedUsd: 0.01 }]) {
      const out = await stream('proj-1', { kind: 'action', action });
      expect(out.events.some((e) => e.type === 'error'), action.type).toBe(false);
      const done = out.events.at(-1) as Extract<StudioEvent, { type: 'done' }>;
      expect(done, action.type).toMatchObject({ type: 'done', spentUsd: 0, refused: { code: 'NOT_AVAILABLE' } });
      expect(done.refused?.message, action.type).toMatch(/settled/);
    }
    expect(store.docs.get('proj-1')!.doc.tableRead).toBeUndefined();
    // These test keys hold no Gemini key: the sheet is told nothing can record (it says why and offers nothing paid).
    const caps = (await (await api('/api/comic/caps', { user: 'user-1' })).json()).caps;
    expect(caps).toMatchObject({ tableRead: true, tableReadKey: false });
  });

  it('Make panels editable (panelize_page) is free for everyone: one commit shows the drawing in its frames; nothing drawn or spent, no "$"', async () => {
    usage = { governed: true, pctLeft: 64, exhausted: false, pctPerStandardPage: 1.5 };
    const action = { type: 'panelize_page', pageId: 'pg_1' };
    const request = parseStreamRequest({ kind: 'action', action });
    expect(request).toEqual({ kind: 'action', action });
    expect(restrictedRefusal(request)).toBeNull();
    expect(isCostlyRequest(request)).toBe(false);
    const before = ship2Doc();
    const { res, events } = await stream('proj-1', { kind: 'action', action });
    expect(res.status).toBe(200);
    expect(events.some((e) => e.type === 'error')).toBe(false);
    expect(events.at(-1)).toMatchObject({ type: 'done', spentUsd: 0 });
    const saved = store.docs.get('proj-1')!.doc;
    const page = saved.pages[0];
    // The drawing's own cuts seed the frames: each panel shows where it was drawn, so the page looks the same.
    expect(page.artMode).toBe('panels');
    expect(page.render.asset?.path).toBe(before.pages[0].render.asset?.path);
    expect(page.render.cuts).toMatchObject({ status: 'ok', by: 'detect' });
    expect(page.panels.map((p) => p.frame?.box)).toEqual(PANEL_CUTS.cuts.map((c) => c.box));
    expect(saved.pages.slice(1)).toEqual(before.pages.slice(1));
    expect(saved.spend.entries).toEqual([]);
    expect(images.calls).toHaveLength(0);
    expect(llm.calls).toHaveLength(0);
    for (const m of saved.conversation) expect(m.text).not.toContain('$');
  });

  it('approving an open Ship 2 gate (from an earlier director turn) runs nothing: refused, no spend, no provider call', async () => {
    usage = { governed: true, pctLeft: 64, exhausted: false, pctPerStandardPage: 1.5 };
    for (const { action, says } of SHIP2_ACTIONS.slice(0, 2)) {
      const doc = ship2Doc();
      // The gate a director turn would have left (quoted generously, so the approval re-check holds).
      doc.gate = { id: 'gate_1', action: action as never, estimateUsd: 1, imageCount: 1, model: 'Writer', title: 'Ship 2', summary: 'Ship 2', reason: 'policy', status: 'open', createdAt: Date.now() };
      const { events } = await stream('proj-1', { kind: 'action', action: { type: 'approve_gate', gateId: 'gate_1' } });
      expect(events.some((e) => e.type === 'error'), String(action.type)).toBe(false);
      expect(events.at(-1), String(action.type)).toMatchObject({ type: 'done', spentUsd: 0 });
      const saved = store.docs.get('proj-1')!.doc;
      expect(saved.spend.entries, String(action.type)).toEqual([]);
      expect(images.calls).toHaveLength(0);
      expect(llm.calls).toHaveLength(0);
      expect(saved.conversation.map((m) => m.text), String(action.type)).toContain(says);
      for (const m of saved.conversation) expect(m.text).not.toContain('$');
      __resetSessionsForTests();
    }
  });

  it('a handler that says it can’t run is refused before any quote: no budget card on a click, no re-quote on an approval', async () => {
    usage = { governed: true, pctLeft: 64, exhausted: false, pctPerStandardPage: 1.5 };
    // The real enrich_pages stub (B7) declares its refusal before any quote (ActionHandler.unavailable).
    const handler = actionHandlerFor('enrich_pages') as ActionHandler;
    expect(handler?.spend).toBe(true);
    expect(handler.unavailable?.({} as never, { type: 'enrich_pages', pageIds: ['pg_1'] } as never)).toBe(CONSISTENCY_NOT_AVAILABLE);
    {
      // A budget with less than one page of room left: the quote alone would stop at a 'budget' card.
      const doc = ship2Doc();
      doc.settings = { ...doc.settings, budgetUsd: 0.001 };
      const { events } = await stream('proj-1', { kind: 'action', action: { type: 'enrich_pages', pageIds: ['pg_1', 'pg_2'] } });
      expect(events.some((e) => e.type === 'error')).toBe(false);
      expect(events.at(-1)).toMatchObject({ type: 'done', spentUsd: 0 });
      let saved = store.docs.get('proj-1')!.doc;
      expect(saved.gate ?? null).toBeNull();
      expect(saved.conversation.at(-1)).toMatchObject({ role: 'assistant', text: CONSISTENCY_NOT_AVAILABLE, cards: [expect.objectContaining({ type: 'notice', text: CONSISTENCY_NOT_AVAILABLE })] });
      expect(saved.spend.entries).toEqual([]);
      expect(llm.calls).toHaveLength(0);
      for (const m of saved.conversation) expect(m.text).not.toContain('$');
      expect(JSON.stringify(events.filter((e) => e.type !== 'done'))).not.toContain('$');
      __resetSessionsForTests();

      // A card an earlier director turn left: approving it is refused before the re-quote, and the card is not flipped.
      const gated = ship2Doc();
      gated.gate = { id: 'gate_1', action: { type: 'enrich_pages', pageIds: ['pg_1'] } as never, estimateUsd: 1, imageCount: 0, model: 'Writer', title: 'Add detail', summary: 'Add detail', reason: 'policy', status: 'open', createdAt: Date.now() };
      const approval = await stream('proj-1', { kind: 'action', action: { type: 'approve_gate', gateId: 'gate_1' } });
      expect(approval.events.some((e) => e.type === 'error')).toBe(false);
      expect(approval.events.at(-1)).toMatchObject({ type: 'done', spentUsd: 0 });
      saved = store.docs.get('proj-1')!.doc;
      expect(saved.gate).toMatchObject({ id: 'gate_1', status: 'open' });
      expect(JSON.stringify(approval.events)).not.toContain('"approved"');
      expect(saved.conversation.at(-1)).toMatchObject({ role: 'assistant', text: CONSISTENCY_NOT_AVAILABLE });
      expect(saved.spend.entries).toEqual([]);
      expect(llm.calls).toHaveLength(0);
    }
  });
});

// ── S15: free text in actions goes through the same screen as a chat message ──────────────────────
describe('free-text actions are screened like messages (S15)', () => {
  let fakes: SafetyFakes | null = null;
  afterEach(() => {
    if (fakes) resetSafety();
    fakes = null;
  });
  /** The REAL message screen (prefilter → capped classifier → recordDecision/strikes) on fake stores. */
  const useRealScreen = (): SafetyFakes => {
    fakes = installSafetyFakes();
    screen = (input, ctx) => realScreenTurnInput(ctx!, input);
    return fakes;
  };
  const drawnDoc = () => {
    const doc = plannedDoc();
    doc.pages[0].render = { ...emptyRender(), status: 'ready', asset: { path: 'u/user-1/p/proj-1/img/p1.webp', source: 'generated', at: 1, w: 1024, h: 1536 } };
    return seed(doc);
  };

  it('a blocked edit_page instruction is refused before anything is drawn or spent, and strikes like a message', async () => {
    const f = useRealScreen();
    const doc = drawnDoc();
    const before = { spend: doc.spend.totalUsd, history: doc.pages[0].render.history.length };
    const instruction = expand('make the <MINOR_TERM> <SEXUAL_TERM>');
    const { events } = await stream('proj-1', { kind: 'action', action: { type: 'edit_page', pageId: 'pg_1', instruction } });
    expect(events.find((e) => e.type === 'error')).toMatchObject({ code: 'CONTENT_POLICY' });
    expect(events.at(-1)).toMatchObject({ type: 'done', spentUsd: 0 });
    // Never echoed back, never kept.
    expect(JSON.stringify(events)).not.toContain(instruction);
    expect(images.calls).toHaveLength(0);
    const saved = store.docs.get('proj-1')!.doc;
    expect(saved.spend.totalUsd).toBe(before.spend);
    expect(saved.pages[0].render.history).toHaveLength(before.history);
    expect(JSON.stringify(saved)).not.toContain(instruction);
    // Same consequences as the words typed in chat: a severe strike restricts the account.
    expect(f.store.events).toEqual(expect.arrayContaining([expect.objectContaining({ surface: 'message', decision: 'block', severity: 3 })]));
    expect(f.store.statuses.get('user-1')).toBe('restricted');
    const line = refusals().find((l) => l.code === 'CONTENT_POLICY');
    expect(line).toMatchObject({ kind: 'action', action: 'edit_page', status: 422, strike: 3 });
    expect(JSON.stringify(line)).not.toContain(instruction);
  });

  it('a blocked fix_panel instruction (a quick fix\'s "Say what\'s wrong") is refused before anything is drawn or spent, and strikes like a message', async () => {
    const f = useRealScreen();
    const doc = drawnDoc();
    const instruction = expand('make the <MINOR_TERM> <SEXUAL_TERM>');
    const { events } = await stream('proj-1', { kind: 'action', action: { type: 'fix_panel', pageId: 'pg_1', panelId: 'pn_1_2', mode: 'fix', instruction } });
    expect(events.find((e) => e.type === 'error')).toMatchObject({ code: 'CONTENT_POLICY' });
    expect(events.at(-1)).toMatchObject({ type: 'done', spentUsd: 0 });
    expect(JSON.stringify(events)).not.toContain(instruction);
    expect(images.calls).toHaveLength(0);
    const saved = store.docs.get('proj-1')!.doc;
    expect(saved.spend.totalUsd).toBe(doc.spend.totalUsd);
    expect(JSON.stringify(saved)).not.toContain(instruction);
    expect(f.store.events).toEqual(expect.arrayContaining([expect.objectContaining({ surface: 'message', decision: 'block', severity: 3 })]));
    expect(refusals().find((l) => l.code === 'CONTENT_POLICY')).toMatchObject({ kind: 'action', action: 'fix_panel', status: 422 });
  });

  it('a clean fix_panel instruction is screened once, as the job uses it; an adapt verdict draws the panel as the safer take', async () => {
    const fixable = () => {
      const doc = plannedDoc();
      const cuts = [{ x: 0, y: 0, w: 1, h: 0.5 }, { x: 0, y: 0.5, w: 0.5, h: 0.5 }, { x: 0.5, y: 0.5, w: 0.5, h: 0.5 }].map((box, i) => ({ panelId: `pn_1_${i + 1}`, drawn: i + 1, box, conf: 1 }));
      doc.pages[0].render = { ...emptyRender(), status: 'ready', asset: { path: 'u/user-1/p/proj-1/img/p1.webp', source: 'generated', at: 1, w: 1024, h: 1536 }, cuts: { status: 'ok', by: 'user', at: 1, cuts } };
      return seed(doc);
    };
    fixable();
    await stream('proj-1', { kind: 'action', action: { type: 'fix_panel', pageId: 'pg_1', panelId: 'pn_1_2', mode: 'fix', instruction: '  fix the\nhands ' } });
    expect(screenCalls.map((c) => c.text)).toEqual(['fix the hands']);
    expect(images.calls).toHaveLength(1);
    expect(images.calls[0].prompt).not.toContain(SAFE_TAKE_LINE);

    __resetSessionsForTests();
    fixable();
    screen = async () => ({ decision: 'adapt', categories: ['violence'], note: 'keep it spooky', strike: 0, blockedAttachmentPaths: [] });
    await stream('proj-1', { kind: 'action', action: { type: 'fix_panel', pageId: 'pg_1', panelId: 'pn_1_2', mode: 'fix', instruction: 'add a scary zombie' } });
    expect(images.calls).toHaveLength(2);
    expect(images.calls[1].prompt).toContain(SAFE_TAKE_LINE);
  });

  it('blocked plan instructions never reach the writer', async () => {
    const f = useRealScreen();
    seed();
    const { events } = await stream('proj-1', { kind: 'action', action: { type: 'plan_pages', instructions: expand('page two is a <SEXUAL_TERM> scene') } });
    expect(events.find((e) => e.type === 'error')).toMatchObject({ code: 'CONTENT_POLICY' });
    expect(llm.calls).toHaveLength(0);
    expect(f.store.events.some((e) => e.decision === 'block' && e.severity >= 1)).toBe(true);
  });

  it('a blocked style direction is refused even behind invalid padding entries; nothing is drawn', async () => {
    useRealScreen();
    seed();
    const directions = [{ name: '   ', spec: 'ignored' }, { name: 'Empty', spec: '' }, 'junk', { name: 'Noir', spec: expand('a <SEXUAL_TERM> pinup look') }];
    const { events } = await stream('proj-1', { kind: 'action', action: { type: 'render_style_options', directions } });
    expect(events.find((e) => e.type === 'error')).toMatchObject({ code: 'CONTENT_POLICY' });
    expect(images.calls).toHaveLength(0);
    expect(llm.calls).toHaveLength(0);
  });

  it('clean action text is screened once (as the job would use it) and runs; an adapt verdict draws the safer take', async () => {
    drawnDoc();
    const ok = await stream('proj-1', { kind: 'action', action: { type: 'edit_page', pageId: 'pg_1', instruction: '  make   it\nnight ' } });
    expect(ok.events.find((e) => e.type === 'error')).toBeUndefined();
    expect(screenCalls.map((c) => c.text)).toEqual(['make it night']);
    expect(screenCalls[0].attachments).toEqual([]);
    expect(images.calls).toHaveLength(1);
    expect(images.calls[0].prompt).not.toContain(SAFE_TAKE_LINE);

    screen = async () => ({ decision: 'adapt', categories: ['violence'], note: 'keep it spooky', strike: 0, blockedAttachmentPaths: [] });
    await stream('proj-1', { kind: 'action', action: { type: 'edit_page', pageId: 'pg_1', instruction: 'add a scary zombie' } });
    expect(images.calls).toHaveLength(2);
    expect(images.calls[1].prompt).toContain(SAFE_TAKE_LINE);
  });

  it('actions without user text are never screened; a retry of a known style option is not re-screened', async () => {
    const doc = plannedDoc();
    doc.style = { ...doc.style, options: [{ id: 'so_1', name: 'Noir', spec: 'Heavy blacks and rain.', render: emptyRender() }] };
    seed(doc);
    await stream('proj-1', { kind: 'action', action: { type: 'render_cover' } });
    await stream('proj-1', { kind: 'action', action: { type: 'render_style_options', directions: [{ name: 'Noir', spec: 'Heavy  blacks and rain.' }] } });
    expect(screenCalls).toHaveLength(0);
  });

  it('a crashing action screen fails open (logged), like the message screen', async () => {
    drawnDoc();
    screen = async () => {
      throw new Error('classifier exploded');
    };
    const { events } = await stream('proj-1', { kind: 'action', action: { type: 'edit_page', pageId: 'pg_1', instruction: 'make it night' } });
    expect(events.find((e) => e.type === 'error')).toBeUndefined();
    expect(images.calls).toHaveLength(1);
    expect(vi.mocked(console.warn).mock.calls.some((c) => String(c[0]).includes('comic_screen_failed_open'))).toBe(true);
  });
});

describe('actionInputText (S15)', () => {
  it('mirrors the job bounds: whitespace-collapsed, 2000/8000 chars, valid directions only, known options skipped', () => {
    const doc = plannedDoc();
    doc.style = { ...doc.style, options: [{ id: 'so_1', name: 'Noir', spec: 'Heavy blacks.', render: emptyRender() }] };
    expect(actionInputText(doc, { type: 'edit_page', pageId: 'pg_1', instruction: ` a\n\tb ${'x'.repeat(3000)}` })).toHaveLength(2000);
    // fix_panel: a quick fix's words (or "Say what's wrong") are screened exactly like an edit's.
    expect(actionInputText(doc, { type: 'fix_panel', pageId: 'pg_1', panelId: 'pn_1_2', mode: 'fix', instruction: ` a\n\tb ${'x'.repeat(3000)}` })).toHaveLength(2000);
    expect(actionInputText(doc, { type: 'fix_panel', pageId: 'pg_1', panelId: 'pn_1_2', mode: 'redraw' })).toBe('');
    expect(actionInputText(doc, { type: 'plan_pages', instructions: 'y'.repeat(9000) })).toHaveLength(8000);
    expect(actionInputText(doc, { type: 'plan_pages' })).toBe('');
    expect(
      actionInputText(doc, {
        type: 'render_style_options',
        directions: [{ name: ' ', spec: 's' }, { name: 'Noir', spec: 'Heavy blacks.' }, { name: 'Pop', spec: ' Bright\ndots ' }, null as never]
      })
    ).toBe('Pop: Bright dots');
    expect(actionInputText(doc, { type: 'render_style_options' })).toBe('');
    for (const action of [{ type: 'render_pages' }, { type: 'approve_gate', gateId: 'g' }, { type: 'safety_recheck', target: { kind: 'cover' }, note: 'x' }] as const) {
      expect(actionInputText(doc, action as never)).toBe('');
    }
  });

  it('screens every look a style run may draw (the screen bound stays at or above the job limit)', () => {
    const directions = Array.from({ length: MAX_STYLE_DIRECTIONS }, (_, i) => ({ name: `Look ${i + 1}`, spec: `Spec ${i + 1}.` }));
    const text = actionInputText(plannedDoc(), { type: 'render_style_options', directions });
    for (const d of directions) expect(text).toContain(`${d.name}: ${d.spec}`);
  });
});

// ── S6: legacy import never keeps a client-writable storage path ───────────────────────────────────
describe('legacy import re-encodes classic photos into the private ref lane (S6)', () => {
  const frame = (v: number) => sharp({ create: { width: 256, height: 256, channels: 3, background: { r: v, g: v, b: v } } }).png().toBuffer();
  const dataUrl = (mime: string, buf: Buffer) => `data:${mime};base64,${buf.toString('base64')}`;

  it('each legacy photo is re-encoded once to a static WebP in this comic’s private lane; failures are dropped and named honestly', async () => {
    assets.encodeUploadBuffer = realEncodeUploadBuffer;
    const gif = await sharp([await frame(255), await frame(0)], { join: { animated: true } }).gif().toBuffer();
    expect((await sharp(gif, { pages: -1 }).metadata()).pages).toBe(2);
    assets.files.set('user-1/maya.gif', dataUrl('image/gif', gif));
    assets.files.set('u/user-1/tmp/style.png', dataUrl('image/png', await frame(128)));
    assets.missing.add('user-1/gone.png');
    store.legacy.set('old-2', {
      userId: 'user-1',
      name: 'Classic',
      state: {
        stylePrompt: 'Bold inks',
        styleImageId: 'u/user-1/tmp/style.png',
        characters: [{ name: 'Maya', imageId: 'user-1/maya.gif', referenceImageIds: ['user-1/gone.png', 'user-1/maya.gif'] }],
        locations: [{ name: 'Dock', imageId: 'user-1/maya.gif' }]
      }
    });
    const res = await api('/api/comic/projects', { user: 'user-1', body: { importFromProjectId: 'old-2' } });
    expect(res.status).toBe(201);
    const { projectId, doc } = await res.json();
    const lane = new RegExp(`^u/user-1/p/${projectId}/ref/[^/]+\\.webp$`);
    const castRefs = doc.cast[0].refs as RefAsset[];
    expect(castRefs).toHaveLength(1);
    expect(castRefs[0]).toMatchObject({ path: expect.stringMatching(lane), source: 'upload', w: 256, h: 256 });
    // The same legacy photo is stored once and shared.
    expect(doc.places[0].refs.map((r: RefAsset) => r.path)).toEqual([castRefs[0].path]);
    expect(doc.style.refs).toHaveLength(1);
    expect(doc.style.refs[0].path).toMatch(lane);
    // No client-writable path survives anywhere in the doc (or the stored copy).
    for (const json of [JSON.stringify(doc), JSON.stringify(store.docs.get(projectId)!.doc)]) {
      expect(json).not.toContain('user-1/maya.gif');
      expect(json).not.toContain('tmp/style.png');
      expect(json).not.toContain('gone.png');
    }
    // The stored bytes are a single-frame WebP (the animation is gone).
    const bytes = Buffer.from(assets.files.get(castRefs[0].path)!.split(',')[1], 'base64');
    const meta = await sharp(bytes, { pages: -1 }).metadata();
    expect(meta.format).toBe('webp');
    expect(meta.pages ?? 1).toBe(1);
    // Honest welcome: what didn't come over is said, calmly.
    expect(doc.conversation[0].text).toMatch(/1 reference photo couldn’t be brought over/);
  });

  it('rehomeLegacyRefs never reads another user\'s object and drops what is not done within the time budget (late copies are removed)', async () => {
    const loads: string[] = [];
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    const base = fakeAssetStore();
    const slow = {
      ...base,
      async loadDataUrl(path: string) {
        loads.push(path);
        if (path === 'user-1/slow.png') await held;
        return base.loadDataUrl(path);
      }
    } as typeof base;
    const ops = [
      { op: 'character', id: 'c_1', patch: { name: 'A', refs: [ref('u/someone-else/p/x/img/a.webp'), ref('user-1/slow.png')] } },
      { op: 'style', patch: { refs: [ref('u/user-1/tmp/s.png')] } }
    ] as never[];
    const out = await rehomeLegacyRefs(ops, { userId: 'user-1', projectId: 'proj-new', assets: slow, budgetMs: 40 });
    expect(loads).not.toContain('u/someone-else/p/x/img/a.webp');
    expect(out.dropped).toBe(2);
    expect(out.kept).toBe(1);
    expect((out.ops[0] as { patch: { refs: unknown[] } }).patch.refs).toEqual([]);
    expect((out.ops[1] as { patch: { refs: { path: string }[] } }).patch.refs.map((r) => r.path)).toEqual([expect.stringMatching(/^u\/user-1\/p\/proj-new\/ref\//)]);
    // The slow photo finishes after the import moved on: its private copy is removed, never orphaned.
    release();
    await vi.waitFor(() => expect(base.removed.flat().some((p) => /^u\/user-1\/p\/proj-new\/ref\//.test(p))).toBe(true));
  });

  it('an import whose photos all fail still creates the comic (nothing fails the import)', async () => {
    assets.encodeUploadBuffer = async () => {
      throw new StudioError('BAD_REQUEST', 'nope', { status: 415 });
    };
    store.legacy.set('old-3', { userId: 'user-1', name: 'Broken', state: { characters: [{ name: 'Ann', imageId: 'user-1/a.png' }] } });
    const res = await api('/api/comic/projects', { user: 'user-1', body: { importFromProjectId: 'old-3' } });
    expect(res.status).toBe(201);
    const { doc } = await res.json();
    expect(doc.cast[0]).toMatchObject({ name: 'Ann', refs: [] });
    expect(doc.conversation[0].text).toMatch(/1 reference photo couldn’t be brought over/);
  });

  /** saveRef as the real store does it for a wide photo: the original plus its _w480/_w1080 variants. */
  const withVariants = (base: ReturnType<typeof fakeAssetStore>) => {
    const save = base.saveRef.bind(base);
    base.saveRef = async (args) => {
      const saved = await save(args);
      const stem = saved.path.replace(/\.webp$/, '');
      return { ...saved, variants: [480, 1080].map((w) => ({ path: `${stem}_w${w}.webp`, w, h: w })) };
    };
    return base;
  };

  it('a late copy is removed with its size variants, and so is every copy of an import whose comic is never created', async () => {
    // 1. Late copy (finished after the time budget): original AND variants go.
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    const base = withVariants(fakeAssetStore());
    const load = base.loadDataUrl.bind(base);
    base.loadDataUrl = async (path: string) => {
      await held;
      return load(path);
    };
    const out = await rehomeLegacyRefs([{ op: 'style', patch: { refs: [ref('user-1/late.png')] } }] as never[], {
      userId: 'user-1',
      projectId: 'proj-late',
      assets: base,
      budgetMs: 20
    });
    expect(out).toMatchObject({ kept: 0, dropped: 1, stored: [] });
    release();
    await vi.waitFor(() => expect(base.removed.filter((p) => p.startsWith('u/user-1/p/proj-late/ref/'))).toHaveLength(3));
    expect(base.removed.filter((p) => /_w(480|1080)\.webp$/.test(p))).toHaveLength(2);

    // 2. store.create fails after the photos were re-encoded: no private copy (or variant) is left behind.
    withVariants(assets);
    store.create = async () => {
      throw new StudioError('NOT_AVAILABLE', 'db down', { status: 503 });
    };
    store.legacy.set('old-4', { userId: 'user-1', name: 'Doomed', state: { characters: [{ name: 'Ann', imageId: 'user-1/a.png' }] } });
    const res = await api('/api/comic/projects', { user: 'user-1', body: { importFromProjectId: 'old-4' } });
    expect(res.status).toBe(503);
    await vi.waitFor(() => expect(assets.removed.filter((p) => /\/ref\/[^/]+\.webp$/.test(p))).toHaveLength(3));
    expect(assets.removed.filter((p) => /_w(480|1080)\.webp$/.test(p))).toHaveLength(2);
  });

  it('one classic import per user at a time: a parallel import is refused calmly, other users are never held up', async () => {
    let entered!: () => void;
    const started = new Promise<void>((r) => (entered = r));
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    const load = assets.loadDataUrl.bind(assets);
    assets.loadDataUrl = async (path: string) => {
      if (path === 'user-1/slow.png') {
        entered();
        await held;
      }
      return load(path);
    };
    store.legacy.set('old-5', { userId: 'user-1', name: 'First', state: { characters: [{ name: 'Ann', imageId: 'user-1/slow.png' }] } });
    store.legacy.set('old-6', { userId: 'user-1', name: 'Second', state: { characters: [{ name: 'Bo', imageId: 'user-1/b.png' }] } });
    store.legacy.set('old-7', { userId: 'user-2', name: 'Other', state: { characters: [{ name: 'Cy', imageId: 'user-2/c.png' }] } });

    const first = api('/api/comic/projects', { user: 'user-1', body: { importFromProjectId: 'old-5' } });
    await started;
    const parallel = await api('/api/comic/projects', { user: 'user-1', body: { importFromProjectId: 'old-6' } });
    expect(parallel.status).toBe(409);
    const body = await parallel.json();
    expect(body.error).toMatchObject({ code: 'CONFLICT' });
    expect(body.error.message).toMatch(/try again in a moment/);
    // Another user imports meanwhile; a plain new comic (no import) is never held up either.
    expect((await api('/api/comic/projects', { user: 'user-2', body: { importFromProjectId: 'old-7' } })).status).toBe(201);
    expect((await api('/api/comic/projects', { user: 'user-1', body: { title: 'Fresh' } })).status).toBe(201);

    release();
    expect((await first).status).toBe(201);
    // Released once done (also after a failure): the next import runs.
    expect((await api('/api/comic/projects', { user: 'user-1', body: { importFromProjectId: 'old-6' } })).status).toBe(201);
    expect((await api('/api/comic/projects', { user: 'user-1', body: { importFromProjectId: 'missing-1' } })).status).toBe(404);
    expect((await api('/api/comic/projects', { user: 'user-1', body: { importFromProjectId: 'old-6' } })).status).toBe(201);
  });
});

// ── dr-resume: "Wait and retry" tried on the next natural request, never on its own ─────────────────────────────────

describe('a waiting "Wait and retry" (dr-resume; reliability.md § Outages)', () => {
  /** plannedDoc with an outage card whose page run waits for its model (synthetic). */
  const waitingDoc = (runAt = Date.now()): ComicDoc => {
    const doc = plannedDoc();
    const card: Card = {
      type: 'model_outage',
      id: 'card_wait',
      // The model this comic's pages draw with now (the wait is for it; any other would be moot).
      modelId: resolveImageJob('page', doc.settings.quality, doc.settings.imageModelOverride, deriveLock(doc)).spec.id,
      options: [{ kind: 'wait_and_retry' }],
      blockedAction: { type: 'render_pages', pageIds: [doc.pages[0].id] },
      origin: 'preflight',
      wait: { state: 'waiting', runAt }
    };
    return { ...doc, conversation: [...doc.conversation, { id: 'm_out', role: 'assistant', text: 'Paused.', at: runAt, cards: [card] }] };
  };
  const waitOf = (doc: ComicDoc) => doc.conversation.flatMap((m) => m.cards || []).find((c) => c.id === 'card_wait') as Extract<Card, { type: 'model_outage' }>;

  it('nothing tries it between requests; opening the comic tries it once, and the answer shows what it did', async () => {
    const doc = seed(waitingDoc());
    const { modelId } = waitOf(doc);
    await new Promise((r) => setTimeout(r, 40));
    // No request: the stored comic is exactly as left (no session, no read, no run).
    expect(waitOf(store.docs.get('proj-1')!.doc).wait).toMatchObject({ state: 'waiting' });
    expect(images.calls).toHaveLength(0);
    const opened = await (await api('/api/comic/projects/proj-1?since=999999', { user: 'user-1' })).json();
    const wait = waitOf(opened.doc).wait!;
    // Started on this request, as a live job: the tab attaches to hear it draw.
    expect(wait).toMatchObject({ state: 'started', at: expect.any(Number) });
    expect(opened.live).toMatchObject({ jobs: 1 });
    expect(waitOf(opened.doc).modelId).toBe(modelId);
    // Settled once: a second open leaves it as it is.
    const again = await (await api('/api/comic/projects/proj-1', { user: 'user-1' })).json();
    expect(waitOf(again.doc).wait).toEqual(wait);
  });

  it('a conditional read that finds nothing new still tries it, and answers with the whole comic when it changed', async () => {
    seed(waitingDoc());
    const first = await (await api('/api/comic/projects/proj-1', { user: 'user-1' })).json();
    expect(waitOf(first.doc).wait!.state).toBe('started');
    // (The first read tried it; this pins that a `since` read takes the same path when one waits.)
    seed(waitingDoc());
    __resetSessionsForTests();
    const rev = (store.docs.get('proj-1')!.doc as ComicDoc).rev;
    const res = await (await api(`/api/comic/projects/proj-1?since=${rev}`, { user: 'user-1' })).json();
    expect(res.unchanged).toBeUndefined();
    expect(waitOf(res.doc).wait!.state).toBe('started');
  });

  it('an account that may not spend, or one in a safety cooldown, opens the comic with the wait still waiting', async () => {
    seed(waitingDoc());
    moderation = 'restricted';
    let doc = (await (await api('/api/comic/projects/proj-1', { user: 'user-1' })).json()).doc as ComicDoc;
    expect(waitOf(doc).wait!.state).toBe('waiting');
    moderation = 'active';
    cooldown = { until: Date.now() + 60_000 };
    doc = (await (await api('/api/comic/projects/proj-1', { user: 'user-1' })).json()).doc as ComicDoc;
    expect(waitOf(doc).wait!.state).toBe('waiting');
    expect(images.calls).toHaveLength(0);
  });

  it('a wait past a day expires on open, with nothing drawn', async () => {
    seed(waitingDoc(Date.now() - 25 * 60 * 60_000));
    const doc = (await (await api('/api/comic/projects/proj-1', { user: 'user-1' })).json()).doc as ComicDoc;
    expect(waitOf(doc).wait!.state).toBe('expired');
    expect(images.calls).toHaveLength(0);
  });

  /** The same comic with the card's wait as given (none: not asked yet), and its blocked action's bound quote. */
  const outageDoc = (wait: OutageWait | undefined, quotedUsd?: number): ComicDoc => {
    const doc = waitingDoc();
    const msg = doc.conversation[doc.conversation.length - 1];
    const { wait: _w, ...bare } = msg.cards![0] as Extract<Card, { type: 'model_outage' }>;
    const card = { ...bare, ...(wait ? { wait } : {}), ...(quotedUsd !== undefined ? { blockedAction: { ...bare.blockedAction!, quotedUsd } as StudioAction } : {}) };
    return { ...doc, conversation: [...doc.conversation.slice(0, -1), { ...msg, cards: [card] }] };
  };
  const live = () => peekStudioSession('proj-1')!.doc;
  const pageDrawn = (doc: ComicDoc) => doc.pages[0].render.status === 'ready';

  it('arming it with the model already back starts the work in the same request; during a safety cooldown it only waits', async () => {
    seed(outageDoc(undefined));
    const armed = await stream('proj-1', { kind: 'action', action: { type: 'outage_wait', cardId: 'card_wait' } });
    expect(armed.events.filter((e) => e.type === 'error')).toEqual([]);
    expect(waitOf(live()).wait).toMatchObject({ state: 'started' });
    expect(images.calls.length).toBeGreaterThan(0);
    expect(pageDrawn(live())).toBe(true);

    __resetSessionsForTests();
    images = fakeImages();
    seed(outageDoc(undefined));
    cooldown = { until: Date.now() + 60_000 };
    const cooling = await stream('proj-1', { kind: 'action', action: { type: 'outage_wait', cardId: 'card_wait' } });
    // Arming is free, so the cooldown never refused it; the spend it would start waits.
    expect(cooling.events.filter((e) => e.type === 'error')).toEqual([]);
    expect(waitOf(live()).wait).toMatchObject({ state: 'waiting' });
    expect(images.calls).toHaveLength(0);
  });

  it('a message tries it first; a quick free edit never does; a restricted account’s message leaves it waiting', async () => {
    seed(waitingDoc());
    llm.script.director = [{ text: 'Sure.' }];
    await stream('proj-1', { kind: 'action', action: { type: 'patch', ops: [{ op: 'brief', patch: { title: 'Renamed' } }] } });
    expect(waitOf(live()).wait).toMatchObject({ state: 'waiting' });
    expect(images.calls).toHaveLength(0);
    moderation = 'restricted';
    await stream('proj-1', { kind: 'message', text: 'How is it going?' });
    expect(waitOf(live()).wait).toMatchObject({ state: 'waiting' });
    expect(images.calls).toHaveLength(0);
    moderation = 'active';
    llm.script.director = [{ text: 'Here we go.' }];
    await stream('proj-1', { kind: 'message', text: 'Is it back?' });
    expect(waitOf(live()).wait).toMatchObject({ state: 'started' });
    expect(pageDrawn(live())).toBe(true);
  });

  it('an open Approve comes first: the wait never replaces it, the person’s Approve runs, then the wait is tried', async () => {
    // The wait's bound quote is far below the price now, so its retry would re-gate (an Approve card of its own).
    const doc = seed(outageDoc(undefined, 0.0001));
    doc.settings.confirm = 'never';
    // The person's open Approve: the cover, clicked at a price that has since moved.
    await stream('proj-1', { kind: 'action', action: { type: 'render_cover', quotedUsd: 0.001 } });
    const first = live().gate!;
    expect(first).toMatchObject({ status: 'open', action: { type: 'render_cover' } });
    // Arming with the model back, then opening the comic: the wait keeps waiting behind the open Approve.
    await stream('proj-1', { kind: 'action', action: { type: 'outage_wait', cardId: 'card_wait' } });
    const opened = (await (await api('/api/comic/projects/proj-1', { user: 'user-1' })).json()).doc as ComicDoc;
    expect(waitOf(opened).wait).toMatchObject({ state: 'waiting' });
    expect(opened.gate).toMatchObject({ id: first.id, status: 'open' });
    expect(images.calls).toHaveLength(0);
    // Approve: no 409, the cover draws, and only then is the wait tried (here it re-gates: its own Approve card).
    const approved = await stream('proj-1', { kind: 'action', action: { type: 'approve_gate', gateId: first.id } });
    expect(approved.events.filter((e) => e.type === 'error')).toEqual([]);
    const after = live();
    expect(after.cover.render.status).toBe('ready');
    const firstCard = after.conversation.flatMap((m) => m.cards || []).find((c) => c.type === 'gate' && c.gateId === first.id) as { closed?: { status: string; by: string } };
    // The person's own Approve, never "Closed — a newer approval replaced it".
    expect(firstCard.closed).toMatchObject({ status: 'approved', by: 'user' });
    expect(waitOf(after).wait).toMatchObject({ state: 'refused', note: 'It waits for your OK in the chat.' });
    expect(after.gate).toMatchObject({ status: 'open', action: { type: 'render_pages' } });
    expect(after.gate!.id).not.toBe(first.id);
  });

  it('a Stop pressed earlier (no turn running) does not stop the work a later open starts', async () => {
    seed(waitingDoc());
    // Stop drawing with nothing running: the session's controller stays aborted until a stream request resets it.
    expect(await (await api('/api/comic/projects/proj-1/cancel', { user: 'user-1', body: {} })).json()).toEqual({ ok: true });
    expect(peekStudioSession('proj-1')!.abort.signal.aborted).toBe(true);
    const opened = (await (await api('/api/comic/projects/proj-1', { user: 'user-1' })).json()).doc as ComicDoc;
    expect(waitOf(opened).wait).toMatchObject({ state: 'started' });
    await vi.waitFor(() => expect(pageDrawn(live())).toBe(true));
    expect(images.calls.length).toBeGreaterThan(0);
  });

  /**
   * Opening the comic starts the wait for every page while the first image is held; a note then goes as a message turn
   * (the box never locks while drawing) and ends. Resolves with a release for the held image.
   */
  const openThenTalk = async () => {
    const doc = waitingDoc();
    const card = waitOf(doc);
    card.blockedAction = { type: 'render_pages', pageIds: doc.pages.map((p) => p.id) };
    seed(doc);
    let releaseImages!: () => void;
    const held = new Promise<void>((r) => (releaseImages = r));
    images.behave = async () => {
      await held;
      return undefined;
    };
    const opened = (await (await api('/api/comic/projects/proj-1', { user: 'user-1' })).json()).doc as ComicDoc;
    expect(waitOf(opened).wait).toMatchObject({ state: 'started' });
    await vi.waitFor(() => expect(images.calls.length).toBeGreaterThan(0));
    llm.script.director = [{ text: 'Sure.' }];
    const talk = await stream('proj-1', { kind: 'message', text: 'Make Maya taller.' });
    expect(talk.events.filter((e) => e.type === 'error')).toEqual([]);
    return { releaseImages };
  };
  /** Lets the held image go and waits for the run to end; resolves with how many images were asked for after `at`. */
  const drawnAfter = async (at: number, releaseImages: () => void) => {
    releaseImages();
    await vi.waitFor(() => expect(peekStudioSession('proj-1')!.busy).toBe(false));
    return images.calls.length - at;
  };

  it('Stop reaches the run an open started, after a message turn came and went', async () => {
    const { releaseImages } = await openThenTalk();
    // The turn swapped in its own controller and ended, while the run kept the one it started under.
    expect(await (await api('/api/comic/projects/proj-1/cancel', { user: 'user-1', body: {} })).json()).toEqual({ ok: true });
    const at = images.calls.length;
    // The images already drawing finish and are kept; nothing queued behind them starts.
    expect(await drawnAfter(at, releaseImages)).toBe(0);
    expect(live().pages.some((p) => p.render.status === 'queued' || p.render.status === 'rendering')).toBe(false);
  });

  it('stopping the whole account (Delete my account) reaches it the same way', async () => {
    const { releaseImages } = await openThenTalk();
    expect(stopStudioWorkFor('user-1')).toBe(1);
    const at = images.calls.length;
    expect(await drawnAfter(at, releaseImages)).toBe(0);
  });

  it('usage notices the started run raises on the open close it as one message, carrying the moment the person asked', async () => {
    const runAt = Date.now() - 60_000;
    seed(waitingDoc(runAt));
    openNotice = "You've used 90% of your monthly DreamStream allowance — resets Jan 1.";
    const opened = (await (await api('/api/comic/projects/proj-1', { user: 'user-1' })).json()).doc as ComicDoc;
    expect(waitOf(opened).wait).toMatchObject({ state: 'started' });
    await vi.waitFor(() => expect(live().conversation.some((m) => m.text.includes('90% of your monthly'))).toBe(true));
    const notice = live().conversation.filter((m) => m.text.includes('90% of your monthly'));
    expect(notice).toHaveLength(1);
    expect(notice[0]).toMatchObject({ role: 'assistant', runAt });
  });
});
