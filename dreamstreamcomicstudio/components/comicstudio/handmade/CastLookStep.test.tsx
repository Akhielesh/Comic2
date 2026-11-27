// The Cast & look and Storyboard steps on the Book bench (invented story only): the cover's figures and "Who's this?",
// a new name in one patch then a free build, the cards (the artist's drawing; drawn like the cover), the look card's
// Change opening the style picker, the storyboard button that states its price, the plan cards with the exact words, the
// badge, a length that only offers a re-plan, and the free line edits.

import React from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createEmptyDoc, normalizeDoc, type ComicDoc } from '../../../shared/comic/doc';
import { applyOps } from '../../../shared/comic/ops';
import { castIdOfName } from '../../../shared/comic/handmade/cast';
import { buildSource } from '../../../shared/comic/handmade/source';
import { fallbackPlan, pagesOfPlan } from '../../../shared/comic/handmade/verbatim';
import { goldenBook } from '../../../shared/comic/handmade/__fixtures__/synthStory';
import { DESKTOP_FORM_FACTOR, classifyViewport, type FormFactor } from '../mobile/formFactor';
import { FormFactorProvider } from '../mobile/useFormFactor';
import { makeFakeStudio } from '../conversation/testing/fixtures';
import { HandmadeBench } from './HandmadeBench';

vi.mock('./handmadeWorker', () => ({ createHandmadeWorker: () => ({ analyze: vi.fn(), preview: vi.fn(async () => null), load: vi.fn(async () => true), forget: vi.fn(), terminate: vi.fn() }) }));
beforeEach(() => {
  Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:x'), revokeObjectURL: vi.fn() });
});
afterEach(() => vi.restoreAllMocks());

const ff = (w: number, h: number, coarse: boolean): FormFactor => ({ ...DESKTOP_FORM_FACTOR, width: w, height: h, coarse, anyFine: !coarse, hover: !coarse, ...classifyViewport({ w, h, coarse }) });
const PIP = castIdOfName('n_pip');

const confirmedDoc = (opts: { built?: boolean; planned?: boolean } = {}): ComicDoc => {
  const book = goldenBook();
  book.status = opts.planned ? 'planned' : 'confirmed';
  book.cover = { ...book.cover!, figures: [{ id: 'f1', box: [100, 300, 300, 400], kind: 'person', look: { hair: 'brown ponytail' }, palette: [] }], objects: [] };
  if (opts.built) book.build = { at: 1, hash: 'h' };
  let doc = normalizeDoc({ ...createEmptyDoc('c1'), handmade: book });
  if (opts.planned) {
    doc = applyOps(doc, [{ op: 'character', id: PIP, patch: { name: 'Pip', tier: 'lead', look: { summary: '' }, refs: [] } }]);
    const src = buildSource(doc.handmade!);
    let n = 0;
    doc = { ...doc, pages: pagesOfPlan(fallbackPlan({ src, castIds: new Set([PIP]), speakerCast: (id) => (id === 'n_pip' ? PIP : undefined) }), src, (k) => `${k}${(n += 1)}`), planStatus: 'draft' };
  }
  return doc;
};

const bench = (doc: ComicDoc, form: FormFactor = ff(1440, 900, false), caps: Record<string, unknown> = {}) => {
  const studio = makeFakeStudio({ doc, caps: { ...makeFakeStudio().caps, ...caps } });
  studio.act.mockImplementation(async () => ({ ok: true, aborted: false, retryable: false, gated: false }));
  render(
    <FormFactorProvider value={form}>
      <HandmadeBench studio={studio} open onClose={vi.fn()} />
    </FormFactorProvider>
  );
  return { studio };
};

