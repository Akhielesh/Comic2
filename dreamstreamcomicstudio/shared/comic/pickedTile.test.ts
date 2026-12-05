// Picked for you: whether the comic still holds a tile (shared by pick_option and the Picked card). Synthetic docs only.
import { describe, expect, it } from 'vitest';
import { createEmptyDoc, type ChoiceAction, type ComicDoc } from './doc.js';
import { tileHolds, tileOps } from './pickedTile.js';

const doc = (over: Partial<ComicDoc> = {}): ComicDoc => ({ ...createEmptyDoc('p_tile', 'Tile test', 1), ...over });
const pages = (n: number): ChoiceAction => ({ type: 'patch', ops: [{ op: 'format', patch: { pageCount: n } }] });

describe('tileHolds', () => {
  it('a patch tile holds while running it again would change nothing', () => {
    const d = doc();
    d.format = { ...d.format, pageCount: 6 };
    expect(tileHolds(d, pages(6))).toBe(true);
    expect(tileHolds(d, pages(4))).toBe(false);
  });

  it('a style tile holds while its look is the comic’s look', () => {
    const d = doc();
    d.style = { ...d.style, presetId: 'watercolor-storybook', status: 'drafted' };
    expect(tileHolds(d, { type: 'use_preset', presetId: 'watercolor-storybook' })).toBe(true);
    expect(tileHolds(d, { type: 'use_preset', presetId: 'cartoon-strip' })).toBe(false);
    expect(tileHolds({ ...d, style: { ...d.style, status: 'empty' } }, { type: 'use_preset', presetId: 'watercolor-storybook' })).toBe(false);
  });

  it('a tile with no free change of its own (words for the Director) keeps its stamp', () => {
    expect(tileHolds(doc(), undefined)).toBe(true);
    expect(tileHolds(doc(), { type: 'render_pages' })).toBe(true);
  });

  it('a drawings tile skips the hero it already made, and never drops a character whose sheet is drawn', () => {
    const d = doc();
    d.cast = [{ ...(d.cast[0] ?? {}), id: 'c_hero', name: 'Hero', tier: 'lead', look: { summary: '' }, sheet: { status: 'ready', history: [], asset: { path: 'h.webp', source: 'generated', at: 1 }, updatedAt: 1 } } as ComicDoc['cast'][number]];
    const make: ChoiceAction = { type: 'patch', ops: [{ op: 'character', id: 'c_hero', patch: { name: 'Hero' } }] };
    expect(tileOps(d, make)).toBeUndefined();
    expect(tileHolds(d, make)).toBe(true);
    const unmake: ChoiceAction = { type: 'patch', ops: [{ op: 'character_remove', id: 'c_hero' }] };
    expect(tileOps(d, unmake)).toBeUndefined();
  });
});
