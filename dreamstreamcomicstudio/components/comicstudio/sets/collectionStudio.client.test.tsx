// The collection studio (PUB-3), rendered: stories read at the visibility the person picks, "Publish N stories first" as
// one normal publish per story (a handmade book left to its Share sheet, a young creator's Library choice to a grown-up,
// the publishing limit stopping the run in plain words), moves that land at once and save as one order with focus kept,
// Undo, and the preview that pages through the collection as it prints. Synthetic comics and covers.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ComicDoc } from '../../../shared/comic/doc';
import type { PublicationOwnerView } from '../../../shared/comic/publication';
import { makeSampleDoc } from '../conversation/testing/fixtures';
import { useGalleryStudio } from '../style/StyleSamplesGallery';
import { CollectionStudio, GROWN_UP_LIBRARY_WORDS, SHEET_ONLY_WORDS } from './CollectionStudio';

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const IDS = ['a', 'b', 'c'];
const project = (id: string) => ({ id, name: `Story ${id.toUpperCase()}`, state: { studioVersion: 4 } }) as never;
const collectionDoc = (extra: Record<string, unknown> = {}): ComicDoc =>
  makeSampleDoc({ id: 'mag', pages: [], brief: { title: 'Room 4 Monthly', notes: [] }, set: { v: 1, kind: 'collection', members: IDS.map((projectId, i) => ({ projectId, n: i + 1 })), ...extra } } as Partial<ComicDoc>);

type Story = NonNullable<NonNullable<PublicationOwnerView['readiness']['series']>['stories']>[number];
const viewWith = (stories: Story[]): PublicationOwnerView =>
  ({ visibility: 'private', status: null, languages: ['en'], allowDownload: true, allowEmbed: true, showCreator: false, publishedRev: 0, docRev: 1, behind: false, readiness: { ok: true, drawnPages: 0, plannedPages: 0, missing: [], stalePages: [], safety: { status: 'cleared', blockedPages: [], reasons: [] }, languages: [], series: { listed: 0, total: stories.length, stories } } }) as PublicationOwnerView;

interface HarnessProps {
  stories: Story[];
  publish?: ReturnType<typeof vi.fn>;
  change?: ReturnType<typeof vi.fn>;
  young?: boolean;
  undo?: () => void;
  extra?: Record<string, unknown>;
}
const Harness: React.FC<HarnessProps> = ({ stories, publish = vi.fn(async () => null), change = vi.fn(async () => []), young = false, undo, extra }) => {
  const studio = useGalleryStudio(collectionDoc(extra));
  return (
    <CollectionStudio
      studio={{ ...studio, caps: { ...studio.caps, ...(young ? { youngCreator: true as const } : {}) }, ...(undo ? { undo, canUndo: true, undoLabel: 'Wrapper' } : {}) }}
      onBack={() => undefined}
      projects={IDS.map(project)}
      onOpen={() => undefined}
      api={{ publish: publish as never, change: change as never, publication: async () => viewWith(stories) }}
    />
  );
};
const flush = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));
const step = (name: string) => fireEvent.click(screen.getByRole('radio', { name }));

describe('CollectionStudio: stories at the visibility picked', () => {
  it('a story shared by link is listed for a link collection and waits for a Library one; Publish N publishes it at the pick', async () => {
    const publish = vi.fn(async () => null);
    render(<Harness publish={publish} stories={[{ projectId: 'a', state: 'listed', rating: 'G', visibility: 'unlisted' }, { projectId: 'b', state: 'listed', rating: 'PG', visibility: 'public' }, { projectId: 'c', state: 'listed', rating: 'G', visibility: 'public' }]} />);
    await flush();
    expect(screen.queryByRole('button', { name: /stories? first/ })).toBeNull();
    step('Publish');
    expect(screen.getByText(/3 of 3 can be listed now/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: /Library \+ link/ }));
    expect(screen.getByText(/2 of 3 can be listed now/)).toBeInTheDocument();
    expect(screen.getByText(/Rated PG because of/)).toHaveTextContent('Story B');
    step('Stories');
    const row = document.querySelector('[data-story="a"]') as HTMLElement;
    expect(row).toHaveTextContent('Shared more narrowly than the collection');
    fireEvent.click(screen.getByRole('button', { name: 'Publish 1 story first' }));
    await flush();
    expect(publish).toHaveBeenCalledExactlyOnceWith('a', { visibility: 'public', fromCollection: true });
  });

  it('a handmade book is left to its own Share sheet; the others still go out, one publish each', async () => {
    const publish = vi.fn(async (id: string) => {
      if (id === 'b') throw Object.assign(new Error('A handmade book is published from its own Share sheet.'), { code: 'HANDMADE', status: 409 });
      return null;
    });
    render(<Harness publish={publish} stories={IDS.map((projectId) => ({ projectId, state: 'unpublished' as const }))} />);
    await flush();
    fireEvent.click(screen.getByRole('button', { name: 'Publish 3 stories first' }));
    await flush();
    expect(publish.mock.calls.map((c) => c[0])).toEqual(['a', 'b', 'c']);
    const row = document.querySelector('[data-story="b"]') as HTMLElement;
    expect(row).toHaveTextContent(SHEET_ONLY_WORDS);
    expect(within(row).getByRole('button', { name: 'Open Story B to publish it' })).toBeInTheDocument();
    expect(screen.getAllByText(/asks about the artist’s name first/).length).toBeGreaterThan(0);
  });

  it('the publishing limit stops the run in plain words', async () => {
    const publish = vi.fn(async (id: string) => {
      if (id === 'b') throw Object.assign(new Error('Rate limit exceeded for comic_publish. Retry in 30s.'), { status: 429 });
      return null;
    });
    render(<Harness publish={publish} stories={IDS.map((projectId) => ({ projectId, state: 'unpublished' as const }))} />);
    await flush();
    fireEvent.click(screen.getByRole('button', { name: 'Publish 3 stories first' }));
    await flush();
    expect(publish).toHaveBeenCalledTimes(2);
    expect(screen.getAllByText(/tap again in a minute for the rest/).length).toBeGreaterThan(0);
  });

  it('a young creator’s Library collection offers no batch: a grown-up puts each story there from its own Share sheet', async () => {
    const publish = vi.fn(async () => null);
    render(<Harness young publish={publish} stories={[{ projectId: 'a', state: 'listed', rating: 'G', visibility: 'unlisted' }, { projectId: 'b', state: 'unpublished' }, { projectId: 'c', state: 'listed', rating: 'G', visibility: 'public' }]} />);
    await flush();
    // By link: the unpublished one goes out by link.
    expect(screen.getByRole('button', { name: 'Publish 1 story first' })).toBeInTheDocument();
    step('Publish');
    fireEvent.click(screen.getByRole('radio', { name: /Library \+ link/ }));
    step('Stories');
    expect(screen.queryByRole('button', { name: /stories? first/ })).toBeNull();
    for (const id of ['a', 'b']) expect(document.querySelector(`[data-story="${id}"]`)).toHaveTextContent(GROWN_UP_LIBRARY_WORDS);
    expect(publish).not.toHaveBeenCalled();
  });
});

