// "Needs you" in one place (notify SPEC §5.1): an open approval gate first; then a question in any assistant message
// since the person's last message (an open options card with choices, an unresolved conflict, a publish confirm, a
// model-outage choice); then the page plan waiting for its OK (nothing drawing); then looks drawn and waiting to be
// picked. It reads no price and returns no text.
import { describe, expect, it } from 'vitest';
import { anyRenderBusy, needsYouOf } from './attention';
import { stageFacts } from './stage';
import { createEmptyDoc, emptyRender, type Card, type ComicDoc, type Gate, type Msg, type Page, type RenderState } from './doc';

const NOW = 1_760_000_000_000;
const ready = (path: string): RenderState => ({ status: 'ready', history: [], asset: { path, source: 'generated', at: NOW } });
const page = (id: string, n: number, render: RenderState = emptyRender()): Page => ({
  id,
  n,
  summary: `Page ${n}`,
  layout: 'One wide panel.',
  panels: [{ id: `${id}_p1`, n: 1, size: 'wide', shot: 'wide', action: 'A street', castIds: [], lines: [] }],
  render,
  balloons: []
});
const msg = (id: string, role: Msg['role'], cards?: Card[]): Msg => ({ id, role, text: role === 'user' ? 'Hi' : 'Here you go.', at: NOW, ...(cards ? { cards } : {}) });
const options = (id: string, answered?: string[]): Card => ({
  type: 'options',
  id,
  question: 'Which ending?',
  choices: [
    { id: 'a', label: 'Happy' },
    { id: 'b', label: 'Sad' }
  ],
  ...(answered ? { answered } : {})
});
const gate = (status: Gate['status'] = 'open'): Gate => ({
  id: 'g1',
  action: { type: 'render_pages', pageIds: ['pg_1'] } as Gate['action'],
  title: 'Draw 3 pages',
  summary: 'Three pages',
  estimateUsd: 0.42,
  imageCount: 3,
  model: 'm',
  createdAt: NOW,
  status,
  reason: 'first_render'
});
const doc = (over: Partial<ComicDoc> = {}): ComicDoc => ({ ...createEmptyDoc('p1', 'Spice Market', NOW), ...over });

