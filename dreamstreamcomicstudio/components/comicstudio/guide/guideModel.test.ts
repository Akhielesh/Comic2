// The first-comic coach's model (docs/features/first-comic-coach.md): stage to sentence, the tip that is due, the
// blocking rule, seen tips and Skip, and where a tip sits at 360 and 1024. Synthetic comics only.

import { describe, expect, it } from 'vitest';
import type { ComicDoc, Msg } from '../../../shared/comic/doc';
import { COMIC_STAGES, stageFacts, type StageFacts } from '../../../shared/comic/stage';
import { QA_NOW, makeQaDoc } from '../testing/qaFixtures';
import {
  COACH_SENTENCES,
  COACH_TIP_IDS,
  coachQuiet,
  coachSentence,
  coachStepOf,
  coachView,
  guideStages,
  nextCoachTip,
  placeTip,
  tipInEditor,
  tipText,
  withTipSeen,
  type CoachStep
} from './guideModel';

const facts = (over: Partial<StageFacts>): StageFacts => ({
  v: 1,
  stage: 'story',
  done: [],
  pages: 0,
  planned: 0,
  drawn: 0,
  current: 0,
  outOfDate: 0,
  drawing: 0,
  withheld: 0,
  failed: 0,
  looks: 0,
  paused: false,
  next: 'tell_story',
  ...over
});

/** A drawn one-page comic with nothing waiting (the lake fixture, its renders at rest, no gate, no plan of work). */
const drawnDoc = (): ComicDoc => {
  const base = makeQaDoc('lake-1p');
  const rest = <R extends { status: string }>(r: R): R => (r.status === 'queued' || r.status === 'rendering' ? { ...r, status: 'none' } : r);
  return {
    ...base,
    gate: null,
    workPlan: undefined,
    pages: base.pages.map((p) => ({ ...p, render: rest(p.render) })),
    conversation: [{ id: 'gm_u', role: 'user', text: 'Make it rain.', at: QA_NOW }]
  };
};

describe('stage to sentence', () => {
  const cases: Array<[Partial<StageFacts>, CoachStep]> = [
    [{ stage: 'story' }, 'story'],
    [{ stage: 'style', done: ['story'], next: 'choose_look' }, 'style'],
    [{ stage: 'plan', done: ['story', 'style'], next: 'plan_pages' }, 'planning'],
    [{ stage: 'plan', done: ['story', 'style'], pages: 4, planned: 4, next: 'review_plan' }, 'plan'],
    [{ stage: 'draw', done: ['story', 'style', 'plan'], pages: 4, planned: 4, next: 'draw_pages' }, 'approve'],
    [{ stage: 'draw', done: ['story', 'style', 'plan'], pages: 4, planned: 4, drawing: 4, next: 'watch_drawing' }, 'drawing'],
    [{ stage: 'draw', done: ['story', 'style', 'plan'], pages: 4, planned: 4, drawn: 1, drawing: 3, next: 'watch_drawing' }, 'drawing'],
    [{ stage: 'draw', done: ['story', 'style', 'plan'], pages: 4, planned: 4, drawn: 1, next: 'draw_pages' }, 'fix'],
    [{ stage: 'publish', done: ['story', 'style', 'plan', 'draw'], pages: 4, planned: 4, drawn: 4, next: 'publish' }, 'publish'],
    // A new, unplanned page on a book already drawn: the plan is behind again, but "Nothing is drawn yet" would be wrong.
    [{ stage: 'plan', done: ['story', 'style'], pages: 5, planned: 4, drawn: 4, next: 'plan_rest' }, 'fix'],
    // What waits on the person leads, whatever the stage.
    [{ stage: 'plan', done: ['story', 'style'], pages: 4, planned: 4, next: 'review_estimate' }, 'approve'],
    [{ stage: 'story', next: 'review_work_plan' }, 'approve']
  ];
  it.each(cases)('%o reads %s', (over, step) => {
    expect(coachStepOf(facts(over))).toBe(step);
  });

  it('says the brief’s three sentences word for word', () => {
    expect(COACH_SENTENCES.plan).toBe('Read your plan. Nothing is drawn yet.');
    expect(COACH_SENTENCES.approve).toBe('Approve once and your pages draw.');
    expect(COACH_SENTENCES.fix).toBe('Tap a panel to fix just that part.');
  });

  it('has nothing to say once the comic is drawn and published', () => {
    expect(coachStepOf(facts({ stage: 'publish', done: [...COMIC_STAGES], pages: 4, planned: 4, drawn: 4, next: 'read' }))).toBeNull();
  });

  it('reads a young creator’s sentence in everyday words, everyone else’s as written', () => {
    expect(coachSentence('fix', 'young')).toBe('Tap a picture to fix just that part.');
    expect(coachSentence('fix', 'detailed')).toBe('Tap a panel to fix just that part.');
    expect(coachSentence('fix', 'simple')).toBe('Tap a panel to fix just that part.');
    expect(tipText('first_page', 'young')).toBe('Fixing a picture draws only that picture again. The rest of the page stays as it is.');
  });

  it('never says the same thing twice at once: the first-page tip adds to the row’s “Tap a panel…”, it does not repeat it', () => {
    expect(tipText('first_page', 'balanced')).not.toContain(COACH_SENTENCES.fix);
  });
});

