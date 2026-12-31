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
    expect(await screen.findByRole('button', { name: /^Make another cover · / })).toBeInTheDocument();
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
    expect(screen.queryByRole('button', { name: /^Make (the|another) cover/ })).toBeNull();
  });

  it('while the book waits for its yes, or is being drawn, nothing over the picture sells it either', () => {
    const plan = (status: 'proposed' | 'running') => ({ id: 'wp_1', kind: 'book' as const, status, createdAt: SAMPLE_NOW, steps: [{ id: 's1', kind: 'pages' as const, label: 'Draw 2 pages', count: 2, usd: 0.2, status: 'todo' as const }] });
    const held = (d: ComicDoc) => void (d.cover.render.asset!.safety = { assessed: 'X', at: 1 });
    const failed = (d: ComicDoc) => void (d.cover.render = { status: 'failed', updatedAt: SAMPLE_NOW, error: 'The model was busy.', history: [] });
    const sells = () => screen.queryAllByRole('button', { name: /^(Redraw|Try again|Retry|Make)/ }).map((b) => b.textContent);
    for (const state of [held, failed]) {
      const free = render(<CoverTab studio={makeStudio(withCover(state))} />);
      expect(sells().length).toBeGreaterThan(0);
      free.unmount();
      for (const status of ['proposed', 'running'] as const) {
        const view = render(<CoverTab studio={makeStudio(withCover((d) => (state(d), void (d.workPlan = plan(status)))))} />);
        expect(sells()).toEqual([]);
        view.unmount();
      }
    }
  });

  it('a name and a date go on the cover, free, and come off again', () => {
    const studio = makeStudio(withCover());
    const view = render(<CoverTab studio={studio} />);
    edit(screen.getByLabelText('Name and date on the cover'), ' Mina Vale ·  March 2027 ');
    expect(studio.patch).toHaveBeenLastCalledWith([{ op: 'cover', patch: { byline: 'Mina Vale · March 2027' } }]);
    expect(studio.act).not.toHaveBeenCalled();
    view.unmount();
    const signed = makeStudio(withCover((d) => (d.cover.byline = 'Mina Vale')));
    render(<CoverTab studio={signed} />);
    edit(screen.getByLabelText('Name and date on the cover'), '');
    expect(signed.patch).toHaveBeenLastCalledWith([{ op: 'cover', patch: { byline: null } }]);
  });

  it('a handmade cover is the person’s own picture: no line is lettered over it', () => {
    render(<CoverTab studio={makeStudio(withCover((d) => (d.handmade = { at: 1 } as unknown as ComicDoc['handmade'])))} />);
    expect(screen.queryByLabelText('Name and date on the cover')).toBeNull();
  });

  it('No cover: the picture is kept, said plainly, and one tap brings it back', () => {
    const studio = makeStudio(withCover((d) => (d.book = { titlePage: false, endPage: false, backCover: 'none', firstPageRight: true, uniformTrim: true, cover: 'none' })));
    render(<CoverTab studio={studio} />);
    expect(screen.getByText('Your book has no cover. This one is kept, and left out of the book.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Put the cover back' }));
    expect(studio.patch).toHaveBeenLastCalledWith([{ op: 'book', patch: { cover: null } }], { label: 'Put the cover back' });
  });
});