describe('CollectionStudio: moves, Undo and the preview', () => {
  it('moves land at once, save as the newest order, and keep focus on a handle that can still move', async () => {
    let release: () => void = () => undefined;
    const change = vi.fn(() => new Promise<never[]>((r) => (release = () => r([]))));
    render(<Harness change={change} stories={[]} />);
    await flush();
    fireEvent.click(screen.getByRole('button', { name: 'Move Story C earlier' }));
    fireEvent.click(screen.getByRole('button', { name: 'Move Story C earlier' }));
    // Shown at once: C is first, its "earlier" handle is off, and focus is on "later".
    const items = screen.getAllByRole('listitem').filter((li) => li.hasAttribute('data-story'));
    expect(items.map((li) => li.getAttribute('data-story'))).toEqual(['c', 'a', 'b']);
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Move Story C later' }));
    expect(screen.getByRole('status')).toHaveTextContent('Story 2 moved to 1');
    // One save on its way, the second move waits and goes next as the newest order.
    expect(change).toHaveBeenCalledTimes(1);
    expect(change).toHaveBeenLastCalledWith('mag', { order: ['a', 'c', 'b'] });
    await act(async () => release());
    await waitFor(() => expect(change).toHaveBeenCalledTimes(2));
    expect(change).toHaveBeenLastCalledWith('mag', { order: ['c', 'a', 'b'] });
    await act(async () => release());
  });

  it('Undo is in the header and on Ctrl/Cmd+Z outside a field', async () => {
    const undo = vi.fn();
    render(<Harness undo={undo} stories={[]} />);
    await flush();
    fireEvent.click(screen.getByRole('button', { name: 'Undo Wrapper' }));
    expect(undo).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(screen.getByRole('main'), { key: 'z', ctrlKey: true });
    expect(undo).toHaveBeenCalledTimes(2);
    step('Words');
    fireEvent.keyDown(screen.getByLabelText('Title'), { key: 'z', ctrlKey: true });
    expect(undo).toHaveBeenCalledTimes(2); // the field keeps its own typing undo
  });

  it('the preview pages through the collection as it prints, with true page numbers in the contents', async () => {
    render(<Harness stories={[]} extra={{ note: 'Welcome to our first issue.' }} />);
    await flush();
    const preview = document.querySelector('[data-part="collection-preview"]') as HTMLElement;
    const label = () => within(preview).getByText(/· Page/).textContent;
    expect(label()).toBe('Cover · Page 1');
    const next = within(preview).getByRole('button', { name: 'Next page' });
    // The arrows are icon buttons (44 px square under a touch pointer), never a narrow text-size button.
    expect(next).toHaveAttribute('data-size', 'icon');
    expect(within(preview).getByRole('button', { name: 'Previous page' })).toHaveAttribute('data-size', 'icon');
    fireEvent.click(next);
    expect(label()).toBe('Contents · Page 2');
    expect(within(preview).getByRole('img', { name: /^Contents: 1\. Story A, page 4; 2\. Story B, page 6; 3\. Story C, page 8$/ })).toBeInTheDocument();
    fireEvent.click(next);
    expect(label()).toBe('Editor’s note · Page 3');
    fireEvent.click(next);
    expect(label()).toBe('Story 1 opener · Page 4');
    expect(within(preview).getByRole('img', { name: 'Story 1 of 3: Story A' })).toBeInTheDocument();
  });
});
