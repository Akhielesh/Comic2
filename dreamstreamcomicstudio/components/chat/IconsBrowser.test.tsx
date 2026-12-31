import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ICON_NAMES, ICON_SETS, iconSvg, isIconName } from '../icons';
import usage from '../icons/usage.json';
import { IconsBrowser } from './IconsBrowser';

const writeText = vi.fn();
const shown = () => [...document.querySelectorAll<HTMLElement>('button[data-name]')].map((button) => button.dataset.name);
const icon = (name: string) => document.querySelector<HTMLElement>(`button[data-name="${name}"]`)!;
const search = (words: string) => fireEvent.change(screen.getByLabelText('Search icons by meaning'), { target: { value: words } });

beforeEach(() => {
  writeText.mockReset().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
});
afterEach(cleanup);

describe('the icon browser', () => {
  it('shows every icon, and one category at a time', { timeout: 60_000 }, () => {
    render(<IconsBrowser />);
    expect(shown()).toEqual(ICON_NAMES);
    fireEvent.click(screen.getByRole('radio', { name: /^Weather/ }));
    expect(shown()).toEqual(Object.keys(ICON_SETS.Weather));
  });

  it('finds an icon by what it means, by a file name, and says which one a widget would get', { timeout: 60_000 }, () => {
    render(<IconsBrowser />);
    search('sushi bar');
    expect(shown()[0]).toBe('sushi');
    expect(screen.getByText(/A widget that asks for/).textContent).toContain('gets sushi');
    search('budget.xlsx');
    expect(shown()[0]).toBe('file-sheet');
    search('qwertyuiop');
    expect(shown()).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Show every icon' }));
    expect(shown().length).toBe(ICON_NAMES.length);
  });

  it('copies the name, the code and the SVG as it is shown', { timeout: 60_000 }, async () => {
    render(<IconsBrowser />);
    search('hotel');
    fireEvent.click(screen.getByRole('button', { name: 'Two tone' }));
    fireEvent.click(screen.getByRole('radio', { name: '16' }));
    fireEvent.click(icon('hotel'));
    const detail = within(screen.getByRole('complementary', { name: 'hotel icon' }));
    for (const [label, text] of [
      ['Copy name', 'hotel'],
      ['Copy code', '<Icon name="hotel" size={16} tone />'],
      ['Copy SVG', iconSvg('hotel', { size: 16, tone: true })]
    ]) {
      await act(async () => void fireEvent.click(detail.getByRole('button', { name: label })));
      expect(writeText).toHaveBeenLastCalledWith(text);
      expect(detail.getAllByRole('button', { name: 'Copied' }).length).toBeGreaterThan(0);
    }
  });

  it('says so when it could not copy', { timeout: 60_000 }, async () => {
    writeText.mockRejectedValue(new Error('no'));
    render(<IconsBrowser />);
    search('hotel');
    fireEvent.click(icon('hotel'));
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Copy name' })));
    expect(screen.getByRole('button', { name: 'Could not copy' })).toBeTruthy();
  });

  it('says where an icon is used, and searches the words it is found by', { timeout: 60_000 }, async () => {
    render(<IconsBrowser />);
    search('search');
    fireEvent.click(icon('search'));
    await waitFor(() => expect(screen.getByText(`Counted on ${usage.counted}.`)).toBeTruthy());
    expect(screen.getByText(/An older icon does this job in \d+ files/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'magnifier' }));
    expect(shown()).toContain('search');
  });

  it('is one stop for the Tab key, then the arrows walk it, and closing the details goes back to the icon', { timeout: 60_000 }, () => {
    render(<IconsBrowser />);
    fireEvent.click(screen.getByRole('radio', { name: /^Weather/ }));
    const stops = () => [...document.querySelectorAll<HTMLElement>('button[data-name]')].filter((button) => button.tabIndex === 0).map((button) => button.dataset.name);
    expect(stops()).toEqual(['sun']);
    act(() => icon('sun').focus());
    fireEvent.keyDown(icon('sun'), { key: 'ArrowRight' });
    expect(document.activeElement).toBe(icon('moon'));
    expect(stops()).toEqual(['moon']);
    fireEvent.click(icon('moon'));
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(document.activeElement).toBe(icon('moon'));
  });
});

describe('the count of where icons are used', () => {
  it('names icons that exist and files it lists (node components/icons/tools/usage.mjs)', () => {
    for (const list of [usage.direct, usage.older] as Array<Record<string, number[]>>)
      for (const [name, files] of Object.entries(list)) {
        expect(isIconName(name), name).toBe(true);
        expect(files.every((file) => typeof usage.files[file] === 'string'), name).toBe(true);
      }
  });
});
