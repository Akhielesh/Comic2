import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_CAPS, type StudioCaps } from '../../../shared/comic/capabilities.js';
import { DEFAULT_FORMAT, createEmptyDoc } from '../../../shared/comic/doc.js';
import { KIDS_FAMILIES } from '../../../shared/comic/composition/family.js';
import { designBriefLines, ORIGINAL_DESIGNS } from '../../../shared/comic/composition/originalDesigns.js';
import { DEFAULT_LETTERING } from '../../../shared/comic/lettering/style.js';
import { planTotalUsd } from '../../../shared/comic/workPlan.js';
import { lengthCard } from './bookShapeTurn.js';
import { goldenBook } from '../../../shared/comic/handmade/__fixtures__/synthStory.js';
import { ADAPT_SOURCE_IDEA, DRAFT_OFFER_IDEA_LIMIT, FROM_SCRATCH_IDEA, acceptsDraftOffer, delegatedIdea, delegatesComic, draftPageCount, runDirectorDraft } from './directorDraft.js';
import { HIDDEN_MESSAGE_TEXT } from './safety/contentPolicy.js';
import { comicTextCapacity } from './generationCapacity.js';
import { pendingUsdOf, runAction, startAction } from './jobs.js';
import { newSession, plannedDoc, scriptedLlm, testContext } from './orchestrator.fakes.js';
import { writePagePlan } from './writer.js';

vi.mock('./writer.js', async (load) => ({ ...(await load<typeof import('./writer.js')>()), writePagePlan: vi.fn() }));

const idea = 'A fox delivers the final letter before the spring flood.';
function setup() {
  const doc = createEmptyDoc('p');
  doc.directorDraft = { status: 'planning', idea };
  doc.settings.confirm = 'never';
  const session = newSession(doc);
  return { session, ctx: testContext(session) };
}
const plan = () => ({ pages: plannedDoc().pages, newCast: [], model: 'test-writer', title: 'The Last Letter' });
beforeEach(() => { vi.mocked(writePagePlan).mockReset().mockResolvedValue(plan()); });

