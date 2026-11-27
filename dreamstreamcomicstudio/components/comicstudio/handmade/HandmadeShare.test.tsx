// Private by default, safe to share, in the studio (a synthetic book with an invented by-line, never a real child's name):
// the by-line card's states and its free edits, the share sheet's family link and its holds, "Names in this story", and
// "Remove the photos of the book" behind its confirmation.

import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createEmptyDoc, normalizeDoc, type AssetRef, type ComicDoc } from '../../../shared/comic/doc';
import { applyOps } from '../../../shared/comic/ops';
import { bylineTokenHashes } from '../../../shared/comic/handmade/privacy';
import { maskPlanOf } from '../../../shared/comic/handmade/publicCover';
import { synthBook } from '../../../shared/comic/handmade/__fixtures__/synthBook';
import type { Box1000 } from '../../../shared/comic/handmade/types';
import { makeFakeStudio } from '../conversation/testing/fixtures';
import { resetBackStack } from '../mobile/backStack';
import { ShareSheet } from '../share/ShareSheet';
import { BylineCard } from './BylineCard';
import { bylineViewOf, previewPatchOf, previewRulesOf } from './bylineModel';
import { RemovePhotos } from './RemovePhotos';
import { needsFlatten, tilesOf } from './handmadeModel';
import { checkViewOf } from './readModel';

vi.mock('../studioApi', async (orig) => {
  const mod = await orig<typeof import('../studioApi')>();
  return { ...mod, publishComic: vi.fn(async () => null), updatePublication: vi.fn(), unpublishComic: vi.fn(), regeneratePublicationLink: vi.fn() };
});
import * as api from '../studioApi';

const DOC = 'doc-share-ui';
/** An invented artist's name (hashed on the cover; it is only ever typed into the synthetic title below). */
const ARTIST = 'Ottilie Brambleby';
const BYLINE: Box1000 = [300, 880, 400, 60];

const handmadeDoc = (opts: { byline?: boolean; title?: string } = {}): ComicDoc => {
  const book = synthBook({ docId: DOC, cover: 'The Moon Picnic' });
  book.paper = { base: '#f4f1e6', rule: { color: '#8fb0d8', pitch: 0.04, first: 0.12, width: 0.002 }, aspect: 0.75 };
  book.cover = { ...book.cover!, ...(opts.byline !== false ? { byline: { box: BYLINE, tokenHashes: bylineTokenHashes(`by ${ARTIST}`, DOC) } } : {}) };
  book.names = [{ id: 'n_pip', name: 'Pip' }];
  const base = normalizeDoc({ ...createEmptyDoc(DOC, opts.title ?? 'The Moon Picnic', 1), handmade: book });
  const page = (n: number) => ({
    id: `pg_${n}`,
    n,
    summary: '',
    layout: '',
    panels: [{ id: `pn_${n}`, n: 1, size: 'wide' as const, shot: 'wide' as const, action: '', castIds: [], lines: [{ id: `ln_${n}`, kind: 'caption' as const, text: `Page ${n}.` }] }],
    render: { status: 'ready' as const, history: [], asset: { path: `u/u1/p/${DOC}/img/p${n}.webp`, source: 'generated' as const, at: 1 } },
    balloons: []
  });
  return { ...base, brief: { ...base.brief, title: opts.title ?? 'The Moon Picnic' }, pages: [page(1), page(2)], cover: { ...base.cover, render: { status: 'ready', origin: 'adopted', asset: book.photos[0].flat!, history: [] } } };
};
const masked = (doc: ComicDoc): ComicDoc => {
  const plan = maskPlanOf(doc)!;
  const publicFlat: AssetRef = { path: `u/u1/p/${DOC}/ref/cover-public.webp`, source: 'derived', at: 2 };
  return applyOps(doc, [{ op: 'handmade_public_flat', photoId: plan.photo.id, key: plan.key, publicFlat }]);
};

beforeEach(() => {
  resetBackStack();
  window.matchMedia = ((q: string) => ({ matches: q.includes('min-width: 1024px'), media: q, addEventListener: () => undefined, removeEventListener: () => undefined, addListener: () => undefined, removeListener: () => undefined, onchange: null, dispatchEvent: () => false })) as unknown as typeof window.matchMedia;
});
afterEach(() => {
  vi.clearAllMocks();
  resetBackStack();
});

