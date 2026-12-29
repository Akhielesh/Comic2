// Layout smoke (visualqa.md §7): the per-PR regression check, a few minutes on Chromium at
// 360×740, 768×1024, 1024×768, 1280×800 and 1440×900 (light), and under the page-level Atlas skin
// (smoke-360x740-atlas) and the OS dark scheme (smoke-1440x900-dark). Runs the stress fixture through the scenes that
// broke in the v4 audit: conversation (top/bottom) with the gate, story, cast, pages, read, the page
// editor (drawn + planned), composer sheets, header sheets, settings and the public reader.
// Asserts: no page overflow / offscreen / popover / spill; no visible collisions; no clipped inputs or
// un-re-measured textareas; balloons inside the page and not colliding; the editor aside inside its
// dialog; the phone board ≥ 45 % of the height; one <main>. Known failures live in allowlist.json.
//
// Composer (fx-composer), `@composer`: idle, queued, the error banner and the phone "Ask the Director" sheet (opened from the
// Director Dock since dr-dock) with `clip`
// added, every composer control whole on screen (44 px on touch), and a mouse wheel reaching every option chip — on the
// smoke viewports and smoke-320x568 (devices.ts smokeTags).
//
// App scenes (DS-1b; master plan §1.4), `@app`: every scene in qa/app/scenes, discovered at RUNTIME from the
// harness (`?surface=app` publishes window.__QA_APP_SCENES__; no list here), in light and dark, on every project
// that runs this spec — the smoke viewports 360/768/1024/1280/1440 and devices.ts APP_SMOKE_DEVICES:
// smoke-360x740-atlas (page-level Atlas skin), smoke-1440x900-dark (OS dark scheme; dark only), and the app-only
// smoke-320x640 (WCAG reflow), smoke-320x568, smoke-fold5-dual, smoke-852x393 (the redesign plan's M2 matrix,
// devices.ts APP_SCENE_MATRIX) and motion-on (prefers-reduced-motion: no-preference). On phones the page's
// <main> keeps ≥ 45 % of the height (phone-content).
// Each scene and the index: no horizontal overflow (page scroll width, nothing offscreen), exactly one <main>,
// at most one spark fill (Button `create`) in the viewport except on the ds-gallery specimens (CL-0 #5),
// coarse-pointer controls ≥ 44 px where the project emulates touch (on every screen of the page, not only the
// first), no legacy kit class in the rendered DOM, no duplicate id, axe serious/critical triaged against
// allowlist.json (the a11y helper), no console errors, and under reduced motion no animation or transition
// started at all (recorded from the first frame) and none in effect (with motion on, the entrances finish first).
// A scene that crashes fails on its own; the scenes after it are still measured.
//
// Colour budget (CL-6), `@colour`: the share of the interface in strong colour (OKLCH chroma > 0.10)
// on the real screen, every picture hidden, read from tests/e2e/baselines/colourFloors.json: working views (the board,
// the editor, the conversation) stay at or under the 6 % ceiling; each floor (landing 4 %, Library 3 %, empty screens
// 2 %, board 1 %, model picker 1 %) is measured and reported, and FAILS only when its entry says enforce:true.
//
// Pro Edit scenes (PE-SHELL (c)), `@pro`: every scene in qa/pro, discovered at RUNTIME the same way
// (`?surface=pro` publishes window.__QA_PRO_SCENES__), measured with the app scenes' assertions.

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { test, expect, type QaHarness, type QaQuery } from './helpers/harness';
import { deviceByName, type ComicDevice } from './devices';
import { setSafeAreas } from './helpers/safeArea';
import { closeKeyboard, openKeyboard } from './helpers/keyboard';
import type { CheckId } from './helpers/allowlist';
import { markConversationScroller, openComposerOptions, openMoreMenu, openQuality, openSettings, openSpend, closeTopLayer, scrollEditorTools } from './helpers/scenes';
import { SHORT_PHONE_PX } from '../../components/comicstudio/conversation/composerFit';

const SMOKE_CHECKS: CheckId[] = [
  'overflow',
  'offscreen',
  'popover',
  'spill',
  'collision',
  'input-clip',
  'textarea-clip',
  'balloon-outside',
  'balloon-collision',
  'editor-aside',
  'editor-inspector',
  'phone-content',
  'landmarks'
];

const opts = { checks: SMOKE_CHECKS };

