// The Extras row (PUB-4): every switch sends one free release_extras op built from the comic's own candidates, and a
// pick gone stale (its cover put back on the front) never rides along into a later change. Synthetic comic only.

import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { ComicDoc } from '../../../shared/comic/doc';
import { coverAsset, extrasDoc, sheetPath } from '../../../shared/comic/release/__fixtures__/extrasDoc';
import { ExtrasRow, extrasToggle, extrasWith } from './ExtrasRow';

/** The comic after cover 1 went back on the front: the stored pick of cover 1 is stale now. */
const staleDoc = (): ComicDoc => {
  const doc = extrasDoc();
  return { ...doc, cover: { ...doc.cover, render: { ...doc.cover.render, asset: coverAsset(1), history: [coverAsset(2), coverAsset(3)] } } };
};

describe('the Extras row', () => {
  it('builds each change from the candidates still there', () => {
    const doc = staleDoc();
    expect(extrasWith(doc, 'notes', false)).toEqual({ on: true, altCovers: [coverAsset(2).path], sketches: [sheetPath(0), sheetPath(1)] });
    expect(extrasWith(doc, 'on', false).altCovers).toEqual([coverAsset(2).path]);
    expect(extrasToggle(doc, 'altCovers', coverAsset(3).path).altCovers).toEqual([coverAsset(2).path, coverAsset(3).path]);
    expect(extrasToggle(doc, 'sketches', sheetPath(0)).sketches).toEqual([sheetPath(1)]);
  });

  it('turning the notes off sends one release_extras op without the stale cover', () => {
    const patch = vi.fn(async () => undefined);
    render(<ExtrasRow studio={{ patch, urlFor: () => 'data:,' } as never} doc={staleDoc()} defaultOpen />);
    const notes = screen.getByRole('switch', { name: 'Behind the pages' });
    expect(notes).toBeChecked();
    fireEvent.click(notes);
    expect(patch).toHaveBeenCalledTimes(1);
    expect(patch).toHaveBeenCalledWith([{ op: 'release_extras', extras: { on: true, altCovers: [coverAsset(2).path], sketches: [sheetPath(0), sheetPath(1)] } }], { label: 'Keep the notes private' });
    // Only the cover still in the history is offered, and it shows as picked.
    const covers = screen.getByRole('list', { name: 'Pick alternate covers' });
    expect(covers.querySelectorAll('button[aria-pressed="true"]')).toHaveLength(1);
  });

  it('opened from the board ("Change the Extras") it unfolds and comes into view; the Gallery opens it without scrolling', () => {
    const scroll = vi.fn();
    const original = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = scroll;
    try {
      const studio = { patch: vi.fn(), urlFor: () => 'data:,' } as never;
      const { rerender } = render(<ExtrasRow studio={studio} doc={extrasDoc()} />);
      const toggle = screen.getByRole('button', { name: /Extras/ });
      expect(toggle).toHaveAttribute('aria-expanded', 'false');
      rerender(<ExtrasRow studio={studio} doc={extrasDoc()} reveal />);
      expect(toggle).toHaveAttribute('aria-expanded', 'true');
      expect(scroll).toHaveBeenCalledTimes(1);
      scroll.mockClear();
      render(<ExtrasRow studio={studio} doc={extrasDoc()} defaultOpen />);
      expect(scroll).not.toHaveBeenCalled();
    } finally {
      Element.prototype.scrollIntoView = original;
    }
  });

  it('is not offered for a handmade book', () => {
    const { container } = render(<ExtrasRow studio={{ patch: vi.fn(), urlFor: () => '' } as never} doc={{ ...extrasDoc(), handmade: {} as ComicDoc['handmade'] }} defaultOpen />);
    expect(container.innerHTML).toBe('');
  });
});
