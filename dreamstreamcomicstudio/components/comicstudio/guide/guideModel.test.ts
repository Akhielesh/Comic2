// The first-comic coach's model (docs/features/first-comic-coach.md): stage to sentence, the tip that is due in the row
// and in the page editor, when it says nothing, and seen tips and Skip. Synthetic comics only.

import { describe, expect, it } from 'vitest';
import type { ComicDoc, Msg } from '../../../shared/comic/doc';
import { COMIC_STAGES, stageFacts, stageView, type StageFacts } from '../../../shared/comic/stage';
import { QA_NOW, makeQaDoc } from '../testing/qaFixtures';
import {
  COACH_SENTENCES,
  COACH_TIP_IDS,
  EDITOR_TIPS,
  ROW_TIPS,
  coachQuiet,
  coachSentence,
  coachStepOf,
  coachView,
  guideStages,
  nextCoachTip,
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

/** A drawn one-page comic, cover and all, with nothing waiting (the lake fixture, its renders at rest, no gate, no plan of work). */
const drawnDoc = (): ComicDoc => {
  const base = makeQaDoc('lake-1p');
  const rest = <R extends { status: string }>(r: R): R => (r.status === 'queued' || r.status === 'rendering' ? { ...r, status: 'none' } : r);
  return {
    ...base,
    gate: null,
    workPlan: undefined,
    pages: base.pages.map((p) => ({ ...p, render: rest(p.render) })),
    cover: { ...base.cover, render: { status: 'ready', history: [], asset: { path: 'u/p/cover.webp', source: 'generated', at: QA_NOW } } },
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
    expect(tipText('first_page', 'young')).toBe('Fixing a picture draws only that picture again, not the page.');
  });

  it('says nothing while the cover is the one thing left: "read it, then share it" would answer against the strip', () => {
    const left = facts({ stage: 'publish', done: ['story', 'style', 'plan', 'draw'], pages: 4, planned: 4, drawn: 4, current: 4, cover: 'todo', next: 'publish' });
    expect(stageView(left).next.label).toBe('Make the cover');
    expect(coachStepOf(left)).toBeNull();
    expect(coachStepOf({ ...left, cover: undefined })).toBe('publish');
  });

  it('says nothing where the strip’s step is one it has no sentence for, and “drawing” while a redraw runs', () => {
    const whole = facts({ stage: 'publish', done: ['story', 'style', 'plan', 'draw'], pages: 4, planned: 4, drawn: 4, current: 4, next: 'publish' });
    const halfway = facts({ stage: 'draw', done: ['story', 'style', 'plan'], pages: 4, planned: 4, next: 'draw_pages' });
    const table: Array<[StageFacts, string, CoachStep | null]> = [
      [whole, 'Read and publish', 'publish'],
      // Sharing is off while a publication is paused.
      [{ ...whole, paused: true, next: 'see_paused' }, 'See why it is paused', null],
      [{ ...whole, current: 3, redrawFailed: 1, next: 'review_failed' }, 'Review 1 failed redraw', null],
      [{ ...whole, current: 3, redrawing: 1, next: 'watch_drawing' }, 'Watch the pages draw', 'drawing'],
      [{ ...halfway, drawn: 3, current: 2, redrawing: 1, next: 'watch_drawing' }, 'Watch the pages draw', 'drawing'],
      // Nothing waits for an Approve: a page failed, or was withheld.
      [halfway, 'Draw the pages', 'approve'],
      [{ ...halfway, failed: 1, next: 'review_failed' }, 'Review 1 failed page', null],
      [{ ...halfway, withheld: 1, next: 'review_withheld' }, 'Review 1 withheld page', null],
      // The idea is told, and the Director is on it.
      [facts({ next: 'follow_planning' }), 'Follow the Director', null]
    ];
    for (const [f, strip, step] of table) {
      expect(stageView(f).next.label).toBe(strip);
      expect(coachStepOf(f), strip).toBe(step);
      // The Share tip has its moment with "Read it through, then share it", and at no other.
      expect(nextCoachTip({ facts: f, doc: drawnDoc() }, ['first_read']), strip).toBe(step === 'publish' ? 'first_publish' : null);
    }
  });

  it('keeps the editor’s tips short enough for its slot: one line, two on a phone', () => {
    for (const id of EDITOR_TIPS) expect(tipText(id, 'balanced').length, id).toBeLessThanOrEqual(62);
  });
});

