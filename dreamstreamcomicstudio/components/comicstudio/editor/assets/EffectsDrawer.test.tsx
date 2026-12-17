// The Effects drawer (fn-effects; docs/features/pro-edit.md § Effects for everyone), at a phone's 360 px and a
// desktop's 1024 px: a bottom sheet on the phone (closing once something lands, so the page is in view) and a popover on
// the desktop; twelve tiles in four rows, each the page's own drawing with the effect composed on it; a tap is ONE free
// `layer` op with one Undo, kept in the chosen panel; sound words in the base faces; Remove from "On panel N". Nothing
// spends and no colour or price appears. Every tile and sound word is in the gallery demo. Synthetic comics only.

import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ComicDoc } from '../../../../shared/comic/doc';
import type { DocOp } from '../../../../shared/comic/ops';
import { EFFECT_TILES, SOUND_WORDS } from '../../../../shared/comic/assets/effects';
import { FormFactorProvider, formFactorFor } from '../../mobile/useFormFactor';
import { makeStudio } from '../../board/__fixtures__/sampleDoc';
import type { PatchOptions, StudioController } from '../../types';
import { EffectsDrawer } from './EffectsDrawer';
import { EffectsGallery, effectsDemoDoc, useEffectsDemoStudio } from './EffectsGallery';
import { EffectsPicker } from './EffectsPicker';
import { part, loadEffectsDrawer, loadPanel } from './index';

