import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { ReaderLanguagePicker } from './ReaderLanguagePicker';
import { LanguageSwitch } from './LanguageSwitch';

const options = [
  { code: 'en', label: 'English', native: 'English', status: 'ready' as const },
  { code: 'te', label: 'Telugu', native: 'తెలుగు', status: 'ready' as const },
  { code: 'ur', label: 'Urdu', native: 'اردو', status: 'ready' as const }
];

describe('ReaderLanguagePicker', () => {
  it('a draft edition in the owner preview shows how much is translated, in English', () => {
    render(<ReaderLanguagePicker current="en" options={[options[0], { code: 'hi', label: 'Hindi', native: 'हिन्दी', percent: 92 }]} onChange={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /English/ }));
    expect(screen.getAllByRole('option')[1].textContent).toContain('92% translated');
    expect(screen.getAllByRole('option')[0].textContent).not.toContain('translated');
  });

  it('the list always stays inside a 320 px viewport, wherever the trigger sits', () => {
    const width = window.innerWidth;
    Object.defineProperty(window, 'innerWidth', { value: 320, configurable: true });
    try {
      for (const [left, right] of [
        [8, 52], // trigger at the LEFT edge (a right-aligned 288 px list would start at -236 px)
        [140, 184], // in the middle
        [268, 312] // at the right edge
      ]) {
        const { unmount } = render(<ReaderLanguagePicker current="en" options={options} onChange={vi.fn()} />);
        const button = screen.getByRole('button', { name: /English/ });
        const root = button.parentElement as HTMLElement;
        root.getBoundingClientRect = () => ({ left, right, top: 0, bottom: 44, width: right - left, height: 44, x: left, y: 0, toJSON: () => ({}) }) as DOMRect;
        fireEvent.click(button);
        const offset = parseFloat((screen.getByRole('listbox') as HTMLElement).style.left);
        const listLeft = left + offset;
        expect(listLeft, `trigger ${left}-${right}`).toBeGreaterThanOrEqual(16);
        expect(listLeft + 288, `trigger ${left}-${right}`).toBeLessThanOrEqual(320 - 16);
        unmount();
      }
    } finally {
      Object.defineProperty(window, 'innerWidth', { value: width, configurable: true });
    }
  });

  it('renders nothing for a single language', () => {
    const { container } = render(<ReaderLanguagePicker current="en" options={[options[0]]} onChange={vi.fn()} />);
    expect(container.innerHTML).toBe('');
  });

  it('is English whatever the edition: the trigger and the list name languages in English, own names second', () => {
    render(<ReaderLanguagePicker current="te" options={options} onChange={vi.fn()} />);
    const button = screen.getByRole('button', { name: 'Read in: Telugu' });
    expect(button).toHaveTextContent('Telugu');
    expect(button).not.toHaveTextContent('తెలుగు');
    expect(button.getAttribute('title')).toBe('Choose a language');
    expect(button.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(button);
    const list = screen.getByRole('listbox');
    expect(list.getAttribute('aria-label')).toBe('Choose a language');
    const items = screen.getAllByRole('option');
    expect(items.map((i) => i.firstElementChild?.firstElementChild?.textContent)).toEqual(['English', 'Telugu', 'Urdu']);
    expect(items[0].textContent).toContain('Original'); // English, not అసలు
    expect(items[1].getAttribute('aria-selected')).toBe('true');
    // The own name is secondary text in its own language and direction; the English name carries no edition lang.
    const own = list.querySelector('[lang="te"]');
    expect(own?.textContent).toBe('తెలుగు');
    expect(list.querySelector('[lang="ur"]')?.getAttribute('dir')).toBe('rtl');
    expect(items[0].querySelectorAll('[lang]')).toHaveLength(0); // English needs no second name
  });

  it('keyboard: arrows move, Enter picks, Esc closes and returns focus', () => {
    const onChange = vi.fn();
    render(<ReaderLanguagePicker current="en" options={options} onChange={onChange} />);
    const button = screen.getByRole('button', { name: /Read in/ });
    fireEvent.keyDown(button, { key: 'ArrowDown' });
    const list = screen.getByRole('listbox');
    fireEvent.keyDown(list, { key: 'ArrowDown' });
    fireEvent.keyDown(list, { key: 'ArrowDown' });
    expect(list.getAttribute('aria-activedescendant')).toMatch(/-2$/);
    fireEvent.keyDown(list, { key: 'Enter' });
    expect(onChange).toHaveBeenCalledWith('ur');
    expect(screen.queryByRole('listbox')).toBeNull();
    fireEvent.click(button);
    fireEvent.keyDown(screen.getByRole('listbox'), { key: 'Escape' });
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(document.activeElement).toBe(button);
  });

  it('picking the current language does not fire onChange; clicking outside closes', () => {
    const onChange = vi.fn();
    render(
      <div>
        <ReaderLanguagePicker current="en" options={options} onChange={onChange} />
        <p>outside</p>
      </div>
    );
    fireEvent.click(screen.getByRole('button'));
    fireEvent.click(screen.getAllByRole('option')[0]);
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button'));
    fireEvent.pointerDown(screen.getByText('outside'));
    expect(screen.queryByRole('listbox')).toBeNull();
  });
});

describe('LanguageSwitch', () => {
  it('a radiogroup of editions; arrows move and select; hidden with one option', () => {
    const onChange = vi.fn();
    const opts = [
      { code: 'en', label: 'English', title: 'English (original)' },
      { code: 'te', label: 'Telugu', title: 'Telugu' },
      { code: 'hi', label: 'Hindi', title: 'Hindi — draft', draft: true }
    ];
    const { rerender, container } = render(<LanguageSwitch options={opts} value="en" onChange={onChange} />);
    const radios = screen.getAllByRole('radio');
    expect(radios.map((r) => r.getAttribute('aria-checked'))).toEqual(['true', 'false', 'false']);
    fireEvent.keyDown(radios[0], { key: 'ArrowRight' });
    expect(onChange).toHaveBeenLastCalledWith('te');
    fireEvent.keyDown(radios[0], { key: 'ArrowLeft' });
    expect(onChange).toHaveBeenLastCalledWith('hi');
    expect(radios[2].textContent).toContain('(draft)');
    rerender(<LanguageSwitch options={[opts[0]]} value="en" onChange={onChange} />);
    expect(container.innerHTML).toBe('');
  });
});
