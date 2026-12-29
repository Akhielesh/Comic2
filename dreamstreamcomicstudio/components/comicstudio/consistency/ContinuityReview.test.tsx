import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { applyOp, type DocOp } from '../../../shared/comic/ops';
import { pageOf } from '../../../shared/comic/__fixtures__/consistencyBooks';
import { PageCard } from '../board/PagesTab';
import { makeFakeStudio, makeSampleDoc } from '../conversation/testing/fixtures';
import { ContinuityReview } from './ContinuityReview';

it('reads saved style and panel observations in a named list and resolves only known visual references', () => {
  const doc = makeSampleDoc();
  const page = doc.pages[1];
  page.render.anchorKeys = ['prev:pg_1'];
  page.render.qc = {
    score: 0.724,
    checkedAt: 1,
    findings: [
      { id: 'style', kind: 'style', panel: 0, severity: 'minor', note: 'The line weight changes from fine ink to thick outlines.' },
      { id: 'color', kind: 'continuity', panel: 2, severity: 'minor', note: 'The scarf changes color.' },
      { id: 'old', kind: 'style', panel: 2, severity: 'minor', note: 'Earlier palette concern.', dismissed: true }
    ],
    issues: [
      'The line weight changes from fine ink to thick outlines.', 'The scarf changes color.', 'Earlier palette concern.',
      'The shadows differ from prev:pg_1.', 'Check prev:pg_other.', 'Check u/member/p/book/ref/source.webp.',
      'Open https://example.invalid/art?token=example', '<img src=x>', 'QC score: 0.724'
    ]
  };
  const studio = makeFakeStudio({ doc });
  render(<ContinuityReview studio={studio} doc={doc} page={page} onClose={vi.fn()} />);
  const section = within(screen.getByRole('region', { name: 'Review notes on this drawing' }));
  expect(section.getByRole('heading', { level: 3 })).toBeVisible();
  const list = within(section.getByRole('list', { name: 'Review notes on this drawing' }));
  expect(list.getAllByRole('listitem').map(item => item.textContent)).toEqual([
    'The line weight changes from fine ink to thick outlines.',
    'Panel 2 · The scarf changes color.',
    'The shadows differ from reference page 1.'
  ]);
  expect(section.queryByRole('link')).toBeNull();
  expect(studio.act).not.toHaveBeenCalled();
});

it('does not infer a clean result or print a score when the saved check has no displayable observations', () => {
  const doc = makeSampleDoc();
  doc.pages[0].render.qc = { score: 0.948, checkedAt: 1, issues: ['token=private', 'See file:///root/reference.png'] };
  render(<ContinuityReview studio={makeFakeStudio({doc})} doc={doc} page={doc.pages[0]} onClose={vi.fn()} />);
  expect(screen.queryByRole('region', { name: 'Review notes on this drawing' })).toBeNull();
  expect(screen.getByRole('dialog')).not.toHaveTextContent(/0\.948|94\.8|token=|reference\.png|passed the check/i);
});

it('withholds a quarantined drawing and its review notes together', () => {
  const doc = makeSampleDoc();
  const page = doc.pages[0];
  page.render.asset!.safety = { quarantined:true, at:1 };
  page.render.qc = { score:0.4, checkedAt:1, issues:['A drawing detail withheld with the image.'] };
  const studio = makeFakeStudio({doc});
  render(<ContinuityReview studio={studio} doc={doc} page={page} onClose={vi.fn()} />);
  expect(screen.queryByRole('img')).toBeNull();
  expect(screen.queryByRole('region', { name: 'Review notes on this drawing' })).toBeNull();
  expect(screen.queryByText('A drawing detail withheld with the image.')).toBeNull();
});

it('shows earlier artwork actually used by the drawing and omits unrecognized project references', () => {
  const doc = makeSampleDoc();
  const page = doc.pages[1];
  page.render = { ...doc.pages[0].render, anchorKeys:['prev:pg_1','prev:unknown','style:board'] };
  render(<ContinuityReview studio={makeFakeStudio({doc})} doc={doc} page={page} onClose={vi.fn()} />);
  expect(screen.getByText('This drawing used artwork from page 1 as a visual reference.')).toBeVisible();
  expect(screen.queryByText(/prev:|unknown/)).toBeNull();
});