describe('the tip that is due', () => {
  it('comes in order, once each: the first page, the first balloon in the editor, Read once the drawing is over, then Share', () => {
    const doc = drawnDoc();
    const f = stageFacts(doc);
    const page = doc.pages[0]!;
    expect(f.drawn).toBe(1);
    expect(nextCoachTip({ facts: f, doc })).toBe('first_page');
    // The balloon tip waits for the page editor on a lettered page.
    expect(nextCoachTip({ facts: f, doc }, ['first_page'])).toBe('first_read');
    expect(nextCoachTip({ facts: f, doc, editorPageId: page.id }, ['first_page'])).toBe(page.balloons?.length ? 'first_balloon' : 'first_read');
    // All drawn and not live yet: Share's turn.
    expect(f.stage).toBe('publish');
    expect(nextCoachTip({ facts: f, doc }, ['first_page', 'first_balloon', 'first_read'])).toBe('first_publish');
    expect(nextCoachTip({ facts: f, doc }, [...COACH_TIP_IDS])).toBeNull();
  });

  it('the first-page tip waits until the pages are on screen and have stopped drawing', () => {
    const doc = drawnDoc();
    expect(nextCoachTip({ facts: stageFacts(doc), doc, pagesHidden: true })).not.toBe('first_page');
    expect(nextCoachTip({ facts: facts({ stage: 'draw', drawn: 1, drawing: 2 }), doc })).toBeNull();
  });

  it('never offers Read while pages are still drawing, and nothing before a page is drawn', () => {
    expect(nextCoachTip({ facts: facts({ stage: 'draw', drawn: 1, drawing: 2 }), doc: drawnDoc() }, ['first_page'])).toBeNull();
    expect(nextCoachTip({ facts: facts({ stage: 'plan', planned: 4 }), doc: drawnDoc() })).toBeNull();
  });

  it('stays out of the way while the conversation holds the person (chipPolicy’s blocking rule)', () => {
    const doc = drawnDoc();
    const ask = (cards: Msg['cards']): ComicDoc => ({ ...doc, conversation: [...doc.conversation, { id: 'gm_a', role: 'assistant', text: 'Which?', at: QA_NOW, cards }] });
    expect(coachQuiet(doc)).toBe(false);
    // An open question.
    expect(coachQuiet(ask([{ type: 'options', id: 'q', question: 'Which ending?', choices: [{ id: 'a', label: 'Happy' }] }]))).toBe(true);
    // A live Picked card (it holds no chips, but its tiles are still a choice on screen).
    expect(coachQuiet(ask([{ type: 'options', id: 'p', question: 'The look', choices: [{ id: 'a', label: 'Ink' }], picked: 'a', blocking: false }]))).toBe(true);
    // An open approval, and a plan of work (the Book card too) waiting for its Approve.
    expect(coachQuiet({ ...doc, gate: { ...(makeQaDoc('heist-12p').gate ?? ({} as never)), status: 'open' } })).toBe(true);
    expect(coachQuiet({ ...doc, workPlan: { ...({} as NonNullable<ComicDoc['workPlan']>), status: 'proposed' } })).toBe(true);
    // Once the person answers, the chat has moved on.
    const answered = ask([{ type: 'options', id: 'q', question: 'Which ending?', choices: [{ id: 'a', label: 'Happy' }] }]);
    expect(coachQuiet({ ...answered, conversation: [...answered.conversation, { id: 'gm_u2', role: 'user', text: 'Happy', at: QA_NOW }] })).toBe(false);
    const view = coachView({ firstComic: true, prefs: undefined, voice: 'balanced', facts: stageFacts(doc), doc: ask([{ type: 'options', id: 'q', question: 'Which?', choices: [{ id: 'a', label: 'A' }] }]) });
    // The question says what to do: the coach's line steps back with its tips.
    expect(view).toEqual({ step: null, sentence: null, tip: null });
  });
});

