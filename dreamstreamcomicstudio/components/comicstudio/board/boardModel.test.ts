import { describe, expect, it } from 'vitest';
import { asset, harbourComic } from '../../../shared/comic/__fixtures__/consistencyBooks';
import type { RefAsset } from '../../../shared/comic/doc';
import { estimateJobs } from '../../../shared/comic/models';
import { EXTRA_REFS_LABEL, quoteRenderPages } from '../../../shared/comic/plan';
import { getStylePreset } from '../../../shared/comic/stylePresets';
import {
  byokFromDoc,
  estimateDraw,
  estimateOne,
  formatElapsed,
  formatSpend,
  initials,
  jobModel,
  pageDrawUsd,
  pageProgress,
  pageVisualStatus,
  pagesForIds,
  pagesToDraw,
  presetOps,
  renderModelNickname,
  sheetsNeededFor,
  drawWhat
} from './boardModel';
import { makeSampleDoc } from './__fixtures__/sampleDoc';

describe('page states', () => {
  it('maps every render state, surfacing stale drawn pages', () => {
    const doc = makeSampleDoc();
    expect(doc.pages.map((p) => pageVisualStatus(doc, p))).toEqual(['ready', 'planned', 'queued', 'rendering', 'stale', 'failed']);
  });

  it('marks an explicitly stale render and an empty page', () => {
    const doc = makeSampleDoc((d) => {
      d.pages[1].render.status = 'stale';
      d.pages[2].panels = [];
      d.pages[2].render = { status: 'none', history: [] };
    });
    expect(pageVisualStatus(doc, doc.pages[1])).toBe('stale');
    expect(pageVisualStatus(doc, doc.pages[2])).toBe('empty');
  });

  it('counts current drawn pages for the tab badge', () => {
    expect(pageProgress(makeSampleDoc())).toEqual({ ready: 1, total: 6 });
  });

  it('never counts a picture the content check withheld (stored as ready, never shown)', () => {
    const doc = makeSampleDoc((d) => {
      d.pages[0].render = { ...d.pages[0].render, asset: { ...d.pages[0].render.asset!, safety: { quarantined: true, at: 1 } } };
    });
    expect(pageProgress(doc)).toEqual({ ready: 0, total: 6 });
  });
});

