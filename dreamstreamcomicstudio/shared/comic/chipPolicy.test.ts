import { describe, expect, it } from 'vitest';
import { asset, makeSampleDoc } from '../../components/comicstudio/board/__fixtures__/sampleDoc';
import { CHIP_CAPS, chipPolicy, comicDone, DRAW_COVER_AGAIN, FIX_A_PAGE, fixStepOf, isBlockingCard, isOwnNoteStep, MAKE_THE_COVER, opensPages, pageFault, READ_THE_PAGES, REDRAW_CHANGED, SEE_WHAT_CHANGED, REVIEW_MY_COMIC, SHARE_IT, UNREAD_CHECK, voiceSteps, WHAT_WOULD_YOU_CHANGE } from './chipPolicy.js';
import { coverSpecHash, pageSpecHash, type Card, type ComicDoc, type Gate, type NextStep, type WorkPlan } from './doc.js';

const chips = ['a', 'b', 'c', 'd', 'e', 'f'];
const gate = (status: Gate['status']): Gate => ({
  id: 'g1',
  action: { type: 'render_pages' } as Gate['action'],
  title: 'Draw',
  summary: '',
  estimateUsd: 0.1,
  imageCount: 1,
  model: 'm',
  createdAt: 1,
  status,
  reason: 'policy'
});
const plan = (status: WorkPlan['status']): WorkPlan => ({ id: 'wp1', kind: 'run', status, steps: [], createdAt: 1 });

