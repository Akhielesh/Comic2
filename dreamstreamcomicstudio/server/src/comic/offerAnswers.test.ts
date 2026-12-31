// @vitest-environment node
// What a person says beside an open book offer (docs/features/simple-creation.md § One offer): a yes right after a question
// answers the question, in any language; a paused or running book answers what was asked; a look set anywhere is the answer
// to the looks the chat holds; what was asked to choose from is never left out beside the Book card. Fakes only.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_CAPS, type StudioCaps } from '../../../shared/comic/capabilities.js';
import { createEmptyDoc, emptyRender, type ComicDoc, type WorkPlan, type WorkPlanCard } from '../../../shared/comic/doc.js';
import { applyOps, type DocOp } from '../../../shared/comic/ops.js';
import { comicStage } from '../../../shared/comic/stage.js';
import { withLookAnswered } from '../../../shared/comic/style/ops.js';
import { getStylePreset } from '../../../shared/comic/stylePresets.js';
import { offerOpen, offerWaits } from '../../../shared/comic/workPlan.js';
import { runDirectorTurn } from './director.js';
import { offerDirectorDraftBook, startAction } from './jobs.js';
import { newSession, plannedDoc, scriptedLlm, testContext, type ScriptStep, type TestContext } from './orchestrator.fakes.js';
import { answerWithBook, proposeWorkPlan } from './workPlan.js';

const SIMPLE: StudioCaps = { ...DEFAULT_CAPS, simple: true };
const call = (name: string, args: unknown, i = 0): ScriptStep => ({ text: '', toolCalls: [{ id: `t${i}`, name, arguments: JSON.stringify(args) }] });
const idea = (): ComicDoc => {
  const d = createEmptyDoc('offer_answers', 'The Whistling Whale', 1);
  d.brief = { ...d.brief, premise: 'A whale who cannot sing learns to whistle from a kettle.' };
  d.format = { ...d.format, pageCount: 6 };
  d.style = { ...d.style, status: 'drafted', presetId: 'ligne-claire', name: 'Ligne claire', spec: 'Even outlines, flat colours.' };
  d.cast = [{ id: 'c_wim', name: 'Wim', tier: 'lead', look: { summary: 'A round blue whale' }, refs: [], sheet: emptyRender() }];
  return d;
};
async function offered(ctx: TestContext): Promise<WorkPlan> {
  const out = await proposeWorkPlan(ctx, 'book', { origin: 'job' });
  if (!out.ok) throw new Error(out.reason);
  return out.plan;
}
const last = (doc: ComicDoc) => doc.conversation.at(-1)!;
const openCards = (doc: ComicDoc) => doc.conversation.flatMap((m) => m.cards || []).filter((c): c is WorkPlanCard => c.type === 'work_plan' && !c.closed);
const says = (doc: ComicDoc, text: string): DocOp[] => [
  { op: 'message', msg: { id: `u${doc.conversation.length}`, role: 'user', text: 'and then?', at: 5 } },
  { op: 'message', msg: { id: `a${doc.conversation.length}`, role: 'assistant', text, at: 6 } }
];

