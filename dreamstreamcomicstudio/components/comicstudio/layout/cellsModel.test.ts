// Drawn to the layout in words (LAY-2; docs/features/page-compositions.md § Drawn to the layout): when "Make panels
// editable" shows and why it waits, the page's notice after a drawing into cells (ok says nothing, loose names the
// tightest panel until it's reframed, off offers Keep it as drawn or Redraw), the Keep op, the re-crop words, and the
// clip menu item. Composed pages are behind the flag; "Make panels editable" is for everyone. Synthetic docs only.

import { describe, expect, it } from 'vitest';
import { createEmptyDoc, emptyRender, type ComicDoc, type Page, type PanelCuts, type Panel } from '../../../shared/comic/doc';
import { RECROP_KEEP } from '../../../shared/comic/composition/cells';
import { clipMenuItems } from '../timeline/ClipMenu';
import type { ClipVM } from '../timeline/bookModel';
import { cellsNoticeView, keepAsDrawnOps, MAKE_EDITABLE, makeEditableView, recropWord } from './cellsModel';

const ON = { composedPages: true };
const OFF = { composedPages: false };

const panelsOf = (count: number): Panel[] =>
  Array.from({ length: count }, (_, k) => ({ id: `pn_${k + 1}`, n: k + 1, size: 'medium', shot: 'medium', action: `Beat ${k + 1}.`, castIds: [], lines: [] })) as Panel[];

const ASSET = { path: 'u/proj/pages/pg_1.png', source: 'generated' as const, at: 1, w: 1000, h: 1500 };

/** Page 2 of a book: drawn (one picture) unless `edit` says otherwise. */
const pageOf = (edit?: (p: Page) => Page): Page => {
  const page = { id: 'pg_2', n: 2, summary: 'A page.', layout: '', panels: panelsOf(3), render: { ...emptyRender(), status: 'ready', asset: ASSET }, balloons: [] } as unknown as Page;
  return edit ? edit(page) : page;
};

const docOf = (handmade = false): ComicDoc => {
  const doc = createEmptyDoc('doc_cells_words', 'Harbor Lights', 1);
  return handmade ? ({ ...doc, handmade: { kind: 'notebook' } } as unknown as ComicDoc) : doc;
};

/** The guide's cuts on the drawing: one per panel, three stacked rows. */
const guideCuts = (note?: 'loose' | 'off', conf = [0.9, 0.9, 0.9]): PanelCuts =>
  ({
    status: 'ok',
    by: 'guide',
    at: 2,
    ...(note ? { note } : {}),
    cuts: [0, 1, 2].map((i) => ({ panelId: `pn_${i + 1}`, drawn: i + 1, box: { x: 0, y: i / 3, w: 1, h: 1 / 3 }, conf: conf[i] }))
  }) as unknown as PanelCuts;

/** The page shown in its frames, cut by the guide. */
const inFrames = (cuts: PanelCuts, fit?: { panel: number }): ((p: Page) => Page) => (p) =>
  ({
    ...p,
    artMode: 'panels',
    panels: p.panels.map((pn, i) => ({ ...pn, frame: { box: { x: 0, y: i / 3, w: 1, h: 1 / 3 }, ...(fit?.panel === i + 1 ? { fit: { s: 1.2, x: 0, y: 0 } } : {}) } })),
    render: { ...p.render, cuts }
  }) as Page;

describe('Make panels editable', () => {
  it('shows on a drawn page shown as one picture, free, for everyone (no flag)', () => {
    const view = makeEditableView(docOf(), pageOf());
    expect(view).toEqual({ disabled: false, hint: 'Free. The page looks the same; Undo puts it back as one picture.' });
    expect(MAKE_EDITABLE).toBe('Make panels editable');
  });

  it('waits, with its reason, while the page draws', () => {
    const view = makeEditableView(docOf(), pageOf((p) => ({ ...p, render: { ...p.render, status: 'rendering' } }) as Page));
    expect(view?.disabled).toBe(true);
    expect(view?.reason).toBe("Page 2 is drawing — make its panels editable when it's done.");
  });

  it('is gone on an undrawn page, a page with no panels, a handmade book, a blocked drawing and a page already in its frames', () => {
    expect(makeEditableView(docOf(), pageOf((p) => ({ ...p, render: emptyRender() }) as Page))).toBeNull();
    expect(makeEditableView(docOf(), pageOf((p) => ({ ...p, panels: [] }) as Page))).toBeNull();
    expect(makeEditableView(docOf(true), pageOf())).toBeNull();
    const blocked = pageOf((p) => ({ ...p, render: { ...p.render, asset: { ...ASSET, safety: { quarantined: true } } } }) as unknown as Page);
    expect(makeEditableView(docOf(), blocked)).toBeNull();
    expect(makeEditableView(docOf(), pageOf(inFrames(guideCuts())))).toBeNull();
    expect(makeEditableView(docOf(), undefined)).toBeNull();
  });
});

