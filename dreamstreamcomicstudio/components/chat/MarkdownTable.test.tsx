import React from 'react';
import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { ChatMarkdown } from './ChatMarkdown';

const models = `| # | Model | Intelligence Index | Since June | Price |
|---|---|---|---|---|
| 1 | Claude Opus 5.6 | 65.2 | +2.0 | $4 / $20 |
| 2 | Claude Fable 5.2 | 61.9 | +1.1 | $8 / $40 |
| 3 | GPT-6.3 Astra | 61.5 | -0.7 | $8 / $40 |
| 4 | Gemini 4 Neon | 59.4 | 0 | not confirmed |`;

const cell = (text: string) => screen.getByText(text).closest('td')!;
const bars = () => [...document.querySelectorAll<HTMLElement>('[data-table-bar]')];

describe('a table in a chat answer', () => {
  it('never colours a name, whatever digits it holds', () => {
    render(<ChatMarkdown text={models} />);
    for (const name of ['Claude Opus 5.6', 'GPT-6.3 Astra', 'Gemini 4 Neon']) {
      expect(cell(name).className).not.toMatch(/success|danger/);
      expect(cell(name).className).not.toContain('text-right');
    }
    expect(cell('65.2').className).not.toMatch(/success|danger/);
  });

  it('colours a change: green up, red down, ink when nothing moved', () => {
    render(<ChatMarkdown text={models} />);
    expect(cell('+2.0').className).toContain('--ds-success-text');
    expect(cell('-0.7').className).toContain('--ds-danger-text');
    expect(cell('0').className).not.toMatch(/success|danger/);
  });

  it('draws bars only when asked, only beside real measures, and says what they mean', () => {
    render(<ChatMarkdown text={models} />);
    expect(bars()).toHaveLength(0);
    expect(screen.queryByText(/longer the bar/i)).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Show bars' }));
    // Four scores and four changes; none for the rank, the names or the prices.
    expect(bars()).toHaveLength(8);
    for (const text of ['1', 'GPT-6.3 Astra', '$4 / $20']) expect(cell(text).querySelector('[data-table-bar]')).toBeNull();
    expect(cell('65.2').querySelector<HTMLElement>('[data-table-bar]')!.style.width).toBe('100%');
    expect(cell('-0.7').querySelector('[data-table-bar]')!.getAttribute('data-table-bar')).toBe('danger');
    expect(screen.getByText(/The longer the bar, the further the number is from zero.*marks zero.*Green is up, red is down/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Hide bars' }));
    expect(bars()).toHaveLength(0);
  });

  it('explains only what is on screen', () => {
    render(<ChatMarkdown text={'| City | People |\n|---|---|\n| Oslo | 700,000 |\n| Rome | 2,800,000 |'} />);
    fireEvent.click(screen.getByRole('button', { name: 'Show bars' }));
    expect(screen.getByText(/longer the bar, the bigger the number/).textContent).not.toMatch(/Green|zero/);
  });

  it('offers no bars where nothing can be compared', () => {
    render(<ChatMarkdown text={'| # | Model |\n|---|---|\n| 1 | GPT-6.3 |\n| 2 | Claude 5.6 |'} />);
    expect(screen.queryByRole('button', { name: /bars/ })).toBeNull();
  });

  it('sorts the names as words and tells a screen reader which way', () => {
    render(<ChatMarkdown text={models} />);
    fireEvent.click(screen.getByRole('button', { name: /Model/ }));
    const names = [...document.querySelectorAll('tbody tr')].map((tr) => tr.children[1].textContent);
    expect(names).toEqual(['Claude Fable 5.2', 'Claude Opus 5.6', 'Gemini 4 Neon', 'GPT-6.3 Astra']);
    expect(screen.getByRole('columnheader', { name: /Model/ }).getAttribute('aria-sort')).toBe('ascending');
  });

  it('keeps working when another version of the answer has fewer columns than the one it was sorted by', () => {
    const { rerender } = render(<ChatMarkdown text={'| Model | Score | Price |\n|---|---|---|\n| B | 2 | $4 |\n| A | 1 | $8 |'} />);
    fireEvent.click(screen.getByRole('button', { name: /Price/ }));
    rerender(<ChatMarkdown text={'| Model | Score |\n|---|---|\n| B | 2 |\n| A | 1 |'} />);
    expect([...document.querySelectorAll('tbody tr')].map((tr) => tr.children[0].textContent)).toEqual(['B', 'A']);
    expect(document.querySelector('[aria-sort]')).toBeNull();
  });

  it('keeps a figure on one line and lets a note in the same column wrap', () => {
    const note = 'Not announced yet; the preview is free with a daily request limit';
    render(<ChatMarkdown text={`| Model | Price |\n|---|---|\n| A | $900–$1,200 |\n| B | $4 / $20 |\n| C | $8 / $40 |\n| D | ${note} |`} />);
    expect(cell('$900–$1,200').className).toContain('whitespace-nowrap');
    expect(cell('$4 / $20').className).toContain('whitespace-nowrap');
    expect(cell(note).className).not.toContain('whitespace-nowrap');
  });

  it('sets a footnote apart from the number it follows', () => {
    render(<ChatMarkdown text={'| Model | Score |\n|---|---|\n| A | 12[^1] |\n| B | 9 |\n\n[^1]: Measured in June.'} />);
    expect(cell('12 [1]').querySelector('a')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Show bars' }));
    expect(cell('12 [1]').querySelector<HTMLElement>('[data-table-bar]')!.style.width).toBe('100%');
  });

  it('offers the CSV wherever there are figures to take away, dates included', () => {
    render(<ChatMarkdown text={'| Event | Date |\n|---|---|\n| Launch | 2026-12-30 |\n| Review | 2027-01-08 |'} />);
    expect(screen.getByRole('button', { name: /CSV/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /bars/ })).toBeNull();
  });
});
