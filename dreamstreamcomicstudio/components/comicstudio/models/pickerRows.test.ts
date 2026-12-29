// Picker order and selection (models.md §2.4 R2, §3.7): fit first (blocked rows at the bottom, models that cannot
// hold the comic below those that can), then newest; "Best fit" ranks by quality, price, resilience; Easy shows at most 3 models a user may pick,
// keeping the suggested and the current model in view; the footer names its sources and dates.

import { describe, expect, it } from 'vitest';
import { DEFAULT_CAPS, type StudioCaps } from '../../../shared/comic/capabilities';
import { asset } from '../../../shared/comic/__fixtures__/consistencyBooks';
import type { RefAsset } from '../../../shared/comic/doc';
import { IMAGE_MODELS } from '../../../shared/comic/models';
import { registryCatalogRows } from './modelsApi';
import { buildPickerRows, currentModelId, easyPickerRows, footerSources, isLocked, listedPickerRows, sortPickerRows, type PickerRowModel } from './pickerRows';
import { clientPriceBook } from './priceBook';
import { NOW, catalogRows, freshDoc, lakeDoc } from './testing/fixtures';

const PAID: StudioCaps = { ...DEFAULT_CAPS, plan: 'paid', modelOverride: true, qualityTiers: ['draft', 'standard', 'pro'] };

const rowsFor = (doc = lakeDoc(), caps: StudioCaps = PAID, suggest?: string) => {
  const rows = catalogRows();
  const prices = clientPriceBook(rows, { now: NOW });
  return buildPickerRows({ doc, caps, rows, prices, byok: false, suggest });
};
const ids = (rows: PickerRowModel[]) => rows.map((r) => r.id);

describe('buildPickerRows', () => {
  it('marks current, default, experimental and suggested; blocked rows carry their reasons', () => {
    const rows = rowsFor(lakeDoc(), PAID, 'nano-banana-pro');
    const nb = rows.find((r) => r.id === 'nano-banana-2.1')!;
    const pro = rows.find((r) => r.id === 'nano-banana-pro')!;
    const gpt = rows.find((r) => r.id === 'gpt-image-2.5')!;
    expect(nb).toMatchObject({ current: true, isDefault: false, disabled: false, providers: 1, uptime1d: 97.72, pageRes: '1K' });
    expect(pro).toMatchObject({ current: false, suggested: true, disabled: false, providers: 2, characters: 5 });
    // The price warning against the comic's model (shared modelFit with the price book).
    expect(pro.warns.map((w) => w.text)).toContain('About 2.8× the price of Nano Banana 2.1 per page'); // 0.1399 / 0.0496, each with its thinking and 5 references
    expect(gpt.disabled).toBe(true);
    expect(gpt.experimental).toBe(true);
    expect(gpt.blocks.map((b) => b.text)).toEqual(expect.arrayContaining(['Not available in Comic Studio yet', "Can't draw 4:5 pages"]));
    // GPT Image 2.5 draws one fixed size: its price is quoted at 1K.
    expect(gpt.pageRes).toBe('1K');
  });

  it('a free plan sees Nano Banana Pro listed but blocked, with the honest reason', () => {
    const pro = rowsFor(lakeDoc(), DEFAULT_CAPS).find((r) => r.id === 'nano-banana-pro')!;
    expect(pro.disabled).toBe(true);
    expect(pro.blocks.map((b) => b.text)).toContain('Needs a paid plan or your own key');
  });

  it('before the lock, "current" is the model the pages would draw with', () => {
    const doc = freshDoc();
    expect(isLocked(doc)).toBe(false);
    expect(currentModelId(doc)).toBe('nano-banana-3');
    doc.settings = { ...doc.settings, imageModelOverride: 'nano-banana-pro' };
    expect(currentModelId(doc)).toBe('nano-banana-pro');
    expect(rowsFor(doc).find((r) => r.current)?.id).toBe('nano-banana-pro');
  });

  it('your drawings lead: each row says how many of them it keeps in view; never when the flag is off or nothing leads', () => {
    const drawing = (path: string): RefAsset => ({ ...asset(path), source: 'upload', photo: false });
    const doc = lakeDoc();
    doc.style = { ...doc.style, refs: [drawing('u/x/p/proj_lake/img/d1.png'), drawing('u/x/p/proj_lake/img/d2.png'), drawing('u/x/p/proj_lake/img/d3.png')], lead: 'samples', strength: 'exact' };
    const on: StudioCaps = { ...PAID, styleSamples: true };
    const nb = rowsFor(doc, on).find((r) => r.id === 'nano-banana-2.1')!;
    expect(nb.drawings).toBe(3);
    // The flag off: today's rows (no drawings line on any).
    expect(rowsFor(doc, PAID).every((r) => r.drawings === undefined)).toBe(true);
    // Not led: no line.
    const notLed = { ...doc, style: { ...doc.style, lead: undefined } };
    expect(rowsFor(notLed, on).every((r) => r.drawings === undefined)).toBe(true);
  });
});

