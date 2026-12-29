// The Cover tab: the cover large, and beside it its words, how it is drawn and every version of it.

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import type { ComicDoc } from '../../../shared/comic/doc';
import { registeredTabs } from '../features';
import { CoverTab, coverTabVisible } from './CoverTab';
import { COVER_CARD_ID } from './cardIds';
import { SAMPLE_NOW, makeSampleDoc, makeStudio } from './__fixtures__/sampleDoc';

const withCover = (mutate?: (d: ComicDoc) => void) =>
  makeSampleDoc((d) => {
    d.cover = {
      ...d.cover,
      title: 'The Saffron Thief',
      render: {
        status: 'ready',
        updatedAt: SAMPLE_NOW,
        asset: { path: 'u/proj/cover/v2.png', w: 1000, h: 1500, at: SAMPLE_NOW, source: 'generated' },
        history: [{ path: 'u/proj/cover/v1.png', w: 1000, h: 1500, at: SAMPLE_NOW - 1, source: 'generated' }]
      }
    } as ComicDoc['cover'];
    mutate?.(d);
  });

const edit = (el: HTMLElement, value: string) => {
  fireEvent.change(el, { target: { value } });
  fireEvent.blur(el);
};

beforeEach(() => {
  vi.spyOn(Date, 'now').mockReturnValue(SAMPLE_NOW);
});
afterEach(() => vi.restoreAllMocks());

describe('CoverTab', () => {
  it('is a tab after Pages, once the book has pages or a cover', () => {
    expect(registeredTabs().find((t) => t.id === 'cover')).toMatchObject({ label: 'Cover', order: 450 });
    expect(coverTabVisible(makeSampleDoc())).toBe(true);
    expect(coverTabVisible(makeSampleDoc((d) => (d.pages = [])))).toBe(false);
    expect(coverTabVisible(withCover((d) => (d.pages = [])))).toBe(true);
  });

  it('shows the cover, with its words beside it as free edits', async () => {
    const doc = withCover();
    const studio = makeStudio(doc);
    const { container } = render(<CoverTab studio={studio} />);
    expect(container.querySelector(`#${COVER_CARD_ID}`)).not.toBeNull();
    expect(screen.getByAltText('Cover of The Saffron Thief')).toHaveAttribute('src', 'https://cdn.test/u/proj/cover/v2.png');
    const words = screen.getByRole('region', { name: 'Words on the cover' });
    edit(within(words).getByLabelText('Title on the cover'), 'Saffron');
    expect(studio.patch).toHaveBeenLastCalledWith([{ op: 'cover', patch: { title: 'Saffron' } }]);
    edit(within(words).getByLabelText('Tagline'), 'Everything has a price');
    expect(studio.patch).toHaveBeenLastCalledWith([{ op: 'cover', patch: { tagline: 'Everything has a price' } }]);
    edit(within(words).getByLabelText('Cover direction'), 'Maya on the rooftops');
    expect(studio.patch).toHaveBeenLastCalledWith([{ op: 'cover', patch: { direction: 'Maya on the rooftops' } }]);
    expect(studio.act).not.toHaveBeenCalled();
    // The words are painted into this one: said here, where they are changed.
    expect(words).toHaveTextContent('new words show the next time it is drawn');
    expect(await screen.findByRole('button', { name: /^Paint another cover · / })).toBeInTheDocument();
  });

  it('every version is beside it, and choosing one is free', () => {
    const doc = withCover();
    const studio = makeStudio(doc);
    render(<CoverTab studio={studio} />);
    const versions = screen.getByRole('region', { name: 'Versions' });
    fireEvent.click(within(versions).getByRole('radio', { name: /^v1/ }));
    fireEvent.click(within(versions).getByRole('button', { name: 'Use v1 · Free' }));
    expect(studio.patch).toHaveBeenCalledTimes(1);
    expect(studio.act).not.toHaveBeenCalled();
  });

  it('a cover not drawn yet shows its words where it will be, and one version is no history', () => {
    const doc = makeSampleDoc();
    render(<CoverTab studio={makeStudio(doc)} />);
    expect(screen.queryByRole('region', { name: 'Versions' })).toBeNull();
    expect(screen.getAllByText('The Saffron Thief').length).toBeGreaterThan(0);
  });

  it('while an approval that draws the cover is open, this page offers no second way to pay for it', async () => {
    const doc = makeSampleDoc((d) => {
      d.gate = { id: 'gate_c', action: { type: 'render_pages', includeCover: true }, title: 'Draw the book', summary: '', estimateUsd: 0.4, imageCount: 6, model: 'x', createdAt: SAMPLE_NOW, status: 'open', reason: 'policy' };
    });
    render(<CoverTab studio={makeStudio(doc)} />);
    expect(await screen.findByText('Drawing the cover is waiting for your OK above.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^(Draw a cover|Paint another cover)/ })).toBeNull();
  });
});
