// One calm reply in the chat (docs/features/comic-studio-v4.md § One calm reply): a live card that only repeats the words
// steps aside, a question is asked once, Keep it is answered on this device, "See your book" goes to the Book card, and a
// step that only shows something says nothing about money.

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import type { Card, ComicDoc, Gate, Msg, NextStep, RenderState } from '../../../shared/comic/doc';
import { KEEP_IT, READ_THE_PAGES, SEE_WHAT_CHANGED } from '../../../shared/comic/chipPolicy';
import { __resetKeptTakes, isTakeKept } from './keptTakes';
import { AssistantMessage } from './MessageItem';
import { makeFakeStudio, makeSampleDoc, resetUsageStatus, showDollarPrices, showUsagePrices, type FakeStudio } from './testing/fixtures';

beforeEach(() => {
  showDollarPrices();
  __resetKeptTakes();
});
afterEach(resetUsageStatus);

const msg = (text: string, extra: Partial<Msg> = {}): Msg => ({ id: 'a1', role: 'assistant', text, at: 1, ...extra });
const show = (m: Msg, studio: FakeStudio = makeFakeStudio(), props: Partial<React.ComponentProps<typeof AssistantMessage>> = {}) =>
  render(<AssistantMessage msg={m} studio={studio} showSuggestions {...props} />);
const labels = () => {
  const row = screen.queryByRole('group', { name: 'Next steps' });
  return row ? within(row).queryAllByRole('button').map((b) => b.querySelector('[data-next-step-label]')?.textContent) : [];
};
const slot = (id: string) => document.querySelector(`[data-card-slot="${id}"]`);

const gate: Gate = {
  id: 'g1', action: { type: 'render_cover' }, title: 'Draw the cover?', summary: 'The cover.', estimateUsd: 0.09, imageCount: 1, model: 'm', createdAt: 1, status: 'open', reason: 'policy'
};
const gateCard: Card = { type: 'gate', id: 'c_gate', gateId: 'g1' };

describe('one thing at a time', () => {
  const info = (text: string, tone: 'info' | 'warn' = 'info'): Card => ({ type: 'notice', id: 'c_note', tone, text });

  it('an info line the reply already says is not shown twice; a warning always stays', () => {
    const words = 'I moved the lighthouse to page 3. Page 2 is calmer now.';
    const { unmount } = show(msg(words, { cards: [info('I moved the lighthouse to page 3.')] }));
    expect(slot('c_note')).toBeNull();
    unmount();
    const other = show(msg(words, { cards: [info('Page 4 has more words than its panels hold.')] }));
    expect(slot('c_note')).not.toBeNull();
    other.unmount();
    show(msg(words, { cards: [info('I moved the lighthouse to page 3.', 'warn')] }));
    expect(slot('c_note')).not.toBeNull();
  });

  it('an older reply’s recap steps aside while its Approve is open, and is back once it closed', () => {
    const cards: Card[] = [{ type: 'recap', id: 'c_recap' }, gateCard];
    const open = show(msg('Here is the cover.', { cards }), makeFakeStudio({ doc: makeSampleDoc({ gate }) }));
    expect(slot('c_recap')).toBeNull();
    expect(slot('c_gate')).not.toBeNull(); // what must be seen is never hidden
    open.unmount();
    show(msg('Here is the cover.', { cards }), makeFakeStudio({ doc: makeSampleDoc({ gate: { ...gate, status: 'approved' } }) }));
    expect(slot('c_recap')).not.toBeNull();
  });

  it('a reply whose words are the question asks it once; the card keeps its name', () => {
    const question = 'Should the storm come at night or in the morning?';
    const card: Card = { type: 'options', id: 'c_q', question, choices: [{ id: 'n', label: 'At night' }, { id: 'm', label: 'In the morning' }] };
    const { unmount } = show(msg(`The harbour is ready. ${question}`, { cards: [card] }));
    expect(screen.getAllByText(new RegExp(question.replace('?', '\\?')))).toHaveLength(1);
    expect(screen.getByRole('button', { name: /At night/ })).toBeInTheDocument();
    expect(within(slot('c_q') as HTMLElement).getByRole('region', { name: question })).toBeInTheDocument();
    unmount();
    // Words that say something else leave the question on its card.
    show(msg('The harbour is ready.', { cards: [card] }));
    expect(within(slot('c_q') as HTMLElement).getByText(question)).toBeInTheDocument();
  });
});