describe('the explicitly requested director draft', () => {
  it.each([
    ['A twenty-four-page graphic novel about a courier.', 24],
    ['Create a comic with thirty two pages.', 32],
    ['Draw a 16-page historical mystery about a storm.', 16]
  ])('uses the requested book length in the normal writer call: %s', async (brief, pages) => {
    const {ctx} = setup();
    await runDirectorDraft(ctx, brief as string);
    expect(vi.mocked(writePagePlan).mock.calls[0][0].doc.format.pageCount).toBe(pages);
  });
  it('stores the complete source, drafts a free look and quotes every planned page and the cover even with confirmations off', async () => {
    const { ctx, session } = setup();
    const script = idea + '\n\n' + 'A long scene. '.repeat(5000);
    const result = await runDirectorDraft(ctx, script);
    expect(session.doc.pages[0].id).toBe(result.pageId);
    expect(session.doc.source.script).toBe(script);
    expect(session.doc.style.presetId).toBeTruthy();
    expect(session.doc.brief.title).not.toBe('Untitled comic');
    expect(session.doc.planStatus).toBe('draft');
    expect(session.doc.conversation.some(msg => msg.text.includes('omitted part of the middle'))).toBe(true);
    // One card with the price of every page and the cover; no gate of its own beside it.
    expect(session.doc.gate ?? null).toBeNull();
    expect(session.doc.workPlan).toMatchObject({ kind: 'book', status: 'proposed' });
    expect(session.doc.workPlan!.steps.map(s => s.kind)).toEqual(['pages', 'cover']);
    expect(session.doc.workPlan!.steps.find(s => s.kind === 'pages')?.count).toBe(session.doc.pages.length);
    expect(planTotalUsd(session.doc.workPlan!.steps)).toBeGreaterThan(0);
    expect(ctx.callsFake.rows).toHaveLength(0);
    await expect(runDirectorDraft(ctx, script)).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(writePagePlan).toHaveBeenCalledTimes(1);
  });

  it('draws the private pages and cover on one approval and refuses a repeat approval', async () => {
    const { ctx, session } = setup();
    await runDirectorDraft(ctx, idea);
    const plan = session.doc.workPlan!;
    expect(ctx.imagesFake.calls).toHaveLength(0);
    await runAction(ctx, { type: 'approve_work_plan', planId: plan.id, quotedUsd: planTotalUsd(plan.steps) }, { confirmed: true });
    expect(session.doc.pages.every(p => p.render.status === 'ready' && p.render.asset)).toBe(true);
    expect(session.doc.cover.render.status).toBe('ready');
    expect(session.doc.publication).toBeFalsy();
    const calls = ctx.imagesFake.calls.length;
    const again = await startAction(ctx, { type: 'approve_work_plan', planId: plan.id, quotedUsd: planTotalUsd(plan.steps) }, { confirmed: true });
    await again.done;
    expect(again.outcome).toMatchObject({ status: 'blocked', code: 'CONFLICT' });
    await ctx.settled();
    expect(ctx.imagesFake.calls).toHaveLength(calls);
  });

  it('recognizes direct delegation and leaves ordinary dialogue and questions in the conversation', () => {
    for (const text of ['U decide', 'A courier finds a second moon. You decide the rest.', 'Take it from here!', 'Make my whole comic for me.']) expect(delegatesComic(text)).toBe(true);
    for (const text of ['Could you decide which pencil to use?', 'A fox asks “you decide”.', 'Show the reader how you choose a brush.', 'You decide the villain only.']) expect(delegatesComic(text)).toBe(false);
  });

  it('runs the production page writer and records its cost without invoking an image provider', async () => {
    const realWriter = await vi.importActual<typeof import('./writer.js')>('./writer.js');
    vi.mocked(writePagePlan).mockImplementation(realWriter.writePagePlan);
    const { session } = setup();
    session.commit([{ op: 'format', patch: { pageCount: 1, panelsPerPage: 2 } }]);
    const panels = ['The fox tests the current.', 'The letter arrives on the far bank.'].map((action, i) => ({
      n: i + 1, size: 'medium', shot: i ? 'close' : 'wide', angle: '', action, castIds: [], placeId: '', mood: '', lines: []
    }));
    const text = JSON.stringify({ pages: [{ n: 1, summary: 'River Mail', turnHook: 'A new letter arrives.', layout: '', panels }], newCast: [] });
    const held: number[] = [];
    const reply = () => {
      held.push(pendingUsdOf(session));
      return { text, costUsd: 0.012 };
    };
    const llm = scriptedLlm({ writer: [reply, reply] });
    const ctx = testContext(session, { llm });
    const result = await runDirectorDraft(ctx, idea);
    expect(session.doc.pages[0].id).toBe(result.pageId);
    expect(session.doc.pages[0].panels.map(panel => panel.action)).toEqual(panels.map(panel => panel.action));
    expect(session.doc.spend.totalUsd).toBeGreaterThan(0);
    expect(held.length).toBeGreaterThan(0);
    expect(held.every(usd => usd > 0)).toBe(true);
    expect(pendingUsdOf(session)).toBe(0);
    expect(ctx.callsFake.rows).toHaveLength(0);
    expect(session.doc.workPlan).toMatchObject({ kind: 'book', status: 'proposed' });
  });

  it('honors the requested book length in both the saved format and the writer input', async () => {
    const { ctx, session } = setup();
    await runDirectorDraft(ctx, 'A two-page comic about a kingfisher.');
    expect(session.doc.format.pageCount).toBe(2);
    expect(vi.mocked(writePagePlan).mock.calls[0][0].doc.format.pageCount).toBe(2);
  });

  it.each([
    ['30-page manga, portrait, right to left', 'Black-and-white manga. Dense ink and screen tones.', 30, 'manga', '2:3', 'rtl', 'bw'],
    ['20-page comic, landscape, left to right', 'Western travel poster. Use ochre and indigo.', 20, 'comic', '3:2', 'ltr', 'color']
  ])('passes the editable gallery format and art direction through to the writer and drawing quote', async (layout, art, pageCount, kind, pageAspect, readingDirection, colorMode) => {
    const { ctx, session } = setup();
    await runDirectorDraft(ctx, `A letter arrives by train.\nFormat: ${layout}.\nArt direction: ${art}`);
    const doc = vi.mocked(writePagePlan).mock.calls[0][0].doc;
    expect(doc.format).toMatchObject({ pageCount, kind, pageAspect, readingDirection, colorMode });
    expect(doc.style.spec).toBe(art);
    // The title is the writer's (its plan names the comic), never the idea's first words.
    expect(session.doc.brief.title).toBe('The Last Letter');
    expect(session.doc.workPlan).toMatchObject({ kind: 'book', status: 'proposed' });
    expect(ctx.imagesFake.calls).toHaveLength(0);
  });

  it('"Start a comic like this" Layout and Page shape lines apply only where composed pages are on for the person', async () => {
    const lines = 'A letter arrives by train.\nLayout: Quiet\nPage shape: 4:5';
    const off = setup();
    await runDirectorDraft(off.ctx, lines);
    const offDoc = vi.mocked(writePagePlan).mock.calls[0][0].doc;
    expect(offDoc.format.layoutFamily).toBeUndefined();
    expect(offDoc.format.pageAspect).toBe(DEFAULT_FORMAT.pageAspect);
    const doc = createEmptyDoc('p');
    doc.directorDraft = { status: 'planning', idea };
    doc.settings.confirm = 'never';
    const session = newSession(doc);
    await runDirectorDraft(testContext(session, { caps: { ...DEFAULT_CAPS, admin: true, composedPages: true } }), lines);
    expect(vi.mocked(writePagePlan).mock.calls[1][0].doc.format).toMatchObject({ layoutFamily: 'quiet', layoutVariety: 'varied', pageAspect: '4:5' });
    // The free layouts are enough: the family and the page shape come, and no page design with them.
    const free = newSession(structuredClone(doc));
    await runDirectorDraft(testContext(free, { caps: { ...DEFAULT_CAPS, composedLayouts: true } }), `${lines}\nDesign: harbor`);
    expect(vi.mocked(writePagePlan).mock.calls[2][0].doc.format).toMatchObject({ layoutFamily: 'quiet', layoutVariety: 'varied', pageAspect: '4:5' });
    expect(free.doc.pageDesign ?? null).toBeNull();
  });

  describe('"Use this page design" (LAY-5): the Design line', () => {
    const composed = (lettering: 'overlay' | 'in_art' = 'overlay', caps: Partial<StudioCaps> = {}) => {
      const doc = createEmptyDoc('p');
      doc.directorDraft = { status: 'planning', idea };
      doc.settings.confirm = 'never';
      doc.format = { ...doc.format, lettering };
      const session = newSession(doc);
      return { session, ctx: testContext(session, { caps: { ...DEFAULT_CAPS, admin: true, composedPages: true, ...caps } }) };
    };
    const writerDoc = () => vi.mocked(writePagePlan).mock.calls.at(-1)![0].doc;

    it('puts the design, its lettering, the words over the art, its family and its page shape on the comic', async () => {
      const { ctx, session } = composed('in_art');
      await runDirectorDraft(ctx, 'A weaver counts her parrots.\nFormat: 20-page comic, portrait, left to right.\nDesign: parrots');
      expect(session.doc.pageDesign).toEqual({ id: 'parrots' });
      expect(writerDoc().pageDesign).toEqual({ id: 'parrots' });
      expect(writerDoc().format).toMatchObject({ lettering: 'overlay', layoutFamily: 'picturebook', layoutVariety: 'steady', pageAspect: '9:16' });
      // Book type: the storybook lettering look comes with it (one batch with the design).
      expect(session.doc.letterStyle?.presetId).toBe('storybook');
      // The line never reaches the story.
      expect(session.doc.brief.premise).not.toMatch(/design/i);
    });

    it('the brief "Use this page design" writes (its Layout line is the book’s family): the book’s own variety comes too', async () => {
      // As the Library writes it (originalLooks.ts): the Format line, then the design, its family and its page shape.
      for (const key of ['harbor', 'margin'] as const) {
        const o = ORIGINAL_DESIGNS[key];
        const { ctx, session } = composed();
        session.commit([{ op: 'format', patch: { layoutFamily: 'editorial', layoutVariety: o.variety === 'steady' ? 'varied' : 'steady' } }]);
        await runDirectorDraft(ctx, `A quiet harbour.\nFormat: 20-page comic, portrait, left to right.\n${designBriefLines(key)}`);
        expect(writerDoc().format, key).toMatchObject({ layoutFamily: o.family, layoutVariety: o.variety, pageAspect: o.aspect });
        expect(session.doc.pageDesign).toEqual({ id: key });
      }
    });

    it('young voices and kids books keep a calm family, whichever line brought the book’s', async () => {
      for (const key of ['harbor', 'glass-hills', 'margin'] as const) {
        const o = ORIGINAL_DESIGNS[key];
        expect(KIDS_FAMILIES).not.toContain(o.family);
        const { ctx, session } = composed('overlay', { youngCreator: true });
        await runDirectorDraft(ctx, `A quiet harbour.\nFormat: 12-page comic, portrait, left to right.\n${designBriefLines(key)}`);
        const format = writerDoc().format;
        expect(KIDS_FAMILIES, key).toContain(format.layoutFamily);
        // The design and its page shape still come: only the family stays calm.
        expect(session.doc.pageDesign).toEqual({ id: key });
        expect(format.pageAspect).toBe(o.aspect);
      }
      // A calm family the comic already wears stays.
      const { ctx, session } = composed('overlay', { youngCreator: true });
      session.commit([{ op: 'format', patch: { layoutFamily: 'quiet', layoutVariety: 'steady' } }]);
      await runDirectorDraft(ctx, `A quiet harbour.\n${designBriefLines('harbor')}`);
      expect(writerDoc().format).toMatchObject({ layoutFamily: 'quiet', layoutVariety: 'steady' });
      // A calm Original's family is the book's for young voices too.
      const fox = composed('overlay', { youngCreator: true });
      await runDirectorDraft(fox.ctx, `A fox.\n${designBriefLines('fox')}`);
      expect(writerDoc().format).toMatchObject({ layoutFamily: ORIGINAL_DESIGNS.fox.family, layoutVariety: ORIGINAL_DESIGNS.fox.variety });
    });

    it('a Layout or Page shape line the idea carries wins over the design’s own', async () => {
      const { ctx } = composed();
      await runDirectorDraft(ctx, 'A shop of hats.\nDesign: hat-shop\nLayout: Cinematic\nPage shape: 4:5');
      expect(writerDoc().pageDesign).toEqual({ id: 'hat-shop' });
      expect(writerDoc().format).toMatchObject({ layoutFamily: 'cinematic', pageAspect: '4:5' });
    });

    it('ignores a word that is not in the catalog, a held book, and the line where composed pages are off', async () => {
      for (const line of ['Design: tide', 'Design: <img src=x>', 'Design: nonsense-words']) {
        const { ctx, session } = composed();
        await runDirectorDraft(ctx, `A quiet harbour.\n${line}`);
        expect(session.doc.pageDesign).toBeUndefined();
        // Never echoed: not in the premise, the replies or the format (the typed idea itself is the person's source).
        const { source: _own, ...rest } = session.doc;
        expect(JSON.stringify(rest)).not.toMatch(/nonsense-words|<img|\btide\b/);
        expect(session.doc.brief.premise).toBe('A quiet harbour.');
      }
      const off = setup();
      await runDirectorDraft(off.ctx, 'A shop of hats.\nDesign: hat-shop');
      expect(off.session.doc.pageDesign?.id).not.toBe('hat-shop');
      expect(writerDoc().format.layoutFamily).toBeUndefined();
    });
  });

  it('preserves an existing title and source and includes the separate direction in the writer input', async () => {
    const { ctx, session } = setup();
    session.commit([{ op: 'brief', patch: { title: 'River Mail' } }, { op: 'source', patch: { script: 'Original script' } }]);
    await runDirectorDraft(ctx, idea, 'SAFETY NOTE: adapt the scene to the account rating.');
    expect(session.doc.brief.title).toBe('River Mail');
    expect(session.doc.source.script).toBe('Original script');
    expect(vi.mocked(writePagePlan).mock.calls[0][0].doc.source.script).toBe('Original script\n\n' + idea);
    expect(vi.mocked(writePagePlan).mock.calls[0][0].instructions).toContain('SAFETY NOTE: adapt the scene to the account rating.');
  });

  it('an own key with no credit: no writer call, one "Not enough credit" card, and the draft stops with the idea kept', async () => {
    const { session } = setup();
    const ctx = Object.assign(testContext(session, { keys: { openrouter: { key: 'sk-or-synthetic-owner', byok: true } } }), {
      credit: {
        ownKeyBalance: async () => ({ provider: 'openrouter' as const, status: 'reported' as const, checkedAt: Date.now(), accountBalances: null, keyQuotaUsd: { limit: 5, remaining: 0, usage: 5 } })
      }
    });
    await expect(runDirectorDraft(ctx, idea)).resolves.toEqual({});
    expect(writePagePlan).not.toHaveBeenCalled();
    expect(session.doc.pages).toHaveLength(0);
    expect(session.doc.gate).toBeFalsy();
    expect(session.doc.workPlan ?? null).toBeNull();
    expect(session.doc.directorDraft).toMatchObject({ status: 'interrupted', idea });
    const cards = session.doc.conversation.flatMap((m) => m.cards || []).filter((c) => c.type === 'credit');
    expect(cards).toEqual([expect.objectContaining({ reason: 'short', payer: 'own_key', what: 'the page plan' })]);
    expect(session.doc.spend.totalUsd).toBe(0);
  });

  it('rejects insufficient positive headroom before a writer call', async () => {
    const { ctx, session } = setup();
    session.commit([{ op: 'settings', patch: { budgetUsd: 0.001 } }]);
    // The bound checked is the whole plan's (its pass and both of the writer's repairs), and the refusal says so.
    await expect(runDirectorDraft(ctx, idea)).rejects.toMatchObject({ code: 'BUDGET_EXCEEDED', userMessage: expect.stringContaining('including the writer’s repairs') });
    expect(writePagePlan).not.toHaveBeenCalled();
    expect(session.doc.pages).toHaveLength(0);
  });

  it('never hands a handmade book whose words are not confirmed to the writer: its story is the child\'s words', async () => {
    const doc = createEmptyDoc('p');
    doc.directorDraft = { status: 'planning', idea };
    doc.settings.confirm = 'never';
    doc.handmade = { ...goldenBook(), status: 'review', text: { spelling: 'as_written', tags: 'keep', words: 0 } };
    const session = newSession(doc);
    const ctx = testContext(session);
    await expect(runDirectorDraft(ctx, 'A dragon who is afraid of the dark.')).rejects.toMatchObject({ code: 'NOT_READY' });
    expect(writePagePlan).not.toHaveBeenCalled();
    expect(session.doc.pages).toHaveLength(0);
    expect(session.doc.source.script ?? '').toBe('');
    expect(session.doc.brief.premise ?? '').toBe('');
    expect(ctx.callsFake.rows).toHaveLength(0);
  });

  it('saves no late draft or quote after a takeover', async () => {
    const { ctx, session } = setup();
    vi.mocked(writePagePlan).mockImplementationOnce(async () => {
      session.abort.abort();
      return plan();
    });
    await expect(runDirectorDraft(ctx, idea)).rejects.toMatchObject({ code: 'CANCELLED' });
    expect(session.doc.pages).toEqual([]);
    expect(session.doc.gate?.status).not.toBe('open');
    expect(session.doc.workPlan ?? null).toBeNull();
    expect(ctx.callsFake.rows).toHaveLength(0);
  });

  it('what the person edits while it plans is kept, and the draft finishes and is quoted', async () => {
    const { ctx, session } = setup();
    vi.mocked(writePagePlan).mockImplementationOnce(async () => {
      session.commit([
        { op: 'pages', pages: [{ ...plannedDoc().pages[0], id: 'pg_mine' }] },
        { op: 'brief', patch: { title: 'My own title', premise: 'The fox refuses to deliver it.' } },
        { op: 'style', patch: { status: 'locked', name: 'My ink', spec: 'my ink' } }
      ]);
      return plan();
    });
    await runDirectorDraft(ctx, idea);
    expect(session.doc.brief).toMatchObject({ title: 'My own title', premise: 'The fox refuses to deliver it.' });
    expect(session.doc.style.name).toBe('My ink');
    expect(session.doc.pages).toHaveLength(plannedDoc().pages.length + 1);
    expect(session.doc.pages.at(-1)!.id).toBe('pg_mine');
    expect(session.doc.workPlan).toMatchObject({ kind: 'book', status: 'proposed' });
    expect(session.doc.workPlan!.steps.find(s => s.kind === 'pages')?.count).toBe(session.doc.pages.length);
    expect(session.doc.conversation.some(m => m.text.includes('You changed the premise while I was writing'))).toBe(true);
    expect(ctx.callsFake.rows).toHaveLength(0);
  });
});