it('shows the actual drawing check, inspects original art and undoes a change to an existing writer direction', async () => {
  const doc = makeSampleDoc();
  doc.pages[0].continuity = { by:'writer', cast:{c_maya:{outfit:'Wool coat'}} };
  doc.pages[0].render.qc = { score:0.8, issues:['The sleeve color changed.'], checkedAt:0 };
  const studio = makeFakeStudio({doc, urlFor: (_asset, opts) => opts?.width ? '/private-thumb' : '/private-original' });
  const review = (current: typeof doc) => <ContinuityReview studio={studio} doc={current} page={current.pages[0]} onClose={vi.fn()} />;
  const {rerender} = render(review(doc));
  expect(screen.getByText('The sleeve color changed.')).toBeVisible();
  fireEvent.click(screen.getByRole('button',{name:'Inspect artwork'}));
  expect(screen.getByRole('img',{name:'Current drawing of page 1'})).toHaveAttribute('src','/private-original');
  fireEvent.change(screen.getByLabelText('Correct detail'), {target:{value:'Coat with a blue cuff'}});
  fireEvent.click(screen.getByRole('button',{name:'Save correction'}));
  await screen.findByText('Correction saved to this comic.');
  const changed = applyOp(doc, studio.patch.mock.calls[0][0][0] as DocOp);
  rerender(review(changed));
  fireEvent.click(screen.getByRole('button',{name:'Undo last correction'}));
  await screen.findByText('Previous details restored.');
  const restored = applyOp(changed, studio.patch.mock.calls[1][0][0] as DocOp);
  expect(restored.pages[0].continuity).toEqual(doc.pages[0].continuity);
  expect(studio.act).not.toHaveBeenCalled();
});

/** Continuity is a row of the page card's menu. */
const openContinuity = (n: number) => {
  fireEvent.click(screen.getByRole('button', {name:`Page ${n} actions`}));
  fireEvent.click(screen.getByRole('menuitem', {name:'Check continuity'}));
};

it('opens from a normal page card, saves once, shows where the artist will use the correction, and supports removal', async () => {
  const doc = makeSampleDoc();
  doc.pages = Array.from({length: 14}, (_, i) => pageOf(i + 1, [{cast:['c_maya']}]));
  const studio = makeFakeStudio({ doc });
  const control = { onToggleSelect:vi.fn(), selected:false, byok:true, studio };
  const card = (value: typeof doc, n: number) => <PageCard {...control} doc={value} page={value.pages[n-1]} />;
  const {rerender} = render(card(doc, 11));
  openContinuity(11);
  const dialog = within(screen.getByRole('dialog', {name:'Continuity · Page 11'}));
  fireEvent.change(dialog.getByLabelText('Correct detail'), {target:{value:'Teal jacket with one brass button'}});
  fireEvent.click(dialog.getByRole('button', {name:'Save correction'}));
  await dialog.findByText('Correction saved to this comic.');
  expect(studio.patch).toHaveBeenCalledTimes(1);
  const saved = applyOp(doc, studio.patch.mock.calls[0][0][0] as DocOp);
  rerender(card(saved,11));
  expect(dialog.getByText('From page 11 · Used when drawing pages 11–14')).toBeVisible();
  expect(dialog.getByRole('button',{name:'Save correction'})).toBeDisabled();
  fireEvent.click(dialog.getByRole('button',{name:'Close'}));
  rerender(card(saved,12));
  openContinuity(12);
  expect(screen.getByLabelText('Correct detail')).toHaveValue('Teal jacket with one brass button');
  expect(screen.queryByRole('button',{name:'Remove page correction'})).toBeNull();
  fireEvent.click(screen.getByRole('button',{name:'Close'}));
  rerender(card(saved,11));
  openContinuity(11);
  fireEvent.click(screen.getByRole('button',{name:'Remove page correction'}));
  await screen.findByText('Page correction removed.');
  expect(studio.patch).toHaveBeenCalledTimes(2);
  expect(studio.act).not.toHaveBeenCalled();
});

