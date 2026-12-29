// The conflict card (agent-editor plan §3 A3.1, D3; ag-queue's pass): a one-line diff, Keep mine / Use the Director’s in
// the options recipe, Show me, right to left, never silent about what it cannot do. Synthetic fixtures only.
import React from 'react';
import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { DEFAULT_CAPS, type StudioCaps } from '../../../../shared/comic/capabilities';
import type { ConflictCard as ConflictCardData, ConflictItem, Msg } from '../../../../shared/comic/doc';
import { AssistantMessage } from '../MessageItem';
import { makeFakeStudio, makeSampleDoc } from '../testing/fixtures';
import { CardRenderer } from './CardRenderer';
import { BUSY_NOTE, ConflictCard, OFF_NOTE, TOO_BIG_NOTE, TOO_BIG_NO_PAGE_NOTE, conflictDiff, conflictHeading, diffTrims, moreText } from './ConflictCard';

const ON: StudioCaps = { ...DEFAULT_CAPS, liveAgent: { queue: false, steer: false, conflicts: true } };

const item = (id: string, over: Partial<ConflictItem> = {}): ConflictItem => ({
  id,
  where: { pageId: 'pg_2', panelId: 'pg_2_p2', lineId: 'pg_2_l1', label: 'page 2 · panel 2 · line 1' },
  mine: 'We have to go',
  theirs: 'Run!',
  proposed: [{ op: 'line', pageId: 'pg_2', panelId: 'pg_2_p2', id: 'pg_2_l1', patch: { text: 'Run!' } }],
  ...over
});

const card = (items: ConflictItem[], more?: number): ConflictCardData => ({ type: 'conflict', id: 'card_cf', items, ...(more ? { more } : {}) });

const setup = (data: ConflictCardData, caps: StudioCaps = ON, over: Record<string, unknown> = {}) => {
  const studio = makeFakeStudio({ caps, ...over });
  const view = render(<ConflictCard card={data} studio={studio} />);
  return { studio, view };
};