// code-server-delegated-brief / code-recent-you-decide-draft: a chat "you decide" drafts from the story, not the transcript.
describe('a kids book’s draft after its length was offered (KID-3, shape.settled)', () => {
  const YOUNG: StudioCaps = { ...DEFAULT_CAPS, simple: true, youngCreator: true };
  const robot = (offered: boolean) => {
    const doc = createEmptyDoc('p');
    doc.directorDraft = { status: 'planning', idea: 'a comic about a robot' };
    doc.settings.confirm = 'never';
    // The set-up put the robot comic at 4 pages and offered How long; the child tapped 6 (the default format again).
    if (offered) doc.conversation = [{ id: 'm1', role: 'assistant', text: 'Done.', at: 1, cards: [lengthCard({ lengths: [4, 6, 8], pages: 4 }, 6)] }];
    const session = newSession(doc);
    return { session, ctx: testContext(session, { caps: YOUNG }) };
  };

  it('plans the length the child picked and never sets the book up again', async () => {
    const { ctx, session } = robot(true);
    await runDirectorDraft(ctx, 'a comic about a robot');
    expect(vi.mocked(writePagePlan).mock.calls[0][0].doc.format.pageCount).toBe(DEFAULT_FORMAT.pageCount);
    expect(session.doc.letterStyle?.presetId ?? DEFAULT_LETTERING.presetId).toBe(DEFAULT_LETTERING.presetId);
  });

  it('a fresh one still drafts the young creator’s 4-page book', async () => {
    const { ctx } = robot(false);
    await runDirectorDraft(ctx, 'a comic about a robot');
    expect(vi.mocked(writePagePlan).mock.calls[0][0].doc.format.pageCount).toBe(4);
  });
});