test.describe('layout smoke @smoke', () => {
  test('conversation: bottom, top and the open gate', async ({ qa, page }) => {
    await qa.open({ surface: 'studio', fixture: 'stress', state: 'failed-send' });
    await qa.check('studio', 'conversation-bottom', opts);
    const scroller = await markConversationScroller(page);
    if (scroller) {
      await qa.scroll(scroller, 'top');
      await qa.check('studio', 'conversation-top', opts);
    }
    // The stress fixture always carries the open spend gate (qaFixtures: "Draw all twenty pages…").
    const gate = page.getByText(/Draw all twenty pages/i).first();
    await expect(gate, 'the stress fixture shows its open gate').toBeAttached();
    await gate.scrollIntoViewIfNeeded().catch(() => undefined);
    await qa.settle(250);
    await qa.check('studio', 'conversation-gate', opts);
  });

  test('streaming reply', async ({ qa }) => {
    await qa.open({ surface: 'studio', fixture: 'stress', state: 'streaming' });
    await qa.check('studio', 'streaming', opts);
  });

  for (const tab of ['story', 'cast', 'style', 'pages'] as const) {
    test(`board: ${tab}`, async ({ qa }) => {
      await qa.open({ surface: 'studio', fixture: 'stress', tab });
      await qa.toBoard();
      await qa.check('board', `${tab}-top`, opts);
      await qa.scroll('#board-panel', 'bottom');
      await qa.check('board', `${tab}-bottom`, opts);
    });
  }

  // ux-studio-media-group-header-target: Board › Assets group headers ("PAGE 1 2", "MAYA SHEET 2") were 24 px rows whose
  // 44 px ::after zone reached under the thumbnails; the grid comes later in the DOM, so the probe 21 px below the
  // header's centre landed on an image at 320, 360 and 390. Each header must own all eight probes, at the top of the
  // tab and at its bottom, and the whole board must pass the hit-target scan.
  test('board: Assets group headers are 44 px touch targets at 320, 360 and 390', async ({ qa, page, device }) => {
    test.skip(!device.coarse, 'coarse pointers only: the 44 px probe is a touch rule');
    for (const [width, height] of [
      [320, 568],
      [360, 740],
      [390, 844]
    ] as const) {
      await page.setViewportSize({ width, height });
      await qa.open({ surface: 'studio', fixture: 'heist-12p', tab: 'media' });
      await qa.toBoard();
      const headers = page.locator('#board-panel section > h3 > button[aria-expanded]');
      await expect(headers.first(), `${width}: the Assets tab lists its groups`).toBeVisible();
      for (const where of ['top', 'bottom'] as const) {
        if (where === 'bottom') await qa.scroll('#board-panel', 'bottom');
        const misses = await headers.evaluateAll((els) => {
          const out: string[] = [];
          for (const el of els) {
            const r = el.getBoundingClientRect();
            const label = (el.textContent || '').replace(/\s+/g, ' ').trim();
            if (r.height < 44) out.push(`${label}: ${Math.round(r.width)}x${Math.round(r.height)}`);
            const cx = r.left + r.width / 2;
            const cy = r.top + r.height / 2;
            // Only a header fully on screen, fully inside the board's scroller (one half scrolled under the Book dock or
            // the tab bar is scrolled into view first, as the detector rules) and on top at its centre is probed.
            if (r.top < 0 || r.bottom > window.innerHeight) continue;
            const scroller = el.closest('#board-panel')?.getBoundingClientRect();
            if (scroller && (r.top + r.height / 2 - 22 < scroller.top - 1 || r.top + r.height / 2 + 22 > scroller.bottom + 1)) continue;
            const centre = document.elementFromPoint(cx, cy);
            if (!centre || !(centre === el || el.contains(centre))) continue;
            for (const [dx, dy] of [[-21, 0], [21, 0], [0, -21], [0, 21], [-15, -15], [15, -15], [-15, 15], [15, 15]]) {
              const x = cx + dx;
              const y = cy + dy;
              if (x < 0 || y < 0 || x >= document.documentElement.clientWidth || y >= window.innerHeight) continue;
              const hit = document.elementFromPoint(x, y);
              if (!hit || !(hit === el || el.contains(hit))) {
                out.push(`${label}: probe (${dx},${dy}) → ${hit ? hit.tagName.toLowerCase() : 'nothing'}`);
                break;
              }
            }
          }
          return out;
        });
        expect(misses, `${width}x${height} ${where}: every Assets group header owns its 44 px`).toEqual([]);
        await qa.check('board', `media-${where}-${width}`, { checks: ['hit-target'] });
      }
    }
  });

  // ux-studio-story-tab-unbounded-width: at 2560x1440 the Story board is about 1500 px wide and every card ran edge to
  // edge (Genre, Tone and Audience 500 px apart). The cards stop at 60rem, left-aligned, and the Brief takes two columns
  // (the words, then Genre · Tone · Audience and the rating beside them) once it is wide enough. Desktop sizes, once.
  test('board: the Story cards keep a readable width at 1920 and 2560', async ({ qa, page }, testInfo) => {
    test.skip(testInfo.project.name !== 'smoke-1440x900', 'set desktop viewports; once');
    for (const [width, height] of [
      [1920, 1080],
      [2560, 1440]
    ] as const) {
      await page.setViewportSize({ width, height });
      await qa.open({ surface: 'studio', fixture: 'heist-12p', tab: 'story' });
      const story = page.locator('#board-panel [data-story-board]');
      await expect(story, `${width}: the Story board renders`).toBeVisible();
      const sizes = await story.evaluate((root) => ({
        root: root.getBoundingClientRect().width,
        board: root.parentElement?.getBoundingClientRect().width ?? 0,
        cards: Array.from(root.children).map((c) => Math.round(c.getBoundingClientRect().width)),
        rootLeft: root.getBoundingClientRect().left,
        boardLeft: root.parentElement?.getBoundingClientRect().left ?? 0
      }));
      expect(sizes.board, `${width}: the board is wider than the cap, so the cap is what is measured`).toBeGreaterThan(960);
      expect(sizes.root, `${width}: the Story board stops at 60rem`).toBeLessThanOrEqual(960.5);
      expect(Math.abs(sizes.rootLeft - sizes.boardLeft), `${width}: left-aligned in the board`).toBeLessThanOrEqual(1);
      for (const w of sizes.cards) expect(w, `${width}: a Story card`).toBeLessThanOrEqual(920.5);
      await expect(page.locator('#board-panel [data-brief-layout]'), `${width}: the Brief is two columns`).toHaveAttribute('data-brief-layout', 'two-column');
      await qa.check('board', `story-${width}`, opts);
    }
  });

  test('board: read', async ({ qa }) => {
    await qa.open({ surface: 'studio', fixture: 'stress', tab: 'read' });
    await qa.toBoard();
    await qa.check('board', 'read', opts);
    await qa.scroll('#board-panel', 'bottom');
    await qa.check('board', 'read-bottom', opts);
  });

  test('page editor: drawn page', async ({ qa, page }) => {
    await qa.open({ surface: 'editor', fixture: 'stress', page: 1 });
    await qa.check('editor', 'drawn-open', opts);
    await scrollEditorTools(page);
    await qa.check('editor', 'drawn-tools-bottom', opts);
  });

  // The lettering inspector with a balloon selected, Easy and Pro (visualqa P0-2: the aside left the
  // dialog at 1024 px). QA_SCREENSHOTS=1 also compares the classic-fixture lettering baseline.
  for (const mode of ['easy', 'pro'] as const) {
    test(`page editor: balloon selected (${mode} inspector)`, async ({ qa, page }) => {
      await qa.open({ surface: 'editor', fixture: 'heist-12p', page: 1, mode });
      const balloon = page.locator('[data-testid="balloon-hit"]').first();
      // heist-12p page 1 is lettered: no balloon here is a regression, never a skip.
      await expect(balloon, 'page 1 has an editable balloon').toBeVisible();
      await balloon.focus();
      await qa.settle(350);
      await expect.soft(page.locator('[data-testid="lettering-inspector"]').first(), 'selecting a balloon shows the lettering inspector').toBeVisible();
      await qa.check('editor', `selected-${mode}`, opts);
      await scrollEditorTools(page);
      await qa.check('editor', `selected-${mode}-tools-bottom`, opts);
      if (process.env.QA_SCREENSHOTS === '1' && mode === 'easy') {
        const pageEl = page.locator('[role="dialog"] [data-testid="comic-page"]').first();
        await expect(pageEl).toHaveScreenshot('lettering-heist-p1.png', { maxDiffPixelRatio: 0.01 });
      }
    });
  }

  // fx-editor (ux-studio-editor-inspector-covers-page): the scene above runs at 768, 1024, 1280 and 1440 with the
  // editor-inspector check (the panel never over the page). 1180 × 820 — a tablet in landscape — is set here, on the
  // 1280 project: the panel docks in the Page tools aside, the comic's lettering styles give way to it.
  test('page editor: balloon selected at 1180 × 820 (docked beside the page)', async ({ qa, page, device }) => {
    test.skip(device.name !== 'smoke-1280x800', 'one project sets the 1180 × 820 viewport');
    await page.setViewportSize({ width: 1180, height: 820 });
    await qa.open({ surface: 'editor', fixture: 'heist-12p', page: 1 });
    const balloon = page.locator('[data-testid="balloon-hit"]').first();
    await expect(balloon, 'page 1 has an editable balloon').toBeVisible();
    await balloon.focus();
    await qa.settle(350);
    const inspector = page.locator('[data-testid="lettering-inspector"]').first();
    await expect(inspector).toHaveAttribute('data-presentation', 'aside');
    await expect(page.locator('aside[aria-label="Page tools"] [data-testid="lettering-inspector"]')).toHaveCount(1);
    await expect(page.locator('#pe-lettering'), 'the lettering styles give way to the docked panel').toHaveCount(0);
    await qa.check('editor', 'selected-1180', opts);
    await page.keyboard.press('Escape');
    await qa.settle(250);
    await expect(page.locator('#pe-lettering'), 'deselecting gives the lettering styles back').toHaveCount(1);
  });

  test('page editor: planned page', async ({ qa, page }) => {
    await qa.open({ surface: 'editor', fixture: 'stress', page: 2 });
    await qa.check('editor', 'planned-open', opts);
    await scrollEditorTools(page);
    await qa.check('editor', 'planned-tools-bottom', opts);
  });

  test('composer sheets', async ({ qa }) => {
    await qa.open({ surface: 'studio', fixture: 'stress' });
    const opened = await openComposerOptions(qa);
    expect.soft(opened, 'the composer options are reachable').toBe(true);
    if (opened) {
      await qa.settle(400);
      await qa.check('studio', 'composer-options', opts);
      await closeTopLayer(qa.page);
    }
  });

  test('header sheets and settings', async ({ qa, page }) => {
    await qa.open({ surface: 'studio', fixture: 'stress', tab: 'pages' });
    // visualqa P0-4 (Quality / Spending popovers off-screen on phones): every sheet must be reached and
    // measured on every viewport — phones reach Quality through ⋯.
    const steps: Array<[string, () => Promise<boolean>, number]> = [
      ['header-quality', () => openQuality(qa), 400],
      ['header-spend', () => openSpend(qa), 400],
      ['header-more', () => openMoreMenu(qa), 400],
      ['settings', () => openSettings(qa), 600]
    ];
    for (const [scene, open, settle] of steps) {
      const opened = await open();
      expect.soft(opened, `${scene} is reachable`).toBe(true);
      if (!opened) continue;
      await qa.settle(settle);
      await qa.check('studio', scene, opts);
      if (scene !== 'settings') await closeTopLayer(page);
    }
  });

  test('public reader', async ({ qa, page }) => {
    await qa.open({ surface: 'public', fixture: 'stress' }, { settle: 800 });
    await qa.check('public', 'default', opts);
    await page.mouse.wheel(0, 20_000);
    await qa.settle(400);
    await qa.check('public', 'bottom', opts);
  });
});

