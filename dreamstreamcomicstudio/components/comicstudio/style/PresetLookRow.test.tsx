// @vitest-environment jsdom
// "Use this look" for a preset in the Style panel (STY-5; style-from-drawings.md § Studio Originals as looks): shown only
// where COMIC_LIBRARY_PRESET_BOARD admits the person and none of their own drawings are in Style, a separate row under
// the preset radios (a button never sits inside a radio), one button per preset with sample art. A tap is library_use
// `preset:<id>`, free, with an Undo toast; the Undo removes the picture, puts the words and the lead back, and re-adds a
// Studio Original's look the tap replaced (useAdopt undoAdoption, the one Undo of every "Use this look"). Synthetic
// comics only.
import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_CAPS, type StudioCaps } from '../../../shared/comic/capabilities';
import type { ComicDoc, RefAsset } from '../../../shared/comic/doc';
import { applyOps, type DocOp, type StudioAction } from '../../../shared/comic/ops';
import { SAMPLE_LOOKS } from '../../../shared/comic/sampleLooks';
import { getStylePreset } from '../../../shared/comic/stylePresets';
import { act as rtlAct } from '@testing-library/react';
import { resetToastsForTests, ToastHost } from '../../ds/Toast';
import { makeSampleDoc, makeStudio } from '../board/__fixtures__/sampleDoc';
import type { StudioController } from '../types';
import { StylePanel } from '../conversation/panels/StylePanel';
import { presetLookInUse, presetLookUndoOf, presetLookUndoOps, presetLooks, presetLooksShown, replacedLookItem } from './PresetLookRow';

afterEach(() => {
  cleanup();
  rtlAct(() => resetToastsForTests());
});

const ADMIN: StudioCaps = { ...DEFAULT_CAPS, styleSamples: true, presetBoard: true };
const OK = { ok: true, gated: false, aborted: false, retryable: false };

const drawing = (path: string): RefAsset => ({ path, source: 'upload', at: 1, w: 800, h: 800, photo: false });
const presetArt = (presetId: string, path = `u/me/p/proj_sample/ref/${presetId}.webp`): RefAsset =>
  ({ path, source: 'upload', at: 2, w: 640, h: 640, role: 'inspiration', addedBy: 'library', provenance: { kind: 'preset', presetId, item: `preset:${presetId}` } }) as RefAsset;
const kitCrop = (path: string): RefAsset =>
  ({ path, source: 'upload', at: 2, w: 640, h: 640, role: 'inspiration', addedBy: 'library', caption: 'A cliff path at dusk', provenance: { kind: 'original', key: 'glass-hills', title: 'West of the Glass Hills', item: 'original:glass-hills' } }) as RefAsset;

const plain = (edit: (d: ComicDoc) => void = () => undefined) =>
  makeSampleDoc((d) => {
    d.style.status = 'drafted';
    d.style.presetId = 'modern-heroic';
    d.style.name = 'Modern heroic';
    d.style.refs = [];
    d.style.lead = undefined;
    d.style.board = undefined;
    edit(d);
  });

const panel = (doc: ComicDoc, caps: StudioCaps = ADMIN, act = vi.fn(async () => OK)) => {
  const studio = makeStudio(doc, { caps, act: act as never });
  render(
    <>
      <StylePanel doc={doc} studio={studio} patch={studio.patch} act={studio.act} caps={caps} onDescribeOwn={vi.fn()} onDone={vi.fn()} />
      <ToastHost />
    </>
  );
  return studio;
};