describe('the idea a "you decide" in chat drafts from', () => {
  const chat = (...texts: string[]) => texts.map((text, i) => ({ id: `m${i}`, role: i % 2 ? 'assistant' : 'user', text, at: i + 1 }) as const);

  it('keeps the story, drops chit-chat and the delegating words, and never saves the chat as the script or title', async () => {
    const { ctx, session } = setup();
    session.commit([{ op: 'director_draft', draft: { status: 'planning', idea: 'x' } }]);
    const doc = session.doc;
    const conversation = chat('hey there', 'Hi! What should we make?', 'A fox who carries letters across a river', 'Lovely. How long?', 'Her last letter took up two pages');
    const draftDoc = { ...doc, conversation: [...conversation] } as typeof doc;
    const text = 'You decide the rest.';
    expect(delegatesComic(text)).toBe(true);
    const fromChat = delegatedIdea(draftDoc, text);
    expect(fromChat).toBe('A fox who carries letters across a river\n\nHer last letter took up two pages');
    vi.mocked(writePagePlan).mockResolvedValueOnce({ pages: plannedDoc().pages, newCast: [], model: 'w' } as never);
    await runDirectorDraft(ctx, fromChat, undefined, { fromChat: true });
    // The writer named nothing: the comic keeps its own title (never "hey there A fox who carries letters across a").
    expect(session.doc.brief.title).toBe('Untitled comic');
    expect(session.doc.source.script ?? '').toBe('');
    expect(session.doc.brief.premise).toBe('A fox who carries letters across a river Her last letter took up two pages');
    expect(session.doc.brief.premise).not.toMatch(/decide|hey/i);
    // The writer still reads the story (as its input, not as the saved script).
    expect(vi.mocked(writePagePlan).mock.calls[0][0].doc.source.script).toBe(fromChat);
  });

  it('takes the writer\'s title for an untitled comic and keeps the creator\'s own title', async () => {
    const first = setup();
    await runDirectorDraft(first.ctx, idea);
    expect(first.session.doc.brief.title).toBe('The Last Letter');
    // Only an untitled comic asks the writer for a title; a titled one pays for none.
    expect(vi.mocked(writePagePlan).mock.calls[0][0].title).toBe(true);
    const second = setup();
    second.session.commit([{ op: 'brief', patch: { title: 'River Mail' } }]);
    await runDirectorDraft(second.ctx, idea);
    expect(second.session.doc.brief.title).toBe('River Mail');
    expect(vi.mocked(writePagePlan).mock.calls[1][0].title).toBeUndefined();
  });

  it('strips the studio\'s pasted-script and photo notes and questions to the studio', () => {
    const doc = createEmptyDoc('p');
    doc.conversation = chat(
      'Hey! Can you help me make a comic?', 'Of course.',
      'A lighthouse keeper…\n\n[Pasted 4,210 words — saved as the source script. Call save_source (no text) to read it.]', 'Got it.',
      'The keeper befriends a storm.\n\n[Photos assigned: Maya]'
    ) as never;
    expect(delegatedIdea(doc, 'ok you pick')).toBe('The keeper befriends a storm.');
    expect(delegatedIdea(doc, 'A space cat comic, you decide the rest.')).toBe('The keeper befriends a storm.\n\nA space cat comic.');
  });

  it('keeps a story asked of the studio ("Can you make a comic about …?") and drops only questions about the studio', () => {
    const ideaAfter = (first: string) => {
      const doc = createEmptyDoc('p');
      doc.conversation = chat(first, 'Funny or sad?') as never;
      return delegatedIdea(doc, 'you decide');
    };
    expect(ideaAfter('Can you make a comic about a dragon who is afraid of fire?')).toBe('A comic about a dragon who is afraid of fire.');
    expect(ideaAfter('Can you make a comic about a lighthouse keeper who befriends a whale?')).toBe('A comic about a lighthouse keeper who befriends a whale.');
    expect(ideaAfter('Could you write a heist story set in Mumbai with three sisters?')).toBe('A heist story set in Mumbai with three sisters.');
    expect(ideaAfter('What would you do with a story about a robot chef?')).toBe('What would you do with a story about a robot chef?');
    expect(ideaAfter('What if you made the hero a girl?')).toBe('What if you made the hero a girl?');
    expect(ideaAfter('How about you set it in Tokyo?')).toBe('How about you set it in Tokyo?');
    for (const meta of ['Can you help me?', 'Can you make a comic?', 'What can you do?', 'How does this work?', 'Are you there?']) {
      expect(ideaAfter(meta), meta).toBe('');
    }
  });

  it('keeps the creator\'s own words before an attached file\'s note, and skips a hidden message', () => {
    const doc = createEmptyDoc('p');
    doc.conversation = chat(
      HIDDEN_MESSAGE_TEXT, 'Let’s try something else.',
      'Make it an 8 page noir set in Lagos.\n\n[Attached “story.txt” — 3,120 words, saved as the source script. Call save_source (no text) to read it.]', 'Got it.',
      'A fox carries letters.'
    ) as never;
    expect(delegatedIdea(doc, 'you decide')).toBe('Make it an 8 page noir set in Lagos.\n\nA fox carries letters.');
  });

  it('the newest stated length wins, in the offer and in the draft', () => {
    const doc = createEmptyDoc('p');
    doc.conversation = chat('A 4 page comic about a fox', 'Sounds fun!', 'Actually make it 8 pages') as never;
    expect(draftPageCount(doc, delegatedIdea(doc, 'you decide'), 40)).toBe(8);
  });

  it('a short typed yes answers the offer; anything with more in it does not', () => {
    for (const yes of ['yes please', 'Go ahead!', 'sure, draft it', 'ok', 'Yes. Do it', 'let’s go']) expect(acceptsDraftOffer(yes), yes).toBe(true);
    for (const no of ['yes but make it funny', 'no', 'not now', 'A fox carries letters.', '']) expect(acceptsDraftOffer(no), no).toBe(false);
  });

  it('the studio\'s own direction is never saved as the source script, on any path', async () => {
    const { ctx, session } = setup();
    await runDirectorDraft(ctx, FROM_SCRATCH_IDEA);
    expect(session.doc.source.script ?? '').toBe('');
    expect(session.doc.brief.premise ?? '').toBe('');
    expect(vi.mocked(writePagePlan).mock.calls[0][0].doc.source.script).toBe(FROM_SCRATCH_IDEA);
  });

  it('starts with the brief, keeps nothing past the cap, and returns nothing when there is no story', () => {
    const doc = createEmptyDoc('p');
    doc.brief.premise = 'A courier crosses a frozen sea.';
    doc.conversation = chat('x'.repeat(DRAFT_OFFER_IDEA_LIMIT + 50)) as never;
    expect(delegatedIdea(doc, 'U decide').length).toBeLessThanOrEqual(DRAFT_OFFER_IDEA_LIMIT);
    doc.conversation = chat('hi', 'Hello!', 'thanks') as never;
    expect(delegatedIdea(doc, 'U decide')).toBe('A courier crosses a frozen sea.');
    expect(delegatedIdea(createEmptyDoc('q'), 'U decide')).toBe('');
  });

  it('a draft offered on a saved script adapts it and never makes the direction the premise', async () => {
    const { ctx, session } = setup();
    session.commit([{ op: 'source', patch: { script: 'PAGE 1. The keeper lights the lamp.' } }]);
    await runDirectorDraft(ctx, ADAPT_SOURCE_IDEA, undefined, { fromChat: true });
    expect(session.doc.source.script).toBe('PAGE 1. The keeper lights the lamp.');
    expect(session.doc.brief.premise ?? '').toBe('');
    expect(vi.mocked(writePagePlan).mock.calls[0][0].doc.source.script).toBe('PAGE 1. The keeper lights the lamp.\n\n' + ADAPT_SOURCE_IDEA);
  });
});