// ── The composer on every size (fx-composer) ─────────────────────────────────
//
// ux-studio-composer-toolbar-overflow-phone, -chips-unreachable-mouse, ux-studio-error-banner-phone: the composer in the
// states that broke — idle, the director at work with notes queued (Stop + Queue), the connection-lost banner, and the
// phone board's "Ask the Director" sheet — on every smoke viewport (the 768 split and 1280 × 800 among them) and on
// smoke-320x568 (devices.ts smokeTags), with `clip` on top of the smoke checks: before fx-composer, Queue was cut 5 px
// at 320 and the sheet's Send in half. On top of the page checks, every tool and action button must be whole inside the
// composer box and the viewport, and on touch at least 44 px. The 45 % message-list floor (`phone-content`, phones
// only) holds in every state too: the chips' own row costs about 50 px, which the stacked composer's tighter padding
// and the one-line banner on touch give back at 360 × 740 (idle, queued); under 740 px tall (composerFit.ts
// SHORT_PHONE_PX) Format and Style are rows of + instead, so at 320 × 568 idle keeps 47 % (45 % at production). What
// stays under the floor is named in allowlist.json with its numbers, each above where production left it: the error
// state at 360 (39 % before), and queued and error at 320 × 568 (36 % and 18 % before).

const COMPOSER_CHECKS: CheckId[] = ['overflow', 'offscreen', 'clip', 'popover', 'spill', 'collision', 'input-clip', 'textarea-clip', 'phone-content', 'landmarks'];
/** The banner's detail opened on purpose: the person chose to read it, so the list may give it room. */
const DETAIL_CHECKS: CheckId[] = COMPOSER_CHECKS.filter((c) => c !== 'phone-content');
/** The shared dictation split is allowlisted for its size on touch (allowlist.json composer-dictation-split). */
const DICTATION_LABEL = /^(Start voice dictation|Stop voice dictation|Stop dictation|Dictation settings)$/;

/** The composer's controls that are cut (by its box or the viewport) or, on touch, under 44 px. */
const composerProblems = (page: Page, scope: string, coarse: boolean): Promise<string[]> =>
  page.evaluate(
    ({ scope, coarse, dictation }) => {
      const out: string[] = [];
      const vw = document.documentElement.clientWidth;
      const vh = window.innerHeight;
      const dictationRe = new RegExp(dictation);
      const nameOf = (el: Element) => el.getAttribute('aria-label') || (el.textContent || '').trim().slice(0, 30);
      for (const root of Array.from(document.querySelectorAll<HTMLElement>(scope))) {
        const box = root.querySelector<HTMLElement>('[data-composer-box]');
        if (!box || !box.getClientRects().length) continue;
        const b = box.getBoundingClientRect();
        const controls = Array.from(root.querySelectorAll<HTMLElement>('[data-composer-tools] button, [data-composer-actions] button'));
        if (!root.querySelector('[data-composer-actions] button')) out.push('no Send / Queue / Stop in the action group');
        for (const el of controls) {
          const r = el.getBoundingClientRect();
          if (!r.width || !r.height) continue;
          if (r.left < b.left - 0.5 || r.right > b.right + 0.5 || r.left < -0.5 || r.right > vw + 0.5 || r.bottom > vh + 0.5) {
            out.push(`${nameOf(el)} cut: x ${Math.round(r.left)}–${Math.round(r.right)} in a box at ${Math.round(b.left)}–${Math.round(b.right)} (viewport ${vw}×${vh})`);
          }
          if (coarse && !dictationRe.test(el.getAttribute('aria-label') || '') && (r.width < 43.5 || r.height < 43.5)) out.push(`${nameOf(el)} is ${Math.round(r.width)}×${Math.round(r.height)} on touch`);
        }
        if (coarse) {
          for (const chip of Array.from(root.querySelectorAll<HTMLElement>('[role="toolbar"][aria-label="Comic options"] > button'))) {
            const r = chip.getBoundingClientRect();
            if (r.width && r.height < 43.5) out.push(`chip ${nameOf(chip)} is ${Math.round(r.height)} px tall on touch`);
          }
        }
      }
      return out;
    },
    { scope, coarse, dictation: DICTATION_LABEL.source }
  );