describe('needsYouOf', () => {
  it('nothing waits on an empty or missing doc', () => {
    expect(needsYouOf(null)).toBeNull();
    expect(needsYouOf(undefined)).toBeNull();
    expect(needsYouOf(doc())).toBeNull();
  });

  it('an open gate wins, with its picture count (never its price)', () => {
    const d = doc({
      gate: gate(),
      conversation: [msg('u1', 'user'), msg('a1', 'assistant', [{ type: 'gate', id: 'cg', gateId: 'g1' }, options('o1')])]
    });
    const n = needsYouOf(d);
    expect(n).toEqual({ why: 'approval', key: 'gate:g1', imageCount: 3 });
    expect(JSON.stringify(n)).not.toContain('0.42');
    expect(needsYouOf(doc({ gate: gate('approved') }))).toBeNull();
  });

  it('an open options card with choices is a question; answered or without choices it is not', () => {
    expect(needsYouOf(doc({ conversation: [msg('u1', 'user'), msg('a1', 'assistant', [options('o1')])] }))).toEqual({ why: 'question', key: 'card:a1:o1' });
    expect(needsYouOf(doc({ conversation: [msg('u1', 'user'), msg('a1', 'assistant', [options('o1', ['a'])])] }))).toBeNull();
    const noChoices: Card = { type: 'options', id: 'o2', question: 'Anything else?', choices: [] };
    expect(needsYouOf(doc({ conversation: [msg('u1', 'user'), msg('a1', 'assistant', [noChoices])] }))).toBeNull();
  });

  it('a question the agent has since moved on from no longer counts: the card has settled (options go once moved on)', () => {
    const later = { ...msg('a2', 'assistant'), at: NOW + 1000 };
    const d = doc({ conversation: [msg('u1', 'user'), msg('a1', 'assistant', [options('o1')]), later] });
    expect(needsYouOf(d)).toBeNull();
  });

  it('a question still counts when the only later message comes from work that was already running when it was asked', () => {
    const background = { ...msg('a2', 'assistant'), at: NOW + 1000, runAt: NOW - 5000 };
    const d = doc({ conversation: [msg('u1', 'user'), msg('a1', 'assistant', [options('o1')]), background] });
    expect(needsYouOf(d)).toEqual({ why: 'question', key: 'card:a1:o1' });
  });

  it('a card the person moved past (a later message of theirs) does not', () => {
    const d = doc({ conversation: [msg('a1', 'assistant', [options('o1')]), msg('u2', 'user'), msg('a2', 'assistant')] });
    expect(needsYouOf(d)).toBeNull();
  });

  it('an unresolved conflict card, a publish confirm and a model-outage choice are questions', () => {
    const conflict: Card = { type: 'conflict', id: 'cf', items: [{ id: 'i1', target: { kind: 'page', pageId: 'pg_1' }, mine: 'x', theirs: 'y' }] } as unknown as Card;
    expect(needsYouOf(doc({ conversation: [msg('u1', 'user'), msg('a1', 'assistant', [conflict])] }))).toEqual({ why: 'question', key: 'card:a1:cf' });
    const publish: Card = { type: 'publish', id: 'pb', mode: 'publish', status: 'pending' };
    expect(needsYouOf(doc({ conversation: [msg('u1', 'user'), msg('a1', 'assistant', [publish])] }))).toEqual({ why: 'question', key: 'card:a1:pb' });
    const done: Card = { type: 'publish', id: 'pb', mode: 'publish', status: 'done' };
    expect(needsYouOf(doc({ conversation: [msg('u1', 'user'), msg('a1', 'assistant', [done])] }))).toBeNull();
    const outage: Card = { type: 'model_outage', id: 'mo', modelId: 'm', options: [] };
    expect(needsYouOf(doc({ conversation: [msg('u1', 'user'), msg('a1', 'assistant', [outage])] }))).toEqual({ why: 'question', key: 'card:a1:mo' });
    // dr-resume: a waiting (or started) "Wait and retry" waits on the model, not the person — even after they moved on,
    // when the waiting card stays live; one that did not start asks again.
    const withWait = (state: string): Card => ({ ...outage, blockedAction: { type: 'render_cover' }, wait: { state, runAt: 1 } }) as unknown as Card;
    for (const state of ['waiting', 'started']) {
      expect(needsYouOf(doc({ conversation: [msg('u1', 'user'), msg('a1', 'assistant', [withWait(state)])] })), state).toBeNull();
      expect(needsYouOf(doc({ conversation: [msg('u1', 'user'), msg('a1', 'assistant', [withWait(state)]), msg('u2', 'user')] })), state).toBeNull();
    }
    expect(needsYouOf(doc({ conversation: [msg('u1', 'user'), msg('a1', 'assistant', [withWait('refused')])] }))).toEqual({ why: 'question', key: 'card:a1:mo' });
  });

  it('an unanswered draft offer waits on the person (the stage strip says "answer the Director"); an answered one does not', () => {
    const offer = (answer?: 'draft' | 'not_now'): Card => ({ type: 'draft_offer', id: 'do', idea: 'A fox carries letters.', ...(answer ? { answer } : {}) });
    const open = doc({ conversation: [msg('u1', 'user'), msg('a1', 'assistant', [offer()])] });
    expect(needsYouOf(open)).toEqual({ why: 'question', key: 'card:a1:do' });
    expect(stageFacts(open).next).toBe('answer_director');
    expect(needsYouOf(doc({ conversation: [msg('u1', 'user'), msg('a1', 'assistant', [offer('not_now')])] }))).toBeNull();
    expect(needsYouOf(doc({ conversation: [msg('u1', 'user'), msg('a1', 'assistant', [offer()]), msg('u2', 'user')] }))).toBeNull();
  });

  it('an unanswered draft offer asks nothing once a draft is under way (planning, paused, a plan made)', () => {
    // Started from the Drafting mode sheet while the offer was still open: the strip follows the draft, and so does this.
    const offer: Card = { type: 'draft_offer', id: 'do', idea: 'A fox carries letters.' };
    const conversation = [msg('u1', 'user'), msg('a1', 'assistant', [offer])];
    const idea = 'A fox carries letters.';
    const planning = doc({ conversation, directorDraft: { status: 'planning', idea, startedAt: NOW } });
    expect(needsYouOf(planning)).toBeNull();
    expect(stageFacts(planning).next).toBe('follow_planning');
    const paused = doc({ conversation, directorDraft: { status: 'interrupted', idea } });
    expect(needsYouOf(paused)).toBeNull();
    expect(stageFacts(paused).next).toBe('resume_draft');
    expect(needsYouOf(doc({ conversation, directorDraft: { status: 'review', idea } }))).toBeNull();
    expect(needsYouOf(doc({ conversation, planStatus: 'draft', pages: [page('pg_1', 1)] }))?.why).not.toBe('question');
    // A saved brief (ready) or a hands-on comic still waits on the offer.
    expect(needsYouOf(doc({ conversation, directorDraft: { status: 'ready', idea } }))).toEqual({ why: 'question', key: 'card:a1:do' });
    expect(needsYouOf(doc({ conversation, directorDraft: { status: 'hands_on', idea } }))).toEqual({ why: 'question', key: 'card:a1:do' });
  });

  it('a credit card (a run stopped on an empty key, a step that did not fit) waits on the person until they move past it', () => {
    // Its own reason: it waits on a top-up or a key switch, not on an answer to the Director.
    const stopped: Card = { type: 'credit', id: 'cr', reason: 'stopped', payer: 'own_key', provider: 'openrouter', drawn: 2, notStarted: 4 };
    expect(needsYouOf(doc({ conversation: [msg('u1', 'user'), msg('a1', 'assistant', [stopped])] }))).toEqual({ why: 'credit', key: 'card:a1:cr' });
    const short: Card = { type: 'credit', id: 'cs', reason: 'short', payer: 'allowance', leftPct: 0.5, needPct: 4 };
    expect(needsYouOf(doc({ conversation: [msg('u1', 'user'), msg('a1', 'assistant', [short])] }))).toEqual({ why: 'credit', key: 'card:a1:cs' });
    // Moved past (a later message of theirs): nothing waits.
    expect(needsYouOf(doc({ conversation: [msg('a1', 'assistant', [stopped]), msg('u2', 'user'), msg('a2', 'assistant')] }))).toBeNull();
  });

  it('the page plan waiting for its OK; not while a render runs, not once approved, not without pages', () => {
    const conv = [msg('u1', 'user'), msg('a1', 'assistant', [{ type: 'plan', id: 'pl' }])];
    expect(needsYouOf(doc({ planStatus: 'draft', pages: [page('pg_1', 1)], conversation: conv }))).toEqual({ why: 'plan', key: 'plan:a1:pl' });
    expect(needsYouOf(doc({ planStatus: 'draft', pages: [page('pg_1', 1, { ...emptyRender(), status: 'rendering' })], conversation: conv }))).toBeNull();
    expect(needsYouOf(doc({ planStatus: 'approved', pages: [page('pg_1', 1)], conversation: conv }))).toBeNull();
    expect(needsYouOf(doc({ planStatus: 'draft', pages: [], conversation: conv }))).toBeNull();
    // A breakdown card counts too, unless it is a gate's own breakdown.
    const bd = [msg('u1', 'user'), msg('a1', 'assistant', [{ type: 'breakdown', id: 'bd' }])];
    expect(needsYouOf(doc({ planStatus: 'draft', pages: [page('pg_1', 1)], conversation: bd }))).toEqual({ why: 'plan', key: 'plan:a1:bd' });
    const gated = [msg('u1', 'user'), msg('a1', 'assistant', [{ type: 'breakdown', id: 'bd', gateId: 'gx' }])];
    expect(needsYouOf(doc({ planStatus: 'draft', pages: [page('pg_1', 1)], conversation: gated }))).toBeNull();
  });

  it('looks drawn and waiting to be picked; a locked style or nothing drawn is not', () => {
    const conv = [msg('u1', 'user'), msg('a1', 'assistant', [{ type: 'style_choice', id: 'sc' }])];
    const options2 = [
      { id: 'so1', name: 'Ink', spec: 'Ink', render: ready('u/so1.webp') },
      { id: 'so2', name: 'Pastel', spec: 'Pastel', render: { ...emptyRender(), status: 'rendering' as const } }
    ];
    const base = createEmptyDoc('p1', 'Spice Market', NOW);
    expect(needsYouOf(doc({ style: { ...base.style, status: 'drafted', options: options2 }, conversation: conv }))).toEqual({ why: 'style', key: 'style:a1:sc' });
    expect(needsYouOf(doc({ style: { ...base.style, status: 'locked', options: options2 }, conversation: conv }))).toBeNull();
    expect(needsYouOf(doc({ style: { ...base.style, status: 'drafted', options: [options2[1]] }, conversation: conv }))).toBeNull();
    const presets = [msg('u1', 'user'), msg('a1', 'assistant', [{ type: 'style_presets', id: 'sp', presetIds: ['noir-ink'] }])];
    expect(needsYouOf(doc({ conversation: presets }))).toEqual({ why: 'style', key: 'style:a1:sp' });
    const picked = [msg('u1', 'user'), msg('a1', 'assistant', [{ type: 'style_presets', id: 'sp', presetIds: ['noir-ink'], picked: 'noir-ink' }])];
    expect(needsYouOf(doc({ conversation: picked }))).toBeNull();
  });

  it('a handmade book’s storyboard waits for its OK like a page plan (reviewed on the Book bench), until drawing starts', () => {
    const conv = [msg('u1', 'user'), msg('a1', 'assistant', [{ type: 'handmade_plan', id: 'hp', pages: 1, words: 12 }])];
    expect(needsYouOf(doc({ planStatus: 'draft', pages: [page('pg_1', 1)], conversation: conv }))).toEqual({ why: 'plan', key: 'plan:a1:hp' });
    expect(needsYouOf(doc({ planStatus: 'draft', pages: [page('pg_1', 1, { ...emptyRender(), status: 'rendering' })], conversation: conv }))).toBeNull();
    expect(needsYouOf(doc({ planStatus: 'approved', pages: [page('pg_1', 1, ready('u/p/pages/1.webp'))], conversation: conv }))).toBeNull();
    // Its drawing offered (page 1 first, the bench's Draw step): the storyboard no longer waits.
    const book = { v: 1 as const, status: 'planned' as const, photos: [], order: [], share: { hideByline: true }, pilot: { pageId: 'pg_1' } };
    expect(needsYouOf(doc({ planStatus: 'draft', pages: [page('pg_1', 1)], conversation: conv, handmade: book }))).toBeNull();
    // A newer storyboard replaces it: only the newest one waits.
    const twice = [...conv, msg('u2', 'user'), msg('a2', 'assistant', [{ type: 'handmade_plan', id: 'hp2', pages: 1, words: 12 }])];
    expect(needsYouOf(doc({ planStatus: 'draft', pages: [page('pg_1', 1)], conversation: twice }))).toEqual({ why: 'plan', key: 'plan:a2:hp2' });
  });

  it('a plan of work waits for its one Approve; a running or paused one does not ask', () => {
    const steps = [
      { id: 's1', kind: 'plan' as const, label: 'Plan 4 pages', count: 4, usd: 0.02, status: 'todo' as const },
      { id: 's2', kind: 'pages' as const, label: 'Draw 4 pages', count: 4, usd: 0.24, status: 'todo' as const },
    ];
    const plan = { id: 'wp1', kind: 'run' as const, status: 'proposed' as const, steps, createdAt: NOW };
    expect(needsYouOf(doc({ workPlan: plan }))).toEqual({ why: 'approval', key: 'work_plan:wp1' });
    expect(needsYouOf(doc({ workPlan: { ...plan, status: 'running' } }))).toBeNull();
    expect(needsYouOf(doc({ workPlan: { ...plan, status: 'paused' } }))).toBeNull();
    // Character pictures are being drawn: its card waits for them and has no Approve, so nothing is asked.
    const drawn = { id: 'c1', name: 'Maya', castIds: [], sheet: { ...emptyRender(), status: 'rendering' } } as unknown as ComicDoc['cast'][number];
    expect(needsYouOf(doc({ workPlan: plan, cast: [drawn] }))).toBeNull();
    expect(needsYouOf(doc({ workPlan: plan, pages: [page('pg_1', 1, { ...emptyRender(), status: 'rendering' })] }))).toBeNull();
    // A spend gate is still the first thing that waits.
    expect(needsYouOf(doc({ workPlan: plan, gate: gate() }))?.key).toBe('gate:g1');
    // A book offer waits until its pages are drawn another way; then the comic asks for nothing.
    const book = { ...plan, kind: 'book' as const };
    expect(needsYouOf(doc({ workPlan: book, pages: [page('pg_1', 1)] }))).toEqual({ why: 'approval', key: 'work_plan:wp1' });
    expect(needsYouOf(doc({ workPlan: book, planStatus: 'approved', pages: [page('pg_1', 1, ready('u/p/pages/1.webp'))] }))).toBeNull();
  });

  it('order: gate, then question, then plan, then style', () => {
    const cards: Card[] = [{ type: 'style_presets', id: 'sp', presetIds: ['noir-ink'] }, { type: 'plan', id: 'pl' }, options('o1')];
    const conv = [msg('u1', 'user'), msg('a1', 'assistant', cards)];
    const base = { planStatus: 'draft' as const, pages: [page('pg_1', 1)], conversation: conv };
    expect(needsYouOf(doc({ ...base, gate: gate() }))?.why).toBe('approval');
    expect(needsYouOf(doc(base))?.why).toBe('question');
    expect(needsYouOf(doc({ ...base, conversation: [msg('u1', 'user'), msg('a1', 'assistant', cards.slice(0, 2))] }))?.why).toBe('plan');
    expect(needsYouOf(doc({ ...base, conversation: [msg('u1', 'user'), msg('a1', 'assistant', cards.slice(0, 1))] }))?.why).toBe('style');
  });
});