// codex-asks-02: picking a second Original's look drafts that look (the last look line wins).
describe('the look a draft uses', () => {
  it('drafts the last Original picked, not the first', async () => {
    const { ctx, session } = setup();
    const brief = [
      'A letter arrives by train.',
      'Format: 30-page manga, portrait, right to left.',
      'Art direction: Black-and-white manga. Dense ink and screen tones.',
      'Format: 20-page comic, landscape, left to right.',
      'Art direction: Western travel poster. Use ochre and indigo.'
    ].join('\n');
    expect(draftPageCount(session.doc, brief, 40)).toBe(20);
    await runDirectorDraft(ctx, brief);
    const doc = vi.mocked(writePagePlan).mock.calls[0][0].doc;
    expect(doc.format).toMatchObject({ pageCount: 20, kind: 'comic', pageAspect: '3:2', readingDirection: 'ltr', colorMode: 'color' });
    expect(doc.style.spec).toBe('Western travel poster. Use ochre and indigo.');
  });
});

// STY-2: a draft for a comic the person's drawings lead (style-from-drawings.md § What I learned).
describe('a draft led by the person’s drawings', () => {
  const ON: StudioCaps = { ...DEFAULT_CAPS, styleSamples: true };
  const DRAWING = 'u/user-1/p/p/img/d1.png';
  const led = () => {
    const doc = createEmptyDoc('p');
    doc.directorDraft = { status: 'planning', idea };
    doc.settings.confirm = 'never';
    doc.style = { ...doc.style, refs: [{ path: DRAWING, source: 'upload', at: 1, w: 384, h: 512, photo: false, addedBy: 'user' }] };
    return doc;
  };

  it('a spend budget the read would cross refuses the draft and says why, with its idea kept: the writer never plans without the read', async () => {
    const doc = led();
    doc.settings.budgetUsd = 0.000001;
    const session = newSession(doc);
    const ctx = testContext(session, { caps: ON });
    await expect(runDirectorDraft(ctx, idea)).rejects.toMatchObject({ code: 'BUDGET_EXCEEDED', userMessage: expect.stringContaining('Studying your drawings first would go over the budget') });
    expect(writePagePlan).not.toHaveBeenCalled();
    expect(session.doc.pages).toHaveLength(0);
    expect(session.doc.gate).toBeFalsy();
    expect(session.doc.workPlan ?? null).toBeNull();
    expect(session.doc.directorDraft).toMatchObject({ status: 'interrupted', idea });
    expect(session.doc.spend.totalUsd).toBe(0);
  });

  it('a comic started to be led by drawings that never came gets a look picked, not a draft with none', async () => {
    const doc = createEmptyDoc('p');
    doc.directorDraft = { status: 'planning', idea };
    doc.settings.confirm = 'never';
    doc.style = { ...doc.style, lead: 'samples', strength: 'exact', status: 'drafted' };
    const session = newSession(doc);
    const ctx = testContext(session, { caps: ON });
    await runDirectorDraft(ctx, idea);
    expect(session.doc.style.lead).toBeUndefined();
    expect(session.doc.style.presetId).toBeTruthy();
    expect(vi.mocked(writePagePlan).mock.calls[0][0].doc.style.lead).toBeUndefined();
  });
});