test.describe('composer fits @smoke @composer', () => {
  for (const state of ['idle', 'queued', 'error'] as const) {
    test(`conversation composer: ${state}`, async ({ qa, page, device }) => {
      await qa.open({ surface: 'studio', fixture: 'heist-12p', ...(state === 'idle' ? {} : { state }) });
      await qa.toChat();
      const composer = page.locator('[data-composer="docked"]');
      const actions = composer.locator('[data-composer-actions]');
      await expect(actions, 'the action group is on the page').toBeVisible();
      if (state === 'queued') {
        await expect(actions.getByRole('button', { name: 'Queue' }), 'Queue beside Stop while the director works').toBeVisible();
        await expect(actions.getByRole('button', { name: 'Stop' })).toBeVisible();
      }
      if (state === 'error') {
        const banner = page.locator('[role="alert"][data-banner-layout]').first();
        await expect(banner, 'the connection-lost banner shows').toBeVisible();
        await expect(banner.getByRole('button', { name: /Resync/ })).toBeVisible();
        // Under 360 px of column (480 on touch) it is one row: the message's own words, cut at two lines (this one is
        // longer at every such width), open in place with one tap.
        if ((await banner.getAttribute('data-banner-layout')) === 'compact') {
          const lead = banner.locator('button[aria-expanded]');
          await expect(lead, 'the cut message is a disclosure').toHaveCount(1);
          await expect(lead).toContainText('The director lost its connection');
          await expect(lead).toHaveAttribute('aria-expanded', 'false');
          await lead.click();
          await expect(lead).toHaveAttribute('aria-expanded', 'true');
          await qa.check('studio', 'composer-error-detail', { checks: DETAIL_CHECKS });
          await lead.click();
        }
      }
      expect.soft(await composerProblems(page, '[data-composer="docked"]', device.coarse), 'every composer control is whole on screen (and 44 px on touch)').toEqual([]);
      await qa.check('studio', `composer-${state}`, { checks: COMPOSER_CHECKS });
    });
  }

  // A short phone in portrait never gives the chips a row of their own: Format and Style are rows of + ("Comic
  // options"), + says so, and each still opens its sheet.
  test('Format and Style live in + on a short phone', async ({ qa, page, device }) => {
    const vp = page.viewportSize();
    test.skip(device.kind !== 'phone' || !vp || vp.height >= SHORT_PHONE_PX || vp.width > vp.height, 'phones in portrait under 740 px tall');
    await qa.open({ surface: 'studio', fixture: 'heist-12p' });
    await qa.toChat();
    const composer = page.locator('[data-composer="docked"]');
    await expect(composer.locator('[data-composer-chips]'), 'the chips have no row of their own').toHaveAttribute('data-composer-chips', 'menu');
    await composer.getByRole('button', { name: /, or change format and style$/ }).click();
    const options = page.getByRole('group', { name: 'Comic options' });
    const format = options.getByRole('menuitem', { name: /^Format/ });
    await expect(format, '+ holds Format').toBeVisible();
    await expect(options.getByRole('menuitem', { name: /^Art style/ }), '+ holds Art style').toBeVisible();
    await qa.check('studio', 'composer-options-menu', { checks: DETAIL_CHECKS });
    await format.click();
    await expect(page.getByRole('dialog', { name: 'Format' }), 'Format opens its sheet from +').toBeVisible();
  });

  test('the Ask the Director sheet (phones)', async ({ qa, page, device }) => {
    test.skip(device.kind !== 'phone', 'the Ask sheet is the phone board’s');
    await qa.open({ surface: 'studio', fixture: 'heist-12p', tab: 'pages' }, { keyboardStub: true });
    await qa.toBoard();
    // dr-dock: the Director Dock (above the tab bar, or at the foot of the rail held sideways) opens the sheet.
    const ask = page.locator('[data-director-dock] button').first();
    await expect(ask, 'the phone board offers the Director Dock').toBeVisible();
    // Where a thumb finds it with nothing scrolled first: in portrait the 52 px row sits right on the tab bar; held
    // sideways the pill sits whole inside the rail (which scrolls, with a hidden scrollbar, on a short phone).
    const place = await page.evaluate(() => {
      const box = (el: Element | null | undefined) => (el ? (({ top, bottom, left, right, height }) => ({ top, bottom, left, right, height }))(el.getBoundingClientRect()) : null);
      const dock = document.querySelector('[data-director-dock]');
      const kind = dock?.getAttribute('data-director-dock') ?? null;
      const nav = kind === 'rail' ? dock?.closest('[data-rail]') : document.querySelector('[data-tabbar]');
      return { kind, vw: window.innerWidth, vh: window.innerHeight, dock: box(dock), nav: box(nav) };
    });
    expect(place.dock, 'the dock has a box').not.toBeNull();
    expect(place.kind, 'portrait gets the row, sideways the rail pill').toBe(device.layout === 'single-rail' ? 'rail' : 'bar');
    if (place.dock) {
      const d = place.dock;
      expect.soft(d.top >= -0.5 && d.left >= -0.5 && d.bottom <= place.vh + 0.5 && d.right <= place.vw + 0.5, `the dock is whole on screen (${JSON.stringify(d)})`).toBe(true);
      if (place.nav && place.kind === 'bar') {
        expect.soft(Math.round(d.height), 'the dock row is 52 px').toBe(52);
        expect.soft(Math.abs(d.bottom - place.nav.top), 'the dock row sits right on the tab bar').toBeLessThanOrEqual(1);
      }
      if (place.nav && place.kind === 'rail') expect.soft(d.top >= place.nav.top - 0.5 && d.bottom <= place.nav.bottom + 0.5, 'the rail pill is whole inside the rail, not scrolled out of it').toBe(true);
    }
    await ask.click();
    await qa.settle(500);
    await expect(page.locator('[data-composer="sheet"] [data-composer-actions]')).toBeVisible();
    expect.soft(await composerProblems(page, '[data-composer="sheet"]', device.coarse), 'every control of the sheet’s composer is whole on screen (and 44 px on touch)').toEqual([]);
    await qa.check('studio', 'composer-ask-sheet', { checks: COMPOSER_CHECKS });
    // Typing in the sheet: the keyboard comes up, the sheet takes the room left above it (the box and Send stay above
    // the keys), and the portrait row hides as the tab bar does (the rail pill stays beside the keys, as the rail does).
    const box = page.locator('[data-composer="sheet"] textarea').first();
    await box.click();
    const { visibleBottom } = await openKeyboard(page, device);
    await qa.settle(250);
    const typing = await page.evaluate(() => {
      const sheet = document.querySelector('[data-sheet="bottom"]');
      const ta = document.querySelector('[data-composer="sheet"] textarea');
      const dock = document.querySelector('[data-director-dock]') as HTMLElement | null;
      return {
        kbOpen: document.documentElement.classList.contains('kb-open'),
        detent: sheet?.getAttribute('data-detent') ?? null,
        sheetTop: sheet ? sheet.getBoundingClientRect().top : null,
        taBottom: ta ? ta.getBoundingClientRect().bottom : null,
        dockShown: !!dock && getComputedStyle(dock).display !== 'none' && dock.getBoundingClientRect().height > 0
      };
    });
    expect.soft(typing.kbOpen, 'html.kb-open while the keyboard is up').toBe(true);
    if (typing.kbOpen) {
      expect.soft(typing.taBottom ?? Infinity, 'the sheet’s box stays above the keyboard').toBeLessThanOrEqual(visibleBottom + 2);
      expect.soft(typing.sheetTop ?? Infinity, `the ${typing.detent} sheet takes the room above the keyboard`).toBeLessThanOrEqual(80);
      if (place.kind === 'bar') expect.soft(typing.dockShown, 'the dock row hides while the keyboard is up').toBe(false);
    }
    await closeKeyboard(page, device);
  });

  // ux-studio-chat-cards-viewport-breakpoints: the style tiles used `sm:grid-cols-3`, so the 768 px iPad's ~215 px card
  // got three 60 px tiles with taglines cut mid-word (self-clip: `block` cancelled the line clamp).
  test('the style picker sizes its tiles to its card', async ({ qa, page }) => {
    await qa.open({ surface: 'studio', fixture: 'heist-12p', state: 'looks' });
    await qa.toChat();
    const group = page.getByRole('radiogroup', { name: 'Pick a style' }).first();
    await expect(group, 'the looks state shows the style picker').toBeAttached();
    await group.scrollIntoViewIfNeeded();
    await qa.settle(300);
    const grid = await group.evaluate((el) => {
      const tiles = el.querySelectorAll('[role="radio"]').length;
      const container = (el.parentElement as HTMLElement).clientWidth;
      const columns = getComputedStyle(el).gridTemplateColumns.split(' ').filter(Boolean).length;
      const clamps = Array.from(el.querySelectorAll<HTMLElement>('[data-style-tagline]')).map((t) => getComputedStyle(t).webkitLineClamp);
      return { tiles, container, columns, clamps };
    });
    qa.testInfo.annotations.push({ type: 'style-grid', description: JSON.stringify(grid) });
    // 22rem = 352 px of card: three across from there (when there are three or more), else two.
    expect(grid.columns, `${grid.container} px card`).toBe(grid.tiles > 2 && grid.container >= 352 ? 3 : 2);
    expect(grid.clamps.every((c) => c === '2'), 'every tagline clamps to two lines (with its ellipsis)').toBe(true);
    await qa.check('studio', 'style-picker', { checks: [...COMPOSER_CHECKS, 'self-clip'] });
  });

  // The empty conversation's starters size to the column the same way: one across, two once the empty state (their
  // size container, padding aside) is 22rem wide; never by the viewport (the 768 split's ~280 px column gets one).
  test('the starter ideas size to the conversation column', async ({ qa, page }) => {
    await qa.open({ surface: 'studio', fixture: 'empty', tab: 'story' });
    await qa.toChat();
    const group = page.getByRole('group', { name: 'Starter ideas' }).first();
    await expect(group, 'the empty studio offers starter ideas').toBeVisible();
    await qa.settle(300);
    const grid = await group.evaluate((el) => {
      const box = el.parentElement as HTMLElement;
      const cs = getComputedStyle(box);
      const container = box.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
      const columns = getComputedStyle(el).gridTemplateColumns.split(' ').filter(Boolean).length;
      return { containerType: cs.containerType, container: Math.round(container), columns };
    });
    qa.testInfo.annotations.push({ type: 'starters-grid', description: JSON.stringify(grid) });
    expect(grid.containerType, 'the empty state is the size container').toBe('inline-size');
    expect(grid.columns, `${grid.container} px column`).toBe(grid.container >= 352 ? 2 : 1);
  });

  test('a mouse reaches every option chip', async ({ qa, page, device }) => {
    test.skip(device.coarse, 'touch swipes the chips; this is the mouse’s path');
    // The stress fixture's style name is the longest the chip shows.
    await qa.open({ surface: 'studio', fixture: 'stress' });
    const strip = page.locator('[data-composer="docked"]').getByRole('toolbar', { name: 'Comic options' });
    await expect(strip).toBeVisible();
    const hiddenChips = () =>
      strip.evaluate((el) => {
        const s = el.getBoundingClientRect();
        return Array.from(el.children)
          .filter((c) => (c as HTMLElement).getClientRects().length > 0)
          .filter((c) => {
            const r = c.getBoundingClientRect();
            return r.left < s.left - 1 || r.right > s.right + 1;
          })
          .map((c) => c.getAttribute('aria-label') || c.textContent || '');
      });
    const before = await hiddenChips();
    qa.testInfo.annotations.push({ type: 'composer-chips', description: `${before.length} chip(s) past the strip's edge on ${qa.testInfo.project.name}` });
    if (!before.length) return; // every chip is in view: nothing to reach
    // Clipped: the end chevron is there for the mouse, and a plain vertical wheel over the strip brings the rest in.
    await expect(page.locator('[data-chips-chevron="end"]')).toBeVisible();
    const box = (await strip.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.wheel(0, 1200);
    await qa.settle(300);
    const last = await strip.evaluate((el) => {
      const s = el.getBoundingClientRect();
      const r = (Array.from(el.children).filter((c) => (c as HTMLElement).getClientRects().length > 0).pop() as HTMLElement).getBoundingClientRect();
      return { right: r.right, edge: s.right };
    });
    expect(last.right, 'the wheel scrolled the last chip into view').toBeLessThanOrEqual(last.edge + 1);
  });
});

// ── App scenes (DS-1b) ───────────────────────────────────────────────────────

/** The gallery shows every Button variant in every size as specimens, so it alone may hold more than one spark. */
const SPARK_SPECIMENS = new Set(['ds-gallery']);
/** One spark fill per viewport (the colour layer, CL-0 #5) on every app page but the specimen gallery. */
const sparkChecks = (scene: string): CheckId[] => (SPARK_SPECIMENS.has(scene) ? [] : ['one-spark']);
const appChecks = (device: ComicDevice, scene: string): CheckId[] => [
  'overflow',
  'offscreen',
  'landmarks',
  ...sparkChecks(scene),
  ...(device.coarse ? (['hit-target'] as const) : []),
  // M2: on a phone the page's content (its <main>) keeps ≥ 45 % of the height after any chrome.
  ...(device.kind === 'phone' ? (['phone-content'] as const) : [])
];
/** What `phone-content` measures on an app page: its one main landmark. */
const APP_CONTENT = 'main, [role="main"]';

/** Every app-page assertion at the current URL (index or scene). Soft: one run reports every scene's findings. */
const checkAppPage = async (qa: QaHarness, device: ComicDevice, scene: string, theme: 'light' | 'dark', surface: 'app' | 'pro' = 'app'): Promise<void> => {
  const where = `${scene} (${theme}) on ${qa.testInfo.project.name}`;
  if (await qa.prefersReducedMotion()) {
    // No waiting first: under reduced motion nothing may move at all, so an entrance that ignores the preference
    // fails even when it has ended by now (the recorder saw it start).
    expect.soft(await qa.motionStarts(), `${where}: under reduced motion no animation or transition started since the page loaded`).toEqual([]);
    expect.soft(await qa.animations(), `${where}: under reduced motion document.getAnimations() is empty`).toEqual([]);
  } else {
    const left = await qa.settleAnimations();
    if (left.length) qa.testInfo.annotations.push({ type: 'motion-on', description: `${where}: ${left.length} looping animation(s) after the entrances: ${left.map((a) => `${a.name} on ${a.target}`).join('; ')}` });
  }
  // The project's own viewport, not innerWidth: on phones Chromium widens the layout viewport to fit an overflow.
  const widths = await qa.pageWidths();
  expect.soft(widths.scrollWidth, `${where}: no horizontal overflow past the ${device.viewport.width} px viewport (${JSON.stringify(widths)})`).toBeLessThanOrEqual(device.viewport.width + 1);
  expect.soft(await qa.legacyClasses(), `${where}: no legacy kit class (border-black, shadow-comic, font-comic, font-display, brand-*) in the DOM`).toEqual([]);
  // A duplicated id makes <label for> / aria-labelledby name the wrong element; axe files duplicate-id-aria under
  // "incomplete", which the a11y helper does not report.
  expect.soft(await qa.duplicateIds(), `${where}: duplicate ids`).toEqual([]);
  await qa.check(surface, `${scene}-${theme}`, { checks: appChecks(device, scene), axe: true, hinge: null, contentSelector: APP_CONTENT });
  // The 44 px check measures only controls fully on screen: walk the rest of the page too (app scenes scroll the
  // document), and count the sparks in each of those viewports as well.
  if (device.coarse) await qa.eachScrollStep((top) => qa.check(surface, `${scene}-${theme}-y${top}`, { checks: ['hit-target', ...sparkChecks(scene)], hinge: null }));
};

/** One page's open and measurement: a crash or a throw fails that page (soft), and every later scene is still measured. */
const measured = async (qa: QaHarness, label: string, body: () => Promise<void>): Promise<void> => {
  try {
    await body();
  } catch (e) {
    const errors = qa.pageErrors.splice(0);
    expect.soft(`${e instanceof Error ? e.message : String(e)}${errors.length ? ` (page errors: ${errors.join(' | ')})` : ''}`, `${label} opens and is measured`).toBe('');
  }
};

test.describe('app scenes @smoke @app', () => {
  for (const theme of ['light', 'dark'] as const) {
    test(`every app scene (${theme})`, async ({ qa, device }) => {
      test.skip(!qa.themes.includes(theme), `this project measures ${qa.themes.join(' and ')} only`);
      await qa.recordMotionStarts();
      // still=0: the motion assertions need the page's real animations (still=1 zeroes every duration).
      await qa.open({ surface: 'app', theme, still: false });
      const { scenes, problems } = await qa.appScenes();
      // A budget per page, so the growing scene list (one per DS package) never outgrows the config's 90 s.
      test.setTimeout(30_000 + 15_000 * (scenes.length + 1));
      expect.soft(problems, 'every qa/app/scenes file keeps the scene contract (qa/app/index.tsx)').toEqual([]);
      expect(scenes.length, 'the harness index lists the app scenes (window.__QA_APP_SCENES__)').toBeGreaterThan(0);
      qa.testInfo.annotations.push({ type: 'app-scenes', description: scenes.map((s) => s.id).join(', ') });
      await test.step(`index (${theme})`, () => measured(qa, `index (${theme})`, () => checkAppPage(qa, device, 'index', theme)));
      for (const { id } of scenes) {
        await test.step(`${id} (${theme})`, () =>
          measured(qa, `${id} (${theme})`, async () => {
            await qa.open({ surface: 'app', scene: id, theme, still: false });
            await expect.soft(qa.page.locator(`[data-qa-app-scene="${id}"]`), `${id} mounts`).toBeAttached();
            await checkAppPage(qa, device, id, theme);
          })
        );
      }
    });
  }
});

// ── Landscape side safe areas (ux-app-safe-area-landscape) ─────────────────────
//
// index.html sets viewport-fit=cover, so a phone in landscape draws under the notch and the rounded corners. At
// 852×393 with an iPhone's landscape insets (0 / 59 / 21 / 59, devices.ts iphone-15-landscape), the public pages'
// words and controls stay out of the 59 px side bands: the comics landing (its header, hero, sections and footer all
// sit in .comics-shell-width) and the share link's page (SHARED_PAGE_GUTTERS). Only text and controls are measured
// (a picture or a full-bleed background may run under the notch), and content in a sideways scroller is skipped (the
// person scrolls it out, as the touch safe-area check allows).

/** Every visible run of text and every control inside the side bands, as "what x=a..b". */
const inSideBands = (page: QaHarness['page'], scene: string, insets: { left: number; right: number }) =>
  page.evaluate(
    ({ scene, left, right }) => {
      const root = document.querySelector(`[data-qa-app-scene="${scene}"]`) ?? document.body;
      const vw = document.documentElement.clientWidth;
      const scrollsSideways = (el: Element | null): boolean => {
        for (let a = el; a && a !== document.documentElement; a = a.parentElement) {
          const s = getComputedStyle(a);
          if (/(auto|scroll)/.test(s.overflowX) && a.scrollWidth > a.clientWidth + 1) return true;
        }
        return false;
      };
      const shown = (el: Element) =>
        typeof (el as HTMLElement).checkVisibility === 'function'
          ? (el as HTMLElement).checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
          : getComputedStyle(el).visibility !== 'hidden';
      // What can be seen of a box: clipped by every ancestor that clips (overflow other than visible), so a
      // visually-hidden label (sr-only: a 1 px clipped box) or a page parked off a reader's edge is not counted.
      const seen = (rect: DOMRect, el: Element): DOMRect => {
        let { left: l, right: r, top: t, bottom: b } = rect;
        for (let a: Element | null = el; a && a !== document.documentElement; a = a.parentElement) {
          const s = getComputedStyle(a);
          if (s.overflowX === 'visible' && s.overflowY === 'visible' && s.clip === 'auto') continue;
          const c = a.getBoundingClientRect();
          l = Math.max(l, c.left);
          r = Math.min(r, c.right);
          t = Math.max(t, c.top);
          b = Math.min(b, c.bottom);
        }
        return new DOMRect(l, t, Math.max(0, r - l), Math.max(0, b - t));
      };
      const hit = (r: DOMRect) =>
        r.width > 1 && r.height > 1 && ((left > 0 && r.left < left - 1 && r.right > 0) || (right > 0 && r.right > vw - right + 1 && r.left < vw));
      const out: string[] = [];
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const text = (n.textContent || '').replace(/\s+/g, ' ').trim();
        const el = n.parentElement;
        if (!text || !el || !shown(el) || scrollsSideways(el)) continue;
        const range = document.createRange();
        range.selectNodeContents(n);
        const r = [...range.getClientRects()].map((rect) => seen(rect, el)).find(hit);
        if (r) out.push(`"${text.slice(0, 40)}" x=${Math.round(r.left)}..${Math.round(r.right)}`);
      }
      for (const el of root.querySelectorAll('a[href], button, input, select, textarea, [role="button"], [role="radio"], [role="tab"]')) {
        if (!shown(el) || scrollsSideways(el.parentElement)) continue;
        const r = seen(el.getBoundingClientRect(), el.parentElement ?? el);
        if (hit(r)) out.push(`${el.tagName.toLowerCase()} "${(el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 40)}" x=${Math.round(r.left)}..${Math.round(r.right)}`);
      }
      return out;
    },
    { scene, left: insets.left, right: insets.right }
  );

