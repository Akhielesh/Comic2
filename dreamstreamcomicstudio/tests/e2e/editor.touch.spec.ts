// editor.touch.spec.ts (mobile.md §5.4/§10.4): balloons on touch, measured through real CDP touch
// events on Chromium. Tap selects without an edit; dragging a SELECTED balloon 60 px sends exactly one
// `balloon` op with pinned:true and Δx ≈ 60/pageWidth (±2 %); dragging an unselected balloon without a
// hold does nothing (the page pans instead); hold 250 ms + drag moves it; a two-finger pinch zooms the
// page (data-zoom ≈ 2) and a drag at 2× is zoom-proof (Δx ≈ 30/pageWidth); a second finger mid-drag
// cancels with NO op; a 500 ms long-press opens the context sheet. One behaviour per test, so a known
// failure (allowlist.json knownTestFailures) never hides a regression in its neighbours.
//
// Layout mode on touch (LAY-3; docs/features/pro-edit.md § Layout mode), over the `layout-mode` app scene: the line
// between pictures and the chosen panel's corners are at least 44 px (56 px for kids); dragging a line 40 px sends
// exactly ONE patch and never pans the page; a corner drag sends one patch; a tap on a panel picks it without an edit;
// on a phone in portrait the bar docks under the page, inside the viewport, above the safe area.

import { test, expect } from './helpers/harness';
import { Touch, type Pt } from './helpers/touch';

type BalloonOp = { op: string; pageId: string; lineId: string; patch: { x?: number; y?: number; pinned?: boolean } };

const balloonOps = (ops: Array<{ kind: string; payload?: unknown }>): BalloonOp[] =>
  ops
    .filter((o) => o.kind === 'patch')
    .flatMap((o) => ((o.payload as { ops?: BalloonOp[] })?.ops || []).filter((x) => x.op === 'balloon'));

const center = (b: { x: number; y: number; width: number; height: number }): Pt => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 });