describe('chipPolicy', () => {
  it('one main step and one quiet other in every voice, order kept', () => {
    expect(CHIP_CAPS).toEqual({ young: 2, simple: 2, balanced: 2, detailed: 2 });
    expect(chipPolicy(chips, { voice: 'young' })).toEqual(['a', 'b']);
    expect(chipPolicy(chips, { voice: 'simple' })).toEqual(['a', 'b']);
    expect(chipPolicy(chips, { voice: 'balanced' })).toEqual(['a', 'b']);
    expect(chipPolicy(chips, { voice: 'detailed' })).toEqual(['a', 'b']);
    expect(chipPolicy([], { voice: 'detailed' })).toEqual([]);
  });

  it('no chips under an open question', () => {
    const open: Card = { type: 'options', id: 'c1', question: 'Which?', choices: [{ id: 'o1', label: 'A' }] };
    expect(chipPolicy(chips, { voice: 'balanced', cards: [open] })).toEqual([]);
    expect(chipPolicy(chips, { voice: 'balanced', cards: [{ ...open, answered: ['o1'] }] })).toEqual(['a', 'b']);
  });

  it('beside the Approve of new pages only the way back to the plan they replaced (and Update the plan) shows', () => {
    const card: Card = { type: 'gate', id: 'c2', gateId: 'g1' };
    const back: NextStep = { label: 'Bring back the 12-page plan', action: { type: 'restore_plan', id: 'kp_1' }, usd: 0 };
    const update: NextStep = { label: 'Update the plan', action: { type: 'plan_pages', replaces: true, quotedUsd: 0.05, of: 'kp_1' }, usd: 0.05 };
    const steps: NextStep[] = [update, back, { label: 'Approve & draw all', action: { type: 'render_pages', quotedUsd: 1 }, usd: 1 }, { label: 'Plan the pages', action: { type: 'plan_pages' }, usd: 0.05 }, { label: 'Read it', client: { type: 'open_reader' } }];
    for (const voice of ['young', 'simple', 'balanced', 'detailed'] as const) expect(chipPolicy(steps, { voice, cards: [card], doc: { gate: gate('open') } })).toEqual([update, back]);
  });

  it('nothing else is offered while "Write the pages again" waits; once they were written again it blocks nothing', () => {
    const ask: Card = { type: 'notice', id: 'n1', tone: 'info', text: 'This writes all 12 pages again.', fixes: [{ label: 'Write the pages again', free: false, action: { type: 'plan_pages', replaces: true, quotedUsd: 0.2, of: '' } }] };
    expect(isBlockingCard(ask, { gate: null })).toBe(true);
    expect(chipPolicy(chips, { voice: 'balanced', cards: [ask], doc: { gate: null } })).toEqual([]);
    const kept = { id: 'kp_1', at: 5, pageCount: 12, castAdded: [], pages: [] };
    expect(isBlockingCard(ask, { gate: null, keptPlan: kept })).toBe(false);
    expect(chipPolicy(chips, { voice: 'balanced', cards: [ask], doc: { gate: null, keptPlan: kept } })).toHaveLength(2);
    // Any other notice is news, never a question.
    expect(isBlockingCard({ ...ask, fixes: [{ label: 'Take Bo out', free: true, action: { type: 'patch', ops: [] } }] }, { gate: null })).toBe(false);
  });

  it('no chips under an open Approve; a closed gate blocks nothing', () => {
    const card: Card = { type: 'gate', id: 'c2', gateId: 'g1' };
    expect(chipPolicy(chips, { voice: 'balanced', cards: [card], doc: { gate: gate('open') } })).toEqual([]);
    expect(chipPolicy(chips, { voice: 'balanced', cards: [card], doc: { gate: gate('approved') } })).toHaveLength(2);
    expect(chipPolicy(chips, { voice: 'balanced', cards: [card], doc: { gate: null } })).toHaveLength(2);
  });

  it('no chips under a plan of work waiting for its Approve', () => {
    const card: Card = { type: 'work_plan', id: 'c3', planId: 'wp1', kind: 'run', steps: [] };
    expect(chipPolicy(chips, { voice: 'detailed', cards: [card], doc: { gate: null, workPlan: plan('proposed') } })).toEqual([]);
    expect(chipPolicy(chips, { voice: 'detailed', cards: [card], doc: { gate: null, workPlan: plan('running') } })).toHaveLength(2);
    expect(chipPolicy(chips, { voice: 'detailed', cards: [{ ...card, closed: 'replaced' }], doc: { gate: null, workPlan: plan('proposed') } })).toHaveLength(2);
  });

  it('draft offers and conflicts block until answered', () => {
    expect(isBlockingCard({ type: 'draft_offer', id: 'd', idea: 'x' }, null)).toBe(true);
    expect(isBlockingCard({ type: 'draft_offer', id: 'd', idea: 'x', answer: 'not_now' }, null)).toBe(false);
    const conflict = { type: 'conflict', id: 'k', items: [{ resolved: undefined }] } as unknown as Card;
    expect(isBlockingCard(conflict, null)).toBe(true);
    expect(isBlockingCard({ type: 'recap', id: 'r' }, null)).toBe(false);
    expect(isBlockingCard(null, null)).toBe(false);
  });
});

