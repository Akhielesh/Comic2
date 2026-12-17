import { describe, it, expect } from 'vitest';
import { ARTIFACT_TYPES } from './artifacts/ChatArtifacts';
import { GALLERY_DEMO_TYPES } from './ComponentGallery';

// Enforces the project rule: every rich-output component the renderer can display
// MUST have a live demo in the ComponentGallery (Settings → Gallery tab). This is
// what guarantees a newly-added component/visual always shows up in the gallery —
// add a renderer without a gallery demo and this test fails.
describe('gallery covers every renderable artifact', () => {
  it('every artifact type the renderer supports has a gallery demo', () => {
    const missing = ARTIFACT_TYPES.filter((t) => !GALLERY_DEMO_TYPES.includes(t));
    expect(missing, `Add a demo to ComponentGallery for: ${missing.join(', ')}`).toEqual([]);
  });

  it('gallery demos only reference real, renderable artifact types', () => {
    const unknown = GALLERY_DEMO_TYPES.filter((t) => !ARTIFACT_TYPES.includes(t));
    expect(unknown, `Gallery references unknown artifact types: ${unknown.join(', ')}`).toEqual([]);
  });
});

// Comic Studio showcases that are not chat artifacts are lazy sections of the gallery, not GALLERY_DEMOS rows (those must
// be artifact types). fn-effects: the Effects showcase is one of them, and its own test (editor/assets/EffectsDrawer.test.tsx,
// "the gallery demo") holds that it shows every effect tile and sound word.
describe('gallery shows the effects showcase', () => {
  it('lazy-loads the Effects showcase (every tile of the Effects drawer)', async () => {
    const { readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const src = readFileSync(join(__dirname, 'ComponentGallery.tsx'), 'utf8');
    expect(src).toMatch(/React\.lazy\(\(\) => import\('\.\.\/comicstudio\/editor\/assets\/EffectsGallery'\)\)/);
    expect(src).toMatch(/<EffectsShowcase \/>/);
    const { EFFECT_TILES, SOUND_WORDS } = await import('../../shared/comic/assets/effects');
    expect(EFFECT_TILES.length + SOUND_WORDS.length).toBe(15);
  });
});

// VIS-1: the Panel sheet's showcase (planned, drawn and changed, big pictures) is a lazy section too; its own test
// (components/comicstudio/layout/direct/DirectPanel.test.tsx, "the gallery demo") holds what it shows.
describe('gallery shows the Panel sheet showcase', () => {
  it('lazy-loads the Direct showcase', async () => {
    const { readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const src = readFileSync(join(__dirname, 'ComponentGallery.tsx'), 'utf8');
    expect(src).toMatch(/React\.lazy\(\(\) => import\('\.\.\/comicstudio\/layout\/direct\/DirectGallery'\)\)/);
    expect(src).toMatch(/<DirectShowcase \/>/);
  });
});

// VIS-3: the Point and say showcase (pins, the composer's routes, kids, the tray, the sketch pad) is a lazy section too;
// its own test (components/comicstudio/layout/direct/PinComposer.test.tsx, "the gallery demo") holds what it shows.
describe('gallery shows the Point and say showcase', () => {
  it('lazy-loads the Pins showcase', async () => {
    const { readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const src = readFileSync(join(__dirname, 'ComponentGallery.tsx'), 'utf8');
    expect(src).toMatch(/React\.lazy\(\(\) => import\('\.\.\/comicstudio\/layout\/direct\/PinGallery'\)\)/);
    expect(src).toMatch(/<PinsShowcase \/>/);
  });
});

// VIS-4: the Show it with a drawing showcase (the pose figure, its big-picture variant, the People tab's pose ways, Draw it
// in Layout mode) is a lazy section too; components/comicstudio/layout/direct/PoseFigure.test.tsx holds what it shows.
describe('gallery shows the Show it with a drawing showcase', () => {
  it('lazy-loads the Pose showcase', async () => {
    const { readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const src = readFileSync(join(__dirname, 'ComponentGallery.tsx'), 'utf8');
    expect(src).toMatch(/React\.lazy\(\(\) => import\('\.\.\/comicstudio\/layout\/direct\/PoseGallery'\)\)/);
    expect(src).toMatch(/<PoseShowcase \/>/);
  });
});
