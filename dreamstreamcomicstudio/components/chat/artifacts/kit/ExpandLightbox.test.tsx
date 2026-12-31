import React from 'react';
import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OPENING_FILE_EVENT, type FileOpening } from '../../../../services/reader/openFile';
import { readerStore } from '../../../reader/readerStore';
import { ExpandLightbox } from './ExpandLightbox';

const opening = (id: string): FileOpening => ({ id, request: { name: `${id}.pdf`, source: { from: 'bytes' } }, state: () => ({ at: 'fetching', done: null }), subscribe: () => () => undefined, stop: () => undefined, again: () => undefined });
const openFile = (id: string) => act(() => void window.dispatchEvent(new CustomEvent<FileOpening>(OPENING_FILE_EVENT, { detail: opening(id), cancelable: true })));

let gone: () => void;
beforeEach(() => {
  gone = readerStore.listen();
});
afterEach(() => act(() => gone()));

describe('a card opened large', () => {
  it('makes room for a file opened from it: the reader stands under every dialog', () => {
    const onClose = vi.fn();
    render(<ExpandLightbox title="Books" onClose={onClose}><p>The card</p></ExpandLightbox>);
    expect(screen.getByRole('dialog', { name: 'Books' })).toBeInTheDocument();
    openFile('tides');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('opens over a file that is already being read', () => {
    openFile('tides');
    const onClose = vi.fn();
    render(<ExpandLightbox title="Books" onClose={onClose}><p>The card</p></ExpandLightbox>);
    expect(screen.getByRole('dialog', { name: 'Books' })).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });
});
