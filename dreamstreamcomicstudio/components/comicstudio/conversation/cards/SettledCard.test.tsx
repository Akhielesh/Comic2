// The settled row (PROGRAM3 SETTLE-UI; settle.md §5.3, §5.8; lead decision D3, CHANGED): one line, a mark, at most
// one plain link; no button, input or toggle; aria-live off; and the focus hand-off when a focused card settles.

import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Card, Msg } from '../../../../shared/comic/doc';
import type { CardSettle, SettledSummary } from '../../../../shared/comic/settle';
import { FOCUS_RING, TONE_TEXT } from '../../../chat/studioDesign';
import { makeFakeStudio, makeSampleDoc, resetUsageStatus, showDollarPrices } from '../testing/fixtures';
import { CardRenderer } from './CardRenderer';
import { SettledCard, settledV2DetailOf } from './SettledCard';

beforeEach(showDollarPrices);
afterEach(resetUsageStatus);

const FOCUSABLE = 'button, input, select, textarea, a[href], [tabindex]:not([tabindex="-1"])';
const card = (type: Card['type'], extra: Record<string, unknown> = {}): Card => ({ type, id: `c_${type}`, ...extra }) as Card;

describe('SettledCard', () => {
  it('done: a ✓ in the success ink; quiet: a dot and muted words; plain: the card’s own icon in ink', () => {
    const { container, rerender } = render(<SettledCard card={card('options')} summary={{ text: 'You picked Noir ink', tone: 'done' }} />);
    const mark = container.querySelector('[data-settle-mark="done"] svg')!;
    expect(mark.getAttribute('class')).toContain(TONE_TEXT.success);
    expect(screen.getByText('You picked Noir ink').className).toContain('text-[var(--ds-ink)]');

    rerender(<SettledCard card={card('options')} summary={{ text: 'Not answered — you moved on', tone: 'quiet' }} />);
    expect(container.querySelector('[data-settle-mark="quiet"] svg')).toBeNull();
    expect(container.querySelector('[data-settle-mark="quiet"] span')).not.toBeNull();
    expect(screen.getByText('Not answered — you moved on').className).toContain('text-[var(--ds-muted)]');

    rerender(<SettledCard card={card('cast')} summary={{ text: 'Cast: Maya, Arjun', tone: 'plain' }} />);
    expect(container.querySelector('[data-settle-mark="plain"] svg')).not.toBeNull();
    expect(screen.getByText('Cast: Maya, Arjun').className).toContain('text-[var(--ds-ink)]');
  });

  it('has no control: the words are not a tab stop, and the one link is the only focusable thing', () => {
    const onLink = vi.fn();
    const summary: SettledSummary = { text: 'Drew 6 pages and the cover', tone: 'plain', link: { label: 'Open the pages', client: { type: 'open_tab', tab: 'pages' } } };
    const { container } = render(<SettledCard card={card('renders')} summary={summary} onLink={onLink} />);
    const row = container.querySelector('[data-settled="renders"]')!;
    expect(row).toHaveAttribute('aria-live', 'off');
    expect(row.querySelectorAll('button, input, select, textarea, [role="button"]')).toHaveLength(0);
    const focusable = [...row.querySelectorAll(FOCUSABLE)];
    expect(focusable).toHaveLength(1);
    expect(focusable[0].tagName).toBe('A');
    expect(screen.getByText('Drew 6 pages and the cover')).toHaveAttribute('tabindex', '-1');
    const link = screen.getByRole('link', { name: 'Open the pages' });
    expect(link).toHaveAttribute('href', '#pages');
    // A plain navigation link: the click opens the place in the studio and never changes the page's address.
    const click = new MouseEvent('click', { bubbles: true, cancelable: true });
    link.dispatchEvent(click);
    expect(click.defaultPrevented).toBe(true);
    expect(onLink).toHaveBeenCalledWith({ type: 'open_tab', tab: 'pages' });
  });

  it('without a way to open it (no onLink), the link is left out rather than shown dead', () => {
    const summary: SettledSummary = { text: 'Drew 2 pages', tone: 'plain', link: { label: 'Open page 3', client: { type: 'open_page', pageId: 'pg_3' } } };
    const { container } = render(<SettledCard card={card('renders')} summary={summary} />);
    expect(container.querySelector('a')).toBeNull();
  });

  it('runs no animation: no entrance on the row, and the link’s hover ink is off under reduced motion', () => {
    const summary: SettledSummary = { text: 'Drew 2 pages', tone: 'plain', link: { label: 'Open the pages', client: { type: 'open_tab', tab: 'pages' } } };
    const { container } = render(<SettledCard card={card('renders')} summary={summary} onLink={() => undefined} />);
    const row = container.querySelector('[data-settled]')!;
    expect(row.className).not.toMatch(/\b(?:ds-rise-in|ds-stagger|studio-reveal|animate-)/);
    expect(screen.getByRole('link').className).toContain('motion-reduce:transition-none');
  });

  it('is one 28 px row that grows to a 44 px target on coarse pointers, and so does its link', () => {
    const summary: SettledSummary = { text: 'Drew 2 pages', tone: 'plain', link: { label: 'Open the pages', client: { type: 'open_tab', tab: 'pages' } } };
    const { container } = render(<SettledCard card={card('renders')} summary={summary} onLink={() => undefined} />);
    const rowClasses = container.querySelector('[data-settled]')!.className.split(/\s+/);
    expect(rowClasses).toEqual(expect.arrayContaining(['min-h-7', 'coarse:min-h-11']));
    expect(screen.getByRole('link', { name: 'Open the pages' }).className.split(/\s+/)).toContain('coarse:min-h-11');
  });

  it('only a notice clamps its words to 2 lines (settle.md §5.2); every other line wraps whole', () => {
    const long = 'Rendering failed for page 7 because the model stopped answering halfway through the panel set. Nothing was charged, and the page keeps its plan.';
    const { rerender } = render(<SettledCard card={card('notice')} summary={{ text: long, tone: 'plain' }} />);
    expect(screen.getByText(long).className.split(/\s+/)).toContain('line-clamp-2');
    rerender(<SettledCard card={card('options')} summary={{ text: 'You answered “a quiet rooftop at dawn”', tone: 'done' }} />);
    expect(screen.getByText('You answered “a quiet rooftop at dawn”').className).not.toMatch(/line-clamp/);
  });

  it('a folded line renders nothing', () => {
    const { container } = render(<SettledCard card={card('breakdown')} summary={{ text: '', tone: 'plain', folded: true }} />);
    expect(container.innerHTML).toBe('');
  });
});

