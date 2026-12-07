// @vitest-environment jsdom
// The one Undo of "Use this look" (useAdopt undoAdoption; style-from-drawings.md § Studio Originals as looks): one Library
// look at a time, so a look that replaced another is taken back AND the other is adopted again through the server
// (library_use, free; where its pictures came from is never written by a client). Against a stand-in for the server's
// library_use (the other Library look's pictures make way, new paths each time, the kit's bytes the same): A then B then
// Undo gives A (its pages drawn in A read current again), a preset then an Original then Undo gives the preset with the
// person's Exactly, no Library look before leaves their own drawings and the lead exactly as they were, and a look that
// can't be put back says so in one line. The put-back carries how A sat in Style (library_use `restore`): its pictures
// come back where they were, starred and hidden as they were, a preset's words stay the ones the Undo put back, and a
// lead turned off after B stays off. The Library's and the End card's button (PendingLookAdopt) runs the same Undo.
// Synthetic comics only.
import React from 'react';
import { act as rtlAct, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createEmptyDoc, type ComicDoc, type RefAsset } from '../../../shared/comic/doc';
import { applyOps, type DocOp, type StudioAction } from '../../../shared/comic/ops';
import { drawnLookOf } from '../../../shared/comic/style/drawnLook';
import { restorePlacementOps, type LookRestore } from '../../../shared/comic/style/lookRestore';
import { styleSamplesOf } from '../../../shared/comic/style/sampleSet';
import { ToastHost, resetToastsForTests } from '../../ds/Toast';
import { makeFakeStudio } from '../conversation/testing/fixtures';
import type { StudioController } from '../types';
import { PendingLookAdopt } from './PendingLookAdopt';
import { adoptUndoOf } from './sourceModel';
import { putBackFailedWords, undoAdoption } from './useAdopt';

afterEach(() => {
  cleanup();
  rtlAct(() => resetToastsForTests());
});

const STYLE = { kind: 'style' } as const;
const OK = { ok: true, gated: false, aborted: false, retryable: false };
const TITLES: Record<string, string> = {
  harbor: 'The Harbor That Listened',
  fox: 'The Fox Who Borrowed Tomorrow',
  'glass-hills': 'West of the Glass Hills'
};
const MINE: RefAsset = { path: 'u/me/p/here/refs/mine.webp', source: 'upload', at: 1, w: 800, h: 800, photo: false, addedBy: 'user' };

let saved = 0;
/**
 * library_use as the server commits it (adopt.ts adoptOriginal, library.ts runUsePreset withBoard), for the test. With
 * `restore` (an Undo's put-back: adopt.ts / library.ts restorePresetLook), the pictures go where they were and the lead and
 * the words are left as they are.
 */
const serverUse = (d: ComicDoc, itemId: string, restore?: LookRestore): ComicDoc => {
  const [kind, id] = itemId.split(':') as ['original' | 'preset', string];
  const away: DocOp[] = styleSamplesOf(d)
    .filter((r) => (r.provenance?.kind === 'original' || r.provenance?.kind === 'preset') && r.provenance.item !== itemId)
    .map((r) => ({ op: 'ref_remove', owner: STYLE, path: r.path }));
  const at = (i: number): Pick<RefAsset, 'path' | 'source' | 'at' | 'w' | 'h' | 'role' | 'addedBy'> => ({
    path: `u/me/p/here/ref/${++saved}.webp`,
    source: 'upload',
    at: 2,
    w: 640,
    h: 640 + i,
    role: 'inspiration',
    addedBy: 'library'
  });
  const added: RefAsset[] =
    kind === 'original'
      ? [1, 2].map((i) => ({ ...at(i), dhash: `${id}-${i}`, provenance: { kind: 'original', key: id, title: TITLES[id]!, item: itemId } }))
      : [{ ...at(0), dhash: `${id}-art`, provenance: { kind: 'preset', presetId: id, item: itemId } }];
  const adds = [...away, ...added.map((ref): DocOp => ({ op: 'ref_add', owner: STYLE, ref }) as DocOp)];
  if (restore) {
    const placed = applyOps(d, adds);
    return applyOps(placed, restorePlacementOps(placed, restore, added));
  }
  // A Studio Original leads at Inspired unless a lead is on (the strength stays); a preset's picture always leads at Inspired.
  const lead: DocOp[] = kind === 'preset' || d.style.lead !== 'samples' ? [{ op: 'style_lead', lead: 'samples', strength: 'inspired' }] : [];
  const words: DocOp[] = kind === 'preset' ? [{ op: 'style', patch: { presetId: id } }] : [];
  return applyOps(d, [...adds, ...lead, ...words]);
};