describe('anyRenderBusy', () => {
  it('sees a queued or running render on any target', () => {
    expect(anyRenderBusy(null)).toBe(false);
    expect(anyRenderBusy(doc({ pages: [page('pg_1', 1, ready('u/1.webp'))] }))).toBe(false);
    expect(anyRenderBusy(doc({ pages: [page('pg_1', 1, { ...emptyRender(), status: 'queued' })] }))).toBe(true);
    const base = createEmptyDoc('p1', 'x', NOW);
    expect(anyRenderBusy(doc({ cover: { ...base.cover, render: { ...emptyRender(), status: 'rendering' } } }))).toBe(true);
    expect(
      anyRenderBusy(doc({ cast: [{ id: 'c1', name: 'Maya', tier: 'lead', look: { summary: 'x' }, refs: [], sheet: { ...emptyRender(), status: 'rendering' } }] }))
    ).toBe(true);
    expect(anyRenderBusy(doc({ places: [{ id: 'pl1', name: 'Docks', look: 'x', refs: [], sheet: { ...emptyRender(), status: 'queued' } }] }))).toBe(true);
    expect(
      anyRenderBusy(doc({ style: { ...base.style, options: [{ id: 'so', name: 'x', spec: 'x', render: { ...emptyRender(), status: 'rendering' } }] } }))
    ).toBe(true);
  });
});
