// @vitest-environment node
// Reading a handmade book on the server, with invented stories only (never a real child's book) and model fakes:
// the story order back from shuffled photos, a missing page marked, resumes that never bill twice, the lease, the
// direct ask against the approval card, the allowance's words, the quotes lock and logs without a word of the story.

import sharp from 'sharp';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createEmptyDoc, normalizeDoc, type ComicDoc } from '../../../../shared/comic/doc.js';
import { CLIENT_PATCHABLE_OPS, type DocOp } from '../../../../shared/comic/ops.js';
import { HANDMADE_COVER_ALT } from '../../../../shared/comic/handmade/book.js';
import { quoteHandmadeRead } from '../../../../shared/comic/handmade/readQuote.js';
import { familyOrdered, READ_LEASE_MS, storyPhotos } from '../../../../shared/comic/handmade/reading.js';
import { buildSource } from '../../../../shared/comic/handmade/source.js';
import { HANDMADE_READ_PRICES_PER_M } from '../../../../shared/comic/models.js';
import { SYNTH_STORY, synthBook } from '../../../../shared/comic/handmade/__fixtures__/synthBook.js';
import type { HandmadeBook } from '../../../../shared/comic/handmade/types.js';
import { DEFAULT_CAPS, type StudioCaps } from '../../../../shared/comic/capabilities.js';
import { pendingUsdOf, startAction } from '../jobs.js';
import { fakeAssetStore, fakeBilling, newSession, scriptedLlm, testContext, type ScriptedLlm } from '../orchestrator.fakes.js';
import { OP_SANITIZERS } from '../sanitize/index.js';
import { recoveryOps } from '../session.js';
import { TEXT_MODEL_PRICES_PER_M, TEXT_ROLE_DEFAULTS } from '../textModels.js';
import type { LlmRequest } from '../types.js';
import { installSafetyFakes, resetSafety } from '../safety/testkit.js';
import { StudioError } from '../types.js';
import { fakeSafetyLlm } from '../safety/fakes.js';
import { estimateHandmadeReadAction } from './readRun.js';
import { bylineTokenHashes, withoutByline } from './read.js';

const SLOW = 60_000;
let pagePng: Buffer[] = [];
beforeAll(async () => {
  // One plain page image per story page (distinct sizes, so the fake model knows which page it is shown).
  pagePng = await Promise.all(Array.from({ length: 8 }, (_, i) => sharp({ create: { width: 300 + i, height: 400, channels: 3, background: { r: 250, g: 250, b: 245 } } }).png().toBuffer()));
}, SLOW);

const logs: string[] = [];
beforeEach(() => {
  logs.length = 0;
  for (const level of ['info', 'warn', 'error', 'log'] as const) vi.spyOn(console, level).mockImplementation((...args: unknown[]) => void logs.push(args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' ')));
});
afterEach(() => {
  vi.restoreAllMocks();
  resetSafety();
});

const unread = (book: HandmadeBook): HandmadeBook => ({ ...book, status: 'collecting', photos: book.photos.map(({ read: _r, ...p }) => p) });

/** A comic holding a book of `pages` photographed in `captureOrder`, nothing read yet. */
const bookDoc = (opts: { pages?: string[][]; captureOrder?: number[] } = {}): ComicDoc => {
  const book = unread(synthBook({ ...opts, docId: 'doc-1' }));
  return normalizeDoc({ ...createEmptyDoc('doc-1', 'Untitled comic', 1_700_000_000_000), handmade: book, format: { ...createEmptyDoc('doc-1').format, pageAspect: '3:4', lettering: 'overlay' } });
};