it('keeps a rejected edit visible and never tells the creator it was saved', async () => {
  const doc = makeSampleDoc();
  const studio = makeFakeStudio({doc});
  studio.patch.mockImplementation(async (_ops, options) => { options.onFailed(false); });
  render(<ContinuityReview studio={studio} doc={doc} page={doc.pages[0]} onClose={vi.fn()} />);
  fireEvent.change(screen.getByLabelText('Correct detail'), {target:{value:'Plaid coat'}});
  fireEvent.click(screen.getByRole('button',{name:'Save correction'}));
  await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('save could not be confirmed'));
  expect(screen.getByLabelText('Correct detail')).toHaveValue('Plaid coat');
  expect(screen.queryByText('Correction saved to this comic.')).toBeNull();
  expect(studio.act).not.toHaveBeenCalled();
});


it('dismisses and restores a saved legacy observation on the same drawing without starting a render', async () => {
  const doc = makeSampleDoc();
  doc.pages[0].render.qc = { score: 0.86, checkedAt: 44, issues: ['The tower palette is wrong.'] };
  const studio = makeFakeStudio({doc});
  const view = (d: typeof doc) => <ContinuityReview studio={studio} doc={d} page={d.pages[0]} onClose={vi.fn()} />;
  const {rerender} = render(view(doc));
  const dismiss = screen.getByRole('button',{name:'Dismiss finding'});
  expect(dismiss).toHaveAccessibleDescription('The tower palette is wrong.');
  fireEvent.click(dismiss);
  await screen.findByText('Finding dismissed for this drawing.');
  let updated = applyOp(doc, studio.patch.mock.calls[0][0][0]);
  rerender(view(updated));
  fireEvent.click(screen.getByText('Dismissed findings (1)'));
  const restore = screen.getByRole('button',{name:'Restore finding'});
  expect(restore).toHaveAccessibleDescription('The tower palette is wrong.');
  fireEvent.click(restore);
  await screen.findByText('Finding restored for this drawing.');
  updated = applyOp(updated, studio.patch.mock.calls[1][0][0]);
  rerender(view(updated));
  expect(screen.getByRole('button',{name:'Dismiss finding'})).toBeVisible();
  expect(studio.act).not.toHaveBeenCalled();
});