test.describe('balloons on touch', () => {
  test.beforeEach(async ({ device }) => {
    test.skip(!device.hasTouch, 'touch devices only');
  });

  test('tap selects, a selected drag moves once with pinned:true, an unselected drag does not', async ({ qa, page }) => {
    const touch = new Touch(page);
    test.skip(!(await touch.supported()), 'multi-touch needs Chromium (CDP)');
    await qa.open({ surface: 'editor', fixture: 'heist-12p', page: 1 });
    const dialog = page.getByRole('dialog', { name: /page 1 editor/i });
    await expect(dialog).toBeVisible();
    const pageBox = await dialog.locator('[data-testid="comic-page"]').first().boundingBox();
    const hits = dialog.locator('[data-testid="balloon-hit"]');
    expect(await hits.count(), 'the drawn page has editable balloons').toBeGreaterThan(1);
    const first = (await hits.nth(0).boundingBox())!;
    const lineId = (await hits.nth(0).getAttribute('data-line-id'))!;
    await qa.clearOps();

    await touch.tap(center(first));
    await qa.settle(200);
    let ops = await qa.ops();
    expect(balloonOps(ops), 'a tap never edits').toHaveLength(0);
    const selected = ops.some((o) => o.kind === 'selection' && JSON.stringify(o.payload || '').includes(lineId)) || (await dialog.locator('rect[data-selection]').count()) > 0;
    expect(selected, 'a tap selects the balloon').toBe(true);
    // mobile.md §10.4: the layout assertions hold at this step too — the selected balloon's tail and
    // width handles (role=slider) keep 44 px targets at zoom 1, nothing hover-only, nothing in the insets.
    await qa.check('editor', 'touch-selected', { checks: ['overflow', 'offscreen', 'popover', 'editor-aside', 'hit-target', 'hover-only', 'safe-area'] });

    await qa.clearOps();
    const beforeX = await page.evaluate((id) => window.__qaDoc?.()?.pages[0]?.balloons.find((b) => b.lineId === id)?.x ?? null, lineId);
    const from = center(first);
    await touch.drag(from, { x: from.x + 60, y: from.y }, { steps: 10 });
    await qa.settle(300);
    ops = await qa.ops();
    const moved = balloonOps(ops);
    expect(moved, 'exactly one balloon op for one drag').toHaveLength(1);
    expect(moved[0].lineId).toBe(lineId);
    expect(moved[0].patch.pinned, 'a user drag pins the balloon').toBe(true);
    if (pageBox && beforeX !== null && typeof moved[0].patch.x === 'number') {
      // Δx in page fractions ≈ 60 / page width (± 2 % of the page), unless clamped at the right edge.
      const dx = moved[0].patch.x - beforeX;
      if (moved[0].patch.x < 0.98) expect(Math.abs(dx - 60 / pageBox.width)).toBeLessThanOrEqual(0.02);
    }

    // An UNSELECTED balloon dragged without a hold: no op (the page pans or nothing happens).
    // Deselect first (tap empty paper below the art), then use the balloon farthest from the first one
    // so no selection handle sits under the finger.
    if (pageBox) await touch.tap({ x: pageBox.x + pageBox.width / 2, y: Math.min(pageBox.y + pageBox.height + 12, (page.viewportSize()?.height || 800) - 4) });
    await qa.settle(200);
    const count = await hits.count();
    let far = 1;
    let best = -1;
    for (let i = 1; i < count; i++) {
      const bb = await hits.nth(i).boundingBox();
      if (!bb) continue;
      const d = Math.hypot(center(bb).x - center(first).x, center(bb).y - center(first).y);
      if (d > best) {
        best = d;
        far = i;
      }
    }
    await qa.clearOps();
    const second = (await hits.nth(far).boundingBox())!;
    const s = center(second);
    await touch.drag(s, { x: s.x + 60, y: s.y + 10 }, { steps: 8 });
    await qa.settle(300);
    expect(balloonOps(await qa.ops()), 'an unselected quick drag never moves a balloon').toHaveLength(0);
  });

  test('an unselected balloon lifts after a 250 ms hold, then drags', async ({ qa, page }) => {
    const touch = new Touch(page);
    test.skip(!(await touch.supported()), 'multi-touch needs Chromium (CDP)');
    await qa.open({ surface: 'editor', fixture: 'heist-12p', page: 1 });
    const dialog = page.getByRole('dialog', { name: /page 1 editor/i });
    const hits = dialog.locator('[data-testid="balloon-hit"]');
    const b = (await hits.nth(1).boundingBox())!;
    await qa.clearOps();
    await touch.drag(center(b), { x: center(b).x + 60, y: center(b).y }, { holdMs: 300, steps: 8 });
    await qa.settle(300);
    const ops = await qa.ops();
    expect(balloonOps(ops).length, `hold + drag moves the balloon (ops: ${ops.map((o) => o.kind).join(',') || 'none'})`).toBeGreaterThanOrEqual(1);
  });

  test('drag distance maps to page fractions (zoom-proof)', async ({ qa, page }) => {
    const touch = new Touch(page);
    test.skip(!(await touch.supported()), 'multi-touch needs Chromium (CDP)');
    await qa.open({ surface: 'editor', fixture: 'heist-12p', page: 1 });
    const dialog = page.getByRole('dialog', { name: /page 1 editor/i });
    const pageEl = dialog.locator('[data-testid="comic-page"]').first();
    const pageBox = (await pageEl.boundingBox())!;
    const hit = dialog.locator('[data-testid="balloon-hit"]').first();
    const lineId = (await hit.getAttribute('data-line-id'))!;
    const same = dialog.locator(`[data-testid="balloon-hit"][data-line-id="${lineId}"]`).first();
    // Measured against the page itself, so a dialog that scrolls during the gesture cannot fake a move.
    const offsetX = async () => {
      const [bb, pb] = await Promise.all([same.boundingBox(), pageEl.boundingBox()]);
      return bb && pb ? bb.x - pb.x : 0;
    };
    const startX = await offsetX();
    const b = (await hit.boundingBox())!;
    await touch.tap(center(b));
    await qa.settle(150);
    await qa.clearOps();
    await touch.drag(center(b), { x: center(b).x + 60, y: center(b).y }, { steps: 12 });
    await qa.settle(300);
    const moved = balloonOps(await qa.ops());
    expect(moved).toHaveLength(1);
    const endX = await offsetX();
    // The balloon followed the finger by ~60 CSS px (± 2 % of the page width), unless it was clamped at the edge.
    const delta = endX - startX;
    const clampedAtEdge = endX + b.width >= pageBox.width - 2;
    if (!clampedAtEdge) expect(Math.abs(delta - 60), `moved ${Math.round(delta)} px for a 60 px drag`).toBeLessThanOrEqual(0.02 * pageBox.width + 1);
  });

  test('a two-finger pinch zooms the page (TouchCanvas)', async ({ qa, page }) => {
    const touch = new Touch(page);
    test.skip(!(await touch.supported()), 'multi-touch needs Chromium (CDP)');
    await qa.open({ surface: 'editor', fixture: 'heist-12p', page: 1 });
    const dialog = page.getByRole('dialog', { name: /page 1 editor/i });
    const pageBox = (await dialog.locator('[data-testid="comic-page"]').first().boundingBox())!;
    const mid = { x: pageBox.x + pageBox.width / 2, y: pageBox.y + pageBox.height * 0.55 };
    await touch.pinch(mid, 80, 160);
    await qa.settle(300);
    const zoom = await page.evaluate(() => Number(document.querySelector('[data-zoom]')?.getAttribute('data-zoom') || '1'));
    expect(zoom, 'two-finger pinch 2× zooms the page').toBeGreaterThan(1.6);
  });

  test('a second finger mid-drag cancels the drag with no op', async ({ qa, page }) => {
    const touch = new Touch(page);
    test.skip(!(await touch.supported()), 'multi-touch needs Chromium (CDP)');
    await qa.open({ surface: 'editor', fixture: 'heist-12p', page: 1 });
    const hit = page.locator('[data-testid="balloon-hit"]').first();
    const b = (await hit.boundingBox())!;
    await touch.tap(center(b));
    await qa.settle(150);
    await qa.clearOps();
    await touch.dragThenSecondFinger(center(b), { x: center(b).x + 30, y: center(b).y }, { x: center(b).x - 80, y: center(b).y + 80 });
    await qa.settle(300);
    expect(balloonOps(await qa.ops()), 'a second finger cancels the drag with no op').toHaveLength(0);
  });

  test('a 500 ms long-press selects the balloon and never edits', async ({ qa, page }) => {
    const touch = new Touch(page);
    test.skip(!(await touch.supported()), 'multi-touch needs Chromium (CDP)');
    await qa.open({ surface: 'editor', fixture: 'heist-12p', page: 1 });
    const hit = page.locator('[data-testid="balloon-hit"]').first();
    await expect(hit, 'nothing is selected before the press').toHaveAttribute('aria-pressed', 'false');
    const b = (await hit.boundingBox())!;
    await qa.clearOps();
    await touch.longPress(center(b), 520);
    await qa.settle(300);
    await expect(hit, 'the long-pressed balloon is selected').toHaveAttribute('aria-pressed', 'true');
    expect(balloonOps(await qa.ops()), 'a long-press never edits').toHaveLength(0);
  });

  test('a 500 ms long-press surfaces the balloon actions (Duplicate, Delete)', async ({ qa, page }) => {
    // mobile.md §5.5: the balloon's actions behind a long-press. Today they arrive in the lettering
    // inspector layer ("Lettering"), which BalloonLayer opens by selecting on long-press/contextmenu; the
    // ContextMenuSheet list (Edit text · Style… · Duplicate · Bring to front · Lock · Reset · Delete) is
    // P2-EDITOR's. Either way a NEW layer (not the editor dialog itself) must carry the actions.
    const touch = new Touch(page);
    test.skip(!(await touch.supported()), 'multi-touch needs Chromium (CDP)');
    await qa.open({ surface: 'editor', fixture: 'heist-12p', page: 1 });
    const hit = page.locator('[data-testid="balloon-hit"]').first();
    const b = (await hit.boundingBox())!;
    const layers = page.locator('[role="menu"]:visible, [role="dialog"]:visible').filter({ hasNot: page.locator('[data-testid="balloon-hit"]') });
    const withActions = layers
      .filter({ has: page.getByRole('menuitem', { name: /duplicate/i }).or(page.getByRole('button', { name: /^duplicate/i })) })
      .filter({ has: page.getByRole('menuitem', { name: /delete/i }).or(page.getByRole('button', { name: /^delete/i })) });
    expect(await withActions.count(), 'no action layer before the press').toBe(0);
    await touch.longPress(center(b), 520);
    await qa.settle(350);
    expect(await withActions.count(), 'a layer with the balloon actions (Duplicate, Delete) opened').toBeGreaterThan(0);
    expect(balloonOps(await qa.ops()), 'a long-press never edits').toHaveLength(0);
  });

  test('after a 2× pinch a 60 px drag moves the balloon 30 px of page (zoom-proof)', async ({ qa, page }) => {
    const touch = new Touch(page);
    test.skip(!(await touch.supported()), 'multi-touch needs Chromium (CDP)');
    await qa.open({ surface: 'editor', fixture: 'heist-12p', page: 1 });
    const dialog = page.getByRole('dialog', { name: /page 1 editor/i });
    const pageBox0 = (await dialog.locator('[data-testid="comic-page"]').first().boundingBox())!;
    await touch.pinch({ x: pageBox0.x + pageBox0.width / 2, y: pageBox0.y + pageBox0.height * 0.55 }, 80, 160);
    await qa.settle(300);
    const zoom = await page.evaluate(() => Number(document.querySelector('[data-zoom]')?.getAttribute('data-zoom') || '1'));
    expect(zoom, 'the page zoomed').toBeGreaterThan(1.6);
    // At 2× about the page's middle the page's top and bottom balloons are off the stage (a tap there lands on the
    // header or the toolbar): drag one that is ON the zoomed stage, the one nearest the pinch — with a stored position
    // (so the op's x can be compared with where it was) and room for 30 px of page to its right inside the page's safe
    // area (a balloon at the edge is clamped there, which is not what this measures).
    const area = (await dialog.locator('[data-testid="editor-canvas-area"]').boundingBox())!;
    const hits = dialog.locator('[data-testid="balloon-hit"]');
    const mid = { x: pageBox0.x + pageBox0.width / 2, y: pageBox0.y + pageBox0.height * 0.55 };
    const stored = await page.evaluate(() => (window.__qaDoc?.()?.pages[0]?.balloons ?? []).map((x) => ({ id: x.lineId, x: x.x, w: x.w })));
    const roomy = new Set(stored.filter((x) => typeof x.x === 'number' && x.x + (x.w ?? 0.4) + 30 / pageBox0.width <= 0.95).map((x) => x.id));
    let pick = -1;
    let best = Infinity;
    for (let i = 0; i < (await hits.count()); i++) {
      const bb = await hits.nth(i).boundingBox();
      if (!bb || !roomy.has((await hits.nth(i).getAttribute('data-line-id')) ?? '')) continue;
      const c = center(bb);
      if (c.x < area.x + 24 || c.x + 60 > area.x + area.width - 24 || c.y < area.y + 24 || c.y > area.y + area.height - 24) continue;
      const d = Math.hypot(c.x - mid.x, c.y - mid.y);
      if (d < best) {
        best = d;
        pick = i;
      }
    }
    expect(pick, 'a balloon shows on the zoomed stage').toBeGreaterThanOrEqual(0);
    const hit = hits.nth(pick);
    const lineId = (await hit.getAttribute('data-line-id'))!;
    const b = (await hit.boundingBox())!;
    await touch.tap(center(b));
    await qa.settle(150);
    const beforeX = await page.evaluate((id) => window.__qaDoc?.()?.pages[0]?.balloons.find((x) => x.lineId === id)?.x ?? null, lineId);
    await qa.clearOps();
    await touch.drag(center(b), { x: center(b).x + 60, y: center(b).y }, { steps: 12 });
    await qa.settle(300);
    const moved = balloonOps(await qa.ops());
    expect(moved, 'one balloon op').toHaveLength(1);
    expect(beforeX, 'the balloon has a stored position').not.toBeNull();
    // 60 screen px at 2× is 30 px of the UNZOOMED page.
    if (typeof moved[0].patch.x === 'number' && beforeX !== null) expect(Math.abs(moved[0].patch.x - beforeX - 30 / pageBox0.width)).toBeLessThanOrEqual(0.02);
  });
});

