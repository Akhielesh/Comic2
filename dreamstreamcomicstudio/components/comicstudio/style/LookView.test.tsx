// @vitest-environment jsdom
// "Your look" in its states: the comic's own pages when there are any, the look's sample only when it says so, its colours
// alone when it has neither, and the colours really found in the pages offered as one tap.
import React from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ComicDoc, StyleBible } from '../../../shared/comic/doc';
import { getStylePreset } from '../../../shared/comic/stylePresets';
import { asset, makeSampleDoc, makeStudio } from '../board/__fixtures__/sampleDoc';
import type { TimelineEdit } from '../timeline/UndoToast';
import type { StudioController } from '../types';
import { LookView } from './LookView';
import * as colours from './colours';

const lookOf = (id: string): Partial<StyleBible> => {
  const p = getStylePreset(id)!;
  return { status: 'drafted', presetId: p.id, name: p.name, spec: p.spec, palette: p.palette, linework: p.linework, avoid: p.avoid, board: undefined, options: [] };
};
const undrawn = (d: ComicDoc) => d.pages.forEach((p) => (p.render = { status: 'none', history: [] }));

const show = (doc: ComicDoc, overrides: Partial<StudioController> = {}) => {
  const studio = makeStudio(doc, overrides);
  const commit = vi.fn();
  const onChoose = vi.fn();
  render(<LookView studio={studio} doc={doc} edit={{ commit, toast: null, undo: vi.fn(), dismiss: vi.fn() } as unknown as TimelineEdit} onChoose={onChoose} />);
  return { studio, commit, onChoose };
};

beforeEach(() => {
  vi.spyOn(colours, 'coloursOf').mockResolvedValue([]);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('LookView', () => {
  it('before anything is drawn it shows the look’s own sample and says whose story it is', () => {
    const doc = makeSampleDoc((d) => {
      undrawn(d);
      d.style = { ...d.style, ...lookOf('noir-ink') };
    });
    show(doc);
    expect(screen.getByRole('list', { name: 'Noir ink, sample pages' })).toBeInTheDocument();
    expect(screen.getByText('A sample of Noir ink from another story. Yours appears here once a page is drawn.')).toBeInTheDocument();
    expect(screen.getByText('Nothing is drawn yet.')).toBeInTheDocument();
    // The sample is never read for "Also in your pages".
    expect(colours.coloursOf).not.toHaveBeenCalled();
  });

  it('a look with no sample shows its colours and no picture at all', () => {
    const doc = makeSampleDoc((d) => {
      undrawn(d);
      d.style = { ...d.style, ...lookOf('cozy-anime') };
    });
    show(doc);
    expect(screen.queryAllByRole('img')).toEqual([]);
    expect(screen.queryByTestId('comic-wall')).toBeNull();
    expect(screen.getAllByRole('button', { name: /^Change .+, #/ })).toHaveLength(getStylePreset('cozy-anime')!.palette.length);
    expect(screen.getByText(/this look has no sample drawing/)).toBeInTheDocument();
  });

  it('pages drawn before the look changed are shown as the comic so far, with what the look is like beside them', () => {
    const doc = makeSampleDoc((d) => {
      d.pages[0].render = { ...d.pages[0].render, specHash: 'older' };
      d.style = { ...d.style, ...lookOf('noir-ink') };
    });
    show(doc);
    expect(screen.getByRole('list', { name: 'Your comic so far' })).toBeInTheDocument();
    expect(screen.getByText(/from before your latest changes\. Nothing is redrawn until you ask\./)).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Noir ink sample' })).toBeInTheDocument();
  });

  it('a page whose file is gone for good leaves the wall', () => {
    const doc = makeSampleDoc();
    show(doc, { isUnsignable: (path) => path.includes('p1') });
    expect(within(screen.getByTestId('comic-wall')).getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual(['See page 5 larger']);
  });

  it('a picture that fails says which one it is, and comes back with a fresh link', () => {
    const doc = makeSampleDoc((d) => void d.pages.splice(1));
    const { rerender } = render(<LookView studio={makeStudio(doc)} doc={doc} edit={{ commit: vi.fn() } as unknown as TimelineEdit} onChoose={vi.fn()} />);
    fireEvent.error(within(screen.getByTestId('comic-wall')).getByRole('img', { name: 'Page 1' }));
    expect(screen.getByText('Page 1 did not load')).toBeInTheDocument();
    rerender(<LookView studio={makeStudio(doc, { urlFor: () => 'https://cdn.test/fresh.png' })} doc={doc} edit={{ commit: vi.fn() } as unknown as TimelineEdit} onChoose={vi.fn()} />);
    expect(within(screen.getByTestId('comic-wall')).getByRole('img', { name: 'Page 1' })).toHaveAttribute('src', 'https://cdn.test/fresh.png');
  });

  it('offers the colours found in the drawn pages, only those the palette lacks, and one tap adds one', async () => {
    vi.mocked(colours.coloursOf).mockResolvedValue(['#e63946', '#2a9d8f']);
    const { commit } = show(makeSampleDoc((d) => (d.cover.render = { status: 'ready', asset: asset('u/proj/cover.png', { w: 800, h: 1200 }), history: [] })));
    const found = await screen.findByRole('group', { name: 'Colours in your pages' });
    const offers = within(found).getAllByRole('button');
    expect(offers.map((b) => b.getAttribute('aria-label'))).toEqual([expect.stringContaining('#2a9d8f')]);
    fireEvent.click(offers[0]);
    expect(commit).toHaveBeenCalledWith([{ op: 'style', patch: { palette: ['#1d3557', '#e63946', '#f1faee', '#2a9d8f'] } }], expect.stringMatching(/added to the palette$/), { label: 'Change the look' });
  });
});