describe('what stays beside a card that waits', () => {
  const open: Card = { type: 'gate', id: 'c2', gateId: 'g1' };
  const doc = { gate: gate('open') };
  const steps = [{ label: 'Draw page 2', say: 'Draw page 2' }, WHAT_WOULD_YOU_CHANGE, { label: 'Send my note', say: 'make it rain' }];

  it('beside an Approve: only the free “What would you change?” and the person’s own notes', () => {
    expect(chipPolicy(steps, { voice: 'balanced', cards: [open], doc }).map((s) => s.label)).toEqual(['What would you change?', 'Send my note']);
  });

  it('pages just written can be read before they are paid for: beside an Approve, never beside a question', () => {
    const asked: Card = { type: 'options', id: 'c1', question: 'Which?', choices: [{ id: 'o1', label: 'A' }] };
    const read = [READ_THE_PAGES, ...steps];
    expect(chipPolicy(read, { voice: 'young', cards: [open], doc }).map((s) => s.label)).toEqual(['Read the pages', 'What would you change?', 'Send my note']);
    expect(chipPolicy(read, { voice: 'balanced', cards: [asked], doc }).map((s) => s.label)).toEqual(['Send my note']);
    expect([READ_THE_PAGES, FIX_A_PAGE, WHAT_WOULD_YOU_CHANGE].map(opensPages)).toEqual([true, true, false]);
  });

  it('beside a question: only the person’s own notes', () => {
    const question: Card = { type: 'options', id: 'c1', question: 'Which?', choices: [{ id: 'o1', label: 'A' }] };
    expect(chipPolicy(steps, { voice: 'young', cards: [question], doc }).map((s) => s.label)).toEqual(['Send my note']);
    expect(chipPolicy(steps, { voice: 'young', cards: [question, open], doc }).map((s) => s.label)).toEqual(['Send my note']);
  });

  it('a paid step that borrows the words is not the free chip', () => {
    const paid = [{ ...WHAT_WOULD_YOU_CHANGE, action: { type: 'render_pages', pageIds: 'all' } as never }];
    expect(chipPolicy(paid, { voice: 'balanced', cards: [open], doc })).toEqual([]);
  });

  it('own notes never count toward the two chips', () => {
    const many = [{ label: 'Send note 1', say: 'a' }, { label: 'Send note 2', say: 'b' }, { label: 'Read it', client: { type: 'open_reader' as const } }, { label: 'Make the cover', say: 'cover' }, { label: 'More', say: 'more' }];
    expect(chipPolicy(many, { voice: 'simple' }).map((s) => s.label)).toEqual(['Send note 1', 'Send note 2', 'Read it', 'Make the cover']);
    expect(isOwnNoteStep({ label: 'Send my notes', say: 'x', action: { type: 'render_cover' } as never })).toBe(false);
  });

  it('“Fix a page” opens the pages for free', () => {
    expect(FIX_A_PAGE).toEqual({ label: 'Fix a page', client: { type: 'open_tab', tab: 'pages' } });
  });
});

