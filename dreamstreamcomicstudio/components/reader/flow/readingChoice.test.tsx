// @vitest-environment jsdom
// What the reader's frame does for a book: the choice to turn pages, and which entry of the contents one is under.
import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { OutlineItem, ReaderPosition } from '../../../services/reader/types';
import { DEFAULT_LOOK, parseLook } from '../../chat/artifacts/news/readerLook';
import { LookPanel } from '../LookPanel';
import { headingAt } from '../ReaderRail';

afterEach(cleanup);

describe('scrolling or turning pages', () => {
  it('is offered for a book only, and remembered with the rest of the look', () => {
    const onChange = vi.fn();
    const { rerender } = render(<LookPanel look={DEFAULT_LOOK} onChange={onChange} />);
    expect(screen.queryByText('Turn pages')).toBeNull();
    rerender(<LookPanel look={DEFAULT_LOOK} paged onChange={onChange} />);
    fireEvent.click(screen.getByText('Turn pages'));
    expect(onChange).toHaveBeenCalledWith({ ...DEFAULT_LOOK, flow: 'pages' });
  });
  it('a look kept from before scrolls, and nonsense does too', () => {
    const { flow: _flow, ...old } = DEFAULT_LOOK;
    expect(parseLook(old)?.flow).toBe('scroll');
    expect(parseLook({ ...DEFAULT_LOOK, flow: 'spin' })?.flow).toBe('scroll');
    expect(parseLook({ ...DEFAULT_LOOK, flow: 'pages' })?.flow).toBe('pages');
  });
});

describe('where one is in the contents', () => {
  const item = (title: string, block: string): OutlineItem => ({ title, depth: 0, place: { in: 'block', block } });
  const at = (label: string, block: string): ReaderPosition => ({ place: { in: 'block', block }, percent: 0, label });
  it('two chapters called the same are told apart by their place', () => {
    const items = [item('One', '1.1'), item('Notes', '2.1'), item('Two', '9.1'), item('Notes', '10.1')];
    expect(headingAt(items, at('Notes', '2.4'))).toBe(1);
    expect(headingAt(items, at('Notes', '10.12'))).toBe(3);
    expect(headingAt(items, at('Two', '9.3'))).toBe(2);
    expect(headingAt(items, at('Nowhere', '9.3'))).toBe(-1);
  });
});