describe('bylineViewOf', () => {
  it('says how shared copies show the cover, in one sentence and one status word', () => {
    expect(bylineViewOf(handmadeDoc())).toMatchObject({ state: 'pending', tone: 'working', source: 'found', box: BYLINE, sentence: 'The name at the bottom of the cover is the artist’s. Shared copies hide it.' });
    const done = bylineViewOf(masked(handmadeDoc()))!;
    expect(done).toMatchObject({ state: 'masked', status: 'Hidden on shared copies', maskedPath: `u/u1/p/${DOC}/ref/cover-public.webp` });
    expect(bylineViewOf(handmadeDoc({ byline: false }))).toMatchObject({ state: 'no_box', status: 'Not hidden yet', tone: 'needs', sentence: 'We didn’t find a name on the cover. If there is one, draw a box over it.' });
    const shown = applyOps(handmadeDoc(), [{ op: 'handmade_share', patch: { hideByline: false } }]);
    expect(bylineViewOf(shown)).toMatchObject({ state: 'shown', status: 'Shown on shared copies', tone: 'shown' });
    // A comic whose cover is not the child's has nothing of theirs to hide.
    expect(bylineViewOf({ ...handmadeDoc(), cover: { ...handmadeDoc().cover, render: { status: 'ready', history: [], asset: { path: 'u/u1/p/x/img/drawn.webp', source: 'generated', at: 1 } } } })).toBeNull();
  });
  it('draws the live paper where the server will: the same reach, the rules in the page’s own places', () => {
    const patch = previewPatchOf(BYLINE);
    expect(patch).toEqual({ x: 288, y: 868, w: 424, h: 84 });
    // Rules every 40 per mille from 120: the ones inside the patch.
    expect(previewRulesOf({ base: '#ffffff', rule: { color: '#0000ff', pitch: 0.04, first: 0.12, width: 0.002 }, aspect: 0.75 }, patch)).toEqual([880, 920]);
    expect(previewPatchOf([0, 980, 100, 20])).toEqual({ x: 0, y: 968, w: 112, h: 32 });
  });
});

describe('BylineCard', () => {
  it('hides the name by default, and the switch and the box are free edits followed by the masked copy', async () => {
    const studio = makeFakeStudio({ doc: masked(handmadeDoc()) });
    render(<BylineCard studio={studio} urlFor={(p) => (p ? `https://cdn.test/${p}` : undefined)} />);
    expect(screen.getByText('The name at the bottom of the cover is the artist’s. Shared copies hide it.')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Hidden on shared copies');
    const sw = screen.getByRole('switch', { name: /Hide the artist’s name on the cover/ });
    expect(sw).toHaveAttribute('aria-checked', 'true');
    // The preview is the server's masked copy.
    expect(screen.getByRole('img', { name: /artist’s name hidden/ })).toHaveAttribute('src', `https://cdn.test/u/u1/p/${DOC}/ref/cover-public.webp`);
    fireEvent.click(sw);
    await waitFor(() => expect(studio.patch).toHaveBeenCalledWith([{ op: 'handmade_share', patch: { hideByline: false } }], expect.anything()));
    expect(studio.act).not.toHaveBeenCalled();
    // Adjust the box with the keys, then Done: one patch, then the masked copy for it.
    fireEvent.click(screen.getByRole('button', { name: /Adjust the box/ }));
    const box = screen.getByRole('button', { name: /The artist’s name: drag to move/ });
    fireEvent.keyDown(box, { key: 'ArrowUp' });
    fireEvent.keyUp(box, { key: 'ArrowUp' });
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(studio.patch).toHaveBeenCalledWith([{ op: 'handmade_share', patch: { box: [300, 865, 400, 60], hideByline: true } }], expect.anything()));
    await waitFor(() => expect(studio.act).toHaveBeenCalledWith({ type: 'handmade_mask' }));
  });
  it('asks for a box when none was found, and “There’s no name” shows the cover as it is', async () => {
    const studio = makeFakeStudio({ doc: handmadeDoc({ byline: false }) });
    render(<BylineCard studio={studio} urlFor={(p) => (p ? `https://cdn.test/${p}` : undefined)} />);
    expect(screen.getByRole('status')).toHaveTextContent('Not hidden yet');
    expect(screen.getByRole('button', { name: /Draw a box over the name/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'There’s no name' }));
    await waitFor(() => expect(studio.patch).toHaveBeenCalledWith([{ op: 'handmade_share', patch: { hideByline: false } }], expect.anything()));
  });
});