describe('quiet while something waits', () => {
  const doc = drawnDoc();
  const show = (next: StageFacts['next'], over: Partial<ComicDoc> = {}) =>
    coachView({ firstComic: true, prefs: undefined, voice: 'balanced', facts: facts({ stage: 'draw', done: ['story', 'style', 'plan'], pages: 4, planned: 4, next }), doc: { ...doc, ...over } }).sentence;

  it.each(['review_estimate', 'review_work_plan', 'resume_work_plan', 'answer_director', 'top_up', 'resume_draft', 'pick_look'] as const)('says nothing while the next step is %s', (next) => {
    expect(show(next)).toBeNull();
  });

  it('never says "Approve once" beside a price that waits, whatever the strip’s step is', () => {
    expect(show('draw_pages', { gate: { ...(makeQaDoc('heist-12p').gate ?? ({} as never)), status: 'open' } })).toBeNull();
    expect(show('watch_drawing', { workPlan: { ...({} as NonNullable<ComicDoc['workPlan']>), status: 'proposed' } })).toBeNull();
  });

  it('speaks again once nothing waits, in a young creator’s words too', () => {
    expect(show('draw_pages')).toBe('Approve once and your pages draw.');
    const young = (next: StageFacts['next']) => coachView({ firstComic: true, prefs: undefined, voice: 'balanced', young: true, facts: facts({ stage: 'style', done: ['story'], looks: 3, next }), doc }).sentence;
    expect(young('pick_look')).toBeNull();
    expect(young('choose_look')).toBe(coachSentence('style', 'young'));
  });
});

