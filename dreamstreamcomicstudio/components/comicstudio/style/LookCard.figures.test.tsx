// @vitest-environment jsdom
// "Characters in your drawings" on the Look card (style-from-drawings.md § Same hand), on a synthetic comic: each figure
// the read found shows its crop and what it is; [This is… ▸ name] lists the cast (never the extras) and [Someone new]
// makes one; a tap is adopt_figure (free); once the character shows the drawing, "Drawn by you: used exactly as drawn"
// and an Undo that takes it back exactly (adopt_figure_undo naming the character and its crop: one server commit). Two
// figures of one drawing are two figures. A suggestion, never a question; not on the kids card, nor for drawings that
// look like published art; a failed tap or Undo says so.
import React from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_CAPS } from '../../../shared/comic/capabilities';
import type { Character, ComicDoc, RefAsset, StyleFigure, StyleProfile } from '../../../shared/comic/doc';
import { STYLE_MEASURES } from '../../../shared/comic/style/fingerprint';
import { profileKeyOf } from '../../../shared/comic/style/sampleSet';
import { makeSampleDoc } from '../board/__fixtures__/sampleDoc';
import { makeFakeStudio, resetUsageStatus, showDollarPrices, type FakeStudio } from '../conversation/testing/fixtures';
import { LookCard } from './LookCard';

beforeEach(showDollarPrices);
afterEach(() => {
  cleanup();
  resetUsageStatus();
});

const drawing = (path: string, extra: Partial<RefAsset> = {}): RefAsset => ({ path, source: 'upload', at: 1, w: 800, h: 800, photo: false, ...extra });
const THREE = [drawing('u/style/d1.png'), drawing('u/style/d2.png'), drawing('u/style/d3.png')];
const KEY = profileKeyOf(THREE);
const FIGURES: StyleFigure[] = [
  { sample: 'u/style/d1.png', box: [100, 100, 500, 900], kind: 'person' },
  { sample: 'u/style/d2.png', box: [200, 200, 700, 700], kind: 'animal' }
];
const profile = (): StyleProfile => ({
  v: 1,
  key: KEY,
  status: 'read',
  readKey: KEY,
  readAt: 2,
  at: 1,
  samples: THREE.map((r) => r.path),
  bands: Object.fromEntries(STYLE_MEASURES.map((k) => [k, [0.3, 0.5]])) as StyleProfile['bands'],
  centre: Object.fromEntries(STYLE_MEASURES.map((k) => [k, 0.4])) as StyleProfile['centre'],
  palette: [],
  medium: 'marker_crayon',
  traits: [{ id: 't_lines', axis: 'lines', value: 'thick wobbly marker outlines', alts: ['thin neat outlines'], conf: 0.8 }],
  figures: FIGURES
});
const comic = (): ComicDoc =>
  makeSampleDoc((d) => {
    d.style = { ...d.style, status: 'drafted', refs: THREE, lead: 'samples', profile: profile() };
    d.pages = [];
  });

/** What adopt_figure leaves behind: the crop (its drawing and box) as the character's own picture (a new character for Someone new). */
const adopted = (doc: ComicDoc, sample: string, id: string, box = FIGURES.find((f) => f.sample === sample)!.box): ComicDoc => {
  const crop = drawing(`u/refs/${id}.webp`, { source: 'derived', derivedFrom: sample, subject: 'artwork', addedBy: 'import', figure: { box: [...box] } });
  const as = (c: Character): Character => ({ ...c, artSource: 'artwork', refs: [crop, ...c.refs], sheet: { status: 'ready', asset: { path: crop.path, source: 'derived', at: 3 }, history: [] } });
  const known = doc.cast.some((c) => c.id === id);
  const cast = known ? doc.cast.map((c) => (c.id === id ? as(c) : c)) : [...doc.cast, as({ id, name: 'Someone new', tier: 'support', look: { summary: '' }, refs: [], sheet: { status: 'none', history: [] } } as Character)];
  return { ...doc, cast };
};

const studioFor = (doc: ComicDoc, extra: Partial<FakeStudio> = {}): FakeStudio => makeFakeStudio({ doc, caps: { ...DEFAULT_CAPS, styleSamples: true }, ...extra });
const section = () => screen.getByRole('region', { name: 'Characters in your drawings' });
const rowOf = (text: string) => within(section()).getByText(text, { exact: false }).closest('li') as HTMLElement;