describe('sortPickerRows (R2)', () => {
  it('fit, then newest: the comic’s model ranks above Nano Banana Pro; blocked rows last', () => {
    const order = ids(sortPickerRows(rowsFor()));
    expect(order.slice(0, 2)).toEqual(['nano-banana-2.1', 'nano-banana-pro']);
    expect(order.slice(2).sort()).toEqual(['gpt-image-2.5', 'seedream-5-pro']);
    expect(ids(sortPickerRows(rowsFor(), 'fit'))).toEqual(['nano-banana-2.1', 'nano-banana-pro', 'gpt-image-2.5', 'seedream-5-pro']);
  });

  it('a model that cannot hold the page drops below one that can (5 characters on page 3)', () => {
    expect(ids(sortPickerRows(rowsFor(lakeDoc({ page3Cast: 5 }))).slice(0, 2))).toEqual(['nano-banana-pro', 'nano-banana-2.1']);
  });

  it('sortable by price, quality and reliability (blocked rows still last)', () => {
    const rows = rowsFor();
    expect(ids(sortPickerRows(rows, 'price')).slice(0, 2)).toEqual(['nano-banana-2.1', 'nano-banana-pro']);
    expect(ids(sortPickerRows(rows, 'reliability')).slice(0, 2)).toEqual(['nano-banana-pro', 'nano-banana-2.1']);
    expect(ids(sortPickerRows(rows, 'quality')).slice(-2)).toEqual(['gpt-image-2.5', 'seedream-5-pro']);
  });
});

describe('easyPickerRows', () => {
  it('shows at most 3 models a user may pick (hidden models only in "Compare all")', () => {
    expect(ids(easyPickerRows(sortPickerRows(rowsFor())))).toEqual(['nano-banana-2.1', 'nano-banana-pro']);
    const many = sortPickerRows(rowsFor()).map((r) => ({ ...r, pickable: true }));
    expect(easyPickerRows(many)).toHaveLength(3);
  });

  it('keeps the suggested model in view even when it ranks 4th', () => {
    const many = sortPickerRows(rowsFor(lakeDoc(), PAID, 'seedream-5-pro')).map((r) => ({ ...r, pickable: true }));
    const easy = easyPickerRows(many);
    expect(easy).toHaveLength(3);
    expect(ids(easy)).toContain('seedream-5-pro');
    expect(ids(easy)).toContain('nano-banana-2.1'); // the current model stays too
  });
});

describe('listedPickerRows (every registry model is in the catalog)', () => {
  const allRows = (doc = lakeDoc(), caps: StudioCaps = PAID, suggest?: string) => {
    const rows = registryCatalogRows();
    return buildPickerRows({ doc, caps, rows, prices: clientPriceBook(rows, { now: NOW }), byok: false, suggest });
  };

  it('lists the pickable models and the gated experimental ones; never removed, retired or hidden legacy models', () => {
    const all = allRows();
    expect(all).toHaveLength(IMAGE_MODELS.length);
    const listed = listedPickerRows(all, lakeDoc());
    expect(ids(listed).sort()).toEqual([
      'gpt-image-2.6-flare', 'gpt-image-2.6-sunburst',
      'nano-banana-2.1', 'nano-banana-3', 'nano-banana-pro', 'seedream-5-pro'
    ]);
    // FLUX.3 was removed (models.md §2.2) and GPT Image 2.6 took 2.5's place before it was offered; Nano Banana 2 and the legacy model are for existing comics only; Lite is
    // used by no default. None of them will be offered, so none reads "Not available in Comic Studio yet".
    for (const id of ['flux-3', 'gpt-image-2.5', 'gpt-image-2.5-flare', 'nano-banana-2', 'nano-banana-legacy', 'nano-banana-lite']) expect(ids(listed)).not.toContain(id);
    // The experimental one that is on its way says so.
    expect(listed.find((r) => r.id === 'seedream-5-pro')!.blocks.map((b) => b.text)).toContain('Not available in Comic Studio yet');
  });

  it('always lists the comic’s own model, the suggested one and the one just switched away from', () => {
    // A legacy comic locked to Nano Banana 2 (deprecated) keeps seeing its model.
    const legacy = lakeDoc({ model: 'nano-banana-2' });
    expect(ids(listedPickerRows(allRows(legacy), legacy))).toContain('nano-banana-2');
    expect(listedPickerRows(allRows(legacy), legacy).find((r) => r.id === 'nano-banana-2')!.current).toBe(true);
    // "Switch back" (§3.6 F) to a model that is now hidden.
    const switched = lakeDoc();
    switched.imageModel = { ...switched.imageModel!, origin: 'user_change', changes: [{ from: 'flux-3', to: 'nano-banana-2.1', at: NOW - 60_000, redraw: 'none', quotedUsd: 0 }] };
    const back = listedPickerRows(allRows(switched), switched).find((r) => r.id === 'flux-3');
    expect(back).toBeDefined();
    expect(back!.blocks.map((b) => b.code)).not.toContain('hidden');
    // A suggestion is kept in view even when it is hidden.
    expect(ids(listedPickerRows(allRows(lakeDoc(), PAID, 'nano-banana-lite'), lakeDoc()))).toContain('nano-banana-lite');
  });
});