describe('ConflictCard', () => {
  const keepMine = () => screen.getByRole('button', { name: /^Keep mine/ });
  const useTheirs = () => screen.getByRole('button', { name: /^Use the Director’s/ });

  it('asks in the options recipe: Keep mine and Use the Director’s, each with its whole version under it', async () => {
    const { studio } = setup(card([item('cf_1')]));
    expect(screen.getByText('We both changed page 2 · panel 2 · line 1.')).toBeTruthy();
    // KID-2's text options: the label, then the version it keeps as the muted line (words, never a colour).
    expect(keepMine()).toHaveAttribute('data-option-text', 'mine:cf_1');
    // The label says whose it is, so the line under it is the version alone.
    expect(keepMine()).toHaveTextContent(/^Keep mineWe have to go$/);
    expect(useTheirs()).toHaveTextContent(/^Use the Director’sRun!$/);
    for (const b of [keepMine(), useTheirs()]) {
      expect(b.className).toContain('min-h-11');
      expect(b.className).toContain('text-start');
      expect(b.className).not.toMatch(/accent|hue|spark/);
    }
    fireEvent.click(keepMine());
    await waitFor(() => expect(studio.act).toHaveBeenCalledWith({ type: 'resolve_conflict', cardId: 'card_cf', itemIds: ['cf_1'], choice: 'mine' }));
    fireEvent.click(useTheirs());
    await waitFor(() => expect(studio.act).toHaveBeenCalledWith({ type: 'resolve_conflict', cardId: 'card_cf', itemIds: ['cf_1'], choice: 'theirs' }));
  });

  it('a one-line diff says what differs, with the shared words left out', () => {
    setup(card([item('cf_1', { mine: 'We meet on the roof at dawn.', theirs: 'We meet on the roof at midnight.' })]));
    const diff = document.querySelector('[data-conflict-diff]')!;
    expect(diff.textContent).toBe('What differs: Yours “…at dawn.” · Director’s “…at midnight.”');
    expect(diff.className).toContain('truncate');
    expect(diff.getAttribute('title')).toBe('Yours: We meet on the roof at dawn. · The Director’s: We meet on the roof at midnight.');
    expect(conflictDiff('Run', 'Run now')).toEqual({ mine: 'Run', theirs: 'Run now' });
    expect(conflictDiff('a b c d e', 'a b x d e')).toEqual({ mine: '…b c d…', theirs: '…b x d…' });
    expect(conflictDiff('', 'Run!')).toEqual({ mine: '', theirs: 'Run!' });
    expect(conflictDiff('Same  words', 'Same words')).toBeNull();
    expect(conflictDiff('x', 'y '.repeat(60), 20)!.theirs.length).toBeLessThanOrEqual(20);
  });

  // Review (ag-queue): for two versions that share no words the diff trimmed nothing, so the card showed each version
  // twice (the diff, then the line under each answer). It shows only when it leaves shared words out.
  it('the diff line shows only when it leaves out shared words: never the same words twice', () => {
    setup(card([item('cf_1')]));
    expect(document.querySelector('[data-conflict-diff]')).toBeNull();
    expect(screen.getAllByText('We have to go')).toHaveLength(1);
    expect(screen.getAllByText('Run!')).toHaveLength(1);
    expect(diffTrims('We have to go', 'Run!')).toBe(false);
    expect(diffTrims('Run', 'Run now')).toBe(true);
    expect(diffTrims('a b c', 'x b y')).toBe(false);
    expect(diffTrims('same', 'same')).toBe(false);
  });

  it('a descriptive version reads as itself under its answer, with no "Yours:" in front', () => {
    setup(card([item('cf_pages', { where: { label: 'the page plan' }, mine: 'Your changes to the pages.', theirs: 'Four pages, not three.' })]));
    expect(keepMine()).toHaveTextContent(/^Keep mineYour changes to the pages\.$/);
    expect(screen.queryByText(/Yours:/)).toBeNull();
  });

  it('where only one answer is offered (too big), the diff still says what the Director’s version was', () => {
    setup(card([item('cf_1', { proposed: [], tooBig: true })]));
    const diff = document.querySelector('[data-conflict-diff]')!;
    expect(diff.textContent).toBe('What differs: Yours “We have to go” · Director’s “Run!”');
  });

  it('the versions are rows that measure the card’s own width (never the window’s)', () => {
    setup(card([item('cf_1')]));
    const rows = document.querySelector('[data-conflict-options]')!;
    expect(rows.className).toContain('[container-type:inline-size]');
    expect(rows.innerHTML).not.toMatch(/\b(sm|md|lg):grid-cols-/);
    expect(rows.querySelectorAll('button')).toHaveLength(2);
  });

  it('"Not now" closes the question and changes nothing: the page keeps the creator’s version', () => {
    const { studio } = setup(card([item('cf_1')]));
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
    expect(studio.act).toHaveBeenCalledTimes(1);
    expect(studio.act).toHaveBeenCalledWith({ type: 'close_question', cardId: expect.any(String) });
  });

  it('right to left: logical sides, and each version isolated so lettering in another script never scrambles the line', () => {
    const studio = makeFakeStudio({ caps: ON });
    render(
      <div dir="rtl" style={{ width: 320 }}>
        <ConflictCard card={card([item('cf_ar', { mine: 'علينا أن نذهب الآن', theirs: 'علينا أن نركض!' })])} studio={studio} />
      </div>
    );
    const diff = document.querySelector('[data-conflict-diff]')!;
    expect(diff.className).toContain('text-start');
    expect(diff.className).not.toMatch(/text-(left|right)\b/);
    const isolated = [...diff.querySelectorAll('bdi')].map((b) => b.textContent);
    expect(isolated).toEqual(['…أن نذهب الآن', '…أن نركض!']);
    // The quote marks stay outside the isolates: the English chrome keeps its order.
    expect(diff.textContent).toContain('“…أن نذهب الآن”');
    // Review (ag-queue): the whole version under each answer was plain text, so a version ending in punctuation ("!")
    // had it drawn at the wrong end. Each one is isolated too.
    const lines = [...document.querySelectorAll('[data-option-text] [data-consequence]')];
    expect(lines).toHaveLength(2);
    expect(lines.map((l) => l.querySelector('bdi')?.textContent)).toEqual(['علينا أن نذهب الآن', 'علينا أن نركض!']);
    for (const l of lines) expect(l.childNodes).toHaveLength(1);
    // The options read in DOM order (Keep mine first), with start-aligned text and no left/right placement.
    const options = [...document.querySelectorAll('[data-option-text]')];
    expect(options.map((o) => o.getAttribute('data-option-text'))).toEqual(['mine:cf_ar', 'theirs:cf_ar']);
    for (const o of options) {
      expect(o.className).toContain('text-start');
      expect(o.className).not.toMatch(/\b(text-left|text-right|ml-|mr-|left-|right-)/);
    }
    // The off state's read-only versions are isolated too.
    render(
      <div dir="rtl">
        <ConflictCard card={card([item('cf_off', { mine: 'مرحبا', theirs: 'وداعا' })])} studio={makeFakeStudio({ caps: DEFAULT_CAPS })} />
      </div>
    );
    const tiles = document.querySelector('[data-conflict-versions]')!;
    expect([...tiles.querySelectorAll('bdi')].map((b) => b.textContent)).toEqual(['مرحبا', 'وداعا']);
  });

  it('FX-15 (switched off, read-only): the two versions split by the card\'s own width (12rem a tile), and a label can wrap', () => {
    setup(card([item('cf_1')]), DEFAULT_CAPS);
    const grid = document.querySelector('[data-conflict-versions]')!;
    const cls = grid.getAttribute('class')!.split(/\s+/);
    expect(cls).toContain('grid-cols-[repeat(auto-fit,minmax(min(100%,12rem),1fr))]');
    // The old rule split at the WINDOW's sm breakpoint: a 768 px tablet's chat column got two tiles too narrow for
    // "THE DIRECTOR'S" (one unbreakable word), and the label ran 3 px out of its tile.
    expect(cls.some((c) => /^sm:grid-cols-/.test(c))).toBe(false);
    const label = screen.getByText('The Director’s');
    expect(label.getAttribute('class')).toContain('[overflow-wrap:anywhere]');
  });

  // The card's half: it opens the page and asks for the balloon to be selected. The page editor's half (it starts with
  // that balloon selected, or selects it when already open) is board/PageEditor.showMe.test.tsx.
  it('Show me opens the page and asks for that balloon to be selected', () => {
    const { studio } = setup(card([item('cf_1')]));
    fireEvent.click(screen.getByRole('button', { name: 'Show me page 2 · panel 2 · line 1' }));
    expect(studio.openPage).toHaveBeenCalledWith('pg_2');
    expect(studio.setSelection).toHaveBeenCalledWith({ pageId: 'pg_2', lineIds: ['pg_2_l1'], surface: 'page_editor' });
  });

  it('a too-big item says so in plain words and offers no "Use the Director’s"', () => {
    setup(card([item('cf_1', { proposed: [], tooBig: true })]));
    expect(screen.getByText(TOO_BIG_NOTE)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Use the Director’s/ })).toBeNull();
    expect(keepMine()).toBeTruthy();
  });

  it('a too-big item with no page to open says so without pointing at a Show me it does not have', () => {
    setup(card([item('cf_plan', { where: { label: 'the page plan' }, proposed: [], tooBig: true })]));
    expect(screen.getByText(TOO_BIG_NO_PAGE_NOTE)).toBeTruthy();
    expect(screen.queryByText(TOO_BIG_NOTE)).toBeNull();
    expect(screen.queryByRole('button', { name: /Show me/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Use the Director’s/ })).toBeNull();
  });

  it('counts the collisions past the cap: "…and N more I left alone"', () => {
    setup(card([item('cf_1')], 3));
    expect(screen.getByText('…and 3 more I left alone')).toBeTruthy();
    expect(moreText(0)).toBeNull();
  });

  it('an answered item shows the outcome and no buttons', () => {
    setup(card([item('cf_1', { resolved: 'theirs' }), item('cf_2', { resolved: 'mine', where: { label: 'page 3 · panel 1 · line 1' } })]));
    expect(screen.getByText('Used the Director’s')).toBeTruthy();
    expect(screen.getByText('Kept yours')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Keep mine/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Show me/ })).toBeNull();
    expect(screen.getByText('Answered. Your choice is on the page.')).toBeTruthy();
  });

  it('several open items: per-item answers plus "Keep all mine" / "Use all the Director’s" (the applicable ones only)', async () => {
    const { studio } = setup(card([item('cf_1'), item('cf_2', { tooBig: true, proposed: [], where: { pageId: 'pg_2', label: 'page 2 · panel 1' } })]));
    expect(screen.getByText('We both changed 2 things on page 2.')).toBeTruthy();
    expect(screen.getAllByRole('button', { name: /^Keep mine/ })).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'Keep all mine' }));
    await waitFor(() => expect(studio.act).toHaveBeenCalledWith({ type: 'resolve_conflict', cardId: 'card_cf', itemIds: ['cf_1', 'cf_2'], choice: 'mine' }));
    fireEvent.click(screen.getByRole('button', { name: 'Use all the Director’s' }));
    await waitFor(() => expect(studio.act).toHaveBeenCalledWith({ type: 'resolve_conflict', cardId: 'card_cf', itemIds: ['cf_1'], choice: 'theirs' }));
  });

  it('with the conflict guard off the card stays readable, says why there are no answers, and still shows the page', () => {
    const { studio } = setup(card([item('cf_1')]), DEFAULT_CAPS);
    expect(screen.getByText(OFF_NOTE)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Keep mine/ })).toBeNull();
    expect(within(document.querySelector('[data-conflict-versions]') as HTMLElement).getByText('We have to go')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Show me/ }));
    expect(studio.openPage).toHaveBeenCalledWith('pg_2');
    expect(studio.act).not.toHaveBeenCalled();
  });

  it('while the Director works the answers wait, and say so', () => {
    setup(card([item('cf_1')]), ON, { messageBusy: true });
    expect((keepMine() as HTMLButtonElement).disabled).toBe(true);
    expect((useTheirs() as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(BUSY_NOTE)).toBeTruthy();
  });

  it('headings name one place, one page, or the count', () => {
    expect(conflictHeading([item('a')])).toBe('We both changed page 2 · panel 2 · line 1.');
    expect(conflictHeading([item('a'), item('b', { where: { label: 'page 5 · panel 1' } })])).toBe('We both changed 2 things while I was working.');
  });
});

describe('the conflict card in a director reply', () => {
  it('renders through CardRenderer and keeps the reply from being silent', () => {
    const data = card([item('cf_1')]);
    const msg: Msg = { id: 'msg_cf', role: 'assistant', text: '', at: 1, cards: [data] };
    const studio = makeFakeStudio({ caps: ON, doc: makeSampleDoc({ conversation: [msg] }) });
    const { container } = render(<AssistantMessage msg={msg} studio={studio} />);
    expect(container.textContent).not.toMatch(/This card couldn’t be shown/);
    expect(screen.queryByText('Done — the board shows the latest.')).toBeNull();
    const section = screen.getByRole('region', { name: 'Conflict' });
    expect(within(section).getByText('We have to go')).toBeTruthy();
    // And directly through the renderer.
    const direct = render(<CardRenderer card={data} studio={studio} />);
    expect(direct.container.textContent).toContain('We both changed page 2 · panel 2 · line 1.');
  });
});