test.describe('landscape side safe areas @app', () => {
  test('the landing and the share page keep their words and controls out of the notch bands', async ({ qa, device, page }) => {
    test.skip(device.name !== 'smoke-852x393', 'a phone in landscape at its full screen, 852×393');
    const insets = deviceByName('iphone-15-landscape')!.safeArea;
    expect(insets.left, 'the landscape iPhone insets').toBeGreaterThan(40);
    for (const scene of ['landing', 'shared']) {
      await test.step(scene, async () => {
        await qa.open({ surface: 'app', scene }, { safeArea: false });
        await setSafeAreas(page, insets);
        await qa.settle(300);
        const width = await page.evaluate(() => document.documentElement.clientWidth);
        expect(width, 'the 852 px viewport').toBe(852);
        expect.soft(await inSideBands(page, scene, insets), `${scene}: nothing readable or tappable in the ${insets.left} px side bands`).toEqual([]);
        // And nothing spills sideways because of the wider gutters.
        expect.soft(await page.evaluate(() => document.documentElement.scrollWidth), `${scene}: no sideways page scroll`).toBeLessThanOrEqual(width);
      });
    }
  });
});

// ── Pro Edit scenes (PE-SHELL (c)) ─────────────────────────────────────────────

test.describe('pro scenes @smoke @pro', () => {
  for (const theme of ['light', 'dark'] as const) {
    test(`every Pro Edit scene (${theme})`, async ({ qa, device }) => {
      test.skip(!qa.themes.includes(theme), `this project measures ${qa.themes.join(' and ')} only`);
      await qa.recordMotionStarts();
      await qa.open({ surface: 'pro', theme, still: false });
      const scenes = await qa.proScenes();
      test.setTimeout(30_000 + 15_000 * (scenes.length + 1));
      expect(scenes.length, 'the harness index lists the Pro Edit scenes (window.__QA_PRO_SCENES__)').toBeGreaterThan(0);
      qa.testInfo.annotations.push({ type: 'pro-scenes', description: scenes.map((s) => s.id).join(', ') });
      await test.step(`index (${theme})`, () => measured(qa, `pro index (${theme})`, () => checkAppPage(qa, device, 'index', theme, 'pro')));
      for (const { id } of scenes) {
        await test.step(`${id} (${theme})`, () =>
          measured(qa, `${id} (${theme})`, async () => {
            await qa.open({ surface: 'pro', scene: id, theme, still: false });
            await expect.soft(qa.page.locator(`[data-qa-pro-scene="${id}"]`), `${id} mounts`).toBeAttached();
            await checkAppPage(qa, device, id, theme, 'pro');
          })
        );
      }
    });
  }
});

