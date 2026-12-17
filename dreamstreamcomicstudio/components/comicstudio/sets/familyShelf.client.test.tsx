// "Add to <shelf>" after a link publish (PUB-3), the Director's collection card after a reload, a series taking a
// collection as an issue, and the story link's collection kept across a reload. Synthetic data.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ComicDoc } from '../../../shared/comic/doc';
import { makeSampleDoc } from '../conversation/testing/fixtures';
import { useGalleryStudio } from '../style/StyleSamplesGallery';
import { __forgetTakenInParam, IN_COLLECTION_STATE, takeInParam } from '../reader/sets/seriesReader';
import { CollectionCard } from './CollectionCard';
import { FamilyShelfRow } from './FamilyShelfRow';
import { SeriesStudio } from './SeriesStudio';

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const flush = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));
const SLUG = (c: string) => c.repeat(17);

const ShelfHarness: React.FC<{ doc: ComicDoc; change: ReturnType<typeof vi.fn> }> = ({ doc, change }) => {
  const studio = useGalleryStudio(doc);
  return <FamilyShelfRow studio={studio} api={{ shelves: async () => [{ id: 'shelf-1', title: 'Maya’s shelf' }, { id: 'shelf-2', title: 'Grandma’s shelf' }], change: change as never }} />;
};

describe('Add to a family shelf', () => {
  it('offers the shelves the comic is not on; one tap adds it', async () => {
    const change = vi.fn(async () => []);
    const doc = makeSampleDoc({ id: 'book', memberOf: [{ setId: 'shelf-2', kind: 'collection', n: 1, title: 'Grandma’s shelf' }] } as Partial<ComicDoc>);
    render(<ShelfHarness doc={doc} change={change} />);
    await flush();
    expect(screen.queryByRole('button', { name: /Grandma/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Add to Maya’s shelf' }));
    await flush();
    expect(change).toHaveBeenCalledExactlyOnceWith('shelf-1', { add: 'book' });
    expect(screen.getByRole('status')).toHaveTextContent('Added to Maya’s shelf.');
  });

  it('a set never offers itself to a shelf', async () => {
    const doc = makeSampleDoc({ id: 'mag', pages: [], set: { v: 1, kind: 'collection', members: [] } } as Partial<ComicDoc>);
    const { container } = render(<ShelfHarness doc={doc} change={vi.fn()} />);
    await flush();
    expect(container).toBeEmptyDOMElement();
  });
});

describe('the Director’s collection card', () => {
  it('a card the server stamped offers Open it, never a second Make', () => {
    const open = vi.fn(() => true);
    const create = vi.fn();
    render(<CollectionCard card={{ type: 'collection', id: 'card_1', stories: [{ projectId: 'a', title: 'Dragon Days' }], wrapper: 'magazine', mastheads: ['Dragon Days Monthly'], made: 'set-9' }} api={{ create, open }} />);
    expect(screen.queryByRole('button', { name: /Make the/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Open it' }));
    expect(open).toHaveBeenCalledWith('set-9');
    expect(create).not.toHaveBeenCalled();
  });
});

describe('a series takes a collection as an issue', () => {
  it('Add lists comics and collections, never a series, a family shelf or a comic already in a series', async () => {
    const Harness = () => {
      const studio = useGalleryStudio(makeSampleDoc({ id: 'series-1', pages: [], brief: { title: 'Room 4', notes: [] }, set: { v: 1, kind: 'series', members: [] } } as Partial<ComicDoc>));
      const rows = new Map<string, never>([
        ['mag', { id: 'mag', set: { kind: 'collection', count: 3 } } as never],
        ['shelf', { id: 'shelf', set: { kind: 'collection', count: 1, family: true } } as never],
        ['other-series', { id: 'other-series', set: { kind: 'series', count: 2 } } as never],
        ['taken', { id: 'taken', series: { setId: 'x', n: 1 } } as never]
      ]);
      const projects = ['comic', 'mag', 'shelf', 'other-series', 'taken'].map((id) => ({ id, name: id, state: { studioVersion: 4 } })) as never;
      return <SeriesStudio studio={studio} onBack={() => undefined} projects={projects} stageRows={rows} api={{ publication: async () => null, change: async () => [], publish: async () => null }} />;
    };
    render(<Harness />);
    await flush();
    fireEvent.click(screen.getByRole('button', { name: /Add a comic I made/ }));
    const offered = screen.getAllByRole('button').map((b) => b.textContent?.trim());
    expect(offered).toEqual(expect.arrayContaining(['comic', 'mag']));
    for (const no of ['shelf', 'other-series', 'taken']) expect(offered).not.toContain(no);
  });
});

describe('a story read from a collection', () => {
  it('keeps the collection in this history entry: a reload or a reopened tab still knows it, a copied link never does', () => {
    window.history.replaceState(null, '', `/c/${SLUG('a')}?in=${SLUG('c')}`);
    expect(takeInParam()).toBe(SLUG('c'));
    expect(window.location.search).toBe('');
    expect((window.history.state as Record<string, unknown>)[IN_COLLECTION_STATE]).toBe(SLUG('c'));
    __forgetTakenInParam(); // a fresh page load on the same entry
    expect(takeInParam()).toBe(SLUG('c'));
    window.history.replaceState(null, '', `/c/${SLUG('b')}`);
    __forgetTakenInParam();
    expect(takeInParam()).toBeNull();
  });
});