type Live = Pick<StudioController, 'doc' | 'patch' | 'act'> & { doc: ComicDoc; refuse?: string };
/** A studio whose doc follows each patch and each library_use (`refuse`: that item is refused from then on). */
const liveStudio = (start: ComicDoc) => {
  const s = { doc: start } as Live;
  s.patch = vi.fn(async (ops: DocOp[]) => {
    s.doc = applyOps(s.doc, ops);
  }) as unknown as Live['patch'];
  s.act = vi.fn(async (a: StudioAction) => {
    if (a.type !== 'library_use') return OK;
    if (a.itemId === s.refuse) return { ...OK, ok: false, error: 'There is no room for it in Style.' };
    s.doc = serverUse(s.doc, a.itemId, a.restore);
    return OK;
  }) as unknown as Live['act'];
  return s;
};

const comic = (edit: (d: ComicDoc) => void = () => undefined): ComicDoc => {
  const d = createEmptyDoc('here', 'The harbour cat', 1);
  d.style.status = 'drafted';
  edit(d);
  return d;
};
const looksIn = (d: ComicDoc) => [...new Set(styleSamplesOf(d).map((r) => (r.provenance && 'item' in r.provenance ? r.provenance.item : r.path)))];

/** Adopt `itemId` the way every "Use this look" does: the Undo read first, then library_use. */
const use = async (s: Live, itemId: string) => {
  const undo = adoptUndoOf(s.doc, itemId, STYLE);
  await s.act({ type: 'library_use', itemId });
  return undo;
};