describe('page 1 in four looks, beside the Book card', () => {
  const book: Card = { type: 'work_plan', id: 'c4', planId: 'wp1', kind: 'book', steps: [] };
  const looks: NextStep = { label: 'See page 1 in 4 looks', action: { type: 'render_style_options', pageId: 'pg_1', presetIds: ['a', 'b', 'c', 'd'], quotedUsd: 0 } as NextStep['action'], usd: 0.28 };
  const view = (style: Partial<ComicDoc['style']> = {}) => ({ gate: null, workPlan: plan('proposed'), style: { status: 'drafted', refs: [], options: [], ...style } as ComicDoc['style'] });
  const offered = [looks, READ_THE_PAGES, WHAT_WOULD_YOU_CHANGE, { label: 'Read it', client: { type: 'open_reader' as const } }];

  it('takes the seat of Read the pages while no look was chosen, in every voice; never both', () => {
    for (const voice of ['young', 'simple', 'balanced', 'detailed'] as const) {
      expect(chipPolicy(offered, { voice, cards: [book], doc: view() }), voice).toEqual([looks, WHAT_WOULD_YOU_CHANGE]);
      expect(chipPolicy(offered, { voice, cards: [book], doc: view({ chosen: true }) }), voice).toEqual([READ_THE_PAGES, WHAT_WOULD_YOU_CHANGE]);
      expect(chipPolicy(offered, { voice, cards: [book], doc: view({ status: 'locked' }) }), voice).toEqual([READ_THE_PAGES, WHAT_WOULD_YOU_CHANGE]);
    }
  });

  it('is not offered beside the approval that asks exactly that: Read the pages takes the seat', () => {
    const asks = (pageId: string, status: Gate['status'] = 'open'): Gate => ({ ...gate(status), action: { type: 'render_style_options', pageId, presetIds: ['a', 'b', 'c', 'd'] } as Gate['action'] });
    const card: Card = { type: 'gate', id: 'c2', gateId: 'g1' };
    for (const voice of ['young', 'simple', 'balanced', 'detailed'] as const) {
      expect(chipPolicy(offered, { voice, cards: [card], doc: { ...view(), gate: asks('pg_1') } }), voice).toEqual([READ_THE_PAGES, WHAT_WOULD_YOU_CHANGE]);
      expect(chipPolicy([looks, WHAT_WOULD_YOU_CHANGE], { voice, cards: [card], doc: { ...view(), gate: asks('pg_1') } }), voice).toEqual([WHAT_WOULD_YOU_CHANGE]);
    }
    // Also from a reply without the approval on it, for as long as the approval is open; after "Not now" it is back.
    expect(chipPolicy([looks], { voice: 'balanced', doc: { ...view(), workPlan: null, gate: asks('pg_1') } })).toEqual([]);
    expect(chipPolicy([looks], { voice: 'balanced', doc: { ...view(), workPlan: null, gate: asks('pg_1', 'declined') } })).toEqual([looks]);
    // An approval for something else, or for another page, does not ask this.
    expect(chipPolicy(offered, { voice: 'balanced', cards: [card], doc: { ...view(), gate: gate('open') } })).toEqual([looks, WHAT_WOULD_YOU_CHANGE]);
    expect(chipPolicy(offered, { voice: 'balanced', cards: [card], doc: { ...view(), gate: asks('pg_2') } })).toEqual([looks, WHAT_WOULD_YOU_CHANGE]);
  });

  it('never stands beside a question, and an older reply stops offering it once a look is chosen', () => {
    const asked: Card = { type: 'options', id: 'c1', question: 'Which?', choices: [{ id: 'o1', label: 'A' }] };
    expect(chipPolicy(offered, { voice: 'balanced', cards: [asked], doc: view() })).toEqual([]);
    expect(chipPolicy([looks, READ_THE_PAGES], { voice: 'balanced', doc: view({ chosen: true }) })).toEqual([READ_THE_PAGES]);
    // Trying one look again after it failed is another step: it stays.
    const again: NextStep = { label: 'Try Noir again', action: { type: 'render_style_options', pageId: 'pg_1', directions: [{ name: 'Noir', spec: 'x' }] } as NextStep['action'], usd: 0.07 };
    expect(chipPolicy([again], { voice: 'balanced', doc: view({ chosen: true }) })).toEqual([again]);
  });
});