describe('the newest first, and what is new or retiring', () => {
  const at = (iso: string) => Date.parse(`${iso}T12:00:00Z`);
  const on = (now: number, doc = freshDoc()) => {
    const rows = registryCatalogRows();
    return listedPickerRows(buildPickerRows({ doc, caps: PAID, rows, prices: clientPriceBook(rows, { now }), byok: false, now }), doc);
  };

  it('Nano Banana 3 leads, marked New and Default, until its mark ends by date', () => {
    const today = sortPickerRows(on(at('2026-12-28')));
    expect(ids(today)[0]).toBe('nano-banana-3');
    expect(today[0]).toMatchObject({ isNew: true, isDefault: true, current: true, disabled: false });
    // By date, though GPT Image 2.6 draws at one size: its row says so, and "Best fit" still puts it after the 2K ones.
    expect(ids(easyPickerRows(today))).toEqual(['nano-banana-3', 'gpt-image-2.6-sunburst', 'gpt-image-2.6-flare']);
    expect(today[1].warns.map((w) => w.code)).toContain('resolution');
    expect(ids(easyPickerRows(sortPickerRows(on(at('2026-12-28')), 'fit')))).not.toContain('gpt-image-2.6-sunburst');
    expect(on(at('2027-02-10')).some((r) => r.id === 'nano-banana-3' && r.isNew)).toBe(false);
  });

  it('every model a person may pick says what it is good at, without a claim the registry has no source for', () => {
    for (const row of on(at('2026-12-28')).filter((r) => r.pickable)) {
      expect(row.spec!.blurb.length, row.id).toBeGreaterThan(10);
      expect(row.spec!.blurb, row.id).not.toMatch(/\bbest\b|!|—/i);
    }
  });

  it('a comic on a retiring model sees the day; nobody else is offered it', () => {
    const doc = lakeDoc({ model: 'nano-banana-legacy' });
    const rows = on(at('2026-12-28'), doc);
    expect(rows.find((r) => r.id === 'nano-banana-legacy')).toMatchObject({ current: true, retiring: 'Google shuts it down on March 15, 2027.' });
    expect(ids(on(at('2026-12-28')))).not.toContain('nano-banana-legacy');
  });
});

describe('footerSources', () => {
  it('names OpenRouter with the fetch time and each board with its date (AA "via OpenRouter" only when it is)', () => {
    expect(footerSources(catalogRows(), NOW, '2026-10-22')).toEqual({
      prices: 'OpenRouter, 5 min ago',
      rankings: ['LMArena (Oct 20, 2026)', 'Artificial Analysis (Oct 22, 2026)']
    });
    const via = catalogRows().map((r) => ({ ...r, quality: r.quality.map((q) => (q.board === 'aa_edit' ? { ...q, source: 'OpenRouter benchmarks API (aa_edit)' } : q)) }));
    expect(footerSources(via, NOW, '2026-10-22').rankings[1]).toBe('Artificial Analysis via OpenRouter (Oct 22, 2026)');
  });

  it('without live data: the registry price list with its date, no rankings', () => {
    expect(footerSources([], NOW, '2026-10-22')).toEqual({ prices: 'from our price list, 2026-10-22', rankings: [] });
    expect(footerSources(catalogRows({ stale: true, ageMs: 7_200_000 }), NOW, '2026-10-22').prices).toBe("OpenRouter, as of 2 h ago · couldn't refresh");
  });
});
