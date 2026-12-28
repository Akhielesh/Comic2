// @vitest-environment node
// Drawing a handmade book on the server, with an invented story and generated shapes only (never a real child's
// book): the medium in the prompts (never "professionally", never an age), the artist's own drawings as sheets, the
// child's notebook paper laid under the art (and never twice), the one approval card that always waits (page 1 first,
// the cover never queued, no sheet for the child's figures), the rest offered after page 1, and a drifted page that
// says so without spending anything.

import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createEmptyDoc, normalizeDoc, type Card, type ComicDoc, type Page } from '../../../../shared/comic/doc.js';
import { applyOps } from '../../../../shared/comic/ops.js';
import { castIdOfName } from '../../../../shared/comic/handmade/cast.js';
import { handmadeStyle } from '../../../../shared/comic/handmade/style.js';
import { findRules } from '../../../../shared/comic/handmade/paper.js';
import { paleBlueRows } from '../../../../shared/comic/handmade/paperComposite.js';
import { handmadeDrawGate, quoteHandmadeDraw } from '../../../../shared/comic/handmade/draw.js';
import { handmadeCheckReadsCover } from '../../../../shared/comic/handmade/measured.js';
import { handmadeQcExtraUsd } from '../../../../shared/comic/plan.js';
import { goldenBook } from '../../../../shared/comic/handmade/__fixtures__/synthStory.js';
import { synthArt } from '../../../../shared/comic/handmade/__fixtures__/synthArt.js';
import type { PaperSpec } from '../../../../shared/comic/handmade/types.js';
import type { Rgba } from '../../../../shared/comic/handmade/image.js';
import { HANDMADE_QC_EXTRA_USD, QC_USD_PER_PAGE, resolveImageJob } from '../../../../shared/comic/models.js';
import { priceBookFromSources } from '../../../../shared/comic/priceBook.js';
import { compileCharacterSheet, compileEdit, compilePage, HANDMADE_CRAFT } from '../prompts.js';
import { estimateSpendAction, handmadeDriftNotice, letterPage, offerDirectorDraftBook, quoteSpendFor, startAction } from '../jobs.js';
import { fakeImages, newSession, scriptedLlm, testContext } from '../orchestrator.fakes.js';
import { buildDirectorTools, createDirectorTurn } from '../tools.js';
import { OP_SANITIZERS } from '../sanitize/index.js';
import { finishOnPaper, paperOfDoc } from './paper.js';

const SLOW = 120_000;
const SPEC: PaperSpec = { base: '#f7f5ee', rule: { color: '#96bae2', pitch: 0.035, first: 0.1, width: 0.0025 }, margin: { color: '#e27a7e', x: 0.12 }, aspect: 0.75 };
const PIP = castIdOfName('n_pip');
const NELL = castIdOfName('n_nell');
const HAND = { strokeW: 0.011, crayonHf: 0.3, shadingLf: 0.05, detail: 0.2, palette: ['#d43a48', '#3468c6'] };