describe('a finished book', () => {
  /** Every page and the cover drawn from the comic as it is. */
  const finished = (patch: (d: ComicDoc) => void = () => undefined): ComicDoc => {
    const doc = makeSampleDoc((d) => {
      d.gate = null;
      d.pages.forEach((p) => (p.render = { status: 'ready', history: [], asset: asset(`u/proj/pages/${p.id}.png`) }));
      d.cover.render = { status: 'ready', history: [], asset: asset('u/proj/cover.png') };
      patch(d);
    });
    doc.pages.forEach((p) => (p.render.specHash = pageSpecHash(doc, p)));
    doc.cover.render.specHash = coverSpecHash(doc);
    return doc;
  };
  const note = (text: string, severity: 'major' | 'minor' = 'minor') => ({ score: 0.9, checkedAt: 7, issues: [text], findings: [{ id: 'fd_1', kind: 'staging', panel: 0, severity, note: text, fix: { kind: 'redraw' } }] }) as never;

  it('is not done while the cover shows the old title, look or clothes; without a cover it is', () => {
    const doc = finished();
    expect(comicDone(doc)).toBe(true);
    const renamed: ComicDoc = { ...doc, cover: { ...doc.cover, title: 'Another title altogether' } };
    renamed.cover.render = { ...renamed.cover.render, specHash: 'an-older-cover' };
    expect(comicDone(renamed)).toBe(false);
    expect(comicDone({ ...renamed, book: { ...renamed.book, cover: 'none' } as ComicDoc['book'] })).toBe(true);
    expect(comicDone({ ...doc, cover: { ...doc.cover, render: { status: 'none', history: [] } } })).toBe(false);
  });

  it('is not done while the safety check holds a page or the cover back: it is on show to nobody', () => {
    const held = { assessed: 'X', at: 1 } as const;
    expect(comicDone(finished((d) => (d.pages[1].render.asset!.safety = held)))).toBe(false);
    expect(comicDone(finished((d) => (d.cover.render.asset!.safety = held)))).toBe(false);
  });

  it('an older reply stops offering a redraw whose reason is gone, and the next real step takes its seat', () => {
    const doc = finished();
    const cover: NextStep = { label: DRAW_COVER_AGAIN, action: { type: 'render_cover', quotedUsd: 0.06 }, usd: 0.06 };
    const pages: NextStep = { label: REDRAW_CHANGED, action: { type: 'render_pages', quotedUsd: 0.2 }, usd: 0.2 };
    const some: NextStep = { ...pages, label: 'Redraw 2 pages (page 3 held back)' };
    const one: NextStep = { ...pages, label: 'Redraw page 1' };
    const read: NextStep = { label: 'Read it', client: { type: 'open_reader' } };
    const shown = (steps: NextStep[], d: ComicDoc) => chipPolicy(steps, { voice: 'balanced', doc: d }).map((s) => s.label);
    expect(shown([cover, read, SHARE_IT], doc)).toEqual(['Read it', 'Share it']);
    expect(shown([pages, some, one, SEE_WHAT_CHANGED, read], doc)).toEqual(['Read it']);
    // Still out of date: offered.
    const renamed: ComicDoc = { ...doc, cover: { ...doc.cover, title: 'Another title' } };
    expect(shown([cover, read], renamed)).toEqual([DRAW_COVER_AGAIN, 'Read it']);
    const changed: ComicDoc = { ...doc, pages: doc.pages.map((p, i) => (i ? p : { ...p, panels: p.panels.map((x) => ({ ...x, action: 'They run for the roof' })) })) };
    expect(shown([pages, read], changed)).toEqual([REDRAW_CHANGED, 'Read it']);
    expect(shown([one, SEE_WHAT_CHANGED], changed)).toEqual(['Redraw page 1', 'See what changed']);
    // The chip draws whatever waits when it is tapped: the one that names a page goes as soon as that is another page, or more.
    const rewrite = (at: number[]): ComicDoc => ({ ...doc, pages: doc.pages.map((p, i) => (at.includes(i) ? { ...p, panels: p.panels.map((x) => ({ ...x, action: 'They run for the roof' })) } : p)) });
    expect(shown([one, read], rewrite([1]))).toEqual(['Read it']);
    expect(shown([one, read], rewrite([0, 1]))).toEqual(['Read it']);
    expect(shown([pages, read], rewrite([0, 1]))).toEqual([REDRAW_CHANGED, 'Read it']);
    // A spot they pinned with words waits to be redrawn as well, on a page that is right.
    const pinned: ComicDoc = { ...doc, pages: doc.pages.map((p, i) => (i ? p : { ...p, pins: [{ id: 'pin_1', x: 0.5, y: 0.5, r: 0.1, text: 'A bigger moon', at: 1 }] as unknown as typeof p.pins })) };
    expect(shown([SEE_WHAT_CHANGED, read], pinned)).toEqual(['See what changed', 'Read it']);
    // The cover waits for the changed pages, in an older reply too.
    expect(shown([{ ...cover, label: MAKE_THE_COVER }, cover, read], rewrite([1]))).toEqual(['Read it']);
    // The young and the simple voice get the finished comic's own chips back.
    const voiced = (voice: 'young' | 'simple', d: ComicDoc) => chipPolicy(voiceSteps([cover, read], voice, d), { voice, doc: d }).map((s) => s.label);
    expect(voiced('young', doc)).toEqual(['Read to me', 'Read it', 'Make another']);
    expect(voiced('simple', doc)).toEqual(['Read it', 'Read to me', 'Make another']);
    expect(voiced('young', renamed)[0]).toBe(DRAW_COVER_AGAIN);
    // Another take of a picture that is right is the person's to ask for.
    expect(shown([{ ...cover, label: 'Try again' }, { ...pages, label: 'Redraw page 1', action: { type: 'render_pages', pageIds: [doc.pages[0].id], force: true } }], doc)).toEqual(['Try again', 'Redraw page 1']);
    // A comic without its pages at hand (the reply gallery) is left alone.
    expect(chipPolicy([cover], { voice: 'balanced' })).toEqual([cover]);
  });

  it('offers Review my comic in the seat of Fix a page when a check noted something', () => {
    expect(fixStepOf(finished())).toEqual(FIX_A_PAGE);
    const noted = finished((d) => (d.pages[2].render.qc = note('The boat has nobody steering it.')));
    expect(fixStepOf(noted)).toEqual({ label: 'Review my comic', say: 'Review my comic' });
    // Set aside, unread or still being drawn: Fix a page, as before.
    const aside = structuredClone(noted);
    aside.pages[2].render.qc!.findings![0].dismissed = true;
    expect(fixStepOf(aside)).toEqual(FIX_A_PAGE);
    expect(fixStepOf(finished((d) => (d.pages[2].render.qc = { score: 0.5, checkedAt: 7, issues: [`${UNREAD_CHECK} — balloons were placed from the layout; review them.`] })))).toEqual(FIX_A_PAGE);
    const drawing = structuredClone(noted);
    drawing.pages[0].render = { status: 'none', history: [] };
    expect(fixStepOf(drawing)).toEqual(FIX_A_PAGE);
  });

  it('the review keeps a seat in every voice but the young one, never a third chip', () => {
    const doc = finished((d) => (d.pages[2].render.qc = note('The map is missing.')));
    const read: NextStep = { label: 'Read it', client: { type: 'open_reader' } };
    const steps = [read, REVIEW_MY_COMIC, SHARE_IT];
    const shown = (voice: 'young' | 'simple' | 'balanced' | 'detailed') => chipPolicy(voiceSteps(steps, voice, doc), { voice, doc }).map((s) => s.label);
    expect(shown('balanced')).toEqual(['Read it', 'Review my comic']);
    expect(shown('detailed')).toEqual(['Read it', 'Review my comic']);
    expect(shown('simple')).toEqual(['Read it', 'Review my comic', 'Make another']); // Make another is quiet, outside the two
    expect(shown('young')).toEqual(['Read to me', 'Read it', 'Make another']);
  });

  it('Share it opens Share, also where an older reply kept only its words', () => {
    expect(SHARE_IT).toEqual({ label: 'Share it', client: { type: 'open_share' } });
    const open = finished();
    open.pages[0].render = { status: 'none', history: [] };
    expect(voiceSteps([{ label: 'Share it' }], 'balanced', open)[0].client).toEqual({ type: 'open_share' });
  });

  it('says why a page is worth a look in everyday words, and never a safety note', () => {
    const doc = finished();
    const says = (text: string) => {
      const d = structuredClone(doc);
      d.pages[0].render.qc = note(text, 'major');
      return pageFault(d, d.pages[0]);
    };
    expect(says('The boat has nobody steering it.')).toMatchObject({ text: 'the boat has nobody steering it', major: true });
    expect(says('The coat does not match the character sheet.')?.text).toBe('the coat does not match the character picture');
    expect(says('A bed sheet hangs from the mast.')?.text).toBe('a bed sheet hangs from the mast');
    expect(says('Held back by a safety check.')).toBeNull();
    expect(pageFault(doc, doc.pages[0])).toBeNull();
  });
});
