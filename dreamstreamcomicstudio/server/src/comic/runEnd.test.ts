// @vitest-environment node
// How a drawing run ends in the chat: one story per run (the message that started it becomes the result, with its new
// time), pages to look at marked on the picture row, the cost said once in the person's own words, and one next step.
// Fakes only: no paid call, invented comics.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { emptyRender, newId, type Card, type ComicDoc, type Msg, type NextStep, type RenderTarget } from '../../../shared/comic/doc.js';
import { chipPolicy, comicDone, FIX_A_PAGE, isKeepStep, KEEP_IT, REVIEW_MY_COMIC, SHARE_IT, UNREAD_CHECK } from '../../../shared/comic/chipPolicy.js';
import { DEFAULT_CAPS, type StudioCaps } from '../../../shared/comic/capabilities.js';
import type { SpendAction } from '../../../shared/comic/ops.js';
import { VOICE_CHOICES, type Voice } from '../../../shared/comic/voice.js';
import { costFormatter, DOLLAR_VIEW } from './costText.js';
import { commitWithMessage, JOB_TIMINGS, nextStepsFor, startAction, type RunActionOptions } from './jobs.js';
import { fakeImages, newSession, plannedDoc, testContext, type TestContext } from './orchestrator.fakes.js';
import { afterDrawingSteps, carriedRun, costSentence, finishedStory, lookSentence, resultInReply, runMessage, saidRanges, startedLine, uncheckedSentence } from './runEnd.js';
import type { StudioSession } from './session.js';
import { StudioError } from './types.js';
import { studioLine, withoutStudioLine } from './voice/lines/index.js';
import { analyzePageRender } from './vision.js';

vi.mock('./vision.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./vision.js')>();
  return { ...actual, analyzePageRender: vi.fn() };
});

const GOVERNED: StudioCaps = { ...DEFAULT_CAPS, usage: { governed: true, pctLeft: 50, exhausted: false, pctPerStandardPage: 1 } };
const TAP: RunActionOptions = { confirmed: true, origin: 'user' };
const labels = (steps?: NextStep[]) => (steps ?? []).map((s) => s.label);
const at = <T,>(list: T[], i: number): T => list.at(i)!;

beforeEach(() => {
  JOB_TIMINGS.retryBackoffMs = 0;
  JOB_TIMINGS.saveRetryMs = 0;
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.mocked(analyzePageRender).mockResolvedValue({ qc: { score: 0.95, issues: [], checkedAt: 1 }, balloons: [], model: 'vision-x' });
});
afterEach(() => vi.restoreAllMocks());

/** Sheets drawn, so a run draws exactly the pages asked for. */
const withSheets = (doc: ComicDoc = plannedDoc()): ComicDoc => {
  doc.cast.forEach((c) => (c.sheet = { ...emptyRender(), status: 'ready', asset: { path: `${c.id}.webp`, source: 'generated', at: 1 } }));
  return doc;
};
const setup = (doc = withSheets(), opts: Parameters<typeof testContext>[1] = {}) => {
  const session = newSession(doc);
  const ctx = testContext(session, opts);
  // Pictures come back in the shape asked for unless a test says otherwise.
  ctx.assetsFake.generatedSize = () => ({ w: 1000, h: 1500 });
  return { session, ctx };
};
const tap = async (ctx: TestContext, action: SpendAction, opts: Partial<RunActionOptions> = {}) => (await startAction(ctx, action, { ...TAP, ...opts })).done;
/** One Director turn that starts `action` and says `text`, as director.ts runs it (the reply is committed in the lock). */
const reply = async (ctx: TestContext, action: SpendAction, text: string, extra: Partial<Msg> = {}, more: Card[] = []): Promise<string> => {
  const session = ctx.session as StudioSession;
  const id = newId('msg');
  await session.runExclusive(async () => {
    session.commit([{ op: 'message', msg: { id: newId('msg'), role: 'user', text: 'please', at: Date.now() } }]);
    const cards: Card[] = [];
    const started = await startAction(ctx, action, { confirmed: true, origin: 'director', collectCard: (c) => cards.push(c) });
    void ctx.track(started.done);
    await new Promise((r) => setTimeout(r, 10));
    session.commit([{ op: 'message', msg: { id, role: 'assistant', text, at: Date.now() - 5_000, cards: [...cards, ...more], ...extra } }]);
  });
  await ctx.settled();
  return id;
};
const conv = (session: StudioSession): Msg[] => session.doc.conversation;
const rendersOf = (m: Msg) => (m.cards ?? []).filter((c): c is Extract<Card, { type: 'renders' }> => c.type === 'renders');