beforeEach(() => {
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

const page = (id: string, n: number, castIds: string[]): Page => ({
  id,
  n,
  summary: '',
  layout: 'Row 1: one wide panel.',
  panels: [{ id: `${id}_p1`, n: 1, size: 'wide', shot: 'full', action: 'They fly a kite in the park.', castIds, lines: [] }],
  render: { status: 'none', history: [] },
  balloons: []
});

/** A handmade book on ruled paper: Pip is the child's own drawing (adopted), Nell appears only in the words. */
const handmadeDoc = (settings: Partial<ComicDoc['settings']> = {}): ComicDoc => {
  const book = goldenBook();
  book.paper = SPEC;
  book.hand = HAND;
  const base = createEmptyDoc('doc-hm', 'Untitled comic', 1_700_000_000_000);
  let doc = normalizeDoc({ ...base, handmade: book, format: { ...base.format, pageAspect: '3:4', lettering: 'overlay' }, settings: { ...base.settings, ...settings } });
  doc = applyOps(doc, [
    { op: 'style', patch: handmadeStyle(HAND) },
    { op: 'character', id: PIP, patch: { name: 'Pip', tier: 'lead', look: { summary: 'a girl with a brown ponytail' }, refs: [] } },
    { op: 'character', id: NELL, patch: { name: 'Nell', tier: 'support', look: { summary: 'a tall girl' }, refs: [] } }
  ]);
  return {
    ...doc,
    style: { ...doc.style, board: { path: 'u/user-1/p/doc-hm/ref/board.webp', source: 'derived', at: 1 } as never },
    cast: doc.cast.map((c) => (c.id === PIP ? { ...c, artSource: 'artwork' as const, sheet: { status: 'ready' as const, origin: 'adopted' as const, asset: { path: 'u/user-1/p/doc-hm/ref/pip.webp', source: 'derived' as const, at: 1 }, history: [] } } : c)),
    pages: [page('pg1', 1, [PIP]), page('pg2', 2, [PIP, NELL]), page('pg3', 3, [PIP])],
    planStatus: 'draft'
  };
};

const pngOf = async (img: Rgba) => `data:image/png;base64,${(await sharp(Buffer.from(img.data.buffer, img.data.byteOffset, img.data.byteLength), { raw: { width: img.w, height: img.h, channels: 4 } }).png().toBuffer()).toString('base64')}`;
const decodeUrl = async (url: string): Promise<Rgba> => {
  const { data, info } = await sharp(Buffer.from(url.split(',')[1], 'base64')).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data: new Uint8ClampedArray(data.buffer, data.byteOffset, data.byteLength), w: info.width, h: info.height };
};

describe('the prompts of a handmade book', () => {
  it('says the medium with or without the fixes: never "professionally", never an age', () => {
    const doc = handmadeDoc();
    for (const storyFixes of [false, true]) {
      const { prompt } = compilePage(doc, doc.pages[0], { storyFixes });
      expect(prompt).toContain(HANDMADE_CRAFT);
      expect(prompt).not.toMatch(/professionally/i);
      expect(prompt).not.toMatch(/\b(child|children|kid|kids|toddler|year-old|years old|aged \d)\b/i);
      expect(prompt).toContain('Panel borders: thick black marker lines drawn by hand without a ruler, slightly wobbly.');
      expect(prompt).toContain('the paper is added afterwards');
      expect(prompt).toContain('Keep the top fifth of every panel empty white');
    }
    // Any other comic keeps today's header.
    const other = { ...doc, handmade: undefined, style: { ...doc.style, presetId: undefined, paperGround: undefined } };
    expect(compilePage(other, other.pages[0]).prompt).toContain('professionally drawn');
  });

  it("legends the artist's own drawing as one to copy, never to improve", () => {
    const doc = handmadeDoc();
    const { prompt } = compilePage(doc, doc.pages[0]);
    expect(prompt).toContain("This is the artist's own drawing of PIP: copy the exact design: head shape, dot eyes, smile, hair strokes, outfit shapes, crayon colours and proportions. Never refine, shade or beautify.");
  });

  it('draws a sheet for someone only in the words as one figure and three heads on white, from how the artist draws people', () => {
    const doc = handmadeDoc();
    const { prompt, references } = compileCharacterSheet(doc, doc.cast.find((c) => c.id === NELL)!);
    expect(prompt).toContain('One front-facing full figure, standing, and below it three head close-ups (neutral, smiling, surprised). No turnaround');
    expect(prompt).toContain('plain white');
    expect(prompt).not.toMatch(/light-grey|studio lighting|professionally/i);
    expect(prompt).toContain('How the artist draws people (not who)');
    expect(references.some((r) => r.path === 'u/user-1/p/doc-hm/ref/pip.webp')).toBe(true);
  });

  it('edits a page from its drawing without the paper', () => {
    const doc = handmadeDoc();
    const drawn = { ...doc.pages[0], render: { status: 'ready' as const, asset: { path: 'u/user-1/p/doc-hm/img/page.webp', source: 'generated' as const, at: 1, w: 768, h: 1024, safety: { assessed: 'G' as const, by: 'check' as const, at: 1 } }, paperless: 'u/user-1/p/doc-hm/img/page-art.webp', history: [] } };
    const { references } = compileEdit({ ...doc, pages: [drawn, ...doc.pages.slice(1)] }, drawn, { instruction: 'Give Pip a red hat', hasRegion: false });
    expect(references[0].path).toBe('u/user-1/p/doc-hm/img/page-art.webp');
  });
});

describe('the paper finish', () => {
  it('lays the measured paper under the art at the rule pitch, and keeps the art without it', async () => {
    const art = synthArt({ seed: 11, w: 480, h: 640 });
    const done = await finishOnPaper({ dataUrl: await pngOf(art), paper: SPEC, pageId: 'pg1', hand: HAND });
    const pageImg = await decodeUrl(done.page);
    const found = findRules(paleBlueRows(pageImg), pageImg.h);
    expect(found).not.toBeNull();
    expect(Math.abs(found!.pitch - SPEC.rule!.pitch * pageImg.h)).toBeLessThan(0.6);
    const clean = await decodeUrl(done.paperless);
    expect(findRules(paleBlueRows(clean), clean.h)).toBeNull();
    expect(done.fit).toBeDefined();
    // Finished again from the paper-free art (an edit): the same page, never doubled lines.
    const again = await finishOnPaper({ dataUrl: done.paperless, paper: SPEC, pageId: 'pg1' });
    const twice = await decodeUrl(again.page);
    let diff = 0;
    for (let i = 0; i < twice.data.length; i += 4) diff = Math.max(diff, Math.abs(twice.data[i + 2] - pageImg.data[i + 2]));
    expect(diff).toBeLessThanOrEqual(2);
  }, SLOW);

  it('applies only to a handmade book on ruled paper', () => {
    const doc = handmadeDoc();
    expect(paperOfDoc(doc)).toEqual(SPEC);
    expect(paperOfDoc({ ...doc, style: { ...doc.style, presetId: 'manga-ink', paperGround: undefined } })).toBeNull();
  });
});

describe('drawing the book', () => {
  it('always shows the approval card, even with confirm "never": page 1 first, never the cover, no sheet for the child’s figures', async () => {
    const session = newSession(handmadeDoc({ confirm: 'never' }));
    const images = fakeImages();
    const ctx = testContext(session, { images, llm: scriptedLlm() });
    const started = await startAction(ctx, { type: 'handmade_draw' }, { confirmed: false, origin: 'user' });
    expect(started.outcome.status).toBe('gated');
    const doc = session.doc;
    expect(doc.handmade!.pilot).toEqual({ pageId: 'pg1' });
    const gate = handmadeDrawGate(doc)!;
    expect(gate.kind).toBe('first');
    expect(gate.gate.reason).toBe('first_render');
    expect(gate.gate.title).toBe('Draw page 1 first?');
    expect(gate.gate.action).toMatchObject({ type: 'render_pages', pageIds: ['pg1'], includeCover: false });
    // One page, no character card (Pip is the artist's own drawing), no cover.
    expect(gate.gate.imageCount).toBe(1);
    // The bench's button and the gate say the same price.
    expect(quoteHandmadeDraw(doc, 'first', { byok: false }).estimate.usd).toBeCloseTo(gate.gate.estimateUsd, 4);
    expect(images.calls).toHaveLength(0);
  });

  it('quotes the whole book with one card for the person only in the words, and the page check reading the cover', () => {
    const doc = handmadeDoc();
    const all = quoteHandmadeDraw(doc, 'all', { byok: false });
    expect(all.pageIds).toEqual(['pg1', 'pg2', 'pg3']);
    expect(all.sheetIds).toEqual([NELL]);
    const plain = estimateSpendAction({ ...doc, handmade: undefined }, { type: 'render_pages', pageIds: ['pg1'], includeCover: false }, false);
    const handmade = estimateSpendAction(doc, { type: 'render_pages', pageIds: ['pg1'], includeCover: false }, false);
    // Both quotes are rounded to a hundredth of a cent, so their difference can be one step off.
    expect(Math.abs(handmade.usd - plain.usd - HANDMADE_QC_EXTRA_USD * 1.3)).toBeLessThan(0.0001);
    expect(QC_USD_PER_PAGE).toBeGreaterThan(HANDMADE_QC_EXTRA_USD);
  });

  it('draws page 1 only, never queues the cover, then offers the rest on its own card', async () => {
    const session = newSession(handmadeDoc());
    const images = fakeImages();
    const ctx = testContext(session, { images, llm: scriptedLlm() });
    await startAction(ctx, { type: 'handmade_draw' }, { confirmed: false, origin: 'user' });
    const gateId = session.doc.gate!.id;
    const approved = await startAction(ctx, { type: 'approve_gate', gateId }, { confirmed: true, origin: 'user' });
    await approved.done;
    const doc = session.doc;
    expect(doc.pages.find((p) => p.id === 'pg1')!.render.status).toBe('ready');
    expect(doc.pages.find((p) => p.id === 'pg2')!.render.status).toBe('none');
    // The cover was never drawn (no cover job), and every image was a page.
    expect(doc.cover.render.status).toBe('none');
    expect(images.calls).toHaveLength(1);
    // The page is laid on paper with its art kept beside it, and the style meter's reading is on its check.
    expect(doc.pages[0].render.paperless).toMatch(/img\//);
    expect(doc.pages[0].render.qc?.handmade?.fit).toMatchObject({ score: expect.any(Number), flags: expect.any(Array) });
    // The rest waits on its own card (a quote, nothing spent).
    const rest = handmadeDrawGate(doc)!;
    expect(rest.kind).toBe('rest');
    expect(rest.pageIds).toEqual(['pg2', 'pg3']);
    expect(rest.gate.reason).toBe('plan_review');
    expect(rest.gate.title).toBe('Draw the other 2 pages?');
  }, SLOW);

  it('a drifted page says so with a priced redraw, and spends nothing on it', () => {
    const session = newSession(handmadeDoc());
    const ctx = testContext(session, { images: fakeImages(), llm: scriptedLlm() });
    const card = handmadeDriftNotice(ctx, session.doc.pages[1], { fit: { score: 0.4, flags: ['thin_lines'] }, sameHand: 0.8 });
    expect(card).toMatchObject({ type: 'notice', tone: 'warn' });
    expect((card as { text: string }).text).toBe('Page 2 drifted from the cover’s style: lines too thin. Nothing was redrawn.');
    const fix = (card as { fixes: { label: string; free: boolean; action: { type: string; pageId: string; quotedUsd: number } }[] }).fixes[0];
    expect(fix).toMatchObject({ label: 'Redraw closer to the cover', free: false, action: { type: 'handmade_redraw', pageId: 'pg2' } });
    expect(fix.action.quotedUsd).toBeGreaterThan(0);
    expect(session.doc.spend.totalUsd).toBe(0);
    expect(handmadeDriftNotice(ctx, session.doc.pages[1], { fit: { score: 0.9, flags: [] }, sameHand: 0.9 })).toBeNull();
  });

  it("prices the chat's Redraw at the person's own prices, so the tap starts rather than coming back as a price change", async () => {
    // The person's observed page price sits far above the list (the PriceBook raises a quote to it).
    const job = resolveImageJob('page', handmadeDoc().settings.quality);
    const book = priceBookFromSources({ rows: [], observed: [{ modelId: job.spec.id, kind: 'page', res: job.resolution, n: 6, medianUsd: 0.31, minUsd: 0.3, maxUsd: 0.32, scope: 'you' }] });
    const drawnDoc = () => {
      const d = handmadeDoc({ confirm: 'never' });
      return { ...d, pages: d.pages.map((p) => (p.id === 'pg2' ? { ...p, render: { status: 'ready' as const, asset: { path: 'u/user-1/p/doc-hm/img/p2.webp', source: 'generated' as const, at: 1 }, history: [] } } : p)) };
    };
    const redraw = { type: 'render_pages' as const, pageIds: ['pg2'], force: true, includeCover: false as const };
    const session = newSession(drawnDoc());
    const images = fakeImages();
    const ctx = testContext(session, { images, llm: scriptedLlm(), prices: book });
    // The page check posts the drift note (the style meter read thin lines), with its Redraw priced.
    const notes: Card[] = [];
    await letterPage(ctx, 'pg2', await pngOf(synthArt({ seed: 3, w: 96, h: 128 })), new AbortController().signal, (c) => notes.push(c), { handmadeFit: { score: 0.4, flags: ['thin_lines'] } });
    const fix = notes.flatMap((c) => (c.type === 'notice' ? c.fixes ?? [] : [])).find((f) => f.action?.type === 'handmade_redraw');
    const quoted = (fix?.action as { quotedUsd?: number } | undefined)?.quotedUsd;
    const real = (await quoteSpendFor(ctx, redraw)).usd;
    expect(quoted).toBeCloseTo(real, 6);
    expect(real).toBeGreaterThan(estimateSpendAction(session.doc, redraw, false).usd * 1.15 + 0.01);
    // The note itself draws nothing (only the page check ran).
    expect(images.calls).toHaveLength(0);
    // Tapped: one page redraws at once (confirm "never"), at the price on the chip.
    const tapped = await startAction(ctx, { type: 'handmade_redraw', pageId: 'pg2', quotedUsd: quoted }, { confirmed: true, origin: 'user' });
    expect(tapped.outcome.status).toBe('started');
    await tapped.done;
    // The page (and the character card of the one only in the words, drawn first) with no approval card on the way.
    expect(images.calls.length).toBeGreaterThan(0);
    expect(session.doc.gate).toBeFalsy();
    // A list-priced chip for the same page would have come back as "the price changed".
    const listed = newSession(drawnDoc());
    const ctx2 = testContext(listed, { images: fakeImages(), llm: scriptedLlm(), prices: book });
    const stale = handmadeDriftNotice(ctx2, listed.doc.pages[1], { fit: { score: 0.4, flags: ['thin_lines'] } }) as { fixes: { action: { quotedUsd: number } }[] };
    const old = await startAction(ctx2, { type: 'handmade_redraw', pageId: 'pg2', quotedUsd: stale.fixes[0].action.quotedUsd }, { confirmed: true, origin: 'user' });
    expect(old.outcome.status).toBe('gated');
    expect(listed.doc.gate?.reason).toBe('policy');
  }, SLOW);

  it('redraws one page as a direct ask, and waits for Approve when confirm is "always"', async () => {
    const drawnDoc = (settings: Partial<ComicDoc['settings']>) => {
      const d = handmadeDoc(settings);
      return { ...d, pages: d.pages.map((p) => (p.id === 'pg1' ? { ...p, render: { status: 'ready' as const, asset: { path: 'u/user-1/p/doc-hm/img/p1.webp', source: 'generated' as const, at: 1 }, history: [] } } : p)) };
    };
    const asked = newSession(drawnDoc({}));
    const images = fakeImages();
    const ctx = testContext(asked, { images, llm: scriptedLlm() });
    const ran = await startAction(ctx, { type: 'handmade_redraw', pageId: 'pg1' }, { confirmed: true, origin: 'user' });
    expect(ran.outcome.status).toBe('started');
    await ran.done;
    expect(images.calls).toHaveLength(1);

    const careful = newSession(drawnDoc({ confirm: 'always' }));
    const images2 = fakeImages();
    const ctx2 = testContext(careful, { images: images2, llm: scriptedLlm() });
    const waited = await startAction(ctx2, { type: 'handmade_redraw', pageId: 'pg1' }, { confirmed: true, origin: 'user' });
    expect(waited.outcome.status).toBe('gated');
    expect(images2.calls).toHaveLength(0);
  }, SLOW);

  it('lets the family say what they think of page 1, and nothing else about it', () => {
    const doc = applyOps(handmadeDoc(), [{ op: 'handmade_pilot', pageId: 'pg1' }]);
    const pilot = OP_SANITIZERS.handmade_pilot;
    const ctx = { userId: 'user-1', caps: {} as never, rating: 'PG' as const, now: 1 };
    expect(pilot.sanitize(doc, { op: 'handmade_pilot', verdict: 'not_quite' } as never, ctx)).toEqual({ op: 'handmade_pilot', verdict: 'not_quite' });
    expect(() => pilot.sanitize(doc, { op: 'handmade_pilot', pageId: 'pg2' } as never, ctx)).toThrow();
    expect(() => pilot.sanitize(handmadeDoc(), { op: 'handmade_pilot', verdict: 'not_quite' } as never, ctx)).toThrow();
  });
});

describe('page 1 first never moves', () => {
  const withRenders = (renders: Record<string, Partial<Page['render']>>) => {
    const d = applyOps(handmadeDoc(), [{ op: 'handmade_pilot', pageId: 'pg1' }]);
    return { ...d, pages: d.pages.map((p) => (renders[p.id] ? { ...p, render: { ...p.render, ...renders[p.id] } } : p)) };
  };
  const art = (n: number) => ({ path: `u/user-1/p/doc-hm/img/p${n}.webp`, source: 'generated' as const, at: 1 });

  it('a redraw of page 1 that failed keeps it page 1: asking for the price again offers the other pages', async () => {
    // "Not quite" → Redraw page 1 failed: the render keeps its drawing, its status is failed.
    const session = newSession(withRenders({ pg1: { status: 'failed', asset: art(1), error: 'The image model was busy.' } }));
    const ctx = testContext(session, { images: fakeImages(), llm: scriptedLlm() });
    const started = await startAction(ctx, { type: 'handmade_draw', scope: 'first' }, { confirmed: false, origin: 'user' });
    expect(started.outcome.status).toBe('gated');
    expect(session.doc.handmade!.pilot).toEqual({ pageId: 'pg1' });
    const gate = handmadeDrawGate(session.doc)!;
    expect(gate).toMatchObject({ kind: 'rest', pageIds: ['pg2', 'pg3'] });
    expect(gate.gate.title).toBe('Draw the other 2 pages?');
  });

  it('a page 1 that never landed is offered with the rest, by its own page number', async () => {
    const session = newSession(withRenders({ pg1: { status: 'failed', error: 'Refused.' }, pg2: { status: 'ready', asset: art(2) }, pg3: { status: 'ready', asset: art(3) } }));
    const ctx = testContext(session, { images: fakeImages(), llm: scriptedLlm() });
    await startAction(ctx, { type: 'handmade_draw' }, { confirmed: false, origin: 'user' });
    const gate = handmadeDrawGate(session.doc)!;
    expect(gate).toMatchObject({ kind: 'rest', pageIds: ['pg1'] });
    expect(gate.gate.title).toBe('Draw page 1?');
    // The chat says what is still to draw (the storyboard is not new).
    expect(session.doc.conversation.at(-1)?.text).toMatch(/^Here's what's still to draw: /);
  });
});

describe('"make the whole comic for me" on a handmade book', () => {
  it('offers page 1 first on its card, never the cover, like the Draw step', async () => {
    const session = newSession(handmadeDoc());
    const images = fakeImages();
    const ctx = testContext(session, { images, llm: scriptedLlm() });
    await offerDirectorDraftBook(ctx, () => undefined);
    const gate = handmadeDrawGate(session.doc)!;
    expect(gate.kind).toBe('first');
    expect(gate.gate.action).toMatchObject({ type: 'render_pages', pageIds: ['pg1'], includeCover: false });
    expect(gate.gate.title).toBe('Draw page 1 first?');
    expect(session.doc.handmade!.pilot).toEqual({ pageId: 'pg1' });
    expect(images.calls).toHaveLength(0);
  });

  it('makes no card when the draft stopped meanwhile', async () => {
    const session = newSession(handmadeDoc());
    const ctx = testContext(session, { images: fakeImages(), llm: scriptedLlm() });
    await expect(offerDirectorDraftBook(ctx, () => { throw new Error('stopped'); })).rejects.toThrow('stopped');
    expect(session.doc.gate).toBeFalsy();
    expect(session.doc.handmade!.pilot).toBeUndefined();
  });
});

describe('asking the Director in the chat to draw a handmade book', () => {
  const directorCall = (session: ReturnType<typeof newSession>, userText = 'draw my comic') => {
    const images = fakeImages();
    const ctx = testContext(session, { images, llm: scriptedLlm() });
    const turn = createDirectorTurn({ userText, drawIntent: 'explicit' });
    const tools = new Map(buildDirectorTools(ctx, turn).map((t) => [t.spec.function.name, t]));
    return { images, turn, call: (args: Record<string, unknown>) => tools.get('render_pages')!.execute(args) };
  };

  for (const confirm of ['never', 'big', 'always'] as const) {
    it(`offers page 1 first on its card and starts nothing, with confirm "${confirm}"`, async () => {
      const session = newSession(handmadeDoc({ confirm }));
      const { images, turn, call } = directorCall(session);
      // Even "draw everything now" (which skips the plan review elsewhere) and the cover asked for: page 1 first.
      const out = await call({ include_cover: true });
      expect(out).toMatch(/waits for the user's approval/);
      const gate = handmadeDrawGate(session.doc)!;
      expect(gate.kind).toBe('first');
      expect(gate.gate.reason).toBe('first_render');
      expect(gate.gate.title).toBe('Draw page 1 first?');
      expect(gate.gate.action).toMatchObject({ type: 'render_pages', pageIds: ['pg1'], includeCover: false });
      expect(session.doc.handmade!.pilot).toEqual({ pageId: 'pg1' });
      // The card rides the Director's own reply; the turn waits on it; nothing is drawn or reserved.
      expect(turn.gated).toBe(true);
      expect(turn.cards.some((c) => c.type === 'gate')).toBe(true);
      expect(images.calls).toHaveLength(0);
      expect(session.doc.pages.every((p) => p.render.status === 'none')).toBe(true);
    });
  }

  it('named pages before anything is drawn are still page 1 first', async () => {
    const session = newSession(handmadeDoc({ confirm: 'never' }));
    const { images, call } = directorCall(session);
    await call({ pages: [2, 3] });
    expect(handmadeDrawGate(session.doc)).toMatchObject({ kind: 'first', pageIds: ['pg1'] });
    expect(images.calls).toHaveLength(0);
  });

  it('once page 1 is in, asking for the rest offers the rest on its card, and a named page waits on a card of its own', async () => {
    const drawn = (doc: ComicDoc): ComicDoc => ({
      ...applyOps(doc, [{ op: 'handmade_pilot', pageId: 'pg1' }]),
      pages: doc.pages.map((p) => (p.id === 'pg1' ? { ...p, render: { status: 'ready' as const, asset: { path: 'u/user-1/p/doc-hm/img/p1.webp', source: 'generated' as const, at: 1 }, history: [] } } : p))
    });
    const rest = newSession(drawn(handmadeDoc({ confirm: 'never' })));
    const first = directorCall(rest);
    await first.call({});
    const card = handmadeDrawGate(rest.doc)!;
    expect(card).toMatchObject({ kind: 'rest', pageIds: ['pg2', 'pg3'] });
    expect(card.gate.reason).toBe('plan_review');
    expect(card.gate.title).toBe('Draw the other 2 pages?');
    expect(first.images.calls).toHaveLength(0);

    const named = newSession(drawn(handmadeDoc({ confirm: 'never' })));
    const second = directorCall(named);
    // The cover asked for too: it is the child's own drawing, never drawn.
    await second.call({ pages: [3], include_cover: true });
    const one = handmadeDrawGate(named.doc)!;
    expect(one).toMatchObject({ kind: 'rest', pageIds: ['pg3'] });
    expect(one.gate.action).toMatchObject({ type: 'render_pages', pageIds: ['pg3'], includeCover: false });
    expect(one.gate.title).toBe('Draw page 3?');
    expect(second.turn.gated).toBe(true);
    expect(second.images.calls).toHaveLength(0);
  });

  it('a page drawn with no confirmation anywhere else still waits (the gate is the server’s, not only the tool’s)', async () => {
    const session = newSession(handmadeDoc({ confirm: 'never' }));
    const images = fakeImages();
    const ctx = testContext(session, { images, llm: scriptedLlm() });
    const started = await startAction(ctx, { type: 'render_pages' }, { confirmed: false, origin: 'director' });
    expect(started.outcome.status).toBe('gated');
    expect(session.doc.gate?.reason).toBe('first_render');
    expect(images.calls).toHaveLength(0);
  });
});

describe('when no card can be made', () => {
  it('takes page 1 first back and spends nothing (no key to draw with)', async () => {
    const session = newSession(handmadeDoc());
    const images = fakeImages();
    const ctx = testContext(session, { images, llm: scriptedLlm(), keys: {} });
    const started = await startAction(ctx, { type: 'handmade_draw' }, { confirmed: false, origin: 'user' });
    expect(started.outcome.status).toBe('blocked');
    expect(session.doc.handmade!.pilot).toBeUndefined();
    expect(session.doc.gate).toBeFalsy();
    expect(images.calls).toHaveLength(0);
  });
});

describe('the paper-free sibling (the drawing without the paper)', () => {
  const PAGE1 = 'u/user-1/p/doc-hm/img/p1.webp';
  const PAGE1_ART = 'u/user-1/p/doc-hm/img/p1-art.webp';
  const MARK = 'data:image/png;base64,UEFHRTE=';
  const drawnPage1 = (doc: ComicDoc): ComicDoc => ({
    ...doc,
    pages: doc.pages.map((p) =>
      p.id === 'pg1' ? { ...p, render: { status: 'ready' as const, asset: { path: PAGE1, source: 'generated' as const, at: 1, w: 768, h: 1024, safety: { assessed: 'G' as const, by: 'check' as const, at: 1 } }, paperless: PAGE1_ART, history: [] } } : p
    )
  });

  it('a page whose previous page lost its sibling still sends every image: that page itself, the cover and the drawings', async () => {
    // Page 2 is drawn too, and drawn again (a direct ask): page 1 rides along as the page before it.
    const both = drawnPage1(handmadeDoc());
    const session = newSession({ ...both, pages: both.pages.map((p) => (p.id === 'pg2' ? { ...p, render: { status: 'ready' as const, asset: { path: 'u/user-1/p/doc-hm/img/p2.webp', source: 'generated' as const, at: 2 }, history: [] } } : p)) });
    const images = fakeImages();
    const ctx = testContext(session, { images, llm: scriptedLlm() });
    ctx.assetsFake.missing.add(PAGE1_ART);
    ctx.assetsFake.files.set(PAGE1, MARK);
    const ran = await startAction(ctx, { type: 'handmade_redraw', pageId: 'pg2' }, { confirmed: true, origin: 'user' });
    await ran.done;
    // Nell's drawing first (she is on page 2 and has none yet), then the page.
    expect(images.calls).toHaveLength(2);
    const sent = images.calls[1].references.map((r) => r.dataUrl);
    // The previous page itself stands in for its sibling, and nothing else was dropped with it.
    expect(sent).toContain(MARK);
    expect(sent.length).toBeGreaterThan(1);
  }, SLOW);

  it('an edit whose sibling is gone starts from the page itself, and never fails for it', async () => {
    const session = newSession(drawnPage1(handmadeDoc()));
    const images = fakeImages();
    const ctx = testContext(session, { images, llm: scriptedLlm() });
    ctx.assetsFake.missing.add(PAGE1_ART);
    ctx.assetsFake.files.set(PAGE1, MARK);
    const ran = await startAction(ctx, { type: 'edit_page', pageId: 'pg1', instruction: 'Give Pip a red hat' }, { confirmed: true, origin: 'user' });
    await ran.done;
    expect(images.calls).toHaveLength(1);
    expect(images.calls[0].references[0].dataUrl).toBe(MARK);
    expect(session.doc.pages[0].render.status).toBe('ready');
  }, SLOW);
});

describe('what the page check costs', () => {
  const recheck = (doc: ComicDoc, byok = false) => estimateSpendAction(doc, { type: 'recheck_page', pageId: 'pg1' }, byok).usd;
  const draw = (doc: ComicDoc) => estimateSpendAction(doc, { type: 'render_pages', pageIds: ['pg1'], includeCover: false }, false).usd;

  it('a re-check of a handmade page says the cover is read too, at the same figure as the draw', () => {
    const doc = handmadeDoc();
    const plain = { ...doc, handmade: undefined };
    // Quotes are rounded to the hundredth of a cent, so the differences agree to that.
    expect(recheck(doc) - recheck(plain)).toBeCloseTo(HANDMADE_QC_EXTRA_USD * 1.3, 3);
    expect(recheck(doc, true) - recheck(plain, true)).toBeCloseTo(HANDMADE_QC_EXTRA_USD, 3);
    expect(recheck(doc)).toBeGreaterThan(recheck(plain));
    expect(recheck(doc) - recheck(plain)).toBeCloseTo(draw(doc) - draw(plain), 3);
  });

  it('no cover to read, or a hand not measured: no extra on the draw or the re-check, the same rule the check uses', () => {
    const doc = handmadeDoc();
    const plain = { ...doc, handmade: undefined };
    const noCover = { ...doc, style: { ...doc.style, board: undefined } };
    const noHand = { ...doc, handmade: { ...doc.handmade!, hand: undefined } };
    for (const d of [noCover, noHand]) {
      expect(handmadeQcExtraUsd(d)).toBe(0);
      expect(handmadeCheckReadsCover(d)).toBe(false);
      expect(recheck(d)).toBeCloseTo(recheck(plain), 6);
      expect(draw(d)).toBeCloseTo(draw(plain), 6);
    }
    expect(handmadeCheckReadsCover(doc)).toBe(true);
    expect(handmadeQcExtraUsd(doc)).toBe(HANDMADE_QC_EXTRA_USD);
  });
});