beforeEach(() => {
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('a yes answers what was asked', () => {
  it.each([
    ['Shall I draw Wim’s picture first, on its own?', 'yes, draw it'],
    ['Shall I make it ten pages?', 'yes make it'],
    ['¿Quieres que la ballena sea azul?', 'ok'],
    ['クジラは青でいいですか？', 'ok'],
    ['想让鲸鱼是蓝色的吗？', 'ok'],
    ['هل تريد الحوت أزرق؟', 'ok'],
    // Thai marks no question: a bare yes is the card's only under the reply that carries it.
    ['ปลาวาฬเป็นสีฟ้าดีไหมคะ', 'ok']
  ])('%s · %s goes to the Director', async (question, answer) => {
    const session = newSession(idea());
    const ctx = testContext(session, { caps: SIMPLE });
    await offered(ctx);
    session.commit(says(session.doc, question));
    expect(await answerWithBook(ctx, answer)).toBe(false);
    expect(offerOpen(session.doc)).toBe(true);
  });

  it('right under the card a bare yes is about the card, and so are its own words after any other reply', async () => {
    const session = newSession(idea());
    const ctx = testContext(session, { caps: SIMPLE });
    await offered(ctx);
    expect(await answerWithBook(ctx, 'yes')).toBe(true);
    session.commit(says(session.doc, 'I made the kettle older.'));
    expect(await answerWithBook(ctx, 'draw everything')).toBe(true);
    expect(session.doc.spend.entries).toEqual([]);
  });
});

describe('a book that is paused or being made', () => {
  const stopped = async (status: 'paused' | 'running', extra: Parameters<typeof testContext>[1] = {}) => {
    const session = newSession(plannedDoc());
    const ctx = testContext(session, { caps: SIMPLE, ...extra });
    const plan = await offered(ctx);
    session.commit([{ op: 'work_plan', plan: { ...session.doc.workPlan!, status, approvedAt: 2, ...(status === 'paused' ? { stop: { reason: 'checkpoint' as const, at: 3 } } : {}) } }]);
    return { session, ctx, plan };
  };

  it('"draw everything" on a paused book brings a fresh card with today’s price, and nothing is spent', async () => {
    const { session, ctx, plan } = await stopped('paused', { llm: scriptedLlm({ director: [call('propose_work_plan', { kind: 'book' }), { text: 'Here is your book.' }] }) });
    if (!(await answerWithBook(ctx, 'draw everything'))) await runDirectorTurn(ctx, { text: 'draw everything', attachments: [] });
    await ctx.settled();
    expect(offerOpen(session.doc)).toBe(true);
    expect(session.doc.workPlan!.id).not.toBe(plan.id);
    expect(openCards(session.doc).map((c) => c.planId)).toEqual([session.doc.workPlan!.id]);
    // The reply itself is all that was used.
    expect(session.doc.spend.entries.filter((e) => e.kind !== 'chat')).toEqual([]);
  });

  it('"take it from here" while it is being made says so; on a paused one the card comes', async () => {
    const running = await stopped('running');
    await offerDirectorDraftBook(running.ctx, () => undefined);
    await running.ctx.settled();
    expect(last(running.session.doc).text).toBe('Your comic is being made. I will tell you when it is done.');
    expect(running.session.doc.workPlan!.id).toBe(running.plan.id);
    const paused = await stopped('paused');
    await offerDirectorDraftBook(paused.ctx, () => undefined);
    await paused.ctx.settled();
    expect(offerOpen(paused.session.doc)).toBe(true);
  });
});

describe('a look set anywhere answers the looks in the chat', () => {
  const waiting = async (doc: ComicDoc, card: Record<string, unknown>) => {
    const session = newSession(doc);
    const ctx = testContext(session, { caps: SIMPLE });
    await offered(ctx);
    session.commit([
      { op: 'message', msg: { id: 'u_l', role: 'user', text: 'show me looks', at: 5 } },
      { op: 'message', msg: { id: 'a_l', role: 'assistant', text: 'Here are some.', at: 6, cards: [card as never] } }
    ]);
    expect(offerWaits(session.doc)).toBe('looks');
    return { session, ctx };
  };
  const presets = { type: 'style_presets', id: 'sp', presetIds: ['noir-ink', 'ligne-claire'] };
  const lookOps = (id: string): DocOp[] => {
    const p = getStylePreset(id)!;
    return [{ op: 'style', patch: { status: 'drafted', presetId: p.id, name: p.name, spec: p.spec } }];
  };

  it('the Look tab: the card in the chat stops asking and the Book card is back in the same change', async () => {
    const { session, ctx } = await waiting(idea(), presets);
    await startAction(ctx, { type: 'patch', ops: lookOps('noir-ink') }, { confirmed: true, origin: 'user' });
    expect(session.doc.style.presetId).toBe('noir-ink');
    expect(offerWaits(session.doc)).toBeNull();
    expect(session.doc.conversation.find((m) => m.id === 'a_l')!.cards![0]).toMatchObject({ picked: 'noir-ink' });
    expect(comicStage(session.doc).next.key).toBe('review_work_plan');
  });

  const drawnLooks = (): ComicDoc => {
    const d = plannedDoc();
    d.style = { ...d.style, chosen: false, options: [1, 2].map((n) => ({ id: `o${n}`, name: `Look ${n}`, spec: 's', render: { ...emptyRender(), status: 'ready' as const, asset: { path: `l${n}.webp`, source: 'generated' as const, at: 1 } } })) };
    return d;
  };

  it('looks that were drawn stop waiting too; an Undo that puts "not chosen" back is kept as it says', () => {
    const doc = { ...drawnLooks(), conversation: [] } as ComicDoc;
    expect(applyOps(doc, withLookAnswered(doc, lookOps('noir-ink'))).style.chosen).toBe(true);
    const undo: DocOp[] = [{ op: 'style', patch: { presetId: 'ligne-claire', spec: 'x', chosen: false } }];
    expect(withLookAnswered(doc, undo)).toEqual(undo);
  });

  it('the person’s own drawings leading are an answer; a change that sets no look adds nothing', () => {
    const doc = { ...drawnLooks(), conversation: [] } as ComicDoc;
    expect(withLookAnswered(doc, [{ op: 'style_lead', lead: 'samples' } as DocOp])).toContainEqual({ op: 'style', patch: { chosen: true } });
    const other: DocOp[] = [{ op: 'brief', patch: { title: 'New name' } }];
    expect(withLookAnswered(doc, other)).toEqual(other);
  });
});