describe('the words', () => {
  it('say what it cost once, after it was spent, in the person’s own cost words', () => {
    expect(costSentence(costFormatter(DOLLAR_VIEW), 0.98)).toBe('That cost $0.98.');
    expect(costSentence(costFormatter(DOLLAR_VIEW), 0)).toBe('');
    expect(costSentence(costFormatter({ governed: true, pctPerUsd: 20 }), 0.13)).toMatch(/^That took about \d[\d.]*% of your usage\.$/);
    expect(costSentence(costFormatter({ governed: true, pctPerUsd: 0.1 }), 0.05)).toBe('That took less than 0.1% of your usage.');
    expect(costSentence(costFormatter({ governed: true, pctPerUsd: null }), 0.05)).toBe('That took a little of your usage.');
  });

  it('say ranges as a sentence does, and a start that stays true after a restart', () => {
    expect(saidRanges('pages 1–6 and the cover')).toBe('pages 1 to 6 and the cover');
    expect(saidRanges('pages 2–3')).toBe('pages 2 and 3');
    expect(startedLine('Drawing pages 1–6', '≈ $0.98')).toBe('I started drawing pages 1 to 6 (≈ $0.98). You can keep talking.');
    expect(startedLine('Editing page 3', '≈2% of your usage')).toBe('I started editing page 3 (≈2% of your usage). You can keep talking.');
  });

  it('name the pages to look at in one sentence', () => {
    expect(lookSentence([])).toBe('');
    expect(lookSentence([7])).toBe('Have a look at page 7: it came out differently from the plan.');
    expect(lookSentence([12, 7, 7])).toBe('Have a look at pages 7 and 12: they came out differently from the plan.');
    expect(lookSentence([1, 2, 3, 4, 5, 6, 7])).toBe('Have a look at the 7 marked pages: they came out differently from the plan.');
  });

  it('name the pages whose check could not read the drawing, and claim nothing about them', () => {
    expect(uncheckedSentence([])).toBe('');
    expect(uncheckedSentence([2])).toBe("I couldn't check page 2, so have a look at it yourself.");
    expect(uncheckedSentence([5, 2, 2])).toBe("I couldn't check pages 2 and 5, so have a look at them yourself.");
    expect(uncheckedSentence([1, 2, 3, 4, 5, 8, 11])).toBe("I couldn't check pages 1 to 5, 8 and 11, so have a look at them yourself.");
    expect(uncheckedSentence([1, 2, 9])).toBe("I couldn't check pages 1, 2 and 9, so have a look at them yourself.");
  });

  it('say why, in the page’s own words: the most serious one leads, and without a note today’s sentence stays', () => {
    const why = (notes: Record<number, { text: string; major: boolean }>) => (n: number) => notes[n] ?? null;
    expect(lookSentence([7], why({ 7: { text: 'the boat has nobody steering it', major: true } }))).toBe('Have a look at page 7: the boat has nobody steering it.');
    expect(lookSentence([7, 12], why({ 7: { text: 'the map is missing', major: false }, 12: { text: 'who is speaking?', major: true } }))).toBe('Have a look at pages 7 and 12. Page 12: who is speaking?');
    expect(lookSentence([1, 2, 3, 4, 5, 6, 7], why({ 3: { text: 'the map is missing', major: false } }))).toBe('Have a look at the 7 marked pages. Page 3: the map is missing.');
    // The pictures open on the first marked page, with its reason under it: the words above do not say it too.
    expect(lookSentence([2, 4, 7], why({ 2: { text: 'the watch is missing', major: true }, 4: { text: 'the ladder has no rungs', major: false } }))).toBe('Have a look at pages 2, 4 and 7.');
    expect(lookSentence([7], why({ 7: { text: 'x'.repeat(200), major: true } }))).toBe('Have a look at page 7: it came out differently from the plan.');
    expect(lookSentence([7], why({}))).toBe('Have a look at page 7: it came out differently from the plan.');
    // The sentence is kept when a finished book tells its story once.
    expect(finishedStory('All 12 pages are drawn. That cost about $1.10. Have a look at page 7: the boat has nobody steering it.', 'Your comic is finished.')).toBe(
      'Your comic is finished.\n\nHave a look at page 7: the boat has nobody steering it.'
    );
  });

  it('drop the studio’s own “drawing now” line once it is over, in every voice, and nothing the Director wrote', () => {
    for (const voice of VOICE_CHOICES as readonly Voice[]) {
      for (const seed of ['a', 'b', 'c', 'd', 'e']) {
        const line = studioLine('drawing_now', voice, { what: 'page 3', price: '$0.07' }, seed);
        expect(line).not.toBe('');
        expect(withoutStudioLine('drawing_now', `The storm is louder now.\n\n${line}`), `${voice}: ${line}`).toBe('The storm is louder now.');
      }
    }
    const own = 'I am drawing the harbour in fog. You will see it soon.';
    expect(withoutStudioLine('drawing_now', own)).toBe(own);
  });
});