// ── Colour budget (CL-6) ─────────────────────────────────────────

interface ColourScene {
  id: string;
  open: QaQuery;
  /** Measure the board pane (the phone shows the conversation first). */
  board?: boolean;
}
interface ColourFloors {
  chromaMin: number;
  ceiling: { share: number; scenes: ColourScene[] };
  floors: Array<ColourScene & { floor: number; enforce: boolean; switchedOnBy: string }>;
}
const FLOORS: ColourFloors = JSON.parse(readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'baselines/colourFloors.json'), 'utf8'));

/**
 * What the colour budget hides before it measures: the art is content, not the interface. Pictures, video, canvases
 * and SVG images; comic art drawn in the DOM (anything marked data-comic-art or data-art);
 * and any element painted with an inline background image (a cover or a page drawn as a CSS background).
 */
const ART_HIDDEN_SELECTOR = 'img, picture, video, canvas, svg image, [data-comic-art], [data-art], [style*="background-image"], [style*="url("]';
/**
 * The strong-colour share of the viewport: the art hidden (ART_HIDDEN_SELECTOR), one screenshot, then every second
 * pixel's OKLCH chroma in the page itself (no image library).
 */
async function strongColourShare(qa: QaHarness, chromaMin: number): Promise<number> {
  const page = qa.page;
  const style = await page.addStyleTag({ content: `${ART_HIDDEN_SELECTOR} { visibility: hidden !important; }` });
  await qa.settle(150);
  const shot = (await page.screenshot()).toString('base64');
  await style.evaluate((el) => (el as Element).remove());
  return page.evaluate(
    async ({ b64, min }) => {
      const img = new Image();
      img.src = `data:image/png;base64,${b64}`;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = img.naturalWidth;
      c.height = img.naturalHeight;
      const ctx = c.getContext('2d')!;
      ctx.drawImage(img, 0, 0);
      const { data, width, height } = ctx.getImageData(0, 0, c.width, c.height);
      const lin = (v: number) => {
        const x = v / 255;
        return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
      };
      let strong = 0;
      let total = 0;
      for (let y = 0; y < height; y += 2) {
        for (let x = 0; x < width; x += 2) {
          const i = (y * width + x) * 4;
          const [r, g, b] = [lin(data[i]), lin(data[i + 1]), lin(data[i + 2])];
          const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
          const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
          const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
          const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
          const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
          total += 1;
          if (Math.hypot(A, B) > min) strong += 1;
        }
      }
      return total ? strong / total : 0;
    },
    { b64: shot, min: chromaMin }
  );
}

