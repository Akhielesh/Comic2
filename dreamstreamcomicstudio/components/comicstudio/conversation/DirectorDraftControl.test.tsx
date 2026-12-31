import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_CAPS } from '../../../shared/comic/capabilities';
import { createEmptyDoc } from '../../../shared/comic/doc';
import { formatUsd } from '../../../shared/comic/models';
import { PLAN_WRITER_PASSES, planUsd } from '../../../shared/comic/priceBook';
import { goldenBook } from '../../../shared/comic/handmade/__fixtures__/synthStory';
import { OPEN_HANDMADE_EVENT } from '../handmade/openBench';
import { makeFakeStudio, makeSampleDoc, resetUsageStatus, showUsagePrices } from './testing/fixtures';
import { DirectorDraftControl, DraftingSheet, draftingMode, draftingOffered } from './DirectorDraftControl';

const empty = () => createEmptyDoc('project-17', 'The Moon Ferry', 10);
/** Director-led: the row at the top of the conversation opens the sheet. */
const open = () => fireEvent.click(screen.getByRole('button', { name: /^Drafting ·\s*Director-led$/ }));
/** Hands-on: the composer's + menu opens it ("Drafting"); here the sheet is rendered as that row leaves it. */
const renderSheet = (studio: ReturnType<typeof makeFakeStudio>, words: string) =>
  render(<DraftingSheet studio={studio} readComposerDraft={() => words} open onClose={() => undefined} anchorRef={{ current: null }} />);

