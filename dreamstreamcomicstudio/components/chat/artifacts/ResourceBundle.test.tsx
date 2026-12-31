// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ResourceBundleArtifact } from '../../../apiTypes';
import { readBundle, readRows, sizeWords, tellBundle } from './data/bundleModel';
import { DensityProvider } from './kit';
import { ResourceBundle } from './ResourceBundle';

const saved = vi.hoisted(() => ({ zip: vi.fn(), one: vi.fn() }));
vi.mock('../../../services/chatUtils', async (load) => ({ ...(await load<typeof import('../../../services/chatUtils')>()), triggerDownload: saved.zip, downloadTextFile: saved.one }));
afterEach(() => { cleanup(); vi.clearAllMocks(); });

const pack: ResourceBundleArtifact = {
  title: 'Study pack',
  files: [
    { name: 'study-guide.md', label: 'The guide', content: 'Read **this** first.' },
    { name: 'cards.csv', content: 'front,back\nStroma,"Where the cycle runs, in the leaf"\nLeaf,Green' },
    { name: 'plot.py', content: 'print(1)\nprint(2)\n' }
  ]
};

describe('ResourceBundle', () => {
  it('reads rows with quotes, other marks and empty lines', () => {
    expect(readRows('a,b\n"1,5","say ""hi"""\n\n2,3')).toEqual([['a', 'b'], ['1,5', 'say "hi"'], ['2', '3']]);
    expect(readRows('a;b\r\n1;2')).toEqual([['a', 'b'], ['1', '2']]);
    expect([sizeWords(410), sizeWords(2_440), sizeWords(61_200)]).toEqual(['410 bytes', '2.4 KB', '61 KB']);
  });

  it('says what each file is and how much is in it', () => {
    const files = readBundle(pack);
    expect(files.map((f) => [f.look, f.much])).toEqual([['words', '1 min to read'], ['table', '2 rows, 2 columns'], ['text', '2 lines']]);
    expect(tellBundle(files)).toBe('Study guide, cards and plot, ready to keep.');
    expect(tellBundle([])).toBe('There are no files in this set.');
  });

  it('keeps all of it with one press from a glance', () => {
    render(<DensityProvider value="compact"><ResourceBundle data={pack} /></DensityProvider>);
    fireEvent.click(screen.getByRole('button', { name: 'Download all' }));
    expect(saved.zip.mock.calls[0][0]).toBe('study-pack.zip');
  });

  it('opens a file before it is kept, rows as a table, and saves one', () => {
    render(<ResourceBundle data={pack} />);
    fireEvent.click(screen.getByRole('button', { name: /cards\.csv 2 rows/ }));
    expect(within(screen.getByRole('table')).getByText('Where the cycle runs, in the leaf')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Download plot.py' }));
    expect(saved.one).toHaveBeenCalledWith('plot.py', 'print(1)\nprint(2)\n', 'text/x-python');
  });

  it('says when a file was cut short, and when there is none', () => {
    render(<ResourceBundle data={{ title: 'x', files: [{ name: 'a.txt', content: 'one', cut: true }] }} />);
    expect(screen.getByText(/Only the first part was kept/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Download' })).toBeTruthy();
    cleanup();
    render(<ResourceBundle data={{ title: 'x', files: [] }} />);
    expect(screen.getByText('There are no files in this set.')).toBeTruthy();
  });
});