describe('one story per run', () => {
  it('a run started by a tap: its message becomes the result, with the pictures, the cost and the new time', async () => {
    const { session, ctx } = setup();
    const startedAt = Date.now();
    await tap(ctx, { type: 'render_pages' });
    expect(conv(session)).toHaveLength(1);
    const [m] = conv(session);
    expect(m.text).toMatch(/^All 3 pages are drawn\. That cost \$0\.\d\d\.$/);
    expect(m.cards!.map((c) => c.type)).toEqual(['renders']);
    expect(m.at).toBeGreaterThanOrEqual(startedAt);
    expect(m.text).not.toMatch(/—|–|sheet|render/i);
    // After the last page: one next step, and "Fix a page" as the quiet other.
    expect(labels(m.nextSteps).slice(0, 2)).toEqual(['Make the cover', FIX_A_PAGE.label]);
  });

  it('one page with a check card of its own: the card says the fault, the sentence does not say it again', async () => {
    vi.mocked(analyzePageRender).mockResolvedValue({ qc: { score: 0.6, issues: ['The map is missing.'], checkedAt: 1 }, balloons: [], model: 'vision-x' });
    const { session, ctx } = setup();
    await tap(ctx, { type: 'render_pages', pageIds: ['pg_1'] });
    const last = at(conv(session), -1);
    expect(JSON.stringify(last.cards)).toContain('The map is missing');
    expect(last.text).toMatch(/^Page 1 is drawn\. That cost \$0\.\d\d\.$/);
  });

  it('a check that read nothing is told as that, on a card for one page and in a sentence for several', async () => {
    vi.mocked(analyzePageRender).mockResolvedValue({ qc: { score: 0.5, issues: [`${UNREAD_CHECK} — balloons were placed from the layout; review them.`], checkedAt: 1 }, balloons: [], model: 'vision-x' });
    const one = setup();
    await tap(one.ctx, { type: 'render_pages', pageIds: ['pg_1'] });
    const told = at(conv(one.session), -1);
    expect(told.cards!.find((c) => c.type === 'notice')).toMatchObject({ text: "I couldn't check page 1, so have a look at it yourself." });
    expect(told.text).not.toContain('differently');
    const all = setup();
    await tap(all.ctx, { type: 'render_pages' });
    const { text, cards } = at(conv(all.session), -1);
    expect(text).toMatch(/^All 3 pages are drawn\. .*I couldn't check pages 1 to 3, so have a look at them yourself\.$/s);
    expect(JSON.stringify([text, cards])).not.toMatch(/Automatic page check|differently/);
  });

  it('the cover that finishes the book closes with the finished book’s own steps', async () => {
    const { session, ctx } = setup();
    await tap(ctx, { type: 'render_pages' });
    await tap(ctx, { type: 'render_cover' });
    expect(comicDone(session.doc)).toBe(true);
    expect(labels(at(conv(session), -1).nextSteps)).toEqual(expect.arrayContaining(['Read it', FIX_A_PAGE.label]));
  });

  it('a person who sees a share of usage never reads dollars', async () => {
    const { session, ctx } = setup(withSheets(), { caps: GOVERNED });
    let started = '';
    ctx.imagesFake.behave = () => ((started ||= conv(session)[0]?.text ?? ''), undefined);
    await tap(ctx, { type: 'render_pages' });
    expect(started).toMatch(/^I started drawing pages 1 to 3 \(≈[\d.]+% of your usage\)\. You can keep talking\.$/);
    expect(at(conv(session), -1).text).toMatch(/^All 3 pages are drawn\. That took about [\d.]+% of your usage\.$/);
    expect(JSON.stringify(conv(session).map((m) => [m.text, m.suggestions]))).not.toContain('$');
  });

  it('the Director’s reply that started it becomes the result; its receipt, its More and a note to itself stay', async () => {
    const { session, ctx } = setup();
    const receipt: Msg['receipt'] = { items: [{ id: 'line', kind: 'line', text: 'Changed a line on page 1' }] } as never;
    const note: NextStep = { label: 'Send my note', say: 'make the storm louder' };
    const id = await reply(ctx, { type: 'render_pages', pageIds: ['pg_1'] }, `The storm is louder now.\n\n${studioLine('drawing_now', 'balanced', { what: 'page 1', price: '≈ $0.09' })}`, { receipt, more: 'It starts one panel earlier.', nextSteps: [note] });
    const last = at(conv(session), -1);
    expect(last.id).toBe(id);
    expect(last.text).toMatch(/^The storm is louder now\.\n\nPage 1 is drawn\. That cost \$0\.\d\d\.$/);
    expect(last).toMatchObject({ receipt, more: 'It starts one panel earlier.' });
    expect(Date.now() - last.at).toBeLessThan(4_000);
    expect(rendersOf(last)).toHaveLength(1);
  });

  it('a question asked in that reply: the result gets its own message, with the pictures, and the reply keeps its words', async () => {
    const { session, ctx } = setup();
    const question: Card = { type: 'options', id: 'q1', question: 'Which ending?', choices: [{ id: 'a', label: 'Happy' }, { id: 'b', label: 'Sad' }] };
    const id = await reply(ctx, { type: 'render_pages', pageIds: ['pg_1'] }, 'Which ending do you want?', {}, [question]);
    const [, host, result] = conv(session);
    expect(host).toMatchObject({ id, text: 'Which ending do you want?' });
    expect(result.text).toMatch(/^Page 1 is drawn\./);
    expect(rendersOf(result)).toHaveLength(1);
    expect(rendersOf(result)[0].id).not.toBe(rendersOf(host)[0].id);
  });

  it('the person writes while it draws: the result lands below, never above their words, and the reply stays as it was', async () => {
    const { session, ctx } = setup();
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    ctx.imagesFake.behave = async () => (await held, undefined);
    const running = reply(ctx, { type: 'render_pages', pageIds: ['pg_1'] }, 'Page 1 is on its way.');
    await vi.waitFor(() => expect(conv(session).some((m) => m.text === 'Page 1 is on its way.')).toBe(true));
    session.commit([{ op: 'message', msg: { id: 'u_later', role: 'user', text: 'And a dog?', at: Date.now() } }]);
    release();
    await running;
    expect(conv(session).map((m) => m.role)).toEqual(['user', 'assistant', 'user', 'assistant']);
    expect(conv(session)[1].text).toBe('Page 1 is on its way.');
    expect(at(conv(session), -1).text).toMatch(/^Page 1 is drawn\./);
    expect(rendersOf(at(conv(session), -1))[0].targets).toEqual([{ kind: 'page', id: 'pg_1' }]);
  });

  it('a failure gets a message of its own, marked on the picture row, with one plain sentence', async () => {
    const images = fakeImages((req) => (req.prompt.includes('Action 2.1') ? new StudioError('NO_IMAGE', 'No picture came back.', { retryable: false }) : undefined));
    const { session, ctx } = setup(withSheets(), { images });
    await reply(ctx, { type: 'render_pages' }, 'On it.');
    const last = at(conv(session), -1);
    expect(conv(session)).toHaveLength(3);
    expect(last.text).toMatch(/^2 of 3 pages are drawn: pages 1 and 3\. That cost \$0\.\d\d\. Page 2 could not be drawn\. No picture came back\. Tap Try again\.$/);
    expect(rendersOf(last)[0].attention).toEqual([{ pageId: 'pg_2', why: 'failed' }]);
    expect(last.cards!.map((c) => c.type)).toEqual(['renders']);
  });

  it('a failure the reply already told (the run was over before it was written) is told once, on its own pictures', async () => {
    const images = fakeImages(() => new StudioError('NO_IMAGE', 'No picture came back.', { retryable: false }));
    const { session, ctx } = setup(withSheets(), { images });
    const said = 'Page 1 could not be drawn. No picture came back. Tap Try again.';
    await reply(ctx, { type: 'render_pages', pageIds: ['pg_1'] }, `The harbour waits. ${said}`, { nextSteps: [{ label: 'Send my note', say: 'Make it foggy' }] });
    const last = at(conv(session), -1);
    expect(conv(session).map((m) => m.role)).toEqual(['user', 'assistant']);
    expect(last.text).toBe(`The harbour waits. ${said}`);
    expect(last.cards!.map((c) => c.type)).toEqual(['renders']);
    expect(rendersOf(last)[0].attention).toEqual([{ pageId: 'pg_1', why: 'failed' }]);
    // The person's own note is never dropped.
    expect(labels(last.nextSteps)[0]).toBe('Send my note');
  });

  it('a stop in the middle says what was kept; the message that said it started was never wrong', async () => {
    const { session, ctx } = setup();
    let started = '';
    ctx.imagesFake.behave = (_req, i) => {
      started ||= conv(session)[0].text;
      if (i === 0) session.abort.abort();
      return undefined;
    };
    await tap(ctx, { type: 'render_pages' });
    // What a restart in the middle would leave in the chat.
    expect(started).toMatch(/^I started drawing pages 1 to 3 \(≈ \$0\.\d\d\)\. You can keep talking\.$/);
    expect(conv(session)).toHaveLength(1);
    expect(conv(session)[0].text).toMatch(/ of 3 pages (?:is|are) drawn: .* I stopped before /);
  });
});

describe('the pages to look at', () => {
  /** The page check says these pages look different from the plan (a different number of panels). */
  const checkSays = (ns: number[]) =>
    vi.mocked(analyzePageRender).mockImplementation(async ({ page }) => ({
      qc: { score: ns.includes(page.n) ? 0.2 : 0.95, issues: ns.includes(page.n) ? ['Looks off.'] : [], checkedAt: 1 },
      balloons: [],
      model: 'vision-x'
    }) as never);

  it('several in one run: marks on the pictures and one sentence, no card per page', async () => {
    checkSays([1, 3]);
    const { session, ctx } = setup();
    await tap(ctx, { type: 'render_pages' });
    const [m] = conv(session);
    expect(m.text).toMatch(/ Have a look at pages 1 and 3\.$/);
    expect(m.cards!.map((c) => c.type)).toEqual(['renders']);
    expect(rendersOf(m)[0].attention).toEqual([
      { pageId: 'pg_1', why: 'layout' },
      { pageId: 'pg_3', why: 'layout' }
    ]);
  });

  it('one page of the run: its card keeps the fixes, right on the result', async () => {
    checkSays([2]);
    const { session, ctx } = setup();
    await tap(ctx, { type: 'render_pages' });
    const [m] = conv(session);
    expect(m.cards!.map((c) => c.type)).toEqual(['renders', 'notice']);
    expect(m.text).not.toContain('Have a look');
    expect(rendersOf(m)[0].attention).toBeUndefined();
  });

  it('pages in another shape than asked are said once, together', async () => {
    const { session, ctx } = setup();
    ctx.assetsFake.generatedSize = () => ({ w: 2048, h: 2048 });
    await tap(ctx, { type: 'render_pages' });
    const [m] = conv(session);
    expect(m.text).toMatch(/ Pages 1 to 3 came back 1:1 instead of 2:3\. Open one to fit it for free or redraw it\.$/);
    expect(rendersOf(m)[0].attention).toHaveLength(3);
    // A chip could only speak for one of them.
    expect(labels(m.nextSteps).some((l) => /^(?:Fit to|Keep square|Redraw at)/.test(l))).toBe(false);
  });
});

describe('one picture drawn again', () => {
  it('offers Keep it and Try again (priced) first; the comic’s own step waits behind them', async () => {
    const { session, ctx } = setup();
    await tap(ctx, { type: 'render_pages' });
    await tap(ctx, { type: 'render_pages', pageIds: ['pg_2'], force: true });
    const last = at(conv(session), -1);
    expect(last.text).toMatch(/^Page 2 is drawn again\. That cost \$0\.\d\d\.$/);
    expect(labels(last.nextSteps).slice(0, 3)).toEqual(['Keep it', 'Try again', 'Make the cover']);
    expect(isKeepStep(last.nextSteps![0])).toBe(true);
    const again = last.nextSteps![1];
    expect(again).toMatchObject({ action: { type: 'render_pages', pageIds: ['pg_2'], force: true, quotedUsd: again.usd } });
    expect(again.usd).toBeGreaterThan(0);
    // The chat shows two at most, so these two are what the person sees.
    expect(chipPolicy(last.nextSteps!, { voice: 'balanced', cards: [], doc: session.doc, stepOf: (s) => s }).map((s) => s.label)).toEqual(['Keep it', 'Try again']);
    // The price on the chip is the price it runs at.
    const before = ctx.imagesFake.calls.length;
    await tap(ctx, again.action as SpendAction);
    expect(ctx.imagesFake.calls.length).toBe(before + 1);
  });

  it('a character picture drawn again reads by name', async () => {
    const { session, ctx } = setup();
    const id = session.doc.cast[0].id;
    await tap(ctx, { type: 'render_sheets', characterIds: [id], force: true });
    const last = at(conv(session), -1);
    expect(last.text).toMatch(new RegExp(`^The picture of ${session.doc.cast[0].name} is drawn again\\. That cost \\$0\\.\\d\\d\\.$`));
    expect(labels(last.nextSteps).slice(0, 2)).toEqual(['Keep it', 'Try again']);
  });

  it('an edit offers Keep it and Go back (free), never the same edit again over its own result', async () => {
    const { session, ctx } = setup();
    await tap(ctx, { type: 'render_pages' });
    const before = session.doc.pages[0].render.asset!.path;
    await tap(ctx, { type: 'edit_page', pageId: 'pg_1', instruction: 'Add a kite' });
    const last = at(conv(session), -1);
    expect(last.nextSteps![0]).toEqual(KEEP_IT);
    expect(last.nextSteps![1]).toEqual({ label: 'Go back', usd: 0, action: { type: 'restore_render', target: { kind: 'page', id: 'pg_1' }, path: before } });
    expect(labels(last.nextSteps)).not.toContain('Try again');
  });

  it('several redraws at once read as a run, with the comic’s own next step', async () => {
    const { session, ctx } = setup();
    await tap(ctx, { type: 'render_pages' });
    await tap(ctx, { type: 'render_pages', pageIds: ['pg_1', 'pg_2'], force: true });
    expect(labels(at(conv(session), -1).nextSteps)).not.toContain('Keep it');
  });
});

describe('the look run', () => {
  it('asks for one tap, with the cost after it and no other chip in the way of the looks', async () => {
    const { session, ctx } = setup();
    await tap(ctx, { type: 'render_style_options', directions: [{ name: 'Ink', spec: 'Heavy blacks' }, { name: 'Pastel', spec: 'Soft washes' }] });
    const last = at(conv(session), -1);
    expect(last.text).toMatch(/^Here are 2 looks\. Tap the one you like\. That cost \$0\.\d\d\.$/);
    expect(last.cards!.map((c) => c.type)).toEqual(['style_choice']);
  });
});

describe('one approval, one message', () => {
  const targets = (...ids: string[]): RenderTarget[] => ids.map((id) => ({ kind: 'page', id }));
  const ran = (over: Partial<Msg> = {}, card: Partial<Extract<Card, { type: 'renders' }>> = {}): ComicDoc => ({
    ...plannedDoc(),
    conversation: [{ id: 'm1', role: 'assistant', text: 'Page 1 is drawn.', at: 5, runAt: 100, cards: [{ type: 'renders', id: 'r1', targets: targets('pg_1'), label: 'x', since: 3, ...card }], ...over }]
  });

  it('the next step goes on in the last step’s message only while it is newest, went well and asks nothing', () => {
    expect(carriedRun(ran(), 100, targets('pg_2'))).toEqual({ id: 'm1', text: 'Page 1 is drawn.', targets: targets('pg_1'), attention: [], since: 3 });
    expect(carriedRun(ran(), 101, targets('pg_2'))).toBeNull(); // another approval
    expect(carriedRun(ran({ runAt: undefined }), undefined, targets('pg_2'))).toBeNull();
    expect(carriedRun(ran({ nextSteps: [KEEP_IT] }), 100, [])).toBeNull();
    // Chips that only open something never stop the next step; one that spends or says something does.
    const carried = (nextSteps: NextStep[]) => !!carriedRun(ran({ nextSteps }), 100, targets('pg_2'));
    expect(carried([{ label: 'Read it', client: { type: 'open_reader' } }, FIX_A_PAGE, SHARE_IT])).toBe(true);
    expect(carried([{ label: 'Redraw page 1', action: { type: 'render_pages', pageIds: ['pg_1'], force: true }, usd: 0.07 }])).toBe(false);
    expect(carried([FIX_A_PAGE, REVIEW_MY_COMIC])).toBe(false);
    expect(carriedRun(ran({}, { attention: [{ pageId: 'pg_1', why: 'failed' }] }), 100, [])).toBeNull();
    // A page to look at is carried along with its mark.
    expect(carriedRun(ran({}, { attention: [{ pageId: 'pg_1', why: 'layout' }] }), 100, [{ kind: 'cover' }])).toMatchObject({ attention: [{ pageId: 'pg_1', why: 'layout' }] });
    // Character pictures are not kept in the row of the pages.
    expect(carriedRun(ran({}, { targets: [{ kind: 'sheet', id: 'c_maya' }] }), 100, targets('pg_1'))).toMatchObject({ targets: [] });
    const talked = ran();
    talked.conversation.push({ id: 'u1', role: 'user', text: 'wait', at: 6 });
    expect(carriedRun(talked, 100, targets('pg_2'))).toBeNull();
    expect(runMessage(talked, 100)).toBeNull();
  });

  it('a plan’s closing line goes on in that message; after the person wrote, it is a message of its own', async () => {
    const { session, ctx } = setup(ran());
    commitWithMessage(ctx, { confirmed: false, origin: 'job', runAt: 100 }, [], 'That is all.', [], []);
    expect(conv(session)).toHaveLength(1);
    expect(conv(session)[0]).toMatchObject({ id: 'm1', text: 'Page 1 is drawn.\n\nThat is all.', runAt: 100 });
    session.commit([{ op: 'message', msg: { id: 'u1', role: 'user', text: 'and?', at: Date.now() } }]);
    commitWithMessage(ctx, { confirmed: false, origin: 'job', runAt: 100 }, [], 'That is all.', [], []);
    expect(conv(session).map((m) => m.text)).toEqual(['Page 1 is drawn.\n\nThat is all.', 'and?', 'That is all.']);
    // A message with a card (a fresh offer) never hides inside an older one.
    const other = setup(ran());
    commitWithMessage(other.ctx, { confirmed: false, origin: 'job', runAt: 100 }, [], 'Approve the rest.', [{ type: 'notice', id: 'n1', tone: 'warn', text: 'x' }], []);
    expect(conv(other.session)).toHaveLength(2);
  });
});

describe('a finished book says so once', () => {
  const END = 'Your comic is finished. It cost about 29% of your usage in all.';
  it('what each step drew and cost gives way to the closing line', () => {
    expect(
      finishedStory('3 character pictures are drawn. That took about 3.5% of your usage.\n\nAll 12 pages are drawn. That took about 14% of your usage.\n\nThe cover is drawn. That cost $0.07.', END)
    ).toBe(END);
  });

  it('the Director’s words come first, a page to look at last; what came back free or went wrong is kept', () => {
    expect(finishedStory('Here we go!\n\nAll 12 pages are drawn. That cost about $1.10. Have a look at page 7: it came out differently from the plan.', END)).toBe(
      `Here we go!\n\n${END}\n\nHave a look at page 7: it came out differently from the plan.`
    );
    const free = 'Page 2 is back from an earlier version, so it was free.';
    expect(finishedStory(free, END)).toBe(`${free}\n\n${END}`);
    const some = '3 of 4 pages are drawn: pages 1 to 3. Page 4 could not be drawn.';
    expect(finishedStory(some, END)).toBe(`${some}\n\n${END}`);
    expect(finishedStory('No picture could be kept, and the tries were still charged. That cost $0.20.', END)).toContain('That cost $0.20.');
  });
});

describe('afterDrawingSteps', () => {
  const drawn = (doc: ComicDoc): ComicDoc => {
    doc.pages.forEach((p) => (p.render = { ...emptyRender(), status: 'ready', asset: { path: `${p.id}.webp`, source: 'generated', at: 1 } }));
    return doc;
  };
  it('every page drawn: the cover, then Fix a page; with the cover drawn too: Read it, then Fix a page', () => {
    const doc = drawn(plannedDoc());
    expect(labels(afterDrawingSteps(doc, nextStepsFor(doc, { byok: false }))).slice(0, 2)).toEqual(['Make the cover', 'Fix a page']);
    const read: NextStep = { label: 'Read it', client: { type: 'open_reader' } };
    expect(labels(afterDrawingSteps(doc, [{ label: 'Share it', client: { type: 'open_share' } }, read]))).toEqual(['Read it', 'Fix a page', 'Share it']);
    expect(afterDrawingSteps(doc, [])).toEqual([FIX_A_PAGE]);
  });
  it('pages still to draw: the steps stay as they are', () => {
    const doc = plannedDoc();
    const own = nextStepsFor(doc, { byok: false });
    expect(afterDrawingSteps(doc, own)).toEqual(own);
  });
});

describe('resultInReply', () => {
  const card: Card = { type: 'renders', id: 'r1', targets: [], label: 'x' };
  const doc = (over: Partial<Msg> = {}): ComicDoc => ({ ...plannedDoc(), conversation: [{ id: 'm1', role: 'assistant', text: 'Hi.', at: 1, cards: [card], suggestions: ['old'], nextSteps: [KEEP_IT], ...over }] });
  const result = { text: 'Page 1 is drawn.', card, steps: [FIX_A_PAGE], now: 9 };
  it('replaces the chips with the run’s own, and never touches another message', () => {
    expect(resultInReply(doc(), 'r1', result)).toMatchObject({ id: 'm1', at: 9, text: 'Hi.\n\nPage 1 is drawn.', suggestions: ['Fix a page'], nextSteps: [FIX_A_PAGE] });
    expect(resultInReply(doc(), 'other', result)).toBeNull();
    expect(resultInReply({ ...plannedDoc(), conversation: [] }, 'r1', result)).toBeNull();
    const bare = resultInReply(doc(), 'r1', { ...result, steps: [] })!;
    expect(bare.nextSteps).toBeUndefined();
    expect(bare.suggestions).toBeUndefined();
  });
});