// code-server-draft-deadline: the writer stops on the draft's deadline (the turn) as well as on Stop (the session).
describe('the writer signal of a draft', () => {
  for (const which of ['turn', 'session'] as const) {
    it(`aborts when the ${which} stops, so a queued writer call leaves the queue at once`, async () => {
      const doc = createEmptyDoc('p');
      doc.directorDraft = { status: 'planning', idea };
      doc.settings.confirm = 'never';
      const session = newSession(doc);
      const turn = new AbortController();
      const ctx = testContext(session, { signal: turn.signal });
      let seen: AbortSignal | undefined;
      vi.mocked(writePagePlan).mockImplementationOnce(async (args) => {
        seen = args.signal;
        expect(seen?.aborted).toBe(false);
        if (which === 'turn') turn.abort();
        else session.abort.abort();
        expect(seen?.aborted).toBe(true);
        throw new Error('stopped');
      });
      await expect(runDirectorDraft(ctx, idea)).rejects.toBeTruthy();
      expect(seen?.aborted).toBe(true);
    });
  }
});

// code-server-draft-deadline, end to end: the draft's own writer call, queued behind this creator's other text calls,
// leaves the text queue the moment the deadline aborts the turn. Nothing is reserved and no model is called. (Through
// the real writer and billedLlm: the signal planPages passes must be the one comicTextCapacity waits on.)
describe('a queued writer call of a draft at its deadline', () => {
  it('leaves the text queue at once when the turn aborts, with no reserve and no model call', async () => {
    const realWriter = await vi.importActual<typeof import('./writer.js')>('./writer.js');
    vi.mocked(writePagePlan).mockImplementation(realWriter.writePagePlan);
    const doc = createEmptyDoc('p');
    doc.directorDraft = { status: 'planning', idea };
    doc.settings.confirm = 'never';
    const session = newSession(doc);
    const turn = new AbortController();
    const llm = scriptedLlm();
    const ctx = testContext(session, { signal: turn.signal, llm });
    // Fill this creator's text slots with calls that hold until the end of the test.
    let releaseHeld!: () => void;
    const hold = new Promise<void>((resolve) => (releaseHeld = resolve));
    const held = Array.from({ length: 6 }, () => comicTextCapacity.run(ctx.userId, undefined, () => hold));
    const run = comicTextCapacity.run.bind(comicTextCapacity);
    let queued!: () => void;
    const writerQueued = new Promise<void>((resolve) => (queued = resolve));
    const spy = vi.spyOn(comicTextCapacity, 'run').mockImplementation((creator, signal, work, options) => {
      queued();
      return run(creator, signal, work, options);
    });
    try {
      const draft = runDirectorDraft(ctx, idea).then(() => 'finished', (err: unknown) => err);
      await writerQueued;
      turn.abort();
      const outcome = await Promise.race([draft, new Promise((resolve) => setTimeout(() => resolve('still queued'), 1_000))]);
      expect(outcome).toMatchObject({ code: 'CANCELLED' });
      expect(llm.calls).toHaveLength(0);
      expect(ctx.billingFake.reserves).toHaveLength(0);
      expect(pendingUsdOf(session)).toBe(0);
    } finally {
      spy.mockRestore();
      releaseHeld();
      await Promise.all(held);
    }
  });
});
