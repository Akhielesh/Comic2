// @vitest-environment node
// The stage map's words (SH-C2): each stage done, now, next or later, what is left in it, and its one target, from the
// same facts as the strip. Targets only navigate. Synthetic facts only.
import { describe, expect, it } from 'vitest';
import { createEmptyDoc } from '../../../shared/comic/doc';
import { comicStage, stageFacts, type StageFacts } from '../../../shared/comic/stage';
import { stageMapRows } from './stageMapModel';

const facts = (extra: Partial<StageFacts>): StageFacts => ({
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
  ...extra
});

const table = (f: StageFacts) => stageMapRows(f).map((r) => [r.label, r.stateWord, r.left, r.target.label, r.target.place]);

describe('the stage map', () => {
  it('every page drawn but some redrawing or failed to redraw: the Draw row says so, never "Nothing left"', () => {
    const f = facts({ stage: 'publish', done: ['story', 'style', 'plan', 'draw'], pages: 12, planned: 12, drawn: 12, current: 8, redrawing: 3, redrawFailed: 1, next: 'watch_drawing' });
    const rows = stageMapRows(f);
    expect(table(f)[3]).toEqual(['Draw', 'Done', '3 redrawing · 1 redraw failed', 'Open Pages', 'pages']);
    expect(rows[3].sentence).toBe('Draw, done. 3 redrawing, 1 redraw failed.');
    // The Publish row, current, goes to the run.
    expect(table(f)[4]).toEqual(['Publish', 'Now', 'Publish once the pages are drawn', 'Watch the pages draw', 'pages']);
    // A price waits meanwhile: that is the step, and publishing still waits for the run.
    expect(table({ ...f, next: 'review_estimate' })[4].slice(1, 4)).toEqual(['Now', 'Publish once the pages are drawn', 'Check the price']);
    // Drawing too: the redraws join what is left.
    const drawingNow = facts({ stage: 'draw', done: ['story', 'style', 'plan'], pages: 4, planned: 4, drawn: 3, current: 1, outOfDate: 1, redrawing: 1, drawing: 1, next: 'watch_drawing' });
    expect(table(drawingNow)[3][2]).toBe('1 page to draw · 1 drawing now · 1 changed · 1 redrawing');
  });

  it('a new comic: Story now (its next step), Style next, the rest later, each opening its tab', () => {
    expect(table(stageFacts(createEmptyDoc('c0', 'Untitled comic', 1)))).toEqual([
      ['Story', 'Now', 'No story yet', 'Tell the Director your idea', 'composer'],
      ['Look', 'Next', 'No look chosen yet', 'Open Look', 'style'],
      ['Pages', 'Later', 'No pages planned yet', 'Open Pages', 'pages'],
      ['Draw', 'Later', 'Nothing to draw yet', 'Open Pages', 'pages'],
      ['Publish', 'Later', 'Publish once the pages are drawn', 'Open Read', 'read']
    ]);
  });

  it('drawing: what is left counts pages to draw, drawing now, withheld, failed and changed', () => {
    const f = facts({ stage: 'draw', done: ['story', 'style', 'plan'], pages: 12, planned: 12, drawn: 7, current: 6, outOfDate: 1, drawing: 2, withheld: 1, failed: 1, next: 'watch_drawing' });
    expect(table(f)).toEqual([
      ['Story', 'Done', 'Nothing left', 'Open Story', 'story'],
      ['Look', 'Done', 'Nothing left', 'Open Look', 'style'],
      ['Pages', 'Done', 'Nothing left', 'Open Pages', 'pages'],
      ['Draw', 'Now', '5 pages to draw · 2 drawing now · 1 withheld · 1 failed · 1 changed', 'Watch the pages draw', 'pages'],
      ['Publish', 'Next', 'Publish once the pages are drawn', 'Open Read', 'read']
    ]);
    expect(stageMapRows(f)[3].sentence).toBe('Draw, now. 5 pages to draw, 2 drawing now, 1 withheld, 1 failed, 1 changed.');
  });

  it('a hands-on comic that planned first: Style now with Plan already done, looks to compare', () => {
    const rows = stageMapRows(facts({ stage: 'style', done: ['story', 'plan'], pages: 4, planned: 4, looks: 3, next: 'pick_look' }));
    expect(rows.map((r) => [r.label, r.state, r.left])).toEqual([
      ['Story', 'done', 'Nothing left'],
      ['Look', 'current', '3 looks to compare'],
      ['Pages', 'done', 'Nothing left'],
      ['Draw', 'next', '4 pages to draw'],
      ['Publish', 'later', 'Publish once the pages are drawn']
    ]);
    expect(rows[1].target).toEqual({ label: 'Pick a look', place: 'style' });
  });

  it('looks waiting over a set look: the map ticks what the strip ticks, so Look is now and never done', () => {
    // The facts keep Look done (a spec is set); the person is asked to pick, so the map does not call it finished.
    const f = facts({ stage: 'plan', done: ['story', 'style'], pages: 12, planned: 12, looks: 4, next: 'pick_look' });
    expect(table(f)).toEqual([
      ['Story', 'Done', 'Nothing left', 'Open Story', 'story'],
      ['Look', 'Now', '4 looks to compare', 'Pick a look', 'style'],
      ['Pages', 'Next', 'The plan is ready to review', 'Open Pages', 'pages'],
      ['Draw', 'Later', '12 pages to draw', 'Open Pages', 'pages'],
      ['Publish', 'Later', 'Publish once the pages are drawn', 'Open Read', 'read']
    ]);
    // Every page drawn already, and looks drawn again to compare: the look is what publishing waits for.
    const drawn = facts({ stage: 'publish', done: ['story', 'style', 'plan', 'draw'], pages: 12, planned: 12, drawn: 12, current: 12, looks: 4, next: 'pick_look' });
    expect(table(drawn)[4]).toEqual(['Publish', 'Next', 'Publish once the look is picked', 'Open Read', 'read']);
  });

  it('a changed book: the pages changed, Publish waits for them and leads to them, cover left or not', () => {
    const f = facts({ stage: 'publish', done: ['story', 'style', 'plan', 'draw'], pages: 12, planned: 12, drawn: 12, current: 0, outOfDate: 12, next: 'publish', cover: 'todo' });
    expect(table(f).slice(3)).toEqual([
      ['Draw', 'Done', '12 pages changed', 'Open Pages', 'pages'],
      ['Publish', 'Now', 'Publish once the changed pages are redrawn', 'Redraw the changed pages', 'pages']
    ]);
    expect(table({ ...f, current: 12, outOfDate: 0 })[4]).toEqual(['Publish', 'Now', 'The cover is left to make', 'Make the cover', 'pages']);
  });

  it('planning part of the book, and a plan waiting for review', () => {
    expect(stageMapRows(facts({ stage: 'plan', done: ['story', 'style'], pages: 12, planned: 8, next: 'plan_rest' }))[2].left).toBe('4 pages to plan');
    expect(stageMapRows(facts({ stage: 'plan', done: ['story', 'style'], pages: 12, planned: 12, next: 'review_plan' }))[2]).toMatchObject({
      left: 'The plan is ready to review',
      target: { label: 'Review the plan', place: 'pages' }
    });
  });

  it('an open approval leads from the current stage, and only shows where it is', () => {
    const rows = stageMapRows(facts({ stage: 'style', done: ['story'], next: 'review_estimate' }));
    expect(rows[1].target).toEqual({ label: 'Check the price', place: 'approval' });
    for (const row of rows) expect(row.target).not.toHaveProperty('action');
  });

  it('ready to publish, and paused for review', () => {
    const ready = facts({ stage: 'publish', done: ['story', 'style', 'plan', 'draw'], pages: 3, planned: 3, drawn: 3, current: 3, next: 'publish' });
    expect(table(ready)[4]).toEqual(['Publish', 'Now', 'Ready to publish', 'Read and publish', 'read']);
    expect(table({ ...ready, paused: true, next: 'see_paused' })[4]).toEqual(['Publish', 'Now', 'Paused for review', 'See why it is paused', 'share']);
  });

  it('published: every stage done; the last says whether changes wait, and goes to them', () => {
    const done = facts({ stage: 'publish', done: ['story', 'style', 'plan', 'draw', 'publish'], pages: 3, planned: 3, drawn: 3, current: 2, outOfDate: 1, next: 'read' });
    expect(stageMapRows(done).map((r) => r.state)).toEqual(['done', 'done', 'done', 'done', 'done']);
    expect(table(done).slice(3)).toEqual([
      ['Draw', 'Done', '1 page changed', 'Open Pages', 'pages'],
      ['Publish', 'Published', 'Nothing left', 'Read your comic', 'read']
    ]);
    expect(table({ ...done, next: 'update_published' })[4]).toEqual(['Publish', 'Published', 'Changes not published yet', 'Publish your changes', 'share']);
    // One row leads (the map opens on it): Publish's, the comic's next step, never the first done row.
    expect(stageMapRows(done).map((r) => r.leads)).toEqual([false, false, false, false, true]);
  });

  it('live with a new page to draw: Publish stays done and says the new work is not out yet', () => {
    const rows = stageMapRows(facts({ stage: 'draw', done: ['story', 'style', 'plan', 'publish'], pages: 4, planned: 4, drawn: 3, current: 3, next: 'draw_rest' }));
    expect(rows.map((r) => r.state)).toEqual(['done', 'done', 'done', 'current', 'done']);
    expect(rows[4].left).toBe('Live · new pages not published yet');
  });

  it('says what the strip says: the current row leads to the strip’s own next step', () => {
    const doc = createEmptyDoc('c1', 'Salt Road', 1);
    doc.brief.premise = 'A road along the salt flats.';
    const view = comicStage(doc);
    const rows = stageMapRows(stageFacts(doc));
    const current = rows.find((r) => r.state === 'current')!;
    expect(current.target).toEqual({ label: view.next.label, place: view.next.place });
    expect(rows.filter((r) => r.leads)).toEqual([current]);
  });

  it('a handmade book: the current row says where its words are and opens the Book bench at its step', () => {
    const checking = facts({ next: 'check_words' });
    expect(table(checking)[0]).toEqual(['Story', 'Now', 'Words to check', 'Check the words', 'bench']);
    expect(stageMapRows(checking)[0].sentence).toBe('Story, now. Words to check.');
    const cast = facts({ stage: 'style', done: ['story'], next: 'see_cast' });
    expect(table(cast)[1]).toEqual(['Look', 'Now', 'Words checked', 'See the cast and look', 'bench']);
    // Planning: the storyboard is reviewed on the bench; what is left reads as for any comic.
    const storyboard = facts({ stage: 'plan', done: ['story', 'style'], pages: 3, planned: 3, next: 'review_storyboard' });
    expect(table(storyboard)[2]).toEqual(['Pages', 'Now', 'The plan is ready to review', 'Review the storyboard', 'bench']);
  });
});