describe('focus on settle (settle.md §5.8)', () => {
  const q = card('options', { question: 'Which look?', choices: [{ id: 'c1', label: 'Noir ink' }, { id: 'c2', label: 'Crayon' }] });
  const doc = makeSampleDoc({ conversation: [{ id: 'm1', role: 'assistant', text: '', at: 1, cards: [q] } as Msg] });
  const OPEN: CardSettle = { state: 'open' };
  const PICKED: CardSettle = { state: 'settled', outcome: 'picked', pending: true, picked: ['c1'] };

  it('moves focus to the summary, without scrolling, when the focused card settles', () => {
    const studio = makeFakeStudio({ doc });
    const { rerender } = render(<CardRenderer card={q} studio={studio} settle={OPEN} />);
    const chip = screen.getByRole('button', { name: /Noir ink/ });
    chip.focus();
    expect(document.activeElement).toBe(chip);
    const focus = vi.spyOn(HTMLElement.prototype, 'focus');
    rerender(<CardRenderer card={q} studio={studio} settle={PICKED} />);
    // The words that took the focus say what was chosen, and of what.
    expect(document.activeElement?.textContent).toBe('You chose Noir ink Which look?');
    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
    focus.mockRestore();
  });

  it('the summary that takes focus shows a ring to keyboard users (focus-visible only, so a tap never rings it)', () => {
    render(<SettledCard card={q} summary={{ text: 'You picked Noir ink', tone: 'done' }} takeFocus />);
    const words = screen.getByText('You picked Noir ink');
    expect(document.activeElement).toBe(words);
    const classes = words.className.split(/\s+/);
    // The ring is the studio's FOCUS_RING (2 px of --ds-focus, :focus-visible); the bare outline-none only drops the
    // browser's :focus outline, never the visible indicator (WCAG 2.4.7).
    expect(classes).toEqual(expect.arrayContaining(FOCUS_RING.split(' ')));
    expect(FOCUS_RING.split(' ').every((c) => c.startsWith('focus-visible:') || c.startsWith('contrast-more:focus-visible:'))).toBe(true);
    words.blur();
  });

  it('never steals focus: a card that settles while focus is elsewhere, or mounts settled, leaves it there', () => {
    const studio = makeFakeStudio({ doc });
    const outside = document.createElement('input');
    document.body.appendChild(outside);
    outside.focus();
    const { rerender, unmount } = render(<CardRenderer card={q} studio={studio} settle={OPEN} />);
    rerender(<CardRenderer card={q} studio={studio} settle={PICKED} />);
    expect(document.activeElement).toBe(outside);
    unmount();
    outside.blur();
    render(<CardRenderer card={q} studio={studio} settle={PICKED} />);
    expect(document.activeElement).toBe(document.body);
    outside.remove();
  });

  it('a click elsewhere after the focus hand-off is never undone by a later re-render', () => {
    const studio = makeFakeStudio({ doc });
    const { rerender } = render(<CardRenderer card={q} studio={studio} settle={OPEN} />);
    screen.getByRole('button', { name: /Noir ink/ }).focus();
    rerender(<CardRenderer card={q} studio={studio} settle={PICKED} />);
    const other = document.createElement('button');
    document.body.appendChild(other);
    other.focus();
    rerender(<CardRenderer card={q} studio={{ ...studio }} settle={{ ...PICKED, pending: undefined }} />);
    expect(document.activeElement).toBe(other);
    fireEvent.blur(other);
    other.remove();
  });
});

