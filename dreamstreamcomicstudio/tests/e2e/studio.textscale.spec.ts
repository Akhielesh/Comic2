// studio.textscale.spec.ts (ios2-ctx; docs/features/ios-app-bridge.md § 6; EXPERIENCE.md § 6.4): the studio at the
// largest text size the iPhone app can give it (qa/app/scenes/text-size.tsx: STUDIO_TYPE_MAX applied through
// --ds-type-scale, as a v2 app's textScale is). At 320, 375 and 430 px portrait and 852 × 393 landscape, on a touch
// phone: the conversation and its composer, the stage strip, the Board with the Director Dock, the ⋯ menu and the
// composer's sheet. Nothing spills past the page, clips, overlaps or loses a 44 px target; the chrome's type really is
// larger (the composer's words measure STUDIO_TYPE_MAX times their default size) and the bars keep theirs (the header's
// title and the Chat · Board · Read labels measure the same at both sizes). At the smallest size (STUDIO_TYPE_MIN) the
// composer, a field, keeps its own 16 px: below that WebKit zooms the page into a field when it gets focus.
import { test, expect } from './helpers/harness';
import { closeTopLayer, openComposerOptions, openMoreMenu } from './helpers/scenes';
import { STUDIO_TYPE_MAX, STUDIO_TYPE_MIN, TYPE_SMALLER_ATTR } from '../../services/appChrome';

const SIZES = [
  { width: 320, height: 640 },
  { width: 375, height: 667 },
  { width: 430, height: 932 },
  { width: 852, height: 393 }
] as const;

const CHECKS = ['overflow', 'offscreen', 'clip', 'collision', 'hit-target'] as const;

test.describe('the studio at the largest text size', () => {
  for (const size of SIZES) {
    test(`${size.width} × ${size.height}: header, composer, strip, Board and Dock, ⋯ menu and a sheet`, async ({ qa, page, device }) => {
      // One touch phone walks every size (the scene is the same everywhere; the matrix of devices adds nothing).
      test.skip(device.name !== 'iphone-15', 'measured on the iPhone project at each size');
      await page.setViewportSize(size);
      await qa.open({ surface: 'app', scene: 'text-size' });
      await expect(page.locator('[data-qa-app-scene="text-size"]')).toBeAttached();
      const label = `text-size-${size.width}x${size.height}`;

      // The scale is on: the composer's words grew by it, and the bars' labels did not.
      const scale = Number(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--ds-type-scale').trim()));
      expect(scale).toBe(STUDIO_TYPE_MAX);
      const measure = (value: string) =>
        page.evaluate((v) => {
          document.documentElement.style.setProperty('--ds-type-scale', v);
          const px = (sel: string) => {
            const el = document.querySelector(sel);
            return el ? parseFloat(getComputedStyle(el).fontSize) : 0;
          };
          return { composer: px('textarea'), title: px('[data-header] input'), tab: px('[aria-label="Studio views"] [data-nav]') };
        }, value);
      const big = await measure(String(scale));
      const plain = await measure('1');
      // The smallest size, as applyTextScale sets it (the property and, below 1, the fields' attribute).
      const smallComposer = await page.evaluate(
        ({ v, attr }) => {
          const root = document.documentElement;
          root.style.setProperty('--ds-type-scale', v);
          root.setAttribute(attr, '');
          const el = document.querySelector('textarea');
          const px = el ? parseFloat(getComputedStyle(el).fontSize) : 0;
          root.removeAttribute(attr);
          return px;
        },
        { v: String(STUDIO_TYPE_MIN), attr: TYPE_SMALLER_ATTR }
      );
      await measure(String(scale));
      expect(plain.composer, `${label}: the composer is on the page`).toBeGreaterThan(0);
      expect(big.composer / plain.composer).toBeCloseTo(scale, 1);
      expect(smallComposer, `${label}: at the smallest size the composer stays at 16 px (no focus zoom)`).toBeGreaterThanOrEqual(16);
      expect(plain.title, `${label}: the header's title is on the page`).toBeGreaterThan(0);
      expect(big.title, `${label}: the header keeps its size`).toBe(plain.title);
      expect(plain.tab, `${label}: the views bar is on the page`).toBeGreaterThan(0);
      expect(big.tab, `${label}: the views bar keeps its size`).toBe(plain.tab);

      const widths = await qa.pageWidths();
      expect.soft(widths.scrollWidth, `${label}: no horizontal overflow`).toBeLessThanOrEqual(size.width + 1);
      await qa.check('app', `${label}-conversation`, { checks: [...CHECKS], hinge: null });

      expect(await openMoreMenu(qa), `${label}: the ⋯ menu opens`).toBe(true);
      await qa.settle(400);
      await qa.check('app', `${label}-more`, { checks: [...CHECKS], hinge: null });
      await closeTopLayer(page);
      expect(await openComposerOptions(qa), `${label}: the composer's options sheet opens`).toBe(true);
      await qa.settle(400);
      await qa.check('app', `${label}-composer-sheet`, { checks: [...CHECKS], hinge: null });
      await closeTopLayer(page);
      await qa.toBoard();
      await qa.check('app', `${label}-board`, { checks: [...CHECKS], hinge: null });
      expect.soft((await qa.pageWidths()).scrollWidth, `${label}: no horizontal overflow on the Board`).toBeLessThanOrEqual(size.width + 1);
    });
  }
});