describe('what a click would draw', () => {
  it('render-all draws planned, stale and failed pages — never ones already drawing', () => {
    const doc = makeSampleDoc();
    expect(pagesToDraw(doc).map((p) => p.id)).toEqual(['pg_2', 'pg_5', 'pg_6']);
  });

  it('a forced redraw takes the chosen pages that are not busy', () => {
    const doc = makeSampleDoc();
    expect(pagesForIds(doc, ['pg_1', 'pg_3', 'pg_4', 'pg_6']).map((p) => p.id)).toEqual(['pg_1', 'pg_6']);
  });

  it('adds missing lead/support sheets (never extras)', () => {
    const doc = makeSampleDoc();
    expect(sheetsNeededFor(doc, pagesToDraw(doc)).map((c) => c.id)).toEqual(['ch_arjun']);
  });

  it('prices pages plus sheets with the registry', () => {
    const doc = makeSampleDoc();
    const plan = estimateDraw(doc, pagesToDraw(doc), false);
    const expected = estimateJobs(
      [
        { kind: 'page', count: 3, label: 'pages' },
        { kind: 'sheet', count: 1, label: 'character sheets' }
      ],
      'standard'
    );
    expect(plan.estimate.usd).toBe(expected.usd);
    expect(estimateDraw(doc, pagesToDraw(doc), true).estimate.usd).toBeLessThan(plan.estimate.usd);
  });

  it('infers BYOK from the latest image spend', () => {
    expect(byokFromDoc(makeSampleDoc())).toBe(true);
    expect(byokFromDoc(makeSampleDoc((d) => (d.spend.entries = [])))).toBe(false);
  });

  it('names the model that drew (or will draw) a render', () => {
    const doc = makeSampleDoc();
    expect(renderModelNickname(doc, doc.pages[0].render, 'page')).toBe('Nano Banana 2.1');
    // Nothing drawn yet (no lock): the tier picks the model.
    const pro = makeSampleDoc((d) => {
      d.settings.quality = 'pro';
      d.pages = d.pages.map((p) => ({ ...p, render: { status: 'none', history: [] } }));
      d.cast = d.cast.map((c) => ({ ...c, sheet: { status: 'none', history: [] } }));
      d.places = d.places.map((pl) => ({ ...pl, sheet: { status: 'none', history: [] } }));
      d.cover = { ...d.cover, render: { status: 'none', history: [] } };
    });
    expect(renderModelNickname(pro, undefined, 'page')).toBe('Nano Banana Pro');
    // A comic drawn on Nano Banana 2.1 is locked to it: the Pro tier only raises the resolution (A7 note 1).
    const lockedPro = makeSampleDoc((d) => (d.settings.quality = 'pro'));
    expect(renderModelNickname(lockedPro, undefined, 'page')).toBe('Nano Banana 2.1');
  });

  it('prices and names the locked model, whatever the tier or override say (as the server draws it)', () => {
    const locked = makeSampleDoc((d) => {
      d.imageModel = { modelId: 'nano-banana-pro', lockedAt: 1, origin: 'user_change' };
      d.settings.imageModelOverride = 'nano-banana-2.1';
    });
    const lock = locked.imageModel!;
    expect(jobModel(locked, 'page').nickname).toBe('Nano Banana Pro');
    expect(jobModel(locked, 'cover').nickname).toBe('Nano Banana Pro');
    const pages = pagesToDraw(locked);
    const expected = estimateJobs(
      [
        { kind: 'page', count: pages.length, label: 'pages' },
        { kind: 'sheet', count: 1, label: 'character sheets' }
      ],
      'standard',
      { override: 'nano-banana-2.1', lock }
    );
    expect(estimateDraw(locked, pages, false).estimate.usd).toBe(expected.usd);
    expect(estimateDraw(locked, pages, false).estimate.model).toBe('Nano Banana Pro');
    // The tier/override price is lower; the board never shows it for a locked comic.
    const unlockedUsd = estimateJobs([{ kind: 'page', count: pages.length }, { kind: 'sheet', count: 1 }], 'standard', { override: 'nano-banana-2.1' }).usd;
    expect(expected.usd).toBeGreaterThan(unlockedUsd);
    expect(estimateOne(locked, 'cover', false).usd).toBe(estimateJobs([{ kind: 'cover', count: 1 }], 'standard', { override: 'nano-banana-2.1', lock }).usd);
  });

  it('a comic its drawings lead: the page card, Draw selected and the gate name one price, the drawings\' extra references included', () => {
    const drawing = (path: string, best = false): RefAsset => ({ ...asset(path), source: 'upload', photo: false, ...(best ? { best } : {}) });
    const withDrawings = (lead: boolean) =>
      harbourComic((d) => {
        d.style = { ...d.style, presetId: undefined, refs: [drawing('u/o/s/d1.png'), drawing('u/o/s/d2.png', true), drawing('u/o/s/d3.png')], ...(lead ? { lead: 'samples' as const, strength: 'exact' as const } : {}) };
      });
    const led = withDrawings(true);
    for (const byok of [false, true]) {
      const gate = quoteRenderPages(led, { byok, tier: led.settings.quality, modelOverride: led.settings.imageModelOverride });
      expect(gate.samples, `byok ${byok}`).toBeDefined();
      const board = estimateDraw(led, pagesToDraw(led), byok).estimate;
      expect(board.usd, `byok ${byok}`).toBe(gate.usd);
      expect(board.lines, `byok ${byok}`).toEqual(gate.lines);
      expect(board.lines.filter((l) => l.label === EXTRA_REFS_LABEL), `byok ${byok}`).toHaveLength(1);
      // One page's card (forced, as its Draw button asks).
      const one = quoteRenderPages(led, { pageIds: ['pg_2'], force: true, byok, tier: led.settings.quality, modelOverride: led.settings.imageModelOverride });
      expect(pageDrawUsd(led, 'pg_2', byok), `byok ${byok}`).toBe(one.usd);
    }
    // The same drawings, not leading: today's estimate, no extra line.
    const notLed = withDrawings(false);
    const today = estimateDraw(notLed, pagesToDraw(notLed), false).estimate;
    expect(today.lines.some((l) => l.label === EXTRA_REFS_LABEL)).toBe(false);
    expect(today.usd).toBe(quoteRenderPages(notLed, { byok: false, tier: notLed.settings.quality }).usd);
    expect(today.usd).toBeLessThan(estimateDraw(led, pagesToDraw(led), false).estimate.usd);
  });
});

describe('presets', () => {
  it('drafts the preset, drops a board from another look, and syncs color mode', () => {
    const doc = makeSampleDoc();
    const ops = presetOps(doc, getStylePreset('noir-ink')!);
    expect(ops[0]).toMatchObject({ op: 'style', patch: { status: 'drafted', presetId: 'noir-ink', board: null, chosen: true } });
    expect(ops[1]).toEqual({ op: 'format', patch: { colorMode: 'bw' } });
  });

  it('keeps color mode when it already matches', () => {
    const doc = makeSampleDoc((d) => (d.style.board = undefined));
    const ops = presetOps(doc, getStylePreset('modern-heroic')!);
    expect(ops).toHaveLength(1);
    expect('board' in (ops[0] as { patch: object }).patch).toBe(false);
  });
});

describe('labels', () => {
  it('formats small things', () => {
    expect(initials('maya')).toBe('MA');
    expect(initials('Arjun Rao Mehta')).toBe('AM');
    expect(initials('')).toBe('?');
    expect(formatElapsed(12_400)).toBe('12s');
    expect(formatElapsed(65_000)).toBe('1m 05s');
    expect(formatSpend(0.004)).toBe('$0.004');
    expect(formatSpend(0.4)).toBe('$0.40');
    expect(formatSpend(0)).toBe('$0.00');
  });
});

describe('drawWhat', () => {
  it('says what a draw covers in plain words, never "sheets"', () => {
    expect(drawWhat(12, 3)).toBe('12 pages and 3 pictures of your characters');
    expect(drawWhat(2, 1, true)).toBe('2 pages, 1 picture of your characters and the cover');
    expect(drawWhat(1, 0)).toBe('1 page');
    expect(drawWhat(0, 0, true)).toBe('the cover');
    expect(drawWhat(0, 0)).toBe('');
  });
});