describe('Cast & look', () => {
  it('opens on the confirmed book: the cover’s figure asks who it is, a new name goes in one patch, then the free build', async () => {
    const { studio } = bench(confirmedDoc());
    expect(screen.getByRole('navigation', { name: 'Book steps' }).querySelector('[aria-current="step"]')?.textContent).toBe('4Cast & look');
    fireEvent.click(screen.getByRole('button', { name: 'Person 1: who is this?' }));
    const who = screen.getByRole('group', { name: /Who's this\?/ });
    await act(async () => {
      fireEvent.click(within(who).getByRole('button', { name: 'Pip' }));
    });
    const ops = studio.patch.mock.calls[0][0] as { op: string }[];
    expect(ops.map((o) => o.op)).toEqual(['character', 'handmade_figure']);
    expect(ops[1]).toMatchObject({ figureId: 'f1', patch: { characterId: PIP } });
    expect(studio.act.mock.calls.some((c) => (c[0] as { type: string }).type === 'handmade_build')).toBe(true);
  });

  it('shows who is only in the words, drawn the way the cover draws people, and the look card opens the picker', () => {
    const { studio } = bench(confirmedDoc());
    const nell = screen.getByRole('article', { name: 'Nell' });
    expect(within(nell).getByText("We'll draw them the way the cover draws people")).toBeTruthy();
    expect(within(nell).getByRole('button', { name: /Draw them yourself and snap it/ })).toBeTruthy();
    expect(within(nell).getByRole('button', { name: /Pick from another page/ })).toBeTruthy();
    const look = screen.getByRole('region', { name: 'The look' });
    fireEvent.click(within(look).getByRole('button', { name: /Change/ }));
    expect(studio.setTab).toHaveBeenCalledWith('style');
  });

  it('works on a phone: the cover full width, the cards below, one bar', () => {
    bench(confirmedDoc(), ff(390, 844, true));
    expect(screen.getByRole('button', { name: /Next: the storyboard/ })).toBeTruthy();
    expect(screen.getByRole('article', { name: 'Nell' })).toBeTruthy();
  });
});

describe('Storyboard', () => {
  it('states its price in usage for the allowance and makes the storyboard on the tap, with its quote', async () => {
    const { studio } = bench(confirmedDoc({ built: true }));
    const make = screen.getByRole('button', { name: /^Make the storyboard, / });
    expect(make.textContent).toMatch(/^Make the storyboard · /);
    expect(make.textContent).not.toMatch(/\$/);
    await act(async () => {
      fireEvent.click(make);
    });
    const sent = studio.act.mock.calls.map((c) => c[0] as { type: string; quotedUsd?: number }).find((a) => a.type === 'handmade_plan');
    expect(sent?.quotedUsd).toBeGreaterThan(0);
  });

  it('shows the plan cards with the exact words and the badge; a length only offers a re-plan; edits are free', async () => {
    const { studio } = bench(confirmedDoc({ planned: true }), ff(1440, 900, false), { admin: true, byok: true });
    expect(screen.getByText(/^Every word is here: /)).toBeTruthy();
    const page1 = screen.getByRole('article', { name: 'Page 1' });
    expect(within(page1).getByText(/^Once upon a time there was a fox called Pip/)).toBeTruthy();
    // No re-plan until a length is picked.
    expect(screen.queryByRole('button', { name: /^Re-plan/ })).toBeNull();
    fireEvent.click(screen.getByRole('radio', { name: /Fewer/ }));
    expect(screen.getByRole('button', { name: /^Re-plan with \d+ pages, / }).textContent).toMatch(/^Re-plan with \d+ pages · /);
    // Picking a length never re-plans on its own.
    expect(studio.act.mock.calls.filter((c) => (c[0] as { type: string }).type === 'handmade_plan')).toHaveLength(0);
    // A free edit: a caption becomes a balloon.
    await act(async () => {
      fireEvent.click(within(page1).getAllByRole('button', { name: /Make it a balloon/ })[0]);
    });
    const ops = studio.patch.mock.calls.at(-1)![0] as { op: string; patch: { kind: string } }[];
    expect(ops[0]).toMatchObject({ op: 'line', patch: { kind: 'speech' } });
  });
});
