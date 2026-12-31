// @vitest-environment jsdom
// A preset or drawn look picked while the person's drawings lead (style-from-drawings.md), through the Style tab and the
// Style panel: it applies with "Your book now uses “…”. Your drawings are kept in Look." and Undo; the drawn look asks the server
// with switchFrom 'samples'. With pages already drawn the switch is asked about once first. Without drawings leading, a
// preset is the same free patch with its own Undo toast. Synthetic comics only.
import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ComicDoc, RefAsset } from '../../../shared/comic/doc';
import type { DocOp } from '../../../shared/comic/ops';
import { DEFAULT_CAPS, type StudioCaps } from '../../../shared/comic/capabilities';
import { getStylePreset } from '../../../shared/comic/stylePresets';
import { makeSampleDoc, makeStudio } from '../board/__fixtures__/sampleDoc';
import { presetOps } from '../board/boardModel';
import { StyleTab } from '../board/StyleTab';
import { StylePanel } from '../conversation/panels/StylePanel';

afterEach(cleanup);

const ON: StudioCaps = { ...DEFAULT_CAPS, styleSamples: true };
const drawing = (path: string): RefAsset => ({ path, source: 'upload', at: 1, w: 800, h: 800, photo: false });
const led = (edit: (d: ComicDoc) => void = () => undefined) =>
  makeSampleDoc((d) => {
    d.style.status = 'drafted';
    d.style.refs = [drawing('u/style/d1.png'), drawing('u/style/d2.png')];
    d.style.lead = 'samples';
    d.style.strength = 'inspired';
    d.style.board = { path: 'u/other.png', source: 'generated', at: 0 };
    edit(d);
  });

/** The one question before a look changes under drawn pages. */
const sayYes = () => fireEvent.click(screen.getByRole('button', { name: 'Switch look' }));

/** A drawn look is used from its large picture. */
const useHeroic = async () => {
  fireEvent.click(within(screen.getAllByTestId('style-option')[0]).getByRole('button', { name: 'See Heroic large' }));
  fireEvent.click(within(await screen.findByRole('dialog', { name: 'Looks drawn for your story' })).getByRole('button', { name: 'Use this look' }));
};

