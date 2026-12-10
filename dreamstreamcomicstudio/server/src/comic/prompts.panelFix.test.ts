// Fix one panel (docs/features/pro-edit.md § Fix one panel): what compilePanelFix sends. The 'panel' job (the comic's
// model one resolution step down), Image 1 the panel's crop (`__panel__`), Image 2 the whole page (`__page__`), the
// marked area next, then the panel's own cast sheets and — when the person's drawings lead — the best drawing, exactly
// as an edit carries it. Synthetic docs only (no person's drawing, no name of a real person, no age).
import { describe, expect, it } from 'vitest';
import { asset, harbourComic, readyRender } from '../../../shared/comic/__fixtures__/consistencyBooks.js';
import type { ComicDoc, RefAsset } from '../../../shared/comic/doc.js';
import { resolveImageJob } from '../../../shared/comic/models.js';
import { PAGE_REFERENCE_PATH, PANEL_REFERENCE_PATH, REGION_REFERENCE_PATH, compileEdit, compilePanelFix } from './prompts.js';

const MODEL = 'nano-banana-2.1';
/** Panel 2 of page 1: the bottom-left half, and its crop with 4% context clipped at the page edge. */
const BOX = { x: 0, y: 0.5, w: 0.5, h: 0.5 };
const CROP = { x: 0, y: 0.46, w: 0.54, h: 0.54 };

const drawnComic = (mutate?: (doc: ComicDoc) => void): ComicDoc =>
  harbourComic((d) => {
    d.imageModel = { modelId: MODEL, lockedAt: 1, origin: 'first_render' };
    d.pages = d.pages.map((p) => ({ ...p, render: readyRender(`u/o/h/p${p.n}.webp`) }));
    mutate?.(d);
  });

const fix = (doc: ComicDoc, args: Partial<Parameters<typeof compilePanelFix>[2]> = {}) =>
  compilePanelFix(doc, doc.pages[0], { panelN: 2, mode: 'fix', instruction: 'Fix the hands', panelBox: BOX, panelCrop: CROP, ...args });

describe('compilePanelFix', () => {
  it("prices and draws as the 'panel' job on the locked model, at the crop's shape", () => {
    const doc = drawnComic();
    const job = fix(doc);
    const panel = resolveImageJob('panel', doc.settings.quality, doc.settings.imageModelOverride, doc.imageModel);
    expect(job.spec.id).toBe(MODEL);
    expect(job.resolution).toBe(panel.resolution);
    // An edit of the same page is the 'edit' job: the panel job is its own (one step down where the model has one).
    const edit = resolveImageJob('edit', doc.settings.quality, doc.settings.imageModelOverride, doc.imageModel);
    expect(compileEdit(doc, doc.pages[0], { instruction: 'Fix the hands', hasRegion: false }).resolution).toBe(edit.resolution);
    // 1024×1536 page, crop 0.54×0.54 ⇒ 553×829: 2:3.
    expect(job.aspect).toBe('2:3');
  });

  it('Image 1 the crop, Image 2 the page, then only the panel’s own cast sheets; the bounded words name the panel inside the crop', () => {
    const job = fix(drawnComic());
    expect(job.references.slice(0, 2)).toEqual([
      expect.objectContaining({ label: 'PANEL TO FIX', path: PANEL_REFERENCE_PATH }),
      expect.objectContaining({ label: 'CURRENT PAGE', path: PAGE_REFERENCE_PATH })
    ]);
    const paths = job.references.map((r) => r.path);
    // Panel 2 of page 1 shows Meera and the guard (no sheet); Ravi is not in it.
    expect(paths).toContain('u/o/h/meera.webp');
    expect(paths).not.toContain('u/o/h/ravi.webp');
    expect(paths).not.toContain('u/o/h/p1.webp');
    const lines = job.prompt.split('\n');
    expect(lines[0]).toBe('Edit Image 1, a bounded comic panel crop. Change only this: Fix the hands.');
    expect(job.prompt).toContain('Only change panel 2 inside Image 1: left 0%, top 7%, right 93%, bottom 100%.');
    expect(job.prompt).toContain('Output only the complete Image 1 crop at the same framing; never output the full page or add panels.');
  });

  it("'redraw' draws the same moment again; without words it asks for it drawn better and true to the sheets", () => {
    const bare = fix(drawnComic(), { mode: 'redraw', instruction: undefined });
    expect(bare.prompt.split('\n')[0]).toMatch(/^Draw panel 2 in Image 1, a bounded comic panel crop, again as a new take of the same moment: the same characters, place and action, drawn better and true to their sheets\.$/i);
    const steered = fix(drawnComic(), { mode: 'redraw', instruction: 'A closer shot of Meera' });
    expect(steered.prompt.split('\n')[0]).toBe('Draw panel 2 in Image 1, a bounded comic panel crop, again as a new take of the same moment: A closer shot of Meera.');
    expect(steered.references[0].path).toBe(PANEL_REFERENCE_PATH);
  });

  it("'fix' without words is refused (nothing is compiled, nothing is sent)", () => {
    expect(() => fix(drawnComic(), { instruction: '   ' })).toThrow(/Say what to fix in panel 2\./);
    expect(() => fix(drawnComic(), { instruction: undefined })).toThrow(/Say what to fix in panel 2\./);
  });

  it('a marked area inside the panel is outlined on the page (Image 3), never on the crop', () => {
    const job = fix(drawnComic(), { hasRegion: true });
    expect(job.references.slice(0, 3).map((r) => r.path)).toEqual([PANEL_REFERENCE_PATH, PAGE_REFERENCE_PATH, REGION_REFERENCE_PATH]);
    expect(job.prompt).toContain('The area to change is outlined in red in Image 3 (in panel 2).');
  });

  it('when the person’s drawings lead, the best drawing rides last (sampleSet), as on every edit', () => {
    const drawing = (path: string, extra: Partial<RefAsset> = {}): RefAsset => ({ ...asset(path), source: 'upload', photo: false, ...extra });
    const led = drawnComic((d) => {
      d.style = { ...d.style, spec: '', presetId: undefined, lead: 'samples', strength: 'exact', refs: [drawing('u/o/s/d1.png'), drawing('u/o/s/d2.png', { best: true })] };
    });
    const job = fix(led, { styleSamples: true });
    expect(job.references.at(-1)).toMatchObject({ path: 'u/o/s/d2.png', sample: true });
    expect(job.references.slice(0, 2).map((r) => r.path)).toEqual([PANEL_REFERENCE_PATH, PAGE_REFERENCE_PATH]);
    // Not led (or the flag off): no drawing rides.
    expect(fix(led).references.some((r) => r.sample)).toBe(false);
  });
});