describe('the coach as a whole', () => {
  const doc = drawnDoc();
  const f = stageFacts(doc);

  it('shows only on a first comic, and Skip turns the line and the tips off', () => {
    expect(coachView({ firstComic: false, prefs: undefined, voice: 'balanced', facts: f, doc })).toEqual({ step: null, sentence: null, tip: null });
    expect(coachView({ firstComic: true, prefs: { off: true }, voice: 'balanced', facts: f, doc }).sentence).toBeNull();
    expect(coachView({ firstComic: true, prefs: undefined, voice: 'balanced', facts: f, doc })).toMatchObject({ step: 'publish', tip: 'first_page' });
    // A phone's chat: its header and the reply's own buttons already say the next step, so the conversation keeps the room.
    expect(coachView({ firstComic: true, prefs: undefined, voice: 'balanced', facts: f, doc, phoneChat: true, pagesHidden: true })).toEqual({ step: null, sentence: null, tip: null });
  });

  it('shows only the sentence in a young or simple voice (Simple start), and nothing with the reader open', () => {
    expect(coachView({ firstComic: true, prefs: undefined, voice: 'simple', facts: f, doc })).toMatchObject({ step: 'publish', tip: null });
    expect(coachView({ firstComic: true, prefs: undefined, voice: 'young', facts: f, doc }).tip).toBeNull();
    expect(coachView({ firstComic: true, prefs: undefined, voice: 'balanced', facts: f, doc, readerOpen: true }).tip).toBeNull();
  });

  it('words a young creator’s coach in everyday words with no tips, whatever voice they picked', () => {
    const young = coachView({ firstComic: true, prefs: undefined, voice: 'balanced', young: true, facts: f, doc });
    expect(young.tip).toBeNull();
    expect(young.sentence).toBe(coachSentence('publish', 'young'));
    const fix = coachView({ firstComic: true, prefs: undefined, voice: 'detailed', young: true, facts: facts({ stage: 'draw', done: ['story', 'style', 'plan'], pages: 4, planned: 4, drawn: 1, next: 'draw_pages' }), doc });
    expect(fix.sentence).toBe('Tap a picture to fix just that part.');
  });

  it('shows the balloon tip inside the page editor, every other tip from the coach row', () => {
    expect(tipInEditor('first_balloon')).toBe(true);
    expect(COACH_TIP_IDS.filter((id) => id !== 'first_balloon').some((id) => tipInEditor(id))).toBe(false);
    expect(tipInEditor(null)).toBe(false);
  });

  it('leaves a handmade book to its bench', () => {
    const book = { ...doc, handmade: {} as NonNullable<ComicDoc['handmade']> };
    expect(coachView({ firstComic: true, prefs: undefined, voice: 'balanced', facts: f, doc: book }).sentence).toBeNull();
  });

  it('remembers a seen tip once, in the tips’ own order', () => {
    expect(withTipSeen(undefined, 'first_read')).toEqual({ seen: ['first_read'] });
    expect(withTipSeen({ seen: ['first_read'], off: true }, 'first_page')).toEqual({ seen: ['first_page', 'first_read'], off: true });
    expect(withTipSeen({ seen: ['first_page'] }, 'first_page')).toEqual({ seen: ['first_page'] });
  });

  it('lists the five stages for the guide, the current one marked', () => {
    const stages = guideStages(facts({ stage: 'plan', done: ['story', 'style'], pages: 4, planned: 4, next: 'review_plan' }), 'balanced');
    expect(stages.map((s) => s.stage)).toEqual([...COMIC_STAGES]);
    expect(stages.find((s) => s.current)?.stage).toBe('plan');
    expect(stages.filter((s) => s.done).map((s) => s.stage)).toEqual(['story', 'style']);
    expect(stages.find((s) => s.stage === 'draw')?.sentence).toBe('Approve once and your pages draw.');
    expect(stages.find((s) => s.stage === 'plan')?.place).toBe('pages');
  });
});

describe('where a tip sits', () => {
  const anchor = { top: 12, left: 900, width: 64, height: 32 };
  it('docks in the coach row on a phone at 360, whatever its control', () => {
    expect(placeTip({ anchor: { top: 6, left: 300, width: 44, height: 44 }, viewport: { width: 360, height: 740 }, size: { width: 320, height: 110 }, phone: true })).toEqual({ mode: 'inline' });
  });

  it('points at its control at 1024: below it, its end edge on the control’s, the arrow over the control', () => {
    const at = placeTip({ anchor, viewport: { width: 1024, height: 768 }, size: { width: 320, height: 110 }, phone: false });
    expect(at).toEqual({ mode: 'anchored', side: 'below', top: 52, left: 644, arrowX: 288 });
  });

  it('stays inside the viewport and flips above when there is no room below', () => {
    const near = placeTip({ anchor: { top: 10, left: 4, width: 40, height: 30 }, viewport: { width: 1024, height: 768 }, size: { width: 320, height: 110 }, phone: false });
    expect(near).toMatchObject({ mode: 'anchored', left: 8 });
    const low = placeTip({ anchor: { top: 700, left: 500, width: 60, height: 40 }, viewport: { width: 1024, height: 768 }, size: { width: 320, height: 110 }, phone: false });
    expect(low).toMatchObject({ mode: 'anchored', side: 'above', top: 582 });
  });

  it('docks when the control is missing, hidden or off screen', () => {
    const vp = { width: 1024, height: 768 };
    const size = { width: 320, height: 110 };
    expect(placeTip({ anchor: null, viewport: vp, size, phone: false })).toEqual({ mode: 'inline' });
    expect(placeTip({ anchor: { top: 0, left: 0, width: 0, height: 0 }, viewport: vp, size, phone: false })).toEqual({ mode: 'inline' });
    expect(placeTip({ anchor: { top: -80, left: 10, width: 40, height: 40 }, viewport: vp, size, phone: false })).toEqual({ mode: 'inline' });
  });
});