describe('the share sheet for a handmade book', () => {
  it('opens on the family link, read-only with downloads on, the name hidden, and asks before sharing a name in the words', async () => {
    const studio = makeFakeStudio({ doc: masked(handmadeDoc({ title: `Ottilie's Moon Picnic` })), publication: null });
    render(<ShareSheet studio={studio} open onClose={vi.fn()} />);
    const family = await screen.findByRole('radio', { name: 'Family link' });
    await waitFor(() => expect(family).toHaveAttribute('aria-checked', 'true'));
    expect(screen.getByText(/A family link: anyone you send it to can read it and download it/)).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: /Readers can download/ })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: /Show my username/ })).not.toBeChecked();
    expect(screen.getByRole('switch', { name: /Hide the artist’s name on the cover/ })).toHaveAttribute('aria-checked', 'true');
    // Names in this story: the by-line's name in the title, and the story's names.
    const names = screen.getByRole('group', { name: 'Where the artist’s name appears' });
    expect(within(names).getByText('The title:')).toBeInTheDocument();
    expect(screen.getByText(/Real friends’ names will be visible to anyone with the link/)).toBeInTheDocument();
    expect(screen.getByRole('list', { name: 'Names in the story' })).toHaveTextContent('Pip');
    const publish = screen.getByRole('button', { name: 'Publish' });
    expect(publish).toBeDisabled();
    expect(screen.getByText('The artist’s name is in the words. Change them, or share with the name in it.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Share with the name in it' }));
    expect(publish).toBeEnabled();
    fireEvent.click(publish);
    await waitFor(() => expect(api.publishComic).toHaveBeenCalledWith(DOC, expect.objectContaining({ visibility: 'unlisted', allowDownload: true, showCreator: false })));
  });
  it('waits for a box over the name (or the name shown) before publishing', async () => {
    const studio = makeFakeStudio({ doc: handmadeDoc({ byline: false }), publication: null });
    render(<ShareSheet studio={studio} open onClose={vi.fn()} />);
    await screen.findByRole('radio', { name: 'Family link' });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Publish' })).toBeDisabled());
    expect(screen.getByText('Draw a box over the artist’s name to hide it, or choose to show the name.')).toBeInTheDocument();
    expect(screen.getByText('The artist’s name isn’t in the words.')).toBeInTheDocument();
  });
  it('says the Library is a choice anyone can find', async () => {
    const studio = makeFakeStudio({ doc: masked(handmadeDoc()), publication: null });
    render(<ShareSheet studio={studio} open onClose={vi.fn()} />);
    fireEvent.click(await screen.findByRole('radio', { name: 'Library + link' }));
    expect(screen.getAllByText(/Anyone can find it in the Library/).length).toBeGreaterThan(0);
  });
});

describe('Remove the photos of the book', () => {
  it('asks first, then runs the free action; afterwards it says what was kept', async () => {
    const studio = makeFakeStudio({ doc: handmadeDoc() });
    const { rerender } = render(<RemovePhotos studio={studio} />);
    fireEvent.click(screen.getByRole('button', { name: /Remove the photos of the book/ }));
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText(/This can’t be undone/)).toBeInTheDocument();
    expect(studio.act).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: /Remove the photos/ }));
    await waitFor(() => expect(studio.act).toHaveBeenCalledWith({ type: 'handmade_forget_photos' }));
    const gone = applyOps(handmadeDoc(), [{ op: 'handmade_forget', at: 5 }]);
    rerender(<RemovePhotos studio={makeFakeStudio({ doc: gone })} />);
    // The bench afterwards: only the cover keeps a tile, nothing is queued for straightening, every page reads as read.
    const tiles = tilesOf({ book: gone.handmade, locals: [], flattening: new Set(), failed: new Set(), dismissed: new Set() });
    expect(tiles.map((t) => t.pageLabel)).toEqual(['Cover']);
    expect(tiles[0].status).toBe('ready');
    expect(needsFlatten(gone.handmade, new Set(), new Set())).toEqual([]);
    expect(checkViewOf(gone.handmade!).pages.every((p) => p.state === 'read')).toBe(true);
    expect(screen.getByRole('status')).toHaveTextContent('The photos of the book were removed. The words, the cover and the drawings are kept.');
    expect(screen.queryByRole('button', { name: /Remove the photos/ })).toBeNull();
  });
});