describe('project Director drafting control', () => {
  it('a hands-on comic keeps the conversation’s room: no row at all, and + offers Drafting only while there is no plan', () => {
    for (const doc of [empty(), { ...empty(), directorDraft: { status: 'hands_on' as const, idea: 'Quiet harbor.' } }]) {
      const { container, unmount } = render(<DirectorDraftControl studio={makeFakeStudio({ doc })} readComposerDraft={() => ''} />);
      expect(container).toBeEmptyDOMElement();
      expect(draftingMode(doc)).toBe('Hands-on');
      expect(draftingOffered(doc)).toBe(true);
      unmount();
    }
    expect(draftingOffered(makeSampleDoc())).toBe(false);
    const led = makeSampleDoc({ directorDraft: { status: 'review', idea: 'Existing plan' } });
    expect(draftingMode(led)).toBe('Director-led');
    expect(draftingOffered(led)).toBe(true);
  });

  it('reuses the composed idea, charges only on the explicit action, and sends the displayed revision', async () => {
    const doc = { ...empty(), rev: 7 };
    const studio = makeFakeStudio({ doc });
    renderSheet(studio, 'A ferryman finds a second moon.');
    expect(screen.getByLabelText('Idea for the Director')).toHaveValue('A ferryman finds a second moon.');
    expect(studio.send).not.toHaveBeenCalled();
    expect(studio.act).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('Idea for the Director'), { target: { value: '  Two moons, one ferry.  ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Draft page plan' }));
    await waitFor(() => expect(studio.act).toHaveBeenCalledWith({ type: 'start_director_draft', idea: 'Two moons, one ferry.', expectedRev: 7 }));
    expect(studio.patch).not.toHaveBeenCalled();
  });

  it('on a hands-on comic, Draft page plan is the creator handing it back: it confirms the switch', async () => {
    const doc = { ...empty(), rev: 3, directorDraft: { status: 'hands_on' as const, idea: 'Quiet harbor.' } };
    const studio = makeFakeStudio({ doc });
    renderSheet(studio, '');
    fireEvent.click(screen.getByRole('button', { name: 'Draft page plan' }));
    await waitFor(() => expect(studio.act).toHaveBeenCalledWith({ type: 'start_director_draft', idea: 'Quiet harbor.', expectedRev: 3, confirmSwitch: true }));
  });

  // Handmade Books: a handmade book is never asked for an idea; its story is the child's words, made on the Book bench.
  it('on a handmade book it asks for no idea and opens the Book bench instead', () => {
    const doc = { ...empty(), handmade: goldenBook() };
    const studio = makeFakeStudio({ doc });
    const opened = vi.fn();
    window.addEventListener(OPEN_HANDMADE_EVENT, opened);
    renderSheet(studio, 'A dragon who is afraid of the dark.');
    expect(screen.queryByLabelText('Idea for the Director')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Draft page plan' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Open the Book bench' }));
    expect(opened).toHaveBeenCalledTimes(1);
    expect(studio.act).not.toHaveBeenCalled();
    window.removeEventListener(OPEN_HANDMADE_EVENT, opened);
  });

  it('never offers Draft page plan over a plan whose pages were all deleted (the server would refuse it)', () => {
    const doc = { ...empty(), planStatus: 'draft' as const, directorDraft: { status: 'hands_on' as const, idea: 'Quiet harbor.' } };
    renderSheet(makeFakeStudio({ doc }), '');
    expect(screen.queryByRole('button', { name: 'Draft page plan' })).toBeNull();
    expect(screen.getByText(/page plan has no pages left/)).toBeTruthy();
  });

  it('opening and reopening an already requested draft never starts it; hands-on is a distinct action', async () => {
    const doc = { ...empty(), directorDraft: { status: 'ready' as const, idea: 'Quiet harbor.' } };
    const studio = makeFakeStudio({ doc });
    render(<DirectorDraftControl studio={studio} readComposerDraft={() => 'Other unsent text'} />);
    open();
    expect(screen.getByLabelText('Idea for the Director')).toHaveValue('Quiet harbor.');
    expect(studio.act).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Switch to hands-on' }));
    await waitFor(() => expect(studio.act).toHaveBeenCalledWith({ type: 'take_over_director_draft' }));
    expect(studio.send).not.toHaveBeenCalled();
  });

  it('opens the actual saved pages for review without approving a gate or overwriting existing artwork', () => {
    const doc = makeSampleDoc({ directorDraft: { status: 'review', idea: 'Existing plan', pageId: 'pg_1' } });
    const studio = makeFakeStudio({ doc });
    render(<DirectorDraftControl studio={studio} readComposerDraft={() => ''} />);
    fireEvent.click(screen.getByRole('button', { name: 'Review page plan' }));
    expect(studio.setTab).toHaveBeenCalledWith('pages');
    open();
    expect(screen.queryByRole('button', { name: 'Draft page plan' })).toBeNull();
    expect(studio.act).not.toHaveBeenCalled();
    expect(studio.patch).not.toHaveBeenCalled();
  });

  it('opens the private reader straight from the completed book and shows the actual creative choices', () => {
    const doc = makeSampleDoc({ directorDraft: { status: 'review', idea: 'Existing plan' } });
    doc.pages = [doc.pages[0]];
    const studio = makeFakeStudio({ doc });
    render(<DirectorDraftControl studio={studio} readComposerDraft={() => ''} />);
    fireEvent.click(screen.getByRole('button', { name: 'Read comic' }));
    expect(studio.runClientAction).toHaveBeenCalledWith({ type: 'open_reader', immersive: true });
    open();
    expect(screen.getByLabelText('See the Director’s choices')).toHaveTextContent('Noir ink');
    expect(studio.act).not.toHaveBeenCalled();
  });

  it('counts pages the way the stage strip does: a withheld picture is not ready, so it never offers Read comic', () => {
    const doc = makeSampleDoc({ directorDraft: { status: 'review', idea: 'Existing plan' } });
    doc.pages = [doc.pages[0]];
    doc.pages[0].render = { ...doc.pages[0].render, asset: { ...doc.pages[0].render.asset!, safety: { quarantined: true, at: 1 } } };
    render(<DirectorDraftControl studio={makeFakeStudio({ doc })} readComposerDraft={() => ''} />);
    expect(screen.queryByRole('button', { name: 'Read comic' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Review page plan' })).toBeTruthy();
  });

  it('a book changed after it was drawn is still there to read, as the stage strip counts it', () => {
    const doc = makeSampleDoc({ directorDraft: { status: 'review', idea: 'Existing plan' } });
    doc.pages = [doc.pages[0]];
    doc.pages[0].render = { ...doc.pages[0].render, status: 'stale' };
    render(<DirectorDraftControl studio={makeFakeStudio({ doc })} readComposerDraft={() => ''} />);
    expect(screen.getByRole('button', { name: 'Read comic' })).toBeTruthy();
  });

  it('retains an edited brief when another tab changes the comic and refreshes before retry', async () => {
    const studio = makeFakeStudio({ doc: { ...empty(), rev: 2 } });
    studio.act.mockResolvedValue({ ok: false, gated: false, aborted: false, error: 'This comic changed.' });
    renderSheet(studio, 'A first idea.');
    fireEvent.change(screen.getByLabelText('Idea for the Director'), { target: { value: 'Keep my revision.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Draft page plan' }));
    await waitFor(() => expect(studio.refresh).toHaveBeenCalledTimes(1));
    expect(screen.getByRole('alert')).toHaveTextContent('This comic changed.');
    expect(screen.getByLabelText('Idea for the Director')).toHaveValue('Keep my revision.');
    expect(studio.act).toHaveBeenCalledTimes(1);
  });

  it('shows server progress and leaves interrupted projects available for an explicit retry', () => {
    const studio = makeFakeStudio({ doc: { ...empty(), directorDraft: { status: 'planning', idea: 'Harbor.' } } });
    const view = render(<DirectorDraftControl studio={studio} readComposerDraft={() => ''} />);
    expect(screen.getByRole('status')).toHaveTextContent('Planning pages');
    view.rerender(<DirectorDraftControl studio={{ ...studio, doc: { ...empty(), directorDraft: { status: 'interrupted', idea: 'Harbor.' } } }} readComposerDraft={() => ''} />);
    expect(screen.getByRole('status')).toHaveTextContent('Draft paused');
    open();
    expect(screen.getByLabelText('Idea for the Director')).toHaveValue('Harbor.');
    expect(screen.getByRole('button', { name: 'Draft page plan' })).toBeEnabled();
    expect(studio.act).not.toHaveBeenCalled();
  });
});

// Planning states its cost (docs/features/cost-optimization.md): the sheet says what this idea's plan uses, beside the
// button that spends it, in the person's words.
describe('Draft page plan states what planning uses', () => {
  afterEach(() => resetUsageStatus());
  const costLine = () => document.getElementById(screen.getByRole('button', { name: 'Draft page plan' }).getAttribute('aria-describedby')!)!;
  /** A 10-page comic: the plan is quoted at the comic's own count unless the idea states a length. */
  const tenPages = () => {
    const doc = empty();
    return { ...doc, format: { ...doc.format, pageCount: 10 } };
  };

  /** The pass and the bound its repairs can reach, as the Director's own offer states them. */
  const ownKeyLine = (pages: number) => {
    const pass = planUsd(pages, true);
    return `Planning ${pages} pages uses about ${formatUsd(pass)}, up to ${formatUsd(Math.round(PLAN_WRITER_PASSES * pass * 10000) / 10000)} if the plan needs a repair.`;
  };

  it('own key: the price for the pages this idea plans and its repair bound, following a stated length', () => {
    const studio = makeFakeStudio({ doc: tenPages(), byok: true, caps: { ...DEFAULT_CAPS, byok: true } });
    renderSheet(studio, 'A ferryman finds a second moon.');
    expect(costLine()).toHaveTextContent(ownKeyLine(10));
    fireEvent.change(screen.getByLabelText('Idea for the Director'), { target: { value: 'A 4 page comic: a ferryman finds a second moon.' } });
    expect(costLine()).toHaveTextContent(ownKeyLine(4));
    expect(screen.queryByText(/model allowance/)).toBeNull();
    // Ink, never a colour beside a spend.
    expect(costLine().className).toMatch(/text-\[var\(--ds-ink\)\]/);
    expect(studio.act).not.toHaveBeenCalled();
  });

  it('governed: a share of the usage, never dollars', () => {
    showUsagePrices(1);
    const studio = makeFakeStudio({ doc: tenPages(), byok: false });
    const { container } = renderSheet(studio, 'A ferryman finds a second moon.');
    expect(costLine()).toHaveTextContent(/^Planning 10 pages uses (?:about|less than) [\d.]+% of your usage(?:, up to [\d.]+% if the plan needs a repair)?\.$/);
    expect(document.body.textContent).not.toMatch(/\$|¢/);
    expect(container.textContent).not.toMatch(/\$/);
  });
});