describe('useStyleSwitch in the Style tab', () => {
  it('opens on Your look with the Your drawings tile leading it, and no separate references strip', () => {
    const studio = makeStudio(led((d) => (d.style.status = 'empty')), { caps: ON });
    render(<StyleTab studio={studio} doc={studio.doc!} />);
    expect(screen.getByRole('tab', { name: 'Your look' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('heading', { name: 'Led by your drawings (2)' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /Your style references/ })).toBeNull();
    expect(screen.queryByText('No look yet')).toBeNull();
  });

  it('a preset while the drawings lead: applies with the lead handed back in the same patch, and an Undo toast', () => {
    const doc = led();
    const studio = makeStudio(doc, { caps: ON });
    render(<StyleTab studio={studio} doc={doc} />);
    fireEvent.click(screen.getByRole('tab', { name: 'Choose a look' }));
    fireEvent.click(screen.getByRole('button', { name: /^Webtoon/ }));
    expect(studio.patch).not.toHaveBeenCalled();
    sayYes();
    const preset = getStylePreset('webtoon-cel')!;
    const ops = presetOps(doc, preset);
    expect(ops.at(-1)).toEqual({ op: 'style_lead', lead: null });
    expect(studio.patch).toHaveBeenCalledWith(ops, { label: `look: ${preset.name}` });
    expect(screen.getByText(`Your book now uses “${preset.name}”. Your drawings are kept in Look.`)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect((studio.patch as ReturnType<typeof vi.fn>).mock.calls.at(-1)?.[0]).toContainEqual({ op: 'style_lead', lead: 'samples', strength: 'inspired' });
  });

  it('a drawn look while the drawings lead: pick_style with switchFrom, then Undo makes the drawings lead again', async () => {
    const doc = led();
    const studio = makeStudio(doc, { caps: ON, act: vi.fn(async () => ({ ok: true, gated: false, aborted: false, retryable: false })) as never });
    render(<StyleTab studio={studio} doc={doc} />);
    fireEvent.click(screen.getByRole('tab', { name: 'Choose a look' }));
    await useHeroic();
    expect(studio.act).not.toHaveBeenCalled();
    sayYes();
    expect(studio.act).toHaveBeenCalledWith({ type: 'pick_style', optionId: 'so_a', switchFrom: 'samples' });
    expect(await screen.findByText('Your book now uses “Heroic”. Your drawings are kept in Look.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(studio.patch).toHaveBeenCalledWith([{ op: 'style_lead', lead: 'samples', strength: 'inspired' }], { label: 'Draw like your drawings' }));
  });

  it('a drawn look with nothing drawn applies at once; its Undo is the studio’s own, and shows only while it would take that look back', async () => {
    const doc = makeSampleDoc((d) => ((d.style.status = 'empty'), (d.style.board = undefined), (d.pages = []), (d.cover.render = { status: 'none', history: [] })));
    let entries: { forward: DocOp[]; inverse: DocOp[]; label: string }[] = [];
    const act = vi.fn(async () => {
      entries = [{ forward: [{ op: 'style', patch: { status: 'locked', name: 'Heroic', chosen: true } }], inverse: [], label: 'look: Heroic' }];
      return { ok: true, gated: false, aborted: false, retryable: false };
    });
    const studio = makeStudio(doc, { caps: ON, act: act as never, undoEntries: () => entries });
    const view = render(<StyleTab studio={studio} doc={doc} />);
    fireEvent.click(screen.getByRole('tab', { name: 'Choose a look' }));
    await useHeroic();
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(act).toHaveBeenCalledWith({ type: 'pick_style', optionId: 'so_a' });
    expect(await screen.findByText('Your book now uses “Heroic”.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(studio.undo).toHaveBeenCalledTimes(1);
    expect(studio.patch).not.toHaveBeenCalled();
    view.unmount();
    // The server named no Undo for it: nothing is offered that would take back something else.
    const none = makeStudio(doc, { caps: ON, act: vi.fn(async () => ({ ok: true, gated: false, aborted: false, retryable: false })) as never, undoEntries: () => [] });
    render(<StyleTab studio={none} doc={doc} />);
    fireEvent.click(screen.getByRole('tab', { name: 'Choose a look' }));
    await useHeroic();
    await waitFor(() => expect(none.act).toHaveBeenCalled());
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
  });

  it('not led, nothing drawn: a preset applies at once, with its own Undo toast', () => {
    const doc = makeSampleDoc((d) => ((d.style.status = 'empty'), (d.style.board = undefined), (d.style.presetId = undefined), (d.pages = [])));
    const studio = makeStudio(doc, { caps: ON });
    render(<StyleTab studio={studio} doc={doc} />);
    fireEvent.click(screen.getByRole('button', { name: /^Webtoon/ }));
    expect(studio.patch).toHaveBeenCalledWith(presetOps(doc, getStylePreset('webtoon-cel')!), { label: 'look: Webtoon' });
    expect(screen.getByText('Your book now uses “Webtoon”.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Undo' })).toBeInTheDocument();
  });
});

describe('useStyleSwitch in the Style panel', () => {
  const panel = (doc: ComicDoc, caps = ON) => {
    const studio = makeStudio(doc, { caps });
    render(<StylePanel doc={doc} studio={studio} patch={studio.patch} act={studio.act} caps={caps} onDescribeOwn={vi.fn()} onDone={vi.fn()} />);
    return studio;
  };

  it('shows the compact tile and a preset says the drawings are kept, with Undo', () => {
    const doc = led();
    const studio = panel(doc);
    expect(screen.getByRole('heading', { name: 'Led by your drawings (2)' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'All looks' }));
    fireEvent.click(screen.getByRole('radio', { name: /Webtoon/ }));
    sayYes();
    const preset = getStylePreset('webtoon-cel')!;
    expect(studio.patch).toHaveBeenCalledWith(presetOps(doc, preset), { label: `look: ${preset.name}` });
    expect(screen.getByText(`Your book now uses “${preset.name}”. Your drawings are kept in Look.`)).toBeInTheDocument();
  });

  it('flag off: no tile, and a preset is the plain patch with Undo', () => {
    const doc = led();
    const studio = panel(doc, DEFAULT_CAPS);
    expect(screen.queryByRole('heading', { name: /your drawings/i })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'All looks' }));
    fireEvent.click(screen.getByRole('radio', { name: /Webtoon/ }));
    sayYes();
    expect(studio.patch).toHaveBeenCalledWith(presetOps(doc, getStylePreset('webtoon-cel')!), { label: 'look: Webtoon' });
    expect(screen.getByText('Your book now uses “Webtoon”.')).toBeInTheDocument();
  });
});