describe('LookCard: Characters in your drawings', () => {
  it('each figure with its crop and what it is, as a suggestion (no question asked)', () => {
    render(<LookCard studio={studioFor(comic())} kids={false} />);
    expect(within(section()).getByText('Use one exactly as you drew it: it is never drawn again. Free, with Undo.')).toBeInTheDocument();
    expect(within(section()).getByRole('img', { name: 'Someone in drawing 1' })).toBeInTheDocument();
    expect(within(section()).getByRole('img', { name: 'An animal in drawing 2' })).toBeInTheDocument();
    expect(section().textContent).not.toMatch(/\?/);
  });

  it('This is… lists the cast without the extras; a tap uses the drawing, then Undo brings the character back exactly', async () => {
    const doc = comic();
    const studio = studioFor(doc);
    const { rerender } = render(<LookCard studio={studio} kids={false} />);
    const row = rowOf('drawing 1');
    fireEvent.click(within(row).getByRole('button', { name: 'This is…' }));
    expect(within(row).getByRole('button', { name: 'This is…' })).toHaveAttribute('aria-expanded', 'true');
    expect(within(row).getAllByRole('button', { name: /^This is / }).map((b) => b.getAttribute('aria-label'))).toEqual(['This is Maya', 'This is Arjun']);
    await act(async () => {
      fireEvent.click(within(row).getByRole('button', { name: 'This is Maya' }));
    });
    expect(studio.act).toHaveBeenCalledWith({ type: 'adopt_figure', sample: 'u/style/d1.png', box: [100, 100, 500, 900], characterId: 'ch_maya' });

    // The server's commit arrives: the row reads as Maya's own drawing, and the Undo offers itself.
    const after = adopted(doc, 'u/style/d1.png', 'ch_maya');
    rerender(<LookCard studio={{ ...studio, doc: after }} kids={false} />);
    expect(within(rowOf('drawing 1')).getByText('Maya · Drawn by you: used exactly as drawn')).toBeInTheDocument();
    expect(screen.getByText('Maya is drawn by you now: used exactly as drawn.')).toBeInTheDocument();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    });
    // One server action names the character and its crop; the server puts back what that crop replaced, in one commit.
    expect(studio.act).toHaveBeenLastCalledWith({ type: 'adopt_figure_undo', characterId: 'ch_maya', path: 'u/refs/ch_maya.webp' });
    expect(studio.patch).not.toHaveBeenCalled();
    expect(within(section()).getByText('Back as it was.')).toBeInTheDocument();
  });

  it('a refused Undo says why, and nothing else is sent', async () => {
    const doc = comic();
    const act0 = vi.fn(async (a: { type: string }) => (a.type === 'adopt_figure_undo' ? { ok: false, gated: false, aborted: false, retryable: false, error: 'That character changed since, so Undo left it as it is.' } : { ok: true, gated: false, aborted: false, retryable: false }));
    const studio = studioFor(doc, { act: act0 as never });
    const { rerender } = render(<LookCard studio={studio} kids={false} />);
    await act(async () => {
      fireEvent.click(within(rowOf('drawing 2')).getByRole('button', { name: 'Someone new' }));
    });
    rerender(<LookCard studio={{ ...studio, doc: adopted(doc, 'u/style/d2.png', 'ch_new') }} kids={false} />);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    });
    expect(within(section()).getByRole('alert')).toHaveTextContent('That character changed since, so Undo left it as it is.');
    expect(act0).toHaveBeenCalledTimes(2);
    expect(studio.patch).not.toHaveBeenCalled();
  });

  it('two figures in one drawing: using one leaves the other free', () => {
    const doc = comic();
    doc.style.profile = { ...doc.style.profile!, figures: [FIGURES[0], { sample: 'u/style/d1.png', box: [550, 120, 950, 900], kind: 'animal' }] };
    render(<LookCard studio={studioFor(adopted(doc, 'u/style/d1.png', 'ch_maya', FIGURES[0].box))} kids={false} />);
    const rows = within(section()).getAllByRole('listitem').filter((li) => li.hasAttribute('data-figure'));
    expect(rows).toHaveLength(2);
    expect(within(rows[0]).getByText('Maya · Drawn by you: used exactly as drawn')).toBeInTheDocument();
    expect(within(rows[1]).queryByText(/Drawn by you/)).toBeNull();
    expect(within(rows[1]).getByRole('button', { name: 'Someone new' })).toBeInTheDocument();
  });

  it('drawings that look like published art offer no figure to use as drawn', () => {
    const doc = comic();
    doc.style.profile = { ...doc.style.profile!, published: true };
    render(<LookCard studio={studioFor(doc)} kids={false} />);
    expect(screen.queryByRole('region', { name: 'Characters in your drawings' })).toBeNull();
  });

  it('Someone new makes a character; its Undo removes it', async () => {
    const doc = comic();
    const studio = studioFor(doc);
    const { rerender } = render(<LookCard studio={studio} kids={false} />);
    await act(async () => {
      fireEvent.click(within(rowOf('drawing 2')).getByRole('button', { name: 'Someone new' }));
    });
    expect(studio.act).toHaveBeenCalledWith({ type: 'adopt_figure', sample: 'u/style/d2.png', box: [200, 200, 700, 700] });
    rerender(<LookCard studio={{ ...studio, doc: adopted(doc, 'u/style/d2.png', 'ch_new') }} kids={false} />);
    expect(within(rowOf('drawing 2')).getByText('Someone new · Drawn by you: used exactly as drawn')).toBeInTheDocument();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    });
    expect(studio.act).toHaveBeenLastCalledWith({ type: 'adopt_figure_undo', characterId: 'ch_new', path: 'u/refs/ch_new.webp' });
  });

  it('a failed tap says so and changes nothing', async () => {
    const studio = studioFor(comic(), { act: vi.fn(async () => ({ ok: false, gated: false, error: 'That drawing isn’t in Style any more.' })) as never });
    render(<LookCard studio={studio} kids={false} />);
    await act(async () => {
      fireEvent.click(within(rowOf('drawing 2')).getByRole('button', { name: 'Someone new' }));
    });
    expect(within(section()).getByRole('alert')).toHaveTextContent('That drawing isn’t in Style any more.');
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
  });

  it('not on the kids card, and not before the drawings were read', () => {
    const { rerender } = render(<LookCard studio={studioFor(comic())} kids />);
    expect(screen.queryByRole('region', { name: 'Characters in your drawings' })).toBeNull();
    const measured = comic();
    measured.style.profile = { ...measured.style.profile!, status: 'measured', readKey: undefined, traits: undefined };
    rerender(<LookCard studio={studioFor(measured)} kids={false} />);
    expect(screen.queryByRole('region', { name: 'Characters in your drawings' })).toBeNull();
  });
});