describe('PresetLookRow in the Style panel', () => {
  it('admitted: one "Use this look" row under the preset radios, a button per preset with sample art', () => {
    panel(plain());
    const section = screen.getByRole('region', { name: 'Use this look' });
    const buttons = within(section).getAllByRole('button');
    expect(buttons).toHaveLength(SAMPLE_LOOKS.length);
    expect(presetLooks().map((p) => p.id).sort()).toEqual([...SAMPLE_LOOKS].sort());
    expect(within(section).getByRole('button', { name: 'Use the look of Noir ink' })).toHaveTextContent('Noir ink');
    // Never inside the radiogroup: the radios stay radios.
    const radios = screen.getByRole('radiogroup', { name: 'Style presets' });
    expect(within(radios).queryByRole('button')).toBeNull();
    expect(section.compareDocumentPosition(radios) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
    // A preset without sample art has no button.
    expect(within(section).queryByRole('button', { name: /Webtoon/ })).toBeNull();
  });

  it('hidden when the flag does not admit the person, when the samples flag is off, or with their own drawings in Style', () => {
    panel(plain(), { ...ADMIN, presetBoard: false });
    expect(screen.queryByRole('region', { name: 'Use this look' })).toBeNull();
    cleanup();
    panel(plain(), { ...DEFAULT_CAPS, presetBoard: true });
    expect(screen.queryByRole('region', { name: 'Use this look' })).toBeNull();
    cleanup();
    panel(plain((d) => ((d.style.refs = [drawing('u/style/d1.png')]), (d.style.lead = 'samples'))));
    expect(screen.queryByRole('region', { name: 'Use this look' })).toBeNull();
    expect(presetLooksShown(plain(), ADMIN)).toBe(true);
    expect(presetLooksShown(null, ADMIN)).toBe(false);
  });

  it('hidden on a handmade book (its look is its own pages)', () => {
    const handmade = plain((d) => (d.handmade = { photos: [], pages: [] } as unknown as ComicDoc['handmade']));
    expect(presetLooksShown(handmade, ADMIN)).toBe(false);
    panel(handmade);
    expect(screen.queryByRole('region', { name: 'Use this look' })).toBeNull();
  });

  it('a tap adopts the preset with its picture (library_use preset:<id>), free, with an Undo toast', async () => {
    const doc = plain();
    const studio = panel(doc);
    fireEvent.click(screen.getByRole('button', { name: 'Use the look of Noir ink' }));
    await waitFor(() => expect(studio.act).toHaveBeenCalledWith({ type: 'library_use', itemId: 'preset:noir-ink' }));
    expect(await screen.findByText('Added the look of Noir ink · free')).toBeInTheDocument();
    // Undo on the doc as it was (the fake's act changes nothing): the words go back, nothing else to take.
    fireEvent.click(screen.getByRole('button', { name: /Undo/ }));
    await waitFor(() => expect(studio.patch).toHaveBeenCalled());
    const ops = (studio.patch as ReturnType<typeof vi.fn>).mock.calls.at(-1)?.[0] as DocOp[];
    expect(ops).toContainEqual(expect.objectContaining({ op: 'style', patch: expect.objectContaining({ presetId: 'modern-heroic', name: 'Modern heroic' }) }));
    expect(studio.act).toHaveBeenCalledTimes(1);
  });

  it('a refusal says its one sentence and offers no Undo', async () => {
    const refuse = vi.fn(async () => ({ ok: false, error: 'Your drawings lead this comic’s look.', code: 'CONFLICT', gated: false, aborted: false, retryable: false }));
    panel(plain(), ADMIN, refuse);
    fireEvent.click(screen.getByRole('button', { name: 'Use the look of Retro pop' }));
    expect(await screen.findByText('Your drawings lead this comic’s look.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Undo/ })).toBeNull();
  });

  it('the preset in use (its words and its picture lead) reads "in use" instead of a button', () => {
    const doc = plain((d) => {
      d.style.presetId = 'noir-ink';
      d.style.name = 'Noir ink';
      d.style.refs = [presetArt('noir-ink')];
      d.style.lead = 'samples';
      d.style.strength = 'inspired';
    });
    expect(presetLookInUse(doc, 'noir-ink')).toBe(true);
    panel(doc);
    const section = screen.getByRole('region', { name: 'Use this look' });
    expect(within(section).queryByRole('button', { name: 'Use the look of Noir ink' })).toBeNull();
    expect(within(section).getByText(/in use/)).toBeInTheDocument();
    expect(within(section).getAllByRole('button')).toHaveLength(SAMPLE_LOOKS.length - 1);
    // Its picture still there under another preset's words: a tap makes it lead again (the button shows).
    expect(presetLookInUse({ ...doc, style: { ...doc.style, presetId: 'retro-pop' } }, 'noir-ink')).toBe(false);
  });
});

describe('the Undo of a preset look', () => {
  const preset = getStylePreset('noir-ink')!;
  /** What the server's runUsePreset withBoard commits, for the test: the words, the picture, the lead at Inspired. */
  const serverOps = (before: ComicDoc, art: RefAsset): DocOp[] => [
    { op: 'style', patch: { status: 'drafted', presetId: preset.id, name: preset.name, spec: preset.spec, palette: [...preset.palette], linework: preset.linework, avoid: preset.avoid } },
    ...(before.style.refs ?? []).filter((r) => r.provenance?.kind === 'original' || r.provenance?.kind === 'preset').map((r): DocOp => ({ op: 'ref_remove', owner: { kind: 'style' }, path: r.path })),
    { op: 'ref_add', owner: { kind: 'style' }, ref: art } as DocOp,
    { op: 'style_lead', lead: 'samples', strength: 'inspired' }
  ];

  it('removes the picture the tap added, gives the lead back and puts the words back', () => {
    const before = plain();
    const undo = presetLookUndoOf(before, preset);
    expect(undo.replaced).toBeUndefined();
    const art = presetArt('noir-ink');
    const after = applyOps(before, serverOps(before, art));
    expect(after.style.lead).toBe('samples');
    const ops = presetLookUndoOps(after, undo);
    expect(ops).toContainEqual({ op: 'ref_remove', owner: { kind: 'style' }, path: art.path });
    expect(ops).toContainEqual({ op: 'style_lead', lead: null, strength: null });
    const back = applyOps(after, ops);
    expect(back.style.refs ?? []).toEqual([]);
    expect(back.style.lead).toBeUndefined();
    expect(back.style).toMatchObject({ presetId: 'modern-heroic', name: 'Modern heroic', status: 'drafted' });
    expect(presetLookUndoOps(null, undo)).toEqual([]);
  });

  it('a Studio Original’s look the tap replaced is named for its re-adoption (library_use), and the lead is left to it', () => {
    const before = plain((d) => {
      d.style.refs = [kitCrop('u/me/p/proj_sample/ref/k1.webp'), kitCrop('u/me/p/proj_sample/ref/k2.webp')];
      d.style.lead = 'samples';
      d.style.strength = 'inspired';
    });
    expect(replacedLookItem(before, 'noir-ink')).toBe('original:glass-hills');
    expect(replacedLookItem(plain((d) => (d.style.refs = [presetArt('retro-pop')])), 'noir-ink')).toBe('preset:retro-pop');
    expect(replacedLookItem(plain((d) => (d.style.refs = [presetArt('noir-ink')])), 'noir-ink')).toBeUndefined();
    const undo = presetLookUndoOf(before, preset);
    expect(undo.replaced).toBe('original:glass-hills');
    expect(undo.words.some((op) => op.op === 'style_lead')).toBe(false);
    const art = presetArt('noir-ink');
    const ops = presetLookUndoOps(applyOps(before, serverOps(before, art)), undo);
    expect(ops).toContainEqual({ op: 'ref_remove', owner: { kind: 'style' }, path: art.path });
    // The drawings' lead was the kit's before: the Undo does not take it (the re-added look leads again).
    expect(ops.some((op) => op.op === 'style_lead')).toBe(false);
  });

  /** A studio whose doc follows the server's commit of a tap (the picture in, the Original's crops out, the lead taken). */
  const liveStudio = (before: ComicDoc, art: RefAsset) => {
    const live: { studio: StudioController | null } = { studio: null };
    const act = vi.fn(async (a: StudioAction) => {
      const s = live.studio!;
      if (a.type === 'library_use' && a.itemId === `preset:${art.provenance?.kind === 'preset' ? art.provenance.presetId : ''}`) {
        const d = s.doc!;
        const out: DocOp[] = (d.style.refs ?? []).filter((r) => r.provenance?.kind === 'original').map((r): DocOp => ({ op: 'ref_remove', owner: { kind: 'style' }, path: r.path }));
        (s as { doc: ComicDoc | null }).doc = applyOps(d, [...out, { op: 'ref_add', owner: { kind: 'style' }, ref: art } as DocOp, { op: 'style_lead', lead: 'samples', strength: 'inspired' }]);
      }
      return OK;
    });
    live.studio = panel(before, ADMIN, act as never);
    return live.studio;
  };

  it('the toast’s Undo takes the picture back, then re-adds the replaced Original (the one Undo every "Use this look" has)', async () => {
    const before = plain((d) => {
      d.style.refs = [kitCrop('u/me/p/proj_sample/ref/k1.webp')];
      d.style.lead = 'samples';
      d.style.strength = 'exact';
    });
    const art = presetArt('ligne-claire', 'u/me/p/proj_sample/ref/ligne.webp');
    const studio = liveStudio(before, art);
    fireEvent.click(screen.getByRole('button', { name: 'Use the look of Ligne claire' }));
    await screen.findByText('Added the look of Ligne claire · free');
    fireEvent.click(screen.getByRole('button', { name: /Undo/ }));
    // The put-back carries where the Original's picture was (library_use `restore`).
    await waitFor(() => expect(studio.act).toHaveBeenLastCalledWith({ type: 'library_use', itemId: 'original:glass-hills', restore: { pictures: [{ at: 0 }] } }));
    const patch = studio.patch as unknown as ReturnType<typeof vi.fn>;
    const [first] = patch.mock.calls[0]!;
    expect(first).toContainEqual({ op: 'ref_remove', owner: { kind: 'style' }, path: art.path });
    expect((first as DocOp[]).some((op) => op.op === 'style_lead')).toBe(false);
    // The patch went first; then the lead as it was when Undo was tapped (Exactly) is said again after the put-back.
    expect(patch.mock.invocationCallOrder[0]!).toBeLessThan((studio.act as unknown as ReturnType<typeof vi.fn>).mock.invocationCallOrder[1]!);
    await waitFor(() => expect(patch).toHaveBeenLastCalledWith([{ op: 'style_lead', lead: 'samples', strength: 'exact' }], expect.objectContaining({ undo: false })));
  });

  it('a look with nothing before it: the Undo puts the words and the lead back and adopts nothing', async () => {
    const before = plain();
    const art = presetArt('ligne-claire', 'u/me/p/proj_sample/ref/ligne.webp');
    const studio = liveStudio(before, art);
    fireEvent.click(screen.getByRole('button', { name: 'Use the look of Ligne claire' }));
    await screen.findByText('Added the look of Ligne claire · free');
    fireEvent.click(screen.getByRole('button', { name: /Undo/ }));
    const patch = studio.patch as unknown as ReturnType<typeof vi.fn>;
    await waitFor(() => expect(patch).toHaveBeenCalledTimes(1));
    expect(patch.mock.calls[0]![0]).toContainEqual({ op: 'ref_remove', owner: { kind: 'style' }, path: art.path });
    expect(patch.mock.calls[0]![0]).toContainEqual({ op: 'style_lead', lead: null, strength: null });
    expect(studio.act).toHaveBeenCalledTimes(1);
  });
});