describe('a question that is over (shared/comic/questions.ts)', () => {
  const q: Card = {
    type: 'options',
    id: 'q2',
    question: 'Who is the hero?',
    choices: [
      { id: 'fox', label: 'The fox', consequence: 'Page 1 opens in the woods', recommended: true },
      { id: 'owl', label: 'The owl', consequence: 'Three style pictures · about 12 credits' }
    ]
  };

  it('answered: what they chose, then the question, muted; an ink ✓ and nothing to tap', () => {
    const { container } = render(<SettledCard card={q} summary={{ text: 'You chose The fox', tone: 'done', about: 'Who is the hero?' }} />);
    expect(screen.getByText('You chose The fox').className).toContain('text-[var(--ds-ink)]');
    const asked = container.querySelector('[data-settled-question]')!;
    expect(asked.textContent).toBe('Who is the hero?');
    expect(asked.className).toContain('text-[var(--ds-muted)]');
    // A long question goes on to a second line on a phone: it is what the button is about, so it is not cut.
    expect(asked.className).toContain('line-clamp-2');
    expect(container.textContent).not.toMatch(/woods|credits|Recommended/);
    expect(container.innerHTML).not.toMatch(/ds-hue|ds-accent|ds-spark|ds-success|ds-warning|ds-danger/);
    expect(container.querySelectorAll(FOCUSABLE)).toHaveLength(0);
  });

  it('never answered: one quiet line that is one tap target, naming the question', () => {
    const onReopen = vi.fn();
    const { container } = render(<SettledCard card={q} summary={{ text: 'You moved on', tone: 'quiet', about: 'Who is the hero?' }} onReopen={onReopen} />);
    const line = screen.getByRole('button', { name: 'You moved on: Who is the hero?. Open this question again' });
    expect(container.querySelectorAll(FOCUSABLE)).toHaveLength(1);
    expect(line.className).toContain('coarse:min-h-11');
    expect(line).toHaveAttribute('aria-live', 'off');
    fireEvent.click(line);
    expect(onReopen).toHaveBeenCalledTimes(1);
  });

  it('one that cannot come back is only words', () => {
    const { container } = render(<SettledCard card={q} summary={{ text: 'No longer needed', tone: 'quiet', about: 'Who is the hero?' }} />);
    expect(container.querySelectorAll(FOCUSABLE)).toHaveLength(0);
  });
});

describe('a settled Picked card (docs/features/settled-cards.md § Picked cards)', () => {
  const picked = (extra: Record<string, unknown> = {}): Card =>
    card('options', {
      question: 'I made it 6 pages.',
      blocking: false,
      picked: 'p6',
      choices: [{ id: 'p4', label: '4 pages' }, { id: 'p6', label: '6 pages', consequence: 'Room for the storm · about 12 credits', recommended: true }],
      ...extra
    });

  it('keeps its title, the picked option\'s consequence and the word Recommended, with an ink ✓ and nothing coloured beside a price', () => {
    const { container } = render(<SettledCard card={picked()} summary={{ text: 'Picked for you: 6 pages', tone: 'done' }} settle={{ state: 'settled', outcome: 'picked' }} />);
    expect(container.querySelector('[data-settled-title]')!.textContent).toBe('I made it 6 pages.');
    expect(container.querySelector('[data-settled-detail]')!.textContent).toBe(' · Room for the storm · about 12 credits · Recommended');
    expect(container.querySelector('[data-settle-mark="done"] svg')!.getAttribute('class')).toContain('text-[var(--ds-ink)]');
    expect(container.innerHTML).not.toMatch(/ds-hue|ds-accent|ds-spark|ds-success|ds-warning|ds-danger/);
    expect(container.querySelectorAll(FOCUSABLE)).toHaveLength(0);
  });

  it('only a Picked card has these extras: a question carries itself on its line', () => {
    const plain = picked({ choices: [{ id: 'p4', label: '4 pages' }, { id: 'p6', label: '6 pages' }] });
    expect(settledV2DetailOf(plain, { state: 'settled', outcome: 'picked' })).toEqual({ title: 'I made it 6 pages.' });
    expect(settledV2DetailOf({ ...plain, blocking: undefined } as Card, { state: 'settled', outcome: 'picked', picked: ['p6'] })).toBeNull();
    expect(settledV2DetailOf(card('notice', { text: 'x', tone: 'info' }), null)).toBeNull();
  });
});
