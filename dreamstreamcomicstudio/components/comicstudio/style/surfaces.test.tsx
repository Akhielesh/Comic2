// @vitest-environment jsdom
// Where "Your drawings lead" (style-from-drawings.md) shows outside its tile, on synthetic comics: the ref tiles say
// Drawing or Photo (with the flag on, once the upload check decided); the Style drawer opens on Your drawings; a drawn
// page says "Drawn from 3 of your drawings" (VersionMeta.refPaths); and a tap on a chat card's look while the drawings
// lead asks with switchFrom 'samples'. Flag off: each surface exactly as before.
import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ComicDoc, RefAsset } from '../../../shared/comic/doc';
import { DEFAULT_CAPS, type StudioCaps } from '../../../shared/comic/capabilities';
import { makeSampleDoc as makeBoardDoc, makeStudio } from '../board/__fixtures__/sampleDoc';
import { PageCard } from '../board/PagesTab';
import { CardRenderer } from '../conversation/cards/CardRenderer';
import { makeFakeStudio, makeSampleDoc as makeChatDoc } from '../conversation/testing/fixtures';
import { RefTile } from '../refs/RefTile';
import { RefsDrawer } from '../refs/RefsDrawer';

afterEach(cleanup);

const ON: StudioCaps = { ...DEFAULT_CAPS, styleSamples: true };
const pic = (path: string, photo?: boolean): RefAsset => ({ path, source: 'upload', at: 1, w: 800, h: 800, ...(photo === undefined ? {} : { photo }) });
const tile = (r: RefAsset, showKind: boolean) =>
  render(<RefTile refAsset={r} index={1} count={3} owner={{ kind: 'style' }} src="https://cdn.test/x.png" rating="PG-13" onSelect={vi.fn()} onMove={vi.fn()} onRemove={vi.fn()} showKind={showKind} />);

describe('RefTile says Drawing or Photo', () => {
  it('a drawing and a photo, each with its word first in the name', () => {
    const a = tile(pic('u/s/d.png', false), true);
    expect(a.container.querySelector('[data-kind="drawing"]')).toHaveTextContent('Drawing');
    expect(screen.getByRole('button', { name: /^Drawing, Photo 2/ })).toBeInTheDocument();
    a.unmount();
    const b = tile(pic('u/s/p.png', true), true);
    expect(b.container.querySelector('[data-kind="photo"]')).toHaveTextContent('Photo');
  });

  it('nothing before the check decided, or with the flag off', () => {
    const a = tile(pic('u/s/old.png'), true);
    expect(a.container.querySelector('[data-kind]')).toBeNull();
    a.unmount();
    const b = tile(pic('u/s/d.png', false), false);
    expect(b.container.querySelector('[data-kind]')).toBeNull();
  });
});

describe('the Style drawer opens on Your drawings', () => {
  const doc = makeBoardDoc((d) => (d.style.refs = [pic('u/s/d1.png', false), pic('u/s/d2.png', false)]));

  it('flag on: the tile leads the drawer, without a second Add', () => {
    render(<RefsDrawer studio={makeStudio(doc, { caps: ON })} owner={{ kind: 'style' }} open onClose={vi.fn()} />);
    expect(screen.getByRole('heading', { name: '2 drawings in Style' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add drawings' })).toBeNull();
    expect(screen.getByRole('button', { name: /Add photos/ })).toBeInTheDocument();
  });

  it('flag off: the drawer as before', () => {
    render(<RefsDrawer studio={makeStudio(doc)} owner={{ kind: 'style' }} open onClose={vi.fn()} />);
    expect(screen.queryByRole('heading', { name: /drawings in Style/ })).toBeNull();
  });
});

describe('a drawn page says how many of your drawings it carried', () => {
  const doc = makeBoardDoc((d) => {
    d.style.refs = [pic('u/s/d1.png', false), pic('u/s/d2.png', false), pic('u/s/d3.png', false), pic('u/s/photo.png', true)];
    const page = d.pages.find((p) => p.render.status === 'ready')!;
    page.render = { ...page.render, refPaths: ['u/s/d1.png', 'u/s/d2.png', 'u/s/d3.png', 'u/s/photo.png'] };
  });
  const page = doc.pages.find((p) => p.render.status === 'ready')!;
  const card = (caps = ON) => render(<PageCard studio={makeStudio(doc, { caps })} doc={doc} page={page} selected={false} onToggleSelect={vi.fn()} byok={false} />);

  it('flag on: "Drawn from 3 of your drawings" (photos are not counted), with the script', () => {
    card();
    fireEvent.click(screen.getByRole('button', { name: `Page ${page.n} actions` }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Show the script' }));
    expect(screen.getByText('Drawn from 3 of your drawings')).toBeInTheDocument();
  });

  it('flag off: no line', () => {
    card(DEFAULT_CAPS);
    expect(screen.queryByText(/of your drawings/)).toBeNull();
  });
});

describe('a chat card’s look while the drawings lead', () => {
  const undrawn = (d: ComicDoc): ComicDoc => ({ ...d, pages: d.pages.map((p) => ({ ...p, render: { status: 'none', history: [] } })) });
  const ledDoc = (d: ComicDoc): ComicDoc => undrawn({ ...d, style: { ...d.style, refs: [pic('u/s/d1.png', false)], lead: 'samples' } });

  it('Looks that fit: use_preset says the person asked to switch from their drawings', () => {
    const studio = makeFakeStudio({ doc: ledDoc(makeChatDoc()), caps: ON });
    render(<CardRenderer card={{ type: 'style_presets', id: 'c1', presetIds: ['noir-ink', 'cartoon-strip'] }} studio={studio} />);
    fireEvent.click(screen.getByRole('radio', { name: /^Cartoon strip/ }));
    expect(studio.act).toHaveBeenCalledWith({ type: 'use_preset', presetId: 'cartoon-strip', switchFrom: 'samples' });
  });

  it('the drawn looks: pick_style with switchFrom; not led, without it', async () => {
    const use = async () => {
      fireEvent.click(screen.getByRole('button', { name: 'See Inky noir large' }));
      fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Use this look' }));
    };
    const led = makeFakeStudio({ doc: ledDoc(makeChatDoc()), caps: ON });
    const a = render(<CardRenderer card={{ type: 'style_choice', id: 'sc' }} studio={led} />);
    await use();
    await waitFor(() => expect(led.act).toHaveBeenCalledWith({ type: 'pick_style', optionId: 'opt_a', switchFrom: 'samples' }));
    a.unmount();
    const plain = makeFakeStudio({ doc: undrawn(makeChatDoc()), caps: ON });
    render(<CardRenderer card={{ type: 'style_choice', id: 'sc' }} studio={plain} />);
    await use();
    await waitFor(() => expect(plain.act).toHaveBeenCalledWith({ type: 'pick_style', optionId: 'opt_a' }));
  });
});
