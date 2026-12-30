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
const column = (index: number) => [...document.querySelectorAll('tbody tr')].map((tr) => tr.children[index].textContent);
/** How long the cell's bar is, in percent (null: it has none). */
const barOf = (text: string) => {
  const bar = cell(text).querySelector<HTMLElement>('[data-table-bar]');
  return bar && Math.round(parseFloat(bar.style.width));
};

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

  it('reads a price of three decimals as the small amount it is', () => {
    render(<ChatMarkdown text={'| Tariff | Price per litre |\n|---|---|\n| A | €1.72 |\n| B | €1.290 |\n| C | €0.860 |'} />);
    fireEvent.click(screen.getByRole('button', { name: /Price per litre/ }));
    expect(column(1)).toEqual(['€0.860', '€1.290', '€1.72']);
    fireEvent.click(screen.getByRole('button', { name: 'Show bars' }));
    expect(['€0.860', '€1.290', '€1.72'].map(barOf)).toEqual([50, 75, 100]);
  });

  it('keeps a short name on one line, and lets a long one wrap', () => {
    render(<ChatMarkdown text={'| Model | Price |\n|---|---|\n| GPT-6.3 | $4 |\n| A model with a much longer name | $3 |'} />);
    expect(cell('GPT-6.3').className).toContain('truncate');
    expect(cell('A model with a much longer name').className).not.toContain('truncate');
  });

  it('puts the shortest flight first, with its bar', () => {
    render(<ChatMarkdown text={'| Airline | Duration |\n|---|---|\n| A | 2h |\n| B | 3h |\n| C | 1h 30m |'} />);
    fireEvent.click(screen.getByRole('button', { name: /Duration/ }));
    expect(column(1)).toEqual(['1h 30m', '2h', '3h']);
    fireEvent.click(screen.getByRole('button', { name: 'Show bars' }));
    expect(['1h 30m', '2h', '3h'].map(barOf)).toEqual([50, 67, 100]);
  });

  it('leaves a gap, a surcharge and a time difference in ink', () => {
    render(<ChatMarkdown text={'| Driver | Gap | Extra cost | Time difference |\n|---|---|---|---|\n| A | — | +$200 | -5 hours |\n| B | +2.5s | +$400 | +1 hour |\n| C | +18.1s | $0 | +9 hours |'} />);
    for (const text of ['+2.5s', '+18.1s', '+$200', '+$400', '-5 hours', '+9 hours']) expect(cell(text).className, text).not.toMatch(/success|danger/);
  });

  it('colours a loss in every period of a fund table', () => {
    render(<ChatMarkdown text={'| Fund | YTD | 1Y | 3Y | 5Y |\n|---|---|---|---|---|\n| A | -3.2% | -4.1% | -2.0% | -1.1% |\n| B | 4.0% | 9.1% | 6.0% | 5.0% |'} />);
    for (const text of ['-3.2%', '-4.1%', '-2.0%', '-1.1%']) expect(cell(text).className, text).toContain('--ds-danger-text');
    for (const text of ['4.0%', '9.1%', '6.0%', '5.0%']) expect(cell(text).className, text).toContain('--ds-success-text');
  });

  it('treats a Model size as a number, not as a name', () => {
    render(<ChatMarkdown text={'| Model | Model size | Code |\n|---|---|---|\n| A | 4.7 GB | 62.4 |\n| B | 40 GB | 62.35 |\n| C | 900 MB | 58.1 |'} />);
    expect(cell('900 MB').className).toContain('text-right');
    fireEvent.click(screen.getByRole('button', { name: /Model size/ }));
    expect(column(1)).toEqual(['900 MB', '4.7 GB', '40 GB']);
    fireEvent.click(screen.getByRole('button', { name: /Code/ }));
    expect(column(2)).toEqual(['58.1', '62.35', '62.4']);
    fireEvent.click(screen.getByRole('button', { name: 'Show bars' }));
    expect(bars()).toHaveLength(6);
  });

  it('draws no false bars when a cell may be in another unit', () => {
    render(<ChatMarkdown text={'| Page | Followers | Engine |\n|---|---|---|\n| A | 950k | 1.5L |\n| B | 1.2m | 2.0T |\n| C | 640k | 2.5L |'} />);
    expect(screen.queryByRole('button', { name: /bars/ })).toBeNull();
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
    expect(cell('$900–$1,200').className).toContain('truncate');
    expect(cell('$4 / $20').className).toContain('truncate');
    expect(cell(note).className).not.toContain('truncate');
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

  it('styles the first column as the name of the row, never the notes at the end', () => {
    render(<ChatMarkdown text={'| Year | Inflation | What happened |\n|---|---|---|\n| 2022 | 8.0% | Energy prices jumped |\n| 2023 | 4.1% | Rates rose |\n\n| Rank | City |\n|---|---|\n| 3 | Oslo |\n| 1 | Rome |'} />);
    expect(cell('Energy prices jumped').className).not.toContain('font-medium');
    expect(cell('Oslo').className).toContain('font-medium');
  });

  it('reads a change behind an emoji: right-aligned, coloured and sorted', () => {
    render(<ChatMarkdown text={'| Stock | Change |\n|---|---|\n| A | 🟢 +3.2% |\n| B | 🔴 -5.0% |\n| C | 🔴 -1.2% |\n| D | 🟢 +12.0% |'} />);
    expect(cell('🟢 +3.2%').className).toContain('text-right');
    expect(cell('🟢 +3.2%').className).toContain('--ds-success-text');
    expect(cell('🔴 -5.0%').className).toContain('--ds-danger-text');
    fireEvent.click(screen.getByRole('button', { name: /Change/ }));
    expect(column(1)).toEqual(['🔴 -5.0%', '🔴 -1.2%', '🟢 +3.2%', '🟢 +12.0%']);
  });

  it('measures the time by car and the load on a processor, though both titles can hold names', () => {
    render(<ChatMarkdown text={'| Route | Car | CPU |\n|---|---|---|\n| A | 4h 30m | 45% |\n| B | 45 min | 90% |\n| C | 6h | 18% |'} />);
    fireEvent.click(screen.getByRole('button', { name: 'Show bars' }));
    expect(['4h 30m', '45 min', '6h'].map(barOf)).toEqual([75, 13, 100]);
    expect(['45%', '90%', '18%'].map(barOf)).toEqual([50, 100, 20]);
    expect(cell('45 min').className).toContain('text-right');
  });

  it('keeps the order and the bars right while the last price is still being typed', () => {
    const table = (last: string) => `| City | Rent |\n|---|---|\n| A | $1,299 |\n| B | $799 |\n| C | ${last} |`;
    const { rerender } = render(<ChatMarkdown text={table('$2,4')} />);
    fireEvent.click(screen.getByRole('button', { name: /Rent/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Show bars' }));
    expect(column(1)).toEqual(['$2,4', '$799', '$1,299']);
    expect(['$799', '$1,299'].map(barOf)).toEqual([62, 100]);
    rerender(<ChatMarkdown text={table('$2,499')} />);
    expect(column(1)).toEqual(['$799', '$1,299', '$2,499']);
    expect(['$799', '$1,299', '$2,499'].map(barOf)).toEqual([32, 52, 100]);
  });

  it('leaves the weather in ink, today as well as tomorrow', () => {
    render(<ChatMarkdown text={'| City | Today (°C) | Tomorrow (°C) |\n|---|---|---|\n| Oslo | -3 | -4 |\n| Rome | 8 | 9 |'} />);
    for (const text of ['-3', '-4', '8', '9']) expect(cell(text).className, text).not.toMatch(/success|danger/);
  });

  it('shows a shared place and the hottest lamp as figures, like the rest of their column', () => {
    render(<ChatMarkdown text={'| Pos | Player | Lamp temperature |\n|---|---|---|\n| 1 | A | 2700K |\n| T3 | B | 10000K |\n| T3= | C | 4000K |'} />);
    expect(cell('T3').className).toBe(cell('1').className);
    expect(cell('10000K').className).toBe(cell('2700K').className);
  });
});
