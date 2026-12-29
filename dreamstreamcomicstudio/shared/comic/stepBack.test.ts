import { describe, expect, it } from 'vitest';
import { createEmptyDoc, type ComicDoc, type Settings } from './doc.js';
import { applyOps, type DocOp } from './ops.js';
import { inverseOps, sameWire } from './undo.js';
import { overrideFor } from './stepBack.js';

const BACK: Settings['imageModelStepBack'] = { model: 'nano-banana-2.1', tiers: ['draft', 'standard'] };
const stepped = (): ComicDoc => applyOps(createEmptyDoc('d', 'T', 1), [set({ imageModelOverride: 'nano-banana-2.1', imageModelStepBack: BACK })]);
const set = (patch: Record<string, unknown>): DocOp => ({ op: 'settings', patch }) as DocOp;
const pick = (doc: ComicDoc) => [doc.settings.quality, doc.settings.imageModelOverride];
/** The op as another tab or the server's log reads it. */
const wired = (ops: DocOp[]): DocOp[] => JSON.parse(JSON.stringify(ops, (_k, v) => (v === undefined ? null : v)));

describe('the studio’s own step back to another everyday model', () => {
  it('holds at the qualities it was made for, and is still there on the way back', () => {
    let doc = stepped();
    expect(pick(doc)).toEqual(['standard', 'nano-banana-2.1']);
    doc = applyOps(doc, [set({ quality: 'draft' })]);
    expect(pick(doc)).toEqual(['draft', 'nano-banana-2.1']);
    doc = applyOps(doc, [set({ quality: 'pro' })]);
    expect(pick(doc)).toEqual(['pro', undefined]);
    doc = applyOps(doc, [set({ budgetUsd: 5 })]);
    expect(pick(doc)).toEqual(['pro', undefined]);
    expect(['draft', 'standard', 'pro'].map((t) => overrideFor(doc.settings, t as Settings['quality']))).toEqual(['nano-banana-2.1', 'nano-banana-2.1', undefined]);
    doc = applyOps(doc, [set({ quality: 'standard' })]);
    expect(pick(doc)).toEqual(['standard', 'nano-banana-2.1']);
  });

  it.each([['another model', 'gpt-image-2'], ['the same one', 'nano-banana-2.1'], ['none', null]])('ends when the person picks %s: that holds at every quality', (_what, model) => {
    const doc = applyOps(stepped(), [set({ imageModelOverride: model }), set({ quality: 'pro' })]);
    expect(doc.settings.imageModelOverride ?? null).toBe(model);
    expect(doc.settings.imageModelStepBack).toBeUndefined();
  });

  it('every change of quality or model has an exact Undo, and a Redo', () => {
    for (const from of [stepped(), applyOps(stepped(), [set({ quality: 'pro' })])]) {
      for (const patch of [{ quality: 'draft' }, { quality: 'standard' }, { quality: 'pro' }, { imageModelOverride: 'nano-banana-pro' }, { imageModelOverride: null }, { imageModelOverride: 'nano-banana-2.1', quality: 'pro' }]) {
        const after = applyOps(from, [set(patch)]);
        const undo = wired(inverseOps(from, [set(patch)]));
        const back = applyOps(after, undo);
        expect(sameWire(back.settings, from.settings), JSON.stringify(patch)).toBe(true);
        expect(sameWire(applyOps(back, wired(inverseOps(after, undo))).settings, after.settings), JSON.stringify(patch)).toBe(true);
      }
    }
  });

  it('a comic with a model of the person’s own is untouched by the quality', () => {
    const mine = applyOps(createEmptyDoc('d', 'T', 1), [set({ imageModelOverride: 'nano-banana-2.1' }), set({ quality: 'pro' })]);
    expect(pick(mine)).toEqual(['pro', 'nano-banana-2.1']);
    expect('imageModelStepBack' in mine.settings).toBe(false);
  });
});