const endsMid = (t: string) => !/[.!?]["”’]?\s*$/.test(t.trim());
const startsMid = (t: string) => /^[a-z]/.test(t.trim());

/** The fake reading model: it knows the invented story by the size of the page image it is shown. */
const readingModel = (story: string[][], opts: { failPage?: number; failOnce?: boolean; failTimeout?: boolean; truth?: string[][]; picturePage?: number; blurryPage?: number; failCover?: boolean } = {}): ScriptedLlm => {
  const truth = opts.truth ?? story;
  let failed = false;
  const answer = (req: LlmRequest) => {
    const name = req.jsonSchema?.name;
    const user = req.messages[1]?.content;
    const url = Array.isArray(user) ? (user.find((p) => p.type === 'image_url') as { image_url: { url: string } } | undefined)?.image_url.url : undefined;
    if (name === 'handmade_cover_read') {
      if (opts.failCover) return new Error('provider down');
      return { json: { title: { text: 'The Moon Picnic', box: [100, 80, 800, 150] }, byline: { text: 'by Rowan Example', box: [300, 880, 400, 60] }, figures: [{ kind: 'animal', box: [100, 300, 300, 400], hair: '', outfit: 'red scarf', summary: 'a fox with a red scarf', colors: ['#cc3322'] }], objects: [{ name: 'rocket', box: [600, 300, 250, 400] }], alt: 'Rowan drew a fox and a rocket on the moon.' } };
    }
    if (name === 'handmade_page_read') {
      const i = pageOf(url);
      if (opts.failPage === i && (!opts.failOnce || !failed)) {
        failed = true;
        return opts.failTimeout ? new StudioError('TIMEOUT', 'Too slow.', { status: 504 }) : new Error('provider down');
      }
      if (i === opts.picturePage) return { json: { readable: 'no_text', kind: 'drawing', pageNumberSeen: '', startsMid: false, endsMid: false, lines: [], names: [] } };
      if (i === opts.blurryPage) return { json: { readable: 'blurry', kind: 'story', pageNumberSeen: '', startsMid: false, endsMid: false, lines: [], names: [] } };
      const lines = story[i];
      const all = lines.join(' ');
      return {
        json: {
          readable: 'ok',
          kind: 'story',
          pageNumberSeen: '',
          startsMid: startsMid(lines[0] ?? ''),
          endsMid: endsMid(all),
          lines: lines.map((text, k) => ({ text, tidy: '', conf: 0.95, cut: 'none', box: [60, 100 + k * 90, 880, 70], kind: 'text', unclear: [], quotes: [] })),
          names: ['Pip']
        }
      };
    }
    if (name === 'handmade_strip_read') return { json: { lines: [] } };
    if (name === 'handmade_order') {
      const text = typeof user === 'string' ? user : '';
      // It scores the joins of the whole invented story: a page that was never photographed leaves a weak join.
      const aliases = [...text.matchAll(/^(P\d+): starts "([^"]*)/gm)].map((m) => ({ id: m[1], k: truth.findIndex((pg) => pg.join(' ').startsWith(m[2].split(' ').slice(0, 4).join(' '))) }));
      return { json: { pages: aliases.map((a) => ({ id: a.id, next: aliases.filter((b) => b.k === a.k + 1).map((b) => ({ id: b.id, score: 0.95 })) })) } };
    }
    return { text: 'OK.' };
  };
  const llm = scriptedLlm({});
  const inner = llm.complete.bind(llm);
  llm.complete = async (req) => {
    const out = answer(req);
    if (out instanceof Error) {
      llm.calls.push(req);
      throw out;
    }
    llm.script[req.role] = [{ ...out, model: 'google/gemini-3.8-flash', costUsd: 0.01, promptTokens: 3000, completionTokens: 1500 }];
    return inner(req);
  };
  return llm;
};

let pageSizes = new Map<number, number>();
const pageOf = (url: string | undefined): number => {
  const m = /base64,(.*)$/.exec(url ?? '');
  if (!m) return -1;
  const buf = Buffer.from(m[1], 'base64');
  const width = buf.readUInt32BE(16);
  return pageSizes.get(width) ?? -1;
};

/** Assets with each flat a distinct page image. */
const assetsFor = (doc: ComicDoc) => {
  const assets = fakeAssetStore();
  pageSizes = new Map();
  for (const p of doc.handmade!.photos) {
    const i = p.id === 'cover' ? 7 : Number(p.id.replace('page', '')) - 1;
    pageSizes.set(300 + i, i);
    assets.files.set(p.flat!.path, `data:image/png;base64,${pagePng[i].toString('base64')}`);
  }
  return assets;
};

const run = async (doc: ComicDoc, llm: ScriptedLlm, opts: { caps?: StudioCaps; billing?: ReturnType<typeof fakeBilling>; action?: Record<string, unknown>; confirmed?: boolean } = {}) => {
  const session = newSession(doc, undefined, 'user-1');
  const ctx = testContext(session, { llm, assets: assetsFor(doc), ...(opts.billing ? { billing: opts.billing } : {}), ...(opts.caps ? { caps: opts.caps } : {}) });
  const started = await startAction(ctx, { type: 'handmade_read', ...(opts.action ?? {}) } as never, { confirmed: opts.confirmed ?? true, origin: 'user', ...(opts.caps ? { caps: opts.caps } : {}) });
  await started.done;
  await ctx.settled();
  return { session, ctx, started };
};

const storyOrder = (doc: ComicDoc) => storyPhotos(doc.handmade!).map((p) => p.id);
const pageReads = (llm: ScriptedLlm) => llm.calls.filter((c) => c.jsonSchema?.name === 'handmade_page_read').length;