describe('the chips: one main step, one quiet other', () => {
  const cover: NextStep = { label: 'Make the cover', action: { type: 'render_cover', quotedUsd: 0.07 } as never, usd: 0.07 };
  const steps = () => within(screen.getByRole('group', { name: 'Next steps' })).getAllByRole('button').map((b) => `${b.dataset.step}: ${b.textContent}`);

  it('reading, sharing and opening say nothing about money; the price is ink on the well', () => {
    show(msg('Your pages are drawn.', { nextSteps: [cover, { label: 'Fix a page', client: { type: 'open_tab', tab: 'pages' }, usd: 0 }] }));
    expect(steps()).toEqual(['main: Make the cover, ≈$0.07', 'quiet: Fix a page']);
    expect(screen.getByRole('group', { name: 'Next steps' })).not.toHaveTextContent('Free');
  });

  it('a chip that only opens the pages is not offered while they are on screen beside the chat', () => {
    const m = msg('Your pages are written.', { cards: [gateCard], nextSteps: [READ_THE_PAGES, cover] });
    const doc = makeSampleDoc({ gate });
    const { unmount } = show(m, makeFakeStudio({ doc }));
    expect(labels()).toEqual(['Read the pages']);
    unmount();
    show(m, makeFakeStudio({ doc, pagesInView: true }));
    expect(labels()).toEqual([]);
  });

  it('a step taken out because its pages are on screen leaves no other step as the main one', () => {
    const read: NextStep = { label: 'Read it', client: { type: 'open_reader' } };
    const m = msg('She stands closer now.', { nextSteps: [SEE_WHAT_CHANGED, read] });
    const doc = makeSampleDoc();
    doc.pages.forEach((p) => (p.render = { ...p.render, status: 'ready', asset: { path: `${p.id}.webp`, source: 'generated', at: 1 }, specHash: 'the old way' }));
    const { unmount } = show(m, makeFakeStudio({ doc }));
    expect(steps()).toEqual(['main: See what changed', 'quiet: Read it']);
    unmount();
    show(m, makeFakeStudio({ doc, pagesInView: true }));
    expect(steps()).toEqual(['quiet: Read it']);
  });

  it('people who see a share of their usage never see dollars', () => {
    showUsagePrices();
    show(msg('Your pages are drawn.', { nextSteps: [cover] }));
    expect(screen.getByRole('group', { name: 'Next steps' }).textContent).toMatch(/of your usage/);
    expect(screen.getByRole('group', { name: 'Next steps' }).textContent).not.toMatch(/\$/);
  });

  it('"See your book" leads when the book is the next step: it brings the Book card into view and moves focus to it, and sends nothing', () => {
    const studio = makeFakeStudio();
    const see: NextStep = { label: 'See your book', client: { type: 'show_book' } };
    const book = document.createElement('section');
    book.tabIndex = -1;
    book.setAttribute('data-approval-open', 'true');
    book.scrollIntoView = vi.fn();
    // The phone keeps a second chat behind the board: a card nobody can reach is never the one that is shown.
    const behind = document.createElement('div');
    behind.setAttribute('inert', '');
    behind.innerHTML = '<section data-approval-open="true" tabindex="-1"></section>';
    document.body.append(book, behind);
    try {
      show(msg('Maya has a red scarf now.', { nextSteps: [see] }), studio);
      expect(steps()).toEqual(['main: See your book']);
      fireEvent.click(screen.getByRole('button', { name: 'See your book' }));
      expect(book.scrollIntoView).toHaveBeenCalledTimes(1);
      expect(document.activeElement).toBe(book);
      expect(studio.act).not.toHaveBeenCalled();
      expect(studio.send).not.toHaveBeenCalled();
      expect(studio.runNextStep).not.toHaveBeenCalled();
    } finally {
      book.remove();
      behind.remove();
    }
  });

  it('after another step "See your book" is the quiet other', () => {
    show(msg('Maya has a red scarf now.', { nextSteps: [{ label: 'Change the characters' }, { label: 'See your book', client: { type: 'show_book' } }] }));
    expect(steps()).toEqual(['main: Change the characters', 'quiet: See your book']);
  });

  it('"See your book" with no Book card on the screen asks the studio to put it back (free)', () => {
    const studio = makeFakeStudio();
    show(msg('Maya has a red scarf now.', { nextSteps: [{ label: 'See your book', client: { type: 'show_book' } }] }), studio);
    fireEvent.click(screen.getByRole('button', { name: 'See your book' }));
    expect(studio.act).toHaveBeenCalledWith({ type: 'offer_book' });
  });
});