const openColourScene = async (qa: QaHarness, scene: ColourScene, theme: 'light' | 'dark'): Promise<void> => {
  await qa.open({ ...scene.open, theme }, { settle: 600 });
  if (scene.board) await qa.toBoard();
};
const pct = (x: number) => `${(x * 100).toFixed(2)} %`;

test.describe('colour budget @smoke @colour', () => {
  test('the floors file is well formed: five floors, each with its switch-on owner; the ceiling is 6 %', () => {
    expect(FLOORS.ceiling.share).toBe(0.06);
    expect(FLOORS.chromaMin).toBe(0.1);
    expect(FLOORS.floors.map((f) => [f.id, f.floor])).toEqual([['landing', 0.04], ['library', 0.03], ['empty', 0.02], ['board', 0.01], ['model-picker', 0.01]]);
    for (const f of FLOORS.floors) expect(f.switchedOnBy.length, f.id).toBeGreaterThan(5);
  });

  test('the measurement hides the art: the landing draws pages in the DOM, and every one is hidden', async ({ qa }) => {
    await openColourScene(qa, FLOORS.floors.find((f) => f.id === 'landing')!, 'light');
    const art = await qa.page.evaluate((sel) => {
      const drawn = [...document.querySelectorAll('[data-comic-art], [data-art], [style*="background-image"]')];
      return { drawn: drawn.length, missed: drawn.filter((el) => !el.matches(sel)).length };
    }, ART_HIDDEN_SELECTOR);
    expect(art.drawn, 'the landing shows drawn example pages').toBeGreaterThan(0);
    expect(art.missed, 'drawn art the colour budget would count as interface').toBe(0);
  });

  for (const theme of ['light', 'dark'] as const) {
    test(`working views stay at or under the ${FLOORS.ceiling.share * 100} % ceiling (${theme})`, async ({ qa }) => {
      test.setTimeout(30_000 + 20_000 * FLOORS.ceiling.scenes.length);
      for (const scene of FLOORS.ceiling.scenes) {
        await openColourScene(qa, scene, theme);
        const share = await strongColourShare(qa, FLOORS.chromaMin);
        qa.testInfo.annotations.push({ type: 'colour-share', description: `${scene.id} (${theme}): ${pct(share)}` });
        expect.soft(share, `${scene.id} (${theme}) strong colour ${pct(share)} > ceiling ${pct(FLOORS.ceiling.share)}`).toBeLessThanOrEqual(FLOORS.ceiling.share);
      }
    });

    test(`the colour floors are measured; an enforced floor fails under its share (${theme})`, async ({ qa }) => {
      test.setTimeout(30_000 + 20_000 * FLOORS.floors.length);
      for (const floor of FLOORS.floors) {
        await openColourScene(qa, floor, theme);
        const share = await strongColourShare(qa, FLOORS.chromaMin);
        qa.testInfo.annotations.push({ type: 'colour-floor', description: `${floor.id} (${theme}): ${pct(share)} against ${pct(floor.floor)}${floor.enforce ? ' (enforced)' : ' (reported)'}` });
        if (floor.enforce) expect.soft(share, `${floor.id} (${theme}) strong colour ${pct(share)} < floor ${pct(floor.floor)}`).toBeGreaterThanOrEqual(floor.floor);
      }
    });
  }
});