type LayoutPatch = { op: string; pageId?: string; panelId?: string };
const layoutPatches = (ops: Array<{ kind: string; payload?: unknown }>): LayoutPatch[][] =>
  ops.filter((o) => o.kind === 'patch').map((o) => ((o.payload as { ops?: LayoutPatch[] })?.ops || []));

test.describe('Layout mode on touch', () => {
  test.beforeEach(async ({ device }) => {
    test.skip(!device.hasTouch, 'touch devices only');
  });

  test('the handles are big enough to grab: 44 px, 56 px for kids', async ({ qa, page }) => {
    await qa.open({ surface: 'app', scene: 'layout-mode' });
    const sliders = page.getByRole('slider');
    expect(await sliders.count(), 'the lines between pictures are sliders').toBeGreaterThan(0);
    for (const loc of [sliders.first(), page.getByTestId('layout-corner').first(), page.getByTestId('layout-frame-button').first()]) {
      const b = (await loc.boundingBox())!;
      expect(Math.min(b.width, b.height), 'a 44 px target').toBeGreaterThanOrEqual(44);
    }
    await qa.open({ surface: 'app', scene: 'layout-mode', kids: '1' });
    const kid = (await page.getByRole('slider').first().boundingBox())!;
    expect(Math.min(kid.width, kid.height), 'a 56 px target for kids').toBeGreaterThanOrEqual(56);
  });

  test('dragging a line 40 px sends one patch and never pans the page', async ({ qa, page }) => {
    const touch = new Touch(page);
    test.skip(!(await touch.supported()), 'one-finger drags through CDP need Chromium');
    await qa.open({ surface: 'app', scene: 'layout-mode' });
    const line = page.locator('[role="slider"][aria-orientation="vertical"]').first();
    const before = (await line.getAttribute('aria-valuenow')) ?? '';
    const b = (await line.boundingBox())!;
    const scrollY0 = await page.evaluate(() => window.scrollY);
    await qa.clearOps();
    await touch.drag(center(b), { x: center(b).x, y: center(b).y - 40 }, { steps: 10 });
    await qa.settle(300);
    const sent = layoutPatches(await qa.ops());
    expect(sent, 'exactly one patch for one drag').toHaveLength(1);
    expect(sent[0].some((op) => op.op === 'page_frames'), 'the drag moved the frames beside the line').toBe(true);
    expect(await line.getAttribute('aria-valuenow'), 'the line moved').not.toBe(before);
    expect(await page.evaluate(() => window.scrollY), 'the page did not pan under the drag').toBe(scrollY0);
    await expect(page.getByRole('button', { name: /Undo/ })).toBeVisible();
  });

  test('a corner drag resizes the chosen panel with one patch; a tap on a panel picks it, no edit', async ({ qa, page }) => {
    const touch = new Touch(page);
    test.skip(!(await touch.supported()), 'one-finger drags through CDP need Chromium');
    await qa.open({ surface: 'app', scene: 'layout-mode' });
    const corner = page.locator('[data-testid="layout-corner"][data-handle="ne"]');
    const c = (await corner.boundingBox())!;
    await qa.clearOps();
    await touch.drag(center(c), { x: center(c).x - 30, y: center(c).y + 30 }, { steps: 10 });
    await qa.settle(300);
    expect(layoutPatches(await qa.ops()), 'one patch for one corner drag').toHaveLength(1);

    await qa.clearOps();
    const first = page.locator('[data-testid="layout-frame"]').first();
    const f = (await first.boundingBox())!;
    await touch.tap({ x: f.x + f.width * 0.7, y: f.y + f.height * 0.6 });
    await qa.settle(200);
    expect(layoutPatches(await qa.ops()), 'a tap never edits').toHaveLength(0);
    await expect(page.locator('[data-testid="layout-frame-button"][aria-pressed="true"]').first()).toHaveAttribute('aria-label', /^Panel 1, /);
  });

  test('on a phone in portrait the bar docks under the page, inside the viewport', async ({ qa, page, device }) => {
    test.skip(device.viewport.width >= 600 || device.viewport.width > device.viewport.height, 'phones in portrait');
    await qa.open({ surface: 'app', scene: 'layout-mode' });
    const bar = page.getByTestId('layout-bar');
    await expect(bar).toHaveAttribute('data-presentation', 'dock');
    await bar.scrollIntoViewIfNeeded();
    const b = (await bar.boundingBox())!;
    const vh = page.viewportSize()?.height ?? 0;
    expect(b.y + b.height, 'the bar ends inside the viewport').toBeLessThanOrEqual(vh);
    await qa.check('app', 'layout-mode-dock', { checks: ['overflow', 'offscreen', 'hit-target', 'hover-only', 'safe-area'] });
  });
});