vi.mock('../../../../contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'owner-effects' } }) }));

afterEach(() => cleanup());

const PHONE = formFactorFor({ w: 360, h: 780, coarse: true });
const DESKTOP = formFactorFor({ w: 1024, h: 768 });
const calls = (studio: StudioController) => (studio.patch as ReturnType<typeof vi.fn>).mock.calls as [DocOp[], PatchOptions | undefined][];
const PRICE = /\$\s?\d|cents?\b|usage\b/i;

/** The drawer over a live local copy (ops apply to it) and a spy on what was sent. */
const DrawerHarness: React.FC<{ doc: ComicDoc; onOps: (ops: DocOp[]) => void; onClose: () => void; panelId?: string }> = ({ doc, onOps, onClose, panelId }) => {
  const studio = useEffectsDemoStudio(doc, onOps);
  return <EffectsDrawer open studio={studio} pageId={doc.pages[0].id} onClose={onClose} {...(panelId ? { panelId } : {})} />;
};

const renderAt = (ff: ReturnType<typeof formFactorFor>, doc: ComicDoc = effectsDemoDoc(), panelId?: string) => {
  const sent: DocOp[][] = [];
  const onClose = vi.fn();
  render(
    <FormFactorProvider value={ff}>
      <DrawerHarness doc={doc} onOps={(ops) => sent.push(ops)} onClose={onClose} {...(panelId ? { panelId } : {})} />
    </FormFactorProvider>
  );
  return { sent, onClose };
};

describe('the assets part', () => {
  it('is ready, with its panel and the drawer behind lazy doors', async () => {
    expect(part).toEqual({ id: 'assets', ready: true });
    expect((await loadPanel()).Panel).toBeTypeOf('function');
    expect((await loadEffectsDrawer()).default).toBeTypeOf('function');
  });
});

describe('at 360 px (a phone)', () => {
  it('is a bottom sheet of twelve tiles in four rows plus sound words; a tap is one free op kept in the panel, and the sheet closes', () => {
    const { sent, onClose } = renderAt(PHONE);
    const drawer = screen.getByTestId('effects-drawer');
    expect(drawer.getAttribute('data-presentation')).toBe('bottom');
    expect(within(drawer).getAllByRole('button', { name: /^Add .* to panel 1$/ }).length).toBe(EFFECT_TILES.length + SOUND_WORDS.length);
    for (const g of ['weather', 'action', 'feelings', 'border']) expect(within(drawer).getByTestId(`effects-group-${g}`)).toBeTruthy();
    // Every tile is a 44 px target with the page's own drawing in it.
    for (const tile of within(drawer).getAllByRole('button', { name: /^Add .* to panel 1$/ })) expect(tile.className).toMatch(/min-h-11/);
    expect(within(drawer).getAllByTestId('effect-preview')).toHaveLength(EFFECT_TILES.length);
    expect(drawer.textContent).not.toMatch(PRICE);
    expect(drawer.textContent).toContain('Free — done by the editor, no AI cost');

    fireEvent.click(within(drawer).getByRole('button', { name: 'Add rain to panel 1' }));
    expect(sent).toHaveLength(1);
    expect(sent[0]).toHaveLength(1);
    expect(sent[0][0]).toMatchObject({ op: 'layer', pageId: 'pg_fx_1', patch: { kind: 'effect', clip: 'pn_fx_1', name: 'Rain', fx: { gen: 'rain' } } });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('scrolls in the sheet’s own body, never a second scroller inside it that the half detent would cut off', () => {
    renderAt(PHONE);
    const drawer = screen.getByTestId('effects-drawer');
    expect(drawer.className).not.toMatch(/overflow-y-auto|max-h-/);
    // The status line, the free footer and "On panel 1" are in the one scroll box with the tiles.
    const scroller = drawer.parentElement!;
    expect(scroller.className).toMatch(/overflow-y-auto/);
    for (const id of ['effects-here', 'effects-status']) expect(scroller.contains(within(drawer).getByTestId(id))).toBe(true);
  });
});

describe('on a page effects can’t go on', () => {
  it('every host (the drawer, the Pro Assets panel) says why in place of the tiles: undrawn, being drawn, held back', async () => {
    const at = (render: ComicDoc['pages'][number]['render']) => {
      const doc = effectsDemoDoc();
      doc.pages[0] = { ...doc.pages[0], render };
      return doc;
    };
    const base = effectsDemoDoc().pages[0].render;
    const cases: [ComicDoc, RegExp][] = [
      [at({ status: 'none', history: [] }), /Draw this page first/],
      [at({ status: 'rendering', history: [] }), /being drawn/],
      [at({ ...base, asset: { ...base.asset!, safety: { quarantined: true, at: 1 } } }), /safety check/]
    ];
    for (const [doc, words] of cases) {
      const studio = makeStudio(doc);
      render(<EffectsPicker studio={studio} doc={doc} page={doc.pages[0]} />);
      expect(screen.getByTestId('effects-page-note').textContent).toMatch(words);
      expect(document.querySelectorAll('[data-tile]')).toHaveLength(0);
      cleanup();
    }
    // The Pro workspace's Assets panel is the same picker, so an undrawn page there takes no effect either.
    const { Panel } = await loadPanel();
    const undrawn = cases[0][0];
    const studio = makeStudio(undrawn);
    render(<Panel {...({ studio, sourceDoc: undrawn, sourcePage: undrawn.pages[0], selectLayers: vi.fn() } as unknown as React.ComponentProps<typeof Panel>)} />);
    expect(screen.getByTestId('effects-page-note').textContent).toMatch(/Draw this page first/);
    expect(document.querySelectorAll('[data-tile]')).toHaveLength(0);
    expect(calls(studio)).toHaveLength(0);
  });
});

describe('at 1024 px (a desktop)', () => {
  it('is a popover that stays open; the place moves between panels and the whole page; the new effect is listed and can be removed', () => {
    const { sent, onClose } = renderAt(DESKTOP, effectsDemoDoc(), 'pn_fx_2');
    const drawer = screen.getByTestId('effects-drawer');
    expect(drawer.getAttribute('data-presentation')).toBe('popover');
    const where = within(drawer).getByRole('radiogroup', { name: 'Where the effect goes' });
    expect((within(where).getByRole('radio', { name: 'Panel 2' }) as HTMLInputElement).checked).toBe(true);

    fireEvent.click(within(drawer).getByRole('button', { name: 'Add speed lines to panel 2' }));
    expect(sent[0][0]).toMatchObject({ op: 'layer', patch: { clip: 'pn_fx_2', fx: { gen: 'speed-lines' } } });
    expect(onClose).not.toHaveBeenCalled();
    expect(within(drawer).getByTestId('effects-status').textContent).toBe('Speed lines added to panel 2. Drag it to move it; Undo takes it off.');
    const here = within(drawer).getByTestId('effects-here');
    expect(here.textContent).toContain('Speed lines');

    fireEvent.click(within(here).getByRole('button', { name: 'Remove speed lines' }));
    expect(sent[1]).toEqual([{ op: 'layer', pageId: 'pg_fx_1', id: (sent[0][0] as Extract<DocOp, { op: 'layer' }>).id, patch: null }]);
    expect(within(drawer).getByTestId('effects-here').textContent).toContain('No effects here yet.');

    fireEvent.click(within(where).getByRole('radio', { name: 'Whole page' }));
    fireEvent.click(within(drawer).getByRole('button', { name: 'Add torn paper to the page' }));
    const whole = sent[2][0] as Extract<DocOp, { op: 'layer' }>;
    expect(whole.patch).toMatchObject({ kind: 'effect', box: { x: 0, y: 0, w: 1, h: 1 } });
    expect(whole.patch).not.toHaveProperty('clip');
    // Sound words need a panel.
    expect(within(drawer).getByTestId('effects-sound-note').textContent).toBe('Pick a panel for a sound word.');
  });

  it('sound words: a tile in its own face, a chosen face for all, your own word; one line and its balloon each', () => {
    const { sent } = renderAt(DESKTOP);
    const sound = screen.getByTestId('effects-sound');
    fireEvent.click(within(sound).getByRole('button', { name: 'Add WHOOSH to panel 1' }));
    expect(sent[0].map((o) => o.op)).toEqual(['line', 'balloon']);
    expect(sent[0][0]).toMatchObject({ op: 'line', panelId: 'pn_fx_1', patch: { kind: 'sfx', text: 'WHOOSH', style: { sfxEffect: 'skewed' } } });
    fireEvent.click(within(sound).getByRole('radio', { name: 'Outlined' }));
    fireEvent.click(within(sound).getByRole('button', { name: 'Add BOOM! to panel 1' }));
    expect(sent[1][0]).toMatchObject({ patch: { text: 'BOOM!', style: { sfxEffect: 'outlined' } } });
    fireEvent.change(within(sound).getByTestId('effects-own-word'), { target: { value: 'SPLASH!' } });
    fireEvent.click(within(sound).getByRole('button', { name: 'Add' }));
    expect(sent[2][0]).toMatchObject({ patch: { text: 'SPLASH!', style: { sfxEffect: 'outlined' } } });
  });

  it('says why sound words are off: lettering painted into the art, or a translated edition', () => {
    const inArt = effectsDemoDoc();
    inArt.format = { ...inArt.format, lettering: 'in_art' };
    renderAt(DESKTOP, inArt);
    expect(screen.getByTestId('effects-sound-note').textContent).toMatch(/drawn into the art/);
    cleanup();
    const studio = makeStudio(effectsDemoDoc());
    render(<EffectsPicker studio={studio} doc={studio.doc!} page={studio.doc!.pages[0]} editionLang="fr" sourceName="English" />);
    expect(screen.getByTestId('effects-sound-note').textContent).toBe('New sound words start in the original (English). Switch to it to add one.');
  });

  it('selects the placed effect through the editor when it asks (its balloon selection cleared first)', () => {
    const studio = makeStudio(effectsDemoDoc());
    const onSelectLayer = vi.fn();
    render(<EffectsPicker studio={studio} doc={studio.doc!} page={studio.doc!.pages[0]} onSelectLayer={onSelectLayer} />);
    fireEvent.click(screen.getByRole('button', { name: 'Add hearts to panel 1' }));
    const [ops, opts] = calls(studio)[0];
    expect(opts).toMatchObject({ undo: true, label: 'Add hearts' });
    expect(onSelectLayer).toHaveBeenCalledWith((ops[0] as Extract<DocOp, { op: 'layer' }>).id);
    expect(studio.setSelection).not.toHaveBeenCalled();
  });
});

describe('the gallery demo', () => {
  it('shows every tile and every sound word, and nothing spends', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    render(<EffectsGallery />);
    const root = screen.getByTestId('effects-gallery');
    const tiles = [...root.querySelectorAll('[data-tile]')].map((el) => el.getAttribute('data-tile'));
    expect(tiles).toEqual(EFFECT_TILES.map((t) => t.id));
    expect([...root.querySelectorAll('[data-sound]')].map((el) => el.getAttribute('data-sound'))).toEqual(SOUND_WORDS.map((w) => w.id));
    // The seeded page: rain in panel 1 is listed, the page shows the drawing with its effects.
    expect(within(root).getByTestId('effects-here').textContent).toContain('Rain');
    expect(within(root).getByTestId('effects-demo-page')).toBeTruthy();
    await act(async () => undefined);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(root.textContent).not.toMatch(PRICE);
    fetchSpy.mockRestore();
  });
});