describe('a picture drawn again: keep it, or the other take', () => {
  const ready = (path: string, earlier?: string): RenderState =>
    ({ status: 'ready', updatedAt: 5, asset: { path, source: 'generated', at: 5 }, history: earlier ? [{ path: earlier, source: 'generated', at: 1 }] : [] }) as RenderState;
  const redrawn = (path = 'u/p1-v2.webp', earlier = 'u/p1-v1.webp'): ComicDoc => {
    const d = makeSampleDoc();
    d.pages[0] = { ...d.pages[0], render: ready(path, earlier) };
    return d;
  };
  const page = { kind: 'page' as const, id: 'pg_1' };
  const again: NextStep = { label: 'Try again', action: { type: 'render_pages', pageIds: ['pg_1'], force: true, quotedUsd: 0.07 } as never, usd: 0.07 };
  const back: NextStep = { label: 'Go back', action: { type: 'restore_render', target: page, path: 'u/p1-v1.webp' }, usd: 0 };
  const own: NextStep = { label: 'Draw pages 2 and 3', action: { type: 'render_pages', pageIds: ['pg_2', 'pg_3'], quotedUsd: 0.14 } as never, usd: 0.14 };
  const result = (other: NextStep) =>
    msg('Page 1 is drawn.', { nextSteps: [KEEP_IT, other, own], cards: [{ type: 'renders', id: 'c_run', label: 'Drawing page 1', targets: [page] }] });

  it('asks that first, with nothing else beside it', () => {
    show(result(again), makeFakeStudio({ doc: redrawn() }));
    expect(labels()).toEqual(['Keep it', 'Try again']);
  });

  it('Keep it is answered here: nothing is sent or spent, the comic’s own next step comes up, and focus stays', () => {
    const studio = makeFakeStudio({ doc: redrawn() });
    show(result(again), studio);
    fireEvent.click(screen.getByRole('button', { name: 'Keep it' }));
    expect(studio.send).not.toHaveBeenCalled();
    expect(studio.act).not.toHaveBeenCalled();
    expect(studio.runNextStep).not.toHaveBeenCalled();
    expect(labels()).toEqual(['Draw pages 2 and 3']);
    const note = document.querySelector('[data-chips-note]') as HTMLElement;
    expect(note).toHaveTextContent('Kept.');
    expect(document.activeElement).toBe(note);
    expect(isTakeKept(studio.doc!.id, 'u/p1-v2.webp')).toBe(true);
  });

  it('kept with nothing left to do still says so', () => {
    show({ ...result(again), nextSteps: [KEEP_IT, again] }, makeFakeStudio({ doc: redrawn() }));
    fireEvent.click(screen.getByRole('button', { name: 'Keep it' }));
    expect(document.querySelector('[data-chips-note]')).toHaveTextContent('Kept.');
    expect(labels()).toEqual([]);
  });

  it('Go back is free and runs as it is; once the earlier picture is back, the next step comes up', async () => {
    const studio = makeFakeStudio({ doc: redrawn() });
    const { rerender } = show(result(back), studio);
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Go back, Free' })));
    expect(studio.runNextStep).toHaveBeenCalledWith(back);
    const undone = makeFakeStudio({ doc: redrawn('u/p1-v1.webp', 'u/p1-v2.webp') });
    rerender(<AssistantMessage msg={result(back)} studio={undone} showSuggestions />);
    expect(document.querySelector('[data-chips-note]')).toHaveTextContent('The earlier picture is back.');
    expect(labels()).toEqual(['Draw pages 2 and 3']);
  });

  it('the Change card asks by itself: the chips wait until its Keep', async () => {
    const doc = redrawn();
    doc.pages[0].panels = [{ ...doc.pages[0].panels[0], id: 'pn_1' }];
    const change: Card = { type: 'change', id: 'c_change', pageId: 'pg_1', panelIds: ['pn_1'], path: 'u/p1-v2.webp', parentPath: 'u/p1-v1.webp' };
    const m = msg('Panel 1 is drawn again.', { nextSteps: [KEEP_IT, back, own], cards: [change] });
    show(m, makeFakeStudio({ doc }));
    expect(labels()).toEqual([]);
    const { keepTake } = await import('./keptTakes');
    act(() => keepTake(doc.id, 'u/p1-v2.webp'));
    expect(labels()).toEqual(['Draw pages 2 and 3']);
  });

  it('a "Keep it" the Director wrote itself, with no picture beside it, stays a sentence that is sent', async () => {
    const studio = makeFakeStudio();
    show(msg('The storm could stay.', { nextSteps: [KEEP_IT] }), studio);
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Keep it' })));
    expect(studio.runNextStep).toHaveBeenCalledWith(KEEP_IT);
  });
});

describe('the first answer of a comic keeps its whole story while it streams', () => {
  const story = 'A paper boat sails down the gutter in the rain. It meets a snail who is afraid of water. The boat carries him to a dry step. At the end the sun is out, and the snail waves until the little boat is out of sight around the corner of the street.';
  const at = (users: number) => {
    const conversation: Msg[] = Array.from({ length: users }, (_, i) => ({ id: `u${i}`, role: 'user', text: 'Go on', at: i }));
    return makeFakeStudio({ doc: makeSampleDoc({ conversation }), caps: { ...makeFakeStudio().caps, simple: true } as never });
  };
  it('later answers fold sooner', () => {
    const { container, unmount } = render(<AssistantMessage msg={msg('')} draft={story} streaming studio={at(1)} />);
    const shown = (c: HTMLElement) => c.querySelector('.comicstudio-md')!.textContent!.length;
    const first = shown(container);
    unmount();
    const later = render(<AssistantMessage msg={msg('')} draft={story} streaming studio={at(2)} />);
    expect(first).toBeGreaterThanOrEqual(shown(later.container));
    expect(first).toBe(story.length);
  });
});
