// Effects for everyone in the page editor (fn-effects; docs/features/pro-edit.md § Effects for everyone): "Effects ·
// Free" sits in the page actions of a drawn page (never on an undrawn one), opens the drawer on the editor's "Where"
// panel, and a selected overlay shows its handles on the page; Delete removes it with one Undo (on the box or anywhere
// in the editor), Escape lets go of it before the editor closes, and a whole-page effect keeps its bar on the page.
// Easy view, flag off. Synthetic comic only.

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ComicDoc } from '../../../shared/comic/doc';
import { applyOps, type DocOp } from '../../../shared/comic/ops';
import { effectTileOps } from '../../../shared/comic/assets/effects';
import { PageEditor } from './PageEditor';
import { SAMPLE_NOW, makeSampleDoc, makeStudio } from './__fixtures__/sampleDoc';
import { effectsButtonShown } from './EffectsEntry';
import type { StudioController } from '../types';

const allowance = vi.hoisted(() => ({ status: null as unknown }));
vi.mock('../../usage/useUsageAllowance', () => ({ useUsageAllowance: () => allowance.status }));

beforeEach(() => {
  vi.spyOn(Date, 'now').mockReturnValue(SAMPLE_NOW);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const withRain = (): ComicDoc => {
  const doc = makeSampleDoc();
  const page = doc.pages[0];
  const r = effectTileOps(doc, page, 'rain', { panelId: page.panels[0].id }, { id: 'ly_rain' });
  if (!r.ok) throw new Error(r.reason);
  return applyOps(doc, r.ops);
};
const rainSelected = (doc: ComicDoc = withRain()) =>
  makeStudio(doc, { focusedPageId: 'pg_1', selection: { pageId: 'pg_1', lineIds: [], layerIds: ['ly_rain'], surface: 'page_editor' } });
const calls = (studio: StudioController) => (studio.patch as ReturnType<typeof vi.fn>).mock.calls as [DocOp[], { label?: string; undo?: boolean } | undefined][];

describe('the Effects button', () => {
  it('shows on a drawn page and opens the drawer; an undrawn page has none', async () => {
    const doc = makeSampleDoc();
    expect(effectsButtonShown(doc.pages[0])).toBe(true);
    expect(effectsButtonShown(doc.pages[1])).toBe(false);
    // Art the safety check holds back: no Effects button (the Director's tools leave it alone too).
    const held = doc.pages[0];
    expect(effectsButtonShown({ ...held, render: { ...held.render, asset: { ...held.render.asset!, safety: { quarantined: true, at: 1 } } } })).toBe(false);
    const studio = makeStudio(doc, { focusedPageId: 'pg_1' });
    render(<PageEditor studio={studio} doc={doc} pageId="pg_1" initialArea="effects" />);
    const button = screen.getAllByTestId('editor-effects')[0];
    // Named by the words on it (axe: label-content-name-mismatch), no price, nothing that spends.
    expect(button.textContent).toBe(' Effects · Free');
    expect(button.getAttribute('aria-label')).toBeNull();
    fireEvent.click(button);
    expect(await screen.findByTestId('effects-drawer', undefined, { timeout: 4000 })).toBeTruthy();
    cleanup();
    render(<PageEditor studio={makeStudio(doc, { focusedPageId: 'pg_2' })} doc={doc} pageId="pg_2" initialArea="effects" />);
    expect(screen.queryByTestId('editor-effects')).toBeNull();
  });
});

describe('a selected overlay on the page', () => {
  it('shows its handles; Delete removes it with one Undo and lets go of it', async () => {
    const doc = withRain();
    const studio = makeStudio(doc, { focusedPageId: 'pg_1', selection: { pageId: 'pg_1', lineIds: [], layerIds: ['ly_rain'], surface: 'page_editor' } });
    render(<PageEditor studio={studio} doc={doc} pageId="pg_1" />);
    const handles = await screen.findByTestId('overlay-handles', undefined, { timeout: 4000 });
    expect(handles.getAttribute('data-layer')).toBe('ly_rain');
    fireEvent.keyDown(within(handles).getByTestId('overlay-move'), { key: 'Delete' });
    const [ops, opts] = calls(studio).at(-1)!;
    expect(ops).toEqual([{ op: 'layer', pageId: 'pg_1', id: 'ly_rain', patch: null }]);
    expect(opts).toMatchObject({ undo: true, label: 'Remove rain' });
    expect(studio.setSelection).toHaveBeenLastCalledWith(null);
  });
});

describe('letting go and removing from anywhere in the editor', () => {
  it('Escape lets go of the selected effect first; the editor stays open', async () => {
    const doc = withRain();
    const studio = rainSelected(doc);
    render(<PageEditor studio={studio} doc={doc} pageId="pg_1" />);
    await screen.findByTestId('overlay-handles', undefined, { timeout: 4000 });
    // Focus is nowhere in particular (a tile in the drawer selected it; a tap on the box keeps focus where it was).
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(studio.setSelection).toHaveBeenLastCalledWith(null);
    expect(studio.openPage).not.toHaveBeenCalled();
  });

  it('Escape inside a sheet over the editor is the sheet’s own: the effect stays selected', async () => {
    const doc = withRain();
    const studio = rainSelected(doc);
    render(<PageEditor studio={studio} doc={doc} pageId="pg_1" />);
    await screen.findByTestId('overlay-handles', undefined, { timeout: 4000 });
    const sheet = document.body.appendChild(document.createElement('div'));
    sheet.setAttribute('role', 'dialog');
    const tile = sheet.appendChild(document.createElement('button'));
    (studio.setSelection as ReturnType<typeof vi.fn>).mockClear();
    fireEvent.keyDown(tile, { key: 'Escape' });
    expect(studio.setSelection).not.toHaveBeenCalledWith(null);
    sheet.remove();
  });

  it('Delete with the focus anywhere in the editor removes the selected effect with one Undo', async () => {
    const doc = withRain();
    const studio = rainSelected(doc);
    render(<PageEditor studio={studio} doc={doc} pageId="pg_1" />);
    await screen.findByTestId('overlay-handles', undefined, { timeout: 4000 });
    fireEvent.keyDown(document.body, { key: 'Delete' });
    const [ops, opts] = calls(studio).at(-1)!;
    expect(ops).toEqual([{ op: 'layer', pageId: 'pg_1', id: 'ly_rain', patch: null }]);
    expect(opts).toMatchObject({ undo: true, label: 'Remove rain' });
    expect(calls(studio)).toHaveLength(1);
  });

  it('a whole-page effect on a comic lettered in the art keeps Remove and Done on the page', async () => {
    const doc = makeSampleDoc((d) => {
      d.format = { ...d.format, lettering: 'in_art' };
    });
    const r = effectTileOps(doc, doc.pages[0], 'torn-paper', 'page', { id: 'ly_rain' });
    if (!r.ok) throw new Error(r.reason);
    const withTorn = applyOps(doc, r.ops);
    render(<PageEditor studio={rainSelected(withTorn)} doc={withTorn} pageId="pg_1" />);
    const handles = await screen.findByTestId('overlay-handles', undefined, { timeout: 4000 });
    // The bar sits inside the box (it fits neither above nor below the page), and the page box lets the corner handles
    // reach past its edge instead of clipping them.
    expect(within(handles).getByTestId('overlay-bar').getAttribute('data-place')).toBe('inside');
    expect(within(handles).getByRole('button', { name: 'Remove torn paper' })).toBeTruthy();
    expect(handles.closest('[data-testid="comic-page"]')?.className).toContain('overflow-visible');
  });
});