describe('the notice after a drawing into cells', () => {
  it('ok says nothing; nothing shows without the flag or while the page draws', () => {
    expect(cellsNoticeView(pageOf(inFrames(guideCuts())), ON)).toBeNull();
    expect(cellsNoticeView(pageOf(inFrames(guideCuts('loose', [0.9, 0.4, 0.8]))), OFF)).toBeNull();
    const drawing = pageOf((p) => ({ ...inFrames(guideCuts('loose', [0.9, 0.4, 0.8]))(p), render: { ...inFrames(guideCuts('loose'))(p).render, status: 'queued' } }) as Page);
    expect(cellsNoticeView(drawing, ON)).toBeNull();
    // Cuts found by detection (not the guide) carry no verdict.
    expect(cellsNoticeView(pageOf(inFrames({ ...guideCuts('loose'), by: 'detect' } as PanelCuts)), ON)).toBeNull();
  });

  it('loose names the tightest panel with Reframe, and is answered once that panel has a crop of its own', () => {
    const view = cellsNoticeView(pageOf(inFrames(guideCuts('loose', [0.9, 0.4, 0.8]))), ON);
    expect(view).toEqual({ kind: 'loose', panelId: 'pn_2', panelN: 2, text: 'Panel 2 is cropped tight.', action: 'Reframe' });
    expect(cellsNoticeView(pageOf(inFrames(guideCuts('loose', [0.9, 0.4, 0.8]), { panel: 2 })), ON)).toBeNull();
  });

  it("off says the page didn't follow its layout, shown as drawn and nothing more spent, with Keep and Redraw", () => {
    const off = pageOf((p) => ({ ...p, render: { ...p.render, cuts: guideCuts('off') } }) as Page);
    expect(cellsNoticeView(off, ON)).toEqual({
      kind: 'off',
      text: "Page 2 didn't follow its layout.",
      detail: "It's shown as drawn, and nothing more was spent.",
      keep: 'Keep it as drawn',
      redraw: 'Redraw to the layout'
    });
    // Made editable by hand since: the page has moved on.
    expect(cellsNoticeView(pageOf(inFrames(guideCuts('off'))), ON)).toBeNull();
  });

  it('Keep it as drawn clears the guide cuts on this drawing only (path-guarded, so Undo puts them back)', () => {
    const off = pageOf((p) => ({ ...p, render: { ...p.render, cuts: guideCuts('off') } }) as Page);
    expect(keepAsDrawnOps(off)).toEqual([{ op: 'page_cuts', pageId: 'pg_2', path: ASSET.path, cuts: null }]);
    expect(keepAsDrawnOps(pageOf((p) => ({ ...p, render: emptyRender() }) as Page))).toEqual([]);
  });
});

describe('the re-crop words', () => {
  it('a re-crop that keeps at least RECROP_KEEP of every panel fits the drawing; less needs a redraw', () => {
    expect(recropWord(1)).toBe('Fits the drawing');
    expect(recropWord(RECROP_KEEP)).toBe('Fits the drawing');
    expect(recropWord(RECROP_KEEP - 0.01)).toBe('Needs a redraw to fit');
    expect(recropWord(0)).toBe('Needs a redraw to fit');
  });
});

describe('the clip menu', () => {
  const clip = (page: Page, busy = false): ClipVM =>
    ({ key: page.id, kind: 'page', label: `Page ${page.n}`, page, status: 'ready', plate: false, drawn: true, busy, versions: 1, spentUsd: 0, savedUsd: 0, mismatch: null, continuity: false, ratio: 2 / 3, blocked: false }) as ClipVM;
  const opts = { redrawUsd: 0.04, coverUsd: 0.04, canMoveLeft: true, canMoveRight: true, canAddPage: true, pageCount: 3, price: () => '≈1% of your usage' };

  it('lists "Make panels editable" as Free, waiting with its reason while the page draws, and leaves it out when not given', () => {
    const page = pageOf();
    const item = clipMenuItems(clip(page), { ...opts, editable: makeEditableView(docOf(), page) }).find((i) => i.action === 'panels');
    expect(item).toMatchObject({ label: 'Make panels editable', meta: 'Free' });
    expect(item?.disabled).toBeFalsy();
    const drawing = pageOf((p) => ({ ...p, render: { ...p.render, status: 'rendering' } }) as Page);
    const waiting = clipMenuItems(clip(drawing, true), { ...opts, editable: makeEditableView(docOf(), drawing) }).find((i) => i.action === 'panels');
    expect(waiting).toMatchObject({ disabled: true, reason: "Page 2 is drawing — make its panels editable when it's done." });
    expect(clipMenuItems(clip(page), { ...opts, editable: null }).some((i) => i.action === 'panels')).toBe(false);
  });
});