it('keeps the finding visible after an unconfirmed dismissal', async () => {
  const doc = makeSampleDoc();
  doc.pages[0].render.qc = { score: 0.8, checkedAt: 3, issues: ['The shield shape is incorrect.'] };
  const studio = makeFakeStudio({doc});
  studio.patch.mockImplementation(async (_ops, options) => { options.onFailed(false); });
  render(<ContinuityReview studio={studio} doc={doc} page={doc.pages[0]} onClose={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', {name:'Dismiss finding'}));
  await screen.findByText(/change could not be confirmed/i);
  expect(screen.getByRole('button',{name:'Dismiss finding'})).toBeVisible();
  expect(screen.queryByRole('button',{name:'Restore finding'})).toBeNull();
});

// code-recent-dismiss-focus-loss: the pressed button moves to the other list (it unmounts), so focus fell to the page
// body. It lands on a stable target once the save settles; the status line still says what happened.
describe('focus after Dismiss finding / Restore finding', () => {
  const view = (studio: ReturnType<typeof makeFakeStudio>, d: ReturnType<typeof makeSampleDoc>) => <ContinuityReview studio={studio} doc={d} page={d.pages[0]} onClose={vi.fn()} />;
  const withIssues = (issues: string[]) => {
    const doc = makeSampleDoc();
    doc.pages[0].render.qc = { score: 0.8, checkedAt: 12, issues };
    return doc;
  };
  const press = (button: HTMLElement) => {
    button.focus();
    fireEvent.click(button);
  };
  /** The studio applies the op optimistically: the note moves before the save resolves. */
  const optimistic = (studio: ReturnType<typeof makeFakeStudio>, doc: ReturnType<typeof makeSampleDoc>, rerender: (ui: React.ReactElement) => void) => {
    let current = doc;
    let release!: () => void;
    studio.patch.mockImplementation(async (ops: DocOp[]) => {
      current = applyOp(current, ops[0]);
      rerender(view(studio, current));
      await new Promise<void>((resolve) => { release = resolve; });
    });
    return { finish: async () => { await act(async () => { release(); }); }, doc: () => current };
  };
  /**
   * A save that is not confirmed, as the studio does it: the op applies optimistically (the note moves and its button
   * unmounts), then the rollback hands back the doc as it was (a new button mounts) and onFailed fires before it settles.
   */
  const unconfirmed = (studio: ReturnType<typeof makeFakeStudio>, doc: ReturnType<typeof makeSampleDoc>, rerender: (ui: React.ReactElement) => void) => {
    let release!: () => void;
    studio.patch.mockImplementation(async (ops: DocOp[], options: { onFailed: (retryable: boolean) => void }) => {
      rerender(view(studio, applyOp(doc, ops[0])));
      await new Promise<void>((resolve) => { release = resolve; });
      rerender(view(studio, doc));
      options.onFailed(false);
    });
    return { finish: async () => { await act(async () => { release(); }); } };
  };

  it('Dismiss moves focus to the next active note, keeps every note button disabled while saving, and announces', async () => {
    const doc = withIssues(['The scarf changes colour.', 'The tower lost a floor.', 'The cat has no tail.']);
    const studio = makeFakeStudio({ doc });
    const { rerender } = render(view(studio, doc));
    const save = optimistic(studio, doc, rerender);
    const [first] = screen.getAllByRole('button', { name: 'Dismiss finding' });
    expect(first).toHaveAccessibleDescription('The scarf changes colour.');
    press(first);
    // While the save is in flight every note button is disabled (unchanged behaviour) and nothing has focus yet.
    for (const b of screen.getAllByRole('button', { name: /(Dismiss|Restore) finding/ })) expect(b).toBeDisabled();
    await save.finish();
    await screen.findByText('Finding dismissed for this drawing.');
    expect(screen.getByRole('status')).toHaveTextContent('Finding dismissed for this drawing.');
    const next = screen.getAllByRole('button', { name: 'Dismiss finding' })[0];
    expect(next).toHaveAccessibleDescription('The tower lost a floor.');
    await waitFor(() => expect(next).toHaveFocus());
    expect(next).toBeEnabled();
  });

  it('Dismissing the last active note opens "Dismissed findings" and focuses its summary', async () => {
    const doc = withIssues(['The tower palette is wrong.']);
    const studio = makeFakeStudio({ doc });
    const { rerender } = render(view(studio, doc));
    const save = optimistic(studio, doc, rerender);
    press(screen.getByRole('button', { name: 'Dismiss finding' }));
    await save.finish();
    const summary = await screen.findByText('Dismissed findings (1)');
    await waitFor(() => expect(summary).toHaveFocus());
    expect(summary.closest('details')).toHaveProperty('open', true);
    expect(screen.getByRole('button', { name: 'Restore finding' })).toBeVisible();
  });

  it('works when the new doc arrives only after the save resolves (a parent that re-renders later)', async () => {
    const doc = withIssues(['The tower palette is wrong.']);
    const studio = makeFakeStudio({ doc });
    const { rerender } = render(view(studio, doc));
    press(screen.getByRole('button', { name: 'Dismiss finding' }));
    await screen.findByText('Finding dismissed for this drawing.');
    rerender(view(studio, applyOp(doc, studio.patch.mock.calls[0][0][0] as DocOp)));
    const summary = screen.getByText('Dismissed findings (1)');
    await waitFor(() => expect(summary).toHaveFocus());
    expect(summary.closest('details')).toHaveProperty('open', true);
  });

  it('Restore moves focus to the next dismissed note, and the last one to its own Dismiss button', async () => {
    let doc = withIssues(['The scarf changes colour.', 'The tower lost a floor.']);
    const studio = makeFakeStudio({ doc });
    const { rerender } = render(view(studio, doc));
    let save = optimistic(studio, doc, rerender);
    press(screen.getAllByRole('button', { name: 'Dismiss finding' })[0]);
    await save.finish();
    press(screen.getByRole('button', { name: 'Dismiss finding' }));
    await save.finish();
    doc = save.doc();
    expect(screen.getAllByRole('button', { name: 'Restore finding' })).toHaveLength(2);
    save = optimistic(studio, doc, rerender);
    press(screen.getAllByRole('button', { name: 'Restore finding' })[0]);
    await save.finish();
    await screen.findByText('Finding restored for this drawing.');
    const remaining = screen.getByRole('button', { name: 'Restore finding' });
    expect(remaining).toHaveAccessibleDescription('The tower lost a floor.');
    await waitFor(() => expect(remaining).toHaveFocus());
    press(remaining);
    await save.finish();
    // The dismissed list is empty (its <details> is gone): focus follows the note to its Dismiss button.
    expect(screen.queryByText(/^Dismissed findings/)).toBeNull();
    const own = screen.getByRole('button', { name: 'Dismiss finding', description: 'The tower lost a floor.' });
    await waitFor(() => expect(own).toHaveFocus());
  });

  it('a Dismiss that is not confirmed puts focus back on the same button, where the note still is', async () => {
    const doc = withIssues(['The shield shape is incorrect.', 'The sky is the wrong blue.']);
    const studio = makeFakeStudio({ doc });
    const { rerender } = render(view(studio, doc));
    const save = unconfirmed(studio, doc, rerender);
    press(screen.getAllByRole('button', { name: 'Dismiss finding' })[1]);
    // Optimistically the note went to "Dismissed findings": the pressed button is gone, and focus with it.
    expect(screen.getAllByRole('button', { name: 'Dismiss finding' })).toHaveLength(1);
    await save.finish();
    await screen.findByText(/change could not be confirmed/i);
    // Rolled back: the note's button is a new element, in its old place, and it has the focus.
    const back = screen.getByRole('button', { name: 'Dismiss finding', description: 'The sky is the wrong blue.' });
    await waitFor(() => expect(back).toHaveFocus());
    expect(screen.queryByRole('button', { name: 'Restore finding' })).toBeNull();
  });

  it('a Restore of the only dismissed finding that is not confirmed reopens "Dismissed findings" with focus on Restore', async () => {
    const doc = withIssues(['The tower palette is wrong.']);
    const studio = makeFakeStudio({ doc });
    const { rerender } = render(view(studio, doc));
    const dismiss = optimistic(studio, doc, rerender);
    press(screen.getByRole('button', { name: 'Dismiss finding' }));
    await dismiss.finish();
    await waitFor(() => expect(screen.getByText('Dismissed findings (1)')).toHaveFocus());
    const save = unconfirmed(studio, dismiss.doc(), rerender);
    press(screen.getByRole('button', { name: 'Restore finding' }));
    // Optimistically the dismissed list is empty: its <details> unmounts.
    expect(screen.queryByText(/^Dismissed findings/)).toBeNull();
    await save.finish();
    await screen.findByText(/change could not be confirmed/i);
    // The rollback mounts a new, closed <details>; a browser focuses nothing inside a closed one, so it is opened.
    await waitFor(() => expect(screen.getByRole('button', { name: 'Restore finding' })).toHaveFocus());
    const back = screen.getByRole('button', { name: 'Restore finding' });
    expect(back.closest('details')).toHaveProperty('open', true);
    expect(back).toBeVisible();
  });

  it('never takes focus from a field the person moved to meanwhile', async () => {
    const doc = withIssues(['The tower palette is wrong.', 'The cat has no tail.']);
    const studio = makeFakeStudio({ doc });
    let release!: () => void;
    studio.patch.mockImplementation(() => new Promise<void>((resolve) => { release = resolve; }));
    const { rerender } = render(view(studio, doc));
    press(screen.getAllByRole('button', { name: 'Dismiss finding' })[0]);
    const close = screen.getByRole('button', { name: 'Close' });
    close.focus();
    await act(async () => { release(); });
    rerender(view(studio, applyOp(doc, studio.patch.mock.calls[0][0][0] as DocOp)));
    await screen.findByText('Finding dismissed for this drawing.');
    expect(close).toHaveFocus();
  });
});