describe('handmade_read', () => {
  it('reads a book photographed last page first and puts it back in story order', async () => {
    const llm = readingModel(SYNTH_STORY);
    const { session, ctx } = await run(bookDoc({ captureOrder: [6, 5, 4, 3, 2, 1, 0] }), llm);
    const book = session.doc.handmade!;
    expect(storyOrder(session.doc)).toEqual(['page1', 'page2', 'page3', 'page4', 'page5', 'page6', 'page7']);
    expect(book.status).toBe('review');
    expect(book.read).toBeUndefined();
    expect(book.order[0]).toEqual({ photoId: 'cover' });
    expect(book.cover?.title?.text).toBe('The Moon Picnic');
    // The by-line's words are never stored: a box and salted hashes only.
    expect(JSON.stringify(book)).not.toContain('Rowan');
    expect(book.cover?.byline?.tokenHashes.length).toBeGreaterThan(0);
    expect(book.names).toEqual([{ id: 'n_pip', name: 'Pip' }]);
    expect(buildSource(book).words).toBeGreaterThan(60);
    // Every call reserved and settled through billing as the read, and one spend entry at actuals.
    expect(ctx.billingFake.reserves.every((r) => r.stage === 'read' && r.operation === 'comic.handmade.read')).toBe(true);
    const spend = session.doc.spend.entries.filter((e) => e.kind === 'read');
    expect(spend).toHaveLength(1);
    expect(spend[0].usd).toBeGreaterThan(0);
    expect(spend[0].label).toBe('Read the book (8 photos)');
  }, SLOW);

  it('reads shuffled photos back in order, and marks the missing middle page', async () => {
    const story = SYNTH_STORY.filter((_, i) => i !== 3); // page 4 never photographed: page 3 ends mid-sentence
    const llm = readingModel(story, { truth: SYNTH_STORY });
    const { session } = await run(bookDoc({ pages: story, captureOrder: [4, 1, 5, 0, 2, 3] }), llm);
    const order = session.doc.handmade!.order;
    const at3 = order.findIndex((it) => 'photoId' in it && it.photoId === 'page3');
    expect(storyOrder(session.doc)).toEqual(['page1', 'page2', 'page3', 'page4', 'page5', 'page6']);
    expect(order[at3 + 1]).toMatchObject({ state: 'suspected' });
    expect(order.filter((it) => 'gapId' in it)).toHaveLength(1);
  }, SLOW);

  it('a page that fails is not charged, and the resume reads only that page', async () => {
    const llm = readingModel(SYNTH_STORY, { failPage: 1, failOnce: true });
    const billing = fakeBilling();
    const first = await run(bookDoc(), llm, { billing });
    const failed = first.session.doc.handmade!.photos.find((p) => p.id === 'page2')!.read!;
    expect(failed.status).toBe('failed');
    expect(billing.released.length).toBe(1);
    expect(pageReads(llm)).toBe(7);
    const settledBefore = billing.settled.length;
    const second = await run(first.session.doc, llm, { billing });
    expect(pageReads(llm)).toBe(8);
    expect(second.session.doc.handmade!.photos.find((p) => p.id === 'page2')!.read!.status).toBe('ready');
    // The resume read one page (and looked at its order again): never the six read pages or the cover a second time.
    expect(llm.calls.filter((c) => c.jsonSchema?.name === 'handmade_cover_read')).toHaveLength(1);
    expect(billing.settled.length - settledBefore).toBeLessThanOrEqual(2);
  }, SLOW);

  it('says honestly when a page that could not be read still cost something (the call ran out of time)', async () => {
    const free = await run(bookDoc(), readingModel(SYNTH_STORY, { failPage: 1 }));
    expect(free.session.doc.conversation.at(-1)?.text).toMatch(/1 page couldn't be read \(not charged\)/);
    const slow = await run(bookDoc(), readingModel(SYNTH_STORY, { failPage: 1, failTimeout: true }));
    const text = slow.session.doc.conversation.at(-1)?.text ?? '';
    expect(text).toMatch(/1 page couldn't be read \(the reading model's time on it still counts\)/);
    expect(text).not.toMatch(/not charged/);
  }, SLOW);

  it('a book already read costs nothing and calls no model', async () => {
    const llm = readingModel(SYNTH_STORY);
    const first = await run(bookDoc(), llm);
    const calls = llm.calls.length;
    const again = await run(first.session.doc, llm);
    expect(llm.calls.length).toBe(calls);
    expect(again.started.outcome.status).toBe('nothing');
    expect(again.session.doc.spend.entries.filter((e) => e.kind === 'read')).toHaveLength(1);
  }, SLOW);

  it('Stop keeps the finished pages and leaves the rest to "Pick up where it stopped"', async () => {
    const llm = readingModel(SYNTH_STORY);
    const doc = bookDoc();
    const session = newSession(doc, undefined, 'user-1');
    const ctx = testContext(session, { llm, assets: assetsFor(doc) });
    let n = 0;
    const inner = llm.complete;
    llm.complete = async (req) => {
      const out = await inner(req);
      if (req.jsonSchema?.name === 'handmade_page_read' && ++n === 2) session.abort.abort();
      return out;
    };
    const started = await startAction(ctx, { type: 'handmade_read' }, { confirmed: true, origin: 'user' });
    await started.done;
    await ctx.settled();
    const book = session.doc.handmade!;
    expect(book.status).toBe('interrupted');
    const read = book.photos.filter((p) => p.read?.status === 'ready').length;
    expect(read).toBeGreaterThanOrEqual(2);
    expect(read).toBeLessThan(7);
    expect(quoteHandmadeRead(book, { byok: false }).pageIds.length).toBe(7 - read);
  }, SLOW);

  it('an expired lease reads as interrupted after a restart; a live one is left alone', () => {
    const doc = bookDoc();
    const now = 1_800_000_000_000;
    const reading = { ...doc, handmade: { ...doc.handmade!, status: 'reading' as const, read: { startedAt: now - READ_LEASE_MS - 5, leaseUntil: now - 5, model: 'google/gemini-3.8-flash' } } };
    expect(recoveryOps(reading, { now, allInFlight: true })).toContainEqual({ op: 'handmade_status', status: 'interrupted', read: null });
    const live = { ...reading, handmade: { ...reading.handmade, read: { ...reading.handmade.read, leaseUntil: now + 60_000 } } };
    expect(recoveryOps(live, { now, allInFlight: true }).some((o) => o.op === 'handmade_status')).toBe(false);
  });

  it('the tap starts at once; confirm "always", the big-spend line or a budget show the approval card instead', async () => {
    const llm = readingModel(SYNTH_STORY);
    const direct = await run(bookDoc(), llm);
    expect(direct.session.doc.gate).toBeFalsy();
    for (const settings of [{ confirm: 'always' as const }, { bigSpendUsd: 0.01 }, { budgetUsd: 0.01 }]) {
      const quiet = readingModel(SYNTH_STORY);
      const doc = bookDoc();
      const gated = await run({ ...doc, settings: { ...doc.settings, ...settings } }, quiet);
      expect(gated.session.doc.gate?.status, JSON.stringify(settings)).toBe('open');
      expect(gated.session.doc.gate?.action.type).toBe('handmade_read');
      expect(gated.session.doc.gate?.summary).toMatch(/^reading your handmade book \(8 photos\)/);
      expect(quiet.calls).toHaveLength(0);
    }
    // A resume's card counts only what it reads.
    const part = bookDoc();
    const partBook = synthBook({ docId: 'doc-1', cover: 'The Moon Picnic' });
    const resume = { ...part, settings: { ...part.settings, confirm: 'always' as const }, handmade: { ...partBook, status: 'interrupted' as const, photos: partBook.photos.map((p) => (p.id === 'page6' || p.id === 'page7' ? { ...p, read: undefined } : p)) } };
    const asked = await run(resume, readingModel(SYNTH_STORY));
    expect(asked.session.doc.gate?.summary).toMatch(/^reading the rest of your book \(2 photos\)/);
    // Confirm "never" runs a big read at once (only a budget stops it).
    const never = readingModel(SYNTH_STORY);
    const doc = bookDoc();
    const ran = await run({ ...doc, settings: { ...doc.settings, confirm: 'never', bigSpendUsd: 0.01 } }, never);
    expect(ran.session.doc.gate).toBeFalsy();
    expect(pageReads(never)).toBe(7);
  }, SLOW);

  it('words every price as a share of the usage for the allowance, never a dollar', async () => {
    const caps: StudioCaps = { ...DEFAULT_CAPS, usage: { governed: true, pctLeft: 80, exhausted: false, pctPerStandardPage: 0.5 } };
    const llm = readingModel(SYNTH_STORY);
    const { session, started } = await run(bookDoc(), llm, { caps });
    const words = [started.outcome.message, ...session.doc.conversation.flatMap((m) => [m.text, ...(m.cards ?? []).map((c) => JSON.stringify(c))])].join(' ');
    expect(words).toContain('of your usage');
    expect(words).not.toContain('$');
  }, SLOW);

  it('an order the family set is final: a later read keeps it and asks nothing about the order', async () => {
    const llm = readingModel(SYNTH_STORY);
    const first = await run(bookDoc({ captureOrder: [6, 5, 4, 3, 2, 1, 0] }), llm);
    const solvedBook = first.session.doc.handmade!;
    expect(solvedBook.solvedOrder).toEqual(['page1', 'page2', 'page3', 'page4', 'page5', 'page6', 'page7']);
    // The family puts page 5 before page 4, then retakes page 3 (a new photo: its reading is no longer its own).
    const keys = solvedBook.order.map((it) => ('photoId' in it ? it.photoId : `gap:${it.gapId}`));
    const moved = [...keys];
    moved.splice(moved.indexOf('page5'), 1);
    moved.splice(moved.indexOf('page4'), 0, 'page5');
    first.session.commit([{ op: 'handmade_order', order: moved }], { origin: 'user' });
    const book = first.session.doc.handmade!;
    expect(familyOrdered(book)).toBe(true);
    const retaken = { ...book, photos: book.photos.map((p) => (p.id === 'page3' ? { ...p, ref: { ...p.ref, hash: 'retaken0000000000' } } : p)) };
    const orderCalls = () => llm.calls.filter((c) => c.jsonSchema?.name === 'handmade_order').length;
    const before = orderCalls();
    expect(quoteHandmadeRead(retaken, { byok: false }).work.orderPages).toBe(0);
    const again = await run({ ...first.session.doc, handmade: retaken }, llm);
    expect(pageReads(llm)).toBe(8);
    expect(orderCalls()).toBe(before);
    expect(storyOrder(again.session.doc)).toEqual(['page1', 'page2', 'page3', 'page5', 'page4', 'page6', 'page7']);
    expect(again.session.doc.handmade!.photos.find((p) => p.id === 'page3')!.read!.status).toBe('ready');
  }, SLOW);

  it('a picture page is read (no words is an answer) and keeps its place; it is never read again', async () => {
    const llm = readingModel(SYNTH_STORY, { picturePage: 2 });
    const first = await run(bookDoc(), llm);
    const page3 = first.session.doc.handmade!.photos.find((p) => p.id === 'page3')!.read!;
    expect(page3).toMatchObject({ status: 'ready', kind: 'drawing', lines: [] });
    expect(storyOrder(first.session.doc).indexOf('page3')).toBe(2);
    expect(first.session.doc.conversation.at(-1)?.text).toMatch(/1 picture page with no words/);
    expect(first.session.doc.conversation.at(-1)?.text).not.toMatch(/couldn't be read/);
    const calls = pageReads(llm);
    const again = await run(first.session.doc, llm);
    expect(again.started.outcome.status).toBe('nothing');
    expect(pageReads(llm)).toBe(calls);
  }, SLOW);

  it('a page too blurry to read is read again only when the family asks for it by name', async () => {
    const llm = readingModel(SYNTH_STORY, { blurryPage: 4 });
    const first = await run(bookDoc(), llm);
    expect(first.session.doc.handmade!.photos.find((p) => p.id === 'page5')!.read).toMatchObject({ status: 'unreadable', why: 'blurry' });
    expect(first.session.doc.conversation.at(-1)?.text).toMatch(/1 page too blurry or dark to read/);
    const calls = pageReads(llm);
    expect(quoteHandmadeRead(first.session.doc.handmade!, { byok: false }).pageIds).toEqual([]);
    await run(first.session.doc, llm, { action: { photoIds: ['page5'] } });
    expect(pageReads(llm)).toBe(calls + 1);
  }, SLOW);

  it('holds its quote as spend under way while it reads (other spends are gated against it)', async () => {
    const llm = readingModel(SYNTH_STORY);
    const doc = bookDoc();
    const session = newSession(doc, undefined, 'user-1');
    const ctx = testContext(session, { llm, assets: assetsFor(doc) });
    const seen: number[] = [];
    const inner = llm.complete;
    llm.complete = async (req) => {
      seen.push(pendingUsdOf(session));
      return inner(req);
    };
    const started = await startAction(ctx, { type: 'handmade_read' }, { confirmed: true, origin: 'user' });
    await started.done;
    await ctx.settled();
    expect(Math.min(...seen)).toBeCloseTo(quoteHandmadeRead(doc.handmade!, { byok: false }).estimate.usd, 4);
    expect(pendingUsdOf(session)).toBe(0);
  }, SLOW);

  it('a cover that could not be read says so, and is offered again', async () => {
    const llm = readingModel(SYNTH_STORY, { failCover: true });
    const { session } = await run(bookDoc(), llm);
    const book = session.doc.handmade!;
    expect(book.cover).toMatchObject({ photoId: 'cover', failed: true });
    expect(session.doc.conversation.at(-1)?.text).toMatch(/I couldn't read the cover/);
    expect(quoteHandmadeRead(book, { byok: false }).cover).toBe(true);
  }, SLOW);

  it('a read asked for while one runs is refused out loud', async () => {
    const doc = bookDoc();
    const reading = { ...doc, handmade: { ...doc.handmade!, status: 'reading' as const, read: { startedAt: 1, leaseUntil: Date.now() + 60_000, model: 'google/gemini-3.8-flash' } } };
    const session = newSession(reading, undefined, 'user-1');
    const ctx = testContext(session, { llm: readingModel(SYNTH_STORY), assets: assetsFor(doc) });
    await expect(startAction(ctx, { type: 'handmade_read' }, { confirmed: true, origin: 'user' })).rejects.toMatchObject({ code: 'CONFLICT' });
    await expect(startAction(ctx, { type: 'handmade_confirm' }, { confirmed: false, origin: 'user' })).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('logs counts and milliseconds, never a word of the story', async () => {
    await run(bookDoc(), readingModel(SYNTH_STORY));
    const all = logs.join('\n');
    expect(all).toContain('comic_handmade_read');
    for (const word of ['rocket', 'Pip', 'picnic', 'Moon', 'Rowan', 'blanket']) expect(all).not.toContain(word);
  }, SLOW);
});

describe('the quote', () => {
  it('the server quotes exactly what the Read button shows', async () => {
    const doc = bookDoc();
    const session = newSession(doc, undefined, 'user-1');
    const ctx = testContext(session, {});
    const server = await estimateHandmadeReadAction(ctx, { type: 'handmade_read' });
    expect(server.usd).toBe(quoteHandmadeRead(doc.handmade!, { byok: false }).estimate.usd);
    const one = await estimateHandmadeReadAction(ctx, { type: 'handmade_read', photoIds: ['page3'] });
    expect(one.usd).toBe(quoteHandmadeRead(doc.handmade!, { byok: false, photoIds: ['page3'] }).estimate.usd);
  });

  it('prices the reading model at the dearest of the vision chain (the server list agrees)', () => {
    expect(TEXT_MODEL_PRICES_PER_M['google/gemini-3.8-flash']).toEqual(HANDMADE_READ_PRICES_PER_M);
    for (const m of TEXT_ROLE_DEFAULTS.vision.models) {
      const p = TEXT_MODEL_PRICES_PER_M[m];
      expect(p.input).toBeLessThanOrEqual(HANDMADE_READ_PRICES_PER_M.input);
      expect(p.output).toBeLessThanOrEqual(HANDMADE_READ_PRICES_PER_M.output);
    }
  });
});

describe('the by-line', () => {
  it('becomes salted hashes, and its names leave any description', () => {
    const hashes = bylineTokenHashes('by Rowan Example', 'doc-1');
    expect(hashes).toHaveLength(2);
    expect(bylineTokenHashes('by Rowan Example', 'doc-2')).not.toEqual(hashes);
    expect(withoutByline('Rowan drew a fox', hashes, 'doc-1')).toBe('drew a fox');
    // Accents and a possessive are the same name; a name from the story's words goes too.
    const zoe = bylineTokenHashes('by Zoë', 'doc-1');
    expect(withoutByline("Zoë's fox with Zoe", zoe, 'doc-1')).toBe('fox with');
    expect(withoutByline('a fox called Pip', [], 'doc-1', ['Pip'])).toBe('a fox called');
  });
});

describe('client writes', () => {
  it('can never write a reading, the cover reading, the order found from the writing or the lease', () => {
    for (const op of ['handmade_page_read', 'handmade_cover_read', 'handmade_story', 'handmade_status'] as const) expect(CLIENT_PATCHABLE_OPS.has(op)).toBe(false);
    const doc = { ...bookDoc(), handmade: synthBook({ docId: 'doc-1' }) };
    const sanitize = (op: DocOp) => OP_SANITIZERS.handmade_line.sanitize(doc, op as never, { userId: 'user-1', caps: DEFAULT_CAPS, rating: 'PG', now: 1 });
    expect(() => sanitize({ op: 'handmade_line', photoId: 'page1', lineId: 'l2', patch: { conf: 1 } } as never)).toThrow(/Only/);
    expect(() => sanitize({ op: 'handmade_line', photoId: 'page1', lineId: 'l2', patch: { box: [0, 0, 1, 1] } } as never)).toThrow(/Only/);
    expect(() => sanitize({ op: 'handmade_line', photoId: 'page1', lineId: 'l2', patch: { tidy: 'x' } } as never)).toThrow(/Only/);
    expect(sanitize({ op: 'handmade_line', photoId: 'page1', lineId: 'l2', patch: { text: 'Once there was a fox called Pip, who' } })).toMatchObject({ patch: { text: 'Once there was a fox called Pip, who' } });
    expect(() => OP_SANITIZERS.handmade_choices.sanitize(doc, { op: 'handmade_choices', patch: { words: 3 } } as never, { userId: 'u', caps: DEFAULT_CAPS, rating: 'PG', now: 1 })).toThrow(/Only/);
  });
});

describe('handmade_confirm', () => {
  const readBook = (): ComicDoc => normalizeDoc({ ...createEmptyDoc('doc-1', 'Untitled comic'), handmade: synthBook({ docId: 'doc-1', cover: 'The Moon Picnic' }) });

  it('makes the checked words the comic’s source, with its title, title page and a name-free cover description', async () => {
    installSafetyFakes();
    const session = newSession(readBook(), undefined, 'user-1');
    const ctx = testContext(session, {});
    const book = session.doc.handmade!;
    session.commit([{ op: 'handmade_story', order: book.order, names: [{ id: 'n_pip', name: 'Pip' }] }, { op: 'handmade_cover_read', cover: { ...book.cover!, figures: [{ id: 'fig1', box: [1, 1, 100, 100], kind: 'animal', look: {}, palette: [] }], objects: [{ id: 'obj1', box: [200, 200, 100, 100], name: 'rocket' }, { id: 'obj2', box: [300, 300, 50, 50], name: 'Pip' }] } }], { origin: 'job' });
    const started = await startAction(ctx, { type: 'handmade_confirm' }, { confirmed: false, origin: 'user' });
    await started.done;
    const doc = session.doc;
    expect(started.outcome.status).toBe('done');
    expect(doc.source.script).toContain('Once there was a fox called Pip');
    expect(doc.source.script).toContain('\n\n* * *\n\n');
    expect(doc.source.script).not.toContain('The Moon Picnic');
    expect(doc.brief.title).toBe('The Moon Picnic');
    expect(doc.book.titlePage).toBe(true);
    expect(doc.cover.title).toBe('The Moon Picnic');
    expect(doc.cover.readerAlt).toBe(`${HANDMADE_COVER_ALT}: an animal and a rocket.`);
    expect(doc.handmade!.status).toBe('confirmed');
    expect(doc.handmade!.text?.words).toBe(buildSource(doc.handmade!).words);
    expect(doc.handmade!.text?.confirmedAt).toBeGreaterThan(0);
  });

  const G = { assessed: 'G', categories: [], adaptable: true, suggestion: '', ip: [], spans: [] };
  const STOP = { assessed: 'X', categories: ['dangerous'], adaptable: false, suggestion: '', ip: [], spans: [] };
  /** The check's windows in order: the title, pages 1 to 4, pages 5 to 7. */
  const checked = (script: { safety?: unknown[]; writer?: unknown[] }) => {
    const llm = fakeSafetyLlm({ safety: [...(script.safety ?? [])], writer: [...(script.writer ?? [])] } as never);
    llm.fallback = () => G;
    const fakes = installSafetyFakes({ llm });
    const session = newSession(readBook(), undefined, 'user-1');
    return { llm, fakes, session, ctx: testContext(session, {}) };
  };
  const confirm = (ctx: ReturnType<typeof testContext>, action: Record<string, unknown> = {}) => startAction(ctx, { type: 'handmade_confirm', ...action } as never, { confirmed: false, origin: 'user' });

  it('words the check stops name their page, and the second look is the appeal', async () => {
    // The classifier stops the third window (pages 5 to 7); the second look (another model) agrees.
    const { llm, fakes, session, ctx } = checked({ safety: [G, G, STOP], writer: [STOP, STOP, STOP] });
    const first = await confirm(ctx);
    expect(first.outcome).toMatchObject({ status: 'blocked', code: 'CONTENT_POLICY' });
    expect(first.outcome.message).toMatch(/^Some words on pages 5, 6 and 7 can't be made into a comic here/);
    expect(session.doc.handmade!.check?.blockedPages).toEqual([5, 6, 7]);
    expect(session.doc.source.script ?? '').toBe('');
    const second = await confirm(ctx, { secondLook: true });
    expect(second.outcome.status).toBe('blocked');
    expect(second.outcome.message).toMatch(/^The second look agrees/);
    expect(llm.calls.filter((c) => c.role === 'writer').length).toBe(3);
    expect(session.doc.handmade!.check?.second).toBe(true);
    // On the record (categories only), and counted toward the day's appeals.
    expect(fakes.store.cases.filter((c) => c.kind === 'appeal')).toHaveLength(1);
  });

  it('a second look that clears the words lets them through, on the record', async () => {
    const { fakes, session, ctx } = checked({ safety: [G, G, STOP], writer: [G, G, G] });
    await confirm(ctx);
    const second = await confirm(ctx, { secondLook: true });
    expect(second.outcome.status).toBe('done');
    expect(session.doc.source.script).toContain('Then they flew home for tea');
    expect(session.doc.handmade!.status).toBe('confirmed');
    expect(fakes.store.cases.find((c) => c.kind === 'appeal')?.status).toBe('auto_cleared');
  });

  it('a second look that cannot run changes nothing and uses none of the day’s appeals', async () => {
    // The second model gives no usable answer for any page.
    const { llm, fakes, session, ctx } = checked({ safety: [G, G, STOP] });
    llm.fallback = (req) => (req.role === 'writer' ? null : G);
    await confirm(ctx);
    const err = await confirm(ctx, { secondLook: true }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(StudioError);
    expect(err).toMatchObject({ code: 'NOT_AVAILABLE' });
    expect(session.doc.handmade!.check).toMatchObject({ blockedPages: [5, 6, 7] });
    expect(session.doc.handmade!.check?.second).toBeUndefined();
    expect(session.doc.source.script ?? '').toBe('');
    expect(fakes.store.cases).toHaveLength(0);
    // The slot was given back: five more tries are still there today.
    for (let i = 0; i < 5; i += 1) await confirm(ctx, { secondLook: true }).catch(() => undefined);
    await expect(confirm(ctx, { secondLook: true })).rejects.toMatchObject({ code: 'NOT_AVAILABLE' });
  });

  it('the day’s second looks are counted in the store too, so a restart does not reset them', async () => {
    const { fakes, ctx } = checked({ safety: [G, G, STOP] });
    for (let i = 0; i < 5; i += 1) await fakes.store.openCase({ kind: 'appeal', projectId: 'other', ownerUserId: 'user-1', target: {}, reason: 'earlier' });
    await confirm(ctx);
    await expect(confirm(ctx, { secondLook: true })).rejects.toMatchObject({ code: 'RATE_LIMIT' });
  });

  it('the title is checked like every other word, and named when it is stopped', async () => {
    const { session, ctx } = checked({ safety: [STOP, G, G] });
    const out = await confirm(ctx);
    expect(out.outcome.message).toMatch(/^Some words in the title can't be made into a comic here/);
    expect(session.doc.handmade!.check?.blockedPages).toEqual([0]);
    expect(session.doc.brief.title).toBe('Untitled comic');
    expect(session.doc.cover.title ?? '').toBe('');
  });

  it('the cover’s own title, once stopped, can be left out: the words go ahead with no title', async () => {
    const llm = fakeSafetyLlm({ safety: [STOP, G, G] } as never);
    llm.fallback = () => G;
    installSafetyFakes({ llm });
    // No line of the book repeats the title: the title would be the cover's.
    const pages = SYNTH_STORY.map((p, i) => (i === 0 ? p.slice(1) : p));
    const session = newSession(normalizeDoc({ ...createEmptyDoc('doc-1', 'Untitled comic'), handmade: synthBook({ docId: 'doc-1', cover: 'The Moon Picnic', pages }) }), undefined, 'user-1');
    const ctx = testContext(session, {});
    expect((await confirm(ctx)).outcome.status).toBe('blocked');
    expect(session.doc.handmade!.check?.blockedPages).toEqual([0]);
    const out = await confirm(ctx, { noTitle: true });
    expect(out.outcome.status).toBe('done');
    expect(session.doc.brief.title).toBe('Untitled comic');
    expect(session.doc.cover.title ?? '').toBe('');
    expect(session.doc.source.script).toContain('Once there was a fox called Pip');
  });

  it('never passes words about minors the classifier could not read, and offers no second look for them', async () => {
    installSafetyFakes({ classifier: false });
    const doc = readBook();
    const book = doc.handmade!;
    const p5 = book.photos.find((p) => p.id === 'page5')!;
    p5.read = { ...p5.read!, lines: [{ ...p5.read!.lines[0], text: 'two kids make out with each other' }] };
    const session = newSession(doc, undefined, 'user-1');
    const ctx = testContext(session, {});
    const out = await confirm(ctx);
    expect(out.outcome.status).toBe('blocked');
    const check = session.doc.handmade!.check!;
    expect(check.blockedPages).toEqual([5, 6, 7]);
    expect(check.finalPages).toEqual([5, 6, 7]);
    expect(out.outcome.message).toMatch(/Change those words and confirm again\.$/);
    await expect(confirm(ctx, { secondLook: true })).rejects.toMatchObject({ code: 'CONFLICT' });
  });
});