describe('the tip that is due', () => {
  it('in the row: Read once the drawing is over, then Share, once each', () => {
    const doc = drawnDoc();
    const f = stageFacts(doc);
    expect(f).toMatchObject({ drawn: 1, stage: 'publish' });
    expect([...ROW_TIPS]).toEqual(['first_read', 'first_publish']);
    expect(nextCoachTip({ facts: f, doc })).toBe('first_read');
    expect(nextCoachTip({ facts: f, doc }, ['first_read'])).toBe('first_publish');
    expect(nextCoachTip({ facts: f, doc }, [...COACH_TIP_IDS])).toBeNull();
  });

  it('in the page editor: balloons on a lettered page, then fixing one panel; never the row’s tips there', () => {
    const doc = drawnDoc();
    const f = stageFacts(doc);
    const page = doc.pages[0]!;
    expect(page.balloons?.length).toBeGreaterThan(0);
    const inEditor = (d: ComicDoc, seen: readonly (typeof COACH_TIP_IDS)[number][] = []) => nextCoachTip({ facts: f, doc: d, editorPageId: page.id }, seen);
    expect(inEditor(doc)).toBe('first_balloon');
    expect(inEditor(doc, ['first_balloon'])).toBe('first_page');
    expect(inEditor(doc, ['first_balloon', 'first_page'])).toBeNull();
    // No balloons yet: the panel tip has its own moment.
    const silent: ComicDoc = { ...doc, pages: doc.pages.map((p) => ({ ...p, balloons: [] })) };
    expect(inEditor(silent)).toBe('first_page');
    // Nothing to fix on a page with no picture, or on one that is being drawn.
    for (const render of [{ status: 'none' as const, history: [] }, { ...page.render, status: 'rendering' as const }]) {
      expect(inEditor({ ...doc, pages: doc.pages.map((p) => ({ ...p, render })) })).toBeNull();
    }
  });

  it('never offers Read while pages are still drawing, and nothing before a page is drawn', () => {
    expect(nextCoachTip({ facts: facts({ stage: 'draw', drawn: 1, drawing: 2 }), doc: drawnDoc() })).toBeNull();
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
    expect(coachView({ firstComic: true, prefs: undefined, voice: 'balanced', facts: f, doc })).toMatchObject({ step: 'publish', tip: 'first_read' });
  });

  it('says nothing while the chat is on screen, alone or beside the board; inside the page editor, which covers it, a tip still comes', () => {
    const on = { firstComic: true, prefs: undefined, voice: 'balanced' as const, facts: f, doc, chatShown: true };
    expect(coachView(on)).toEqual({ step: null, sentence: null, tip: null });
    expect(coachView({ ...on, editorPageId: doc.pages[0]!.id })).toEqual({ step: null, sentence: null, tip: 'first_balloon' });
  });

  it('says nothing while a drawn page has changed: the strip’s step is to redraw it', () => {
    const changed: ComicDoc = { ...doc, pages: doc.pages.map((p) => ({ ...p, render: { ...p.render, status: 'stale' } })) };
    const cf = stageFacts(changed);
    expect(stageView(cf).next.label).toBe('Redraw the changed pages');
    const view = coachView({ firstComic: true, prefs: undefined, voice: 'balanced', facts: cf, doc: changed });
    expect(view).toEqual({ step: null, sentence: null, tip: null });
    expect(coachView({ firstComic: true, prefs: undefined, voice: 'balanced', facts: cf, doc: changed, editorPageId: doc.pages[0]!.id }).tip).toBeNull();
  });

  it('shows a tip already seen nowhere again: not in the row, and not in the page editor it moved to', () => {
    const prefs = { seen: ['first_page' as const, 'first_read' as const, 'first_publish' as const] };
    expect(coachView({ firstComic: true, prefs, voice: 'balanced', facts: f, doc }).tip).toBeNull();
    expect(coachView({ firstComic: true, prefs, voice: 'balanced', facts: f, doc, editorPageId: doc.pages[0]!.id }).tip).toBe('first_balloon');
    expect(coachView({ firstComic: true, prefs: { seen: [...COACH_TIP_IDS] }, voice: 'balanced', facts: f, doc, editorPageId: doc.pages[0]!.id }).tip).toBeNull();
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

  it('shows the balloon and panel tips inside the page editor, Read and Share from the coach row, and each in one place', () => {
    expect([...ROW_TIPS, ...EDITOR_TIPS].sort()).toEqual([...COACH_TIP_IDS].sort());
    expect(EDITOR_TIPS.every((id) => tipInEditor(id))).toBe(true);
    expect(ROW_TIPS.some((id) => tipInEditor(id))).toBe(false);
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

  it('marks the guide’s list as the strip does: looks waiting for a pick are the Look step, current and not ticked', () => {
    const waiting = facts({ stage: 'draw', done: ['story', 'style', 'plan'], pages: 4, planned: 4, looks: 3, next: 'pick_look' });
    const stages = guideStages(waiting, 'balanced');
    expect(stages.map((s) => ({ stage: s.stage, done: s.done, current: s.current }))).toEqual(stageView(waiting).steps.map((s) => ({ stage: s.stage, done: s.done, current: s.current })));
    expect(stages.find((s) => s.current)?.stage).toBe('style');
  });
});