// fx-editor (ux-studio-editor-tablet-page-small): an iPad in portrait, 768 × 1024 with touch. The Page tools start
// collapsed to their handle and the chrome is one scrolling line, so the page keeps at least 60 % of the height; a
// selected balloon's inspector is a sheet standing on the handle, never over the balloon, never over open tools.
test.describe('page editor on a touch tablet in portrait @smoke', () => {
  test.use({ hasTouch: true, isMobile: true });
  test('768 × 1024: the page keeps ≥ 60 % of the height; the inspector sheet never stacks three deep', async ({ qa, page, device }) => {
    test.skip(device.name !== 'smoke-768x1024', 'the 768 × 1024 project only');
    await qa.open({ surface: 'editor', fixture: 'heist-12p', page: 1 });
    await expect(page.locator('[data-tools="sheet"]')).toHaveAttribute('data-detent', 'handle');
    const vh = page.viewportSize()!.height;
    const pageBox = (await page.locator('[role="dialog"] [data-testid="comic-page"]').first().boundingBox())!;
    expect(pageBox.height / vh, `the page is ${Math.round(pageBox.height)} px of ${vh}`).toBeGreaterThanOrEqual(0.6);
    await qa.check('editor', 'tablet-open', opts);
    const balloon = page.locator('[data-testid="balloon-hit"]').first();
    await balloon.focus();
    await qa.settle(350);
    await expect(page.locator('[data-testid="lettering-inspector"]').first()).toHaveAttribute('data-presentation', 'sheet');
    await expect(page.locator('[data-tools="sheet"]')).toHaveAttribute('data-detent', 'handle');
    await qa.check('editor', 'tablet-selected', opts);
  });

  // fx-editor review fixes: the one tool line's fixed status slot, the focus trap at the collapsed handle, and the
  // in-canvas hint (taps pass through it; it stands clear of the zoom controls).
  test('768 × 1024: undo and the warnings stay in view, Tab wraps at the handle, the hint never takes the zoom controls’ taps', async ({ qa, page, device }) => {
    test.skip(device.name !== 'smoke-768x1024', 'the 768 × 1024 project only');
    await qa.open({ surface: 'editor', fixture: 'heist-12p', page: 1 });
    const vw = page.viewportSize()!.width;
    const dialog = page.locator('[role="dialog"][aria-modal="true"]').first();
    // The status slot (undo / redo, any warning chips, the language) ends inside the screen; the tools before it scroll.
    const status = dialog.locator('[data-testid="editor-tool-status"]');
    await expect(status.getByRole('group', { name: 'Undo and redo' })).toBeVisible();
    const sb = (await status.boundingBox())!;
    expect(sb.x + sb.width, 'the status slot ends inside the screen').toBeLessThanOrEqual(vw);
    const line = dialog.locator('[data-testid="editor-tool-line"]');
    const cut = await line.evaluate((el) => el.scrollWidth - el.clientWidth > 2);
    if (cut) await expect(line, 'a cut tool line fades where there is more').toHaveAttribute('data-clipped', /end|start/);
    // Tab from the collapsed tools' handle (the last control Tab can reach) wraps inside the modal editor.
    await dialog.getByRole('button', { name: 'Show page tools' }).focus();
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => !!document.activeElement?.closest('[role="dialog"][aria-modal="true"]')), 'focus stays in the editor').toBe(true);
    expect(await page.evaluate(() => !!document.activeElement?.closest('[data-testid="page-tools"]')), 'never on a hidden tool').toBe(false);
    // Zoom in from the keyboard, then pick + Speech: the hint says where to tap.
    await dialog.getByRole('group', { name: /pinch or use \+ and − to zoom/ }).focus();
    await page.keyboard.press('+');
    const zoomOut = dialog.getByRole('button', { name: 'Zoom out' });
    await expect(zoomOut).toBeVisible();
    await dialog.getByRole('radio', { name: 'Words' }).click();
    await dialog.getByRole('button', { name: 'Add speech balloon' }).click();
    const pill = dialog.locator('[data-testid="editor-canvas-hint"] [role="status"]');
    await expect(pill).toBeVisible();
    await qa.settle(250);
    const hb = (await pill.boundingBox())!;
    const cb = (await zoomOut.locator('xpath=..').boundingBox())!;
    const overlap = Math.min(hb.x + hb.width, cb.x + cb.width) - Math.max(hb.x, cb.x) > 0 && Math.min(hb.y + hb.height, cb.y + cb.height) - Math.max(hb.y, cb.y) > 0;
    expect(overlap, `hint ${JSON.stringify(hb)} vs zoom controls ${JSON.stringify(cb)}`).toBe(false);
    // A tap where the hint is drawn reaches the page under it, never the hint.
    const through = await page.evaluate(([x, y]) => !document.elementFromPoint(x, y)?.closest('[data-testid="editor-canvas-hint"]'), [hb.x + hb.width / 2, hb.y + hb.height / 2]);
    expect(through, 'the hint lets the tap through').toBe(true);
  });
});