describe('the one Undo of "Use this look"', () => {
  it('A, then B, then Undo gives A: B’s pictures go, A is adopted again, and pages drawn in A read current again', async () => {
    const s = liveStudio(comic());
    await use(s, 'original:harbor');
    const withA = s.doc;
    const undo = await use(s, 'original:fox');
    expect(looksIn(s.doc)).toEqual(['original:fox']);
    await undoAdoption(() => s, undo, 'Undo: Added the look of The Fox Who Borrowed Tomorrow · free');
    expect(looksIn(s.doc)).toEqual(['original:harbor']);
    expect(s.doc.style).toMatchObject({ lead: 'samples', strength: 'inspired' });
    expect((s.act as unknown as ReturnType<typeof vi.fn>).mock.calls.map(([a]) => a.itemId)).toEqual(['original:harbor', 'original:fox', 'original:harbor']);
    // New paths, the same kit: the page spec reads A's look again.
    expect(drawnLookOf(s.doc)).toEqual(drawnLookOf(withA));
  });

  it('a preset, then a Studio Original, then Undo gives the preset back, with the Exactly the person chose', async () => {
    const s = liveStudio(comic());
    await use(s, 'preset:noir-ink');
    await s.patch([{ op: 'style_lead', lead: 'samples', strength: 'exact' }]);
    const undo = await use(s, 'original:fox');
    expect(s.doc.style.strength).toBe('exact');
    await undoAdoption(() => s, undo, 'Undo');
    expect(looksIn(s.doc)).toEqual(['preset:noir-ink']);
    expect(s.doc.style).toMatchObject({ presetId: 'noir-ink', lead: 'samples', strength: 'exact' });
  });

  it('no Library look before: the person’s own drawings and the lead are exactly as they were, nothing adopted again', async () => {
    for (const lead of [{ lead: 'samples' as const, strength: 'exact' as const }, {}]) {
      const before = comic((d) => {
        d.style = { ...d.style, refs: [MINE], ...lead };
      });
      const s = liveStudio(before);
      const undo = await use(s, 'original:fox');
      expect(undo.replaced).toBeUndefined();
      await undoAdoption(() => s, undo, 'Undo');
      expect(s.doc.style).toEqual(before.style);
      expect(s.act).toHaveBeenCalledTimes(1);
    }
  });

  it('a look that was in Style without leading comes back without leading, at the strength it had', async () => {
    const s = liveStudio(comic());
    await use(s, 'original:harbor');
    await s.patch([{ op: 'style_lead', lead: null, strength: 'exact' }]);
    const undo = await use(s, 'original:fox');
    await undoAdoption(() => s, undo, 'Undo');
    expect(looksIn(s.doc)).toEqual(['original:harbor']);
    expect(s.doc.style.lead).toBeUndefined();
    expect(s.doc.style.strength).toBe('exact');
  });

  it('A comes back where its pictures were, starred and hidden as they were, between the person’s own drawings', async () => {
    const OTHER: RefAsset = { ...MINE, path: 'u/me/p/here/refs/other.webp' };
    const s = liveStudio(comic((d) => (d.style = { ...d.style, refs: [MINE, OTHER], lead: 'samples', strength: 'exact' })));
    await use(s, 'original:harbor');
    const [c1, c2] = styleSamplesOf(s.doc).filter((r) => r.provenance?.kind === 'original').map((r) => r.path);
    await s.patch([
      { op: 'ref_move', owner: STYLE, path: c2!, to: 0 },
      { op: 'ref_move', owner: STYLE, path: c1!, to: 2 },
      { op: 'style_sample', path: c2!, best: true },
      { op: 'style_sample', path: c1!, hidden: true }
    ]);
    const withA = s.doc;
    const shape = (d: ComicDoc) => d.style.refs.map((r) => [r.dhash ?? r.path, !!r.best, !!r.hidden]);
    expect(shape(withA)).toEqual([
      ['harbor-2', true, false],
      [MINE.path, false, false],
      ['harbor-1', false, true],
      [OTHER.path, false, false]
    ]);
    const undo = await use(s, 'original:fox');
    expect(undo.restore?.pictures).toEqual([
      { dhash: 'harbor-2', at: 0, best: true },
      { dhash: 'harbor-1', at: 2, hidden: true }
    ]);
    await undoAdoption(() => s, undo, 'Undo');
    const sent = (s.act as unknown as ReturnType<typeof vi.fn>).mock.calls.at(-1)![0] as StudioAction;
    expect(sent).toEqual({ type: 'library_use', itemId: 'original:harbor', restore: undo.restore });
    expect(shape(s.doc)).toEqual(shape(withA));
    expect(drawnLookOf(s.doc)).toEqual(drawnLookOf(withA));
    expect(s.doc.style).toMatchObject({ lead: 'samples', strength: 'exact' });
  });

  it('a preset put back keeps the words the Undo put back (the patch’s own), never its own words again', async () => {
    const s = liveStudio(comic());
    await use(s, 'preset:noir-ink');
    // Another preset's words from the grid: Noir's picture stays, not leading.
    await s.patch([{ op: 'style', patch: { presetId: 'watercolor-storybook' } }, { op: 'style_lead', lead: null, strength: 'inspired' }]);
    const undo = await use(s, 'original:fox');
    await undoAdoption(() => s, undo, 'Undo', [{ op: 'style', patch: { presetId: 'watercolor-storybook' } }]);
    expect(looksIn(s.doc)).toEqual(['preset:noir-ink']);
    expect(s.doc.style.presetId).toBe('watercolor-storybook');
    expect(s.doc.style.lead).toBeUndefined();
  });

  it('a lead turned off after B (in Style, or by the Director) stays off when A comes back', async () => {
    const s = liveStudio(comic());
    await use(s, 'original:harbor');
    const undo = await use(s, 'original:fox');
    expect(undo.ledBefore).toBe(true);
    await s.patch([{ op: 'style_lead', lead: null, strength: 'exact' }]);
    await undoAdoption(() => s, undo, 'Undo');
    expect(looksIn(s.doc)).toEqual(['original:harbor']);
    expect(s.doc.style.lead).toBeUndefined();
    expect(s.doc.style.strength).toBe('exact');
  });

  it('a look that can’t be put back says so in one line; B stays gone', async () => {
    render(<ToastHost />);
    const s = liveStudio(comic());
    await use(s, 'original:harbor');
    const undo = await use(s, 'original:fox');
    s.refuse = 'original:harbor';
    await rtlAct(() => undoAdoption(() => s, undo, 'Undo'));
    expect(await screen.findByText(putBackFailedWords(TITLES.harbor))).toBeInTheDocument();
    expect(putBackFailedWords(TITLES.harbor)).toBe("The look of The Harbor That Listened couldn't be put back. Use this look to add it again.");
    expect(looksIn(s.doc)).toEqual([]);
  });

  it('the Library’s and the End card’s button (PendingLookAdopt) runs the same Undo', async () => {
    const s = liveStudio(comic());
    await use(s, 'original:harbor');
    const studio = makeFakeStudio({ doc: s.doc }) as unknown as StudioController & { doc: ComicDoc };
    // The controller's doc follows the server and the patches (one object, as useStudio hands the same one on).
    Object.defineProperty(studio, 'doc', { get: () => s.doc, configurable: true });
    studio.act = s.act as StudioController['act'];
    studio.patch = s.patch as StudioController['patch'];
    render(<PendingLookAdopt studio={studio} lookKey="fox" />);
    expect(await screen.findByText('Added the look of The Fox Who Borrowed Tomorrow · free')).toBeInTheDocument();
    expect(looksIn(s.doc)).toEqual(['original:fox']);
    fireEvent.click(screen.getByRole('button', { name: /Undo/ }));
    await waitFor(() => expect(looksIn(s.doc)).toEqual(['original:harbor']));
    expect(s.doc.style.lead).toBe('samples');
  });
});
