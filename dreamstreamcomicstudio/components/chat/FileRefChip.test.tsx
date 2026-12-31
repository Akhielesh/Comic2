// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FileRef } from '../../services/reader/askAbout';
import { DraftFileRef, SentFileRef } from './FileRefChip';

const open = vi.hoisted(() => vi.fn(async (_request: unknown) => true));
vi.mock('../../services/reader/openFile', () => ({ openInReader: open }));
afterEach(() => {
  cleanup();
  open.mockClear();
});

const item: FileRef = { key: 'k', name: 'Tides.pdf', kind: 'pdf', part: 'quote', at: 'p:12', label: 'Page 12', show: 'The moon pulls', source: { from: 'link', url: 'https://example.org/tides.pdf' }, highlightId: 'h1' };

describe('words from a file on a message', () => {
  it('say where they are from and open the file there', () => {
    render(<SentFileRef item={item} chatId="c-1" />);
    fireEvent.click(screen.getByRole('button', { name: 'Open Tides.pdf. Page 12' }));
    expect(open).toHaveBeenCalledWith({ name: 'Tides.pdf', source: item.source, at: 'p:12', show: 'The moon pulls', highlightId: 'h1', chatId: 'c-1' });
  });

  it('are not a button when the file cannot be found again, nor in the message box', () => {
    const { source: _gone, ...rest } = item;
    render(<><SentFileRef item={rest} /><DraftFileRef item={{ ...item, part: 'page', label: undefined }} /></>);
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByText('The part being read')).toBeInTheDocument();
  });
});
