// editor.pose.spec.ts (VIS-4; docs/features/direct.md § Show it with a drawing): the pose figure on touch, measured
// through real CDP touch and pen events on Chromium over the `pose` app scene (the pose sheet open on Maya's figure).
// One finger on a hand drags it and the arm keeps its length (and the sheet never scrolls under the finger); two
// fingers twist the whole figure, whether the second lands on the paper or on another joint, and the first finger's
// joint never follows it; once a pen has drawn, a finger never drags a joint (palm rejection). One behaviour per test.

import type { CDPSession, Page } from '@playwright/test';
import { test, expect } from './helpers/harness';
import { Touch, type Pt } from './helpers/touch';

/** The joint indices (shared/comic/direct/pose/skeleton.ts J). */
const J = { head: 0, rShoulder: 2, rElbow: 3, rHand: 4, lShoulder: 5, lElbow: 6, lHand: 7, hips: 8, lKnee: 11, lFoot: 12 } as const;

/** A joint's place in the figure's own units (the SVG viewBox, 0..1000). */
const jointAt = (page: Page, joint: number): Promise<Pt> =>
  page.evaluate((j) => {
    const c = document.querySelector(`[data-testid="pose-joint-${j}"] circle`);
    return { x: Number(c?.getAttribute('cx')), y: Number(c?.getAttribute('cy')) };
  }, joint);

/** A joint's centre on screen (px). */
const onScreen = async (page: Page, joint: number): Promise<Pt> => {
  const b = (await page.getByTestId(`pose-joint-${joint}`).locator('circle').first().boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
};

const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);

const touches = async (cdp: CDPSession, type: 'touchStart' | 'touchMove' | 'touchEnd', points: Array<Pt & { id: number }>) =>
  cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map((p) => ({ x: p.x, y: p.y, id: p.id, radiusX: 4, radiusY: 4, force: 1 })) });

const openPose = async (qa: { open: (q: { surface: 'app'; scene: string }) => Promise<void> }, page: Page) => {
  await qa.open({ surface: 'app', scene: 'pose' });
  await expect(page.getByRole('dialog', { name: /How Maya stands/ })).toBeVisible();
  await expect(page.getByTestId('pose-figure')).toBeVisible();
};

test.describe('the pose figure on touch', () => {
  test.beforeEach(async ({ device }) => {
    test.skip(!device.hasTouch, 'touch devices only');
  });

  test('one finger drags a hand: it moves, the arm keeps its length, and the sheet does not scroll', async ({ qa, page }) => {
    const touch = new Touch(page);
    test.skip(!(await touch.supported()), 'multi-touch needs Chromium (CDP)');
    await openPose(qa, page);
    const [shoulder, elbow, hand] = await Promise.all([jointAt(page, J.rShoulder), jointAt(page, J.rElbow), jointAt(page, J.rHand)]);
    const scrollBefore = await page.evaluate(() => [window.scrollY, document.querySelector('[role="dialog"]')?.scrollTop ?? 0]);
    const from = await onScreen(page, J.rHand);
    await touch.drag(from, { x: from.x + 18, y: from.y - 70 }, { steps: 10 });
    await qa.settle(150);
    const [shoulder2, elbow2, hand2] = await Promise.all([jointAt(page, J.rShoulder), jointAt(page, J.rElbow), jointAt(page, J.rHand)]);
    expect(dist(hand, hand2), 'the hand followed the finger').toBeGreaterThan(40);
    expect(Math.abs(dist(shoulder2, elbow2) / dist(shoulder, elbow) - 1), 'upper arm length').toBeLessThan(0.01);
    expect(Math.abs(dist(elbow2, hand2) / dist(elbow, hand) - 1), 'forearm length').toBeLessThan(0.01);
    expect(await page.evaluate(() => [window.scrollY, document.querySelector('[role="dialog"]')?.scrollTop ?? 0]), 'the sheet never pans under a joint drag').toEqual(scrollBefore);
  });

  for (const second of ['the paper', 'another joint'] as const) {
    test(`two fingers twist the whole figure (the second on ${second}); the first finger’s hand does not follow it`, async ({ qa, page }) => {
      const touch = new Touch(page);
      test.skip(!(await touch.supported()), 'multi-touch needs Chromium (CDP)');
      await openPose(qa, page);
      const cdp = await page.context().newCDPSession(page);
      const before = await Promise.all([J.head, J.hips, J.rShoulder, J.rElbow, J.rHand].map((j) => jointAt(page, j)));
      const a = await onScreen(page, J.rHand);
      const svg = (await page.getByTestId('pose-figure').boundingBox())!;
      const b = second === 'the paper' ? { x: svg.x + svg.width * 0.9, y: svg.y + svg.height * 0.5 } : await onScreen(page, J.lFoot);
      await touches(cdp, 'touchStart', [{ ...a, id: 1 }]);
      await touches(cdp, 'touchStart', [{ ...a, id: 1 }, { ...b, id: 2 }]);
      // The second finger swings a quarter turn around the first.
      const r = dist(a, b);
      const a0 = Math.atan2(b.y - a.y, b.x - a.x);
      for (let i = 1; i <= 10; i++) {
        const t = a0 + (Math.PI / 2) * (i / 10);
        await touches(cdp, 'touchMove', [{ ...a, id: 1 }, { x: a.x + r * Math.cos(t), y: a.y + r * Math.sin(t), id: 2 }]);
        await page.waitForTimeout(16);
      }
      await touches(cdp, 'touchEnd', []);
      await qa.settle(150);
      const after = await Promise.all([J.head, J.hips, J.rShoulder, J.rElbow, J.rHand].map((j) => jointAt(page, j)));
      const [head, hips, shoulder, elbow, hand] = before;
      const [head2, hips2, shoulder2, elbow2, hand2] = after;
      expect(dist(head, head2), 'the figure turned').toBeGreaterThan(30);
      expect(dist(hips, hips2), 'it turns about the hips').toBeLessThan(2);
      expect(Math.abs(dist(hips2, head2) / dist(hips, head) - 1), 'a twist never stretches the figure').toBeLessThan(0.01);
      expect(Math.abs(dist(shoulder2, elbow2) / dist(shoulder, elbow) - 1)).toBeLessThan(0.01);
      expect(Math.abs(dist(elbow2, hand2) / dist(elbow, hand) - 1)).toBeLessThan(0.01);
    });
  }

  test('once a pen has drawn, a finger never drags a joint (palm rejection)', async ({ qa, page }) => {
    const touch = new Touch(page);
    test.skip(!(await touch.supported()), 'pen and touch need Chromium (CDP)');
    await openPose(qa, page);
    const cdp = await page.context().newCDPSession(page);
    const foot = await jointAt(page, J.lFoot);
    const from = await onScreen(page, J.lFoot);
    await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: from.x, y: from.y, button: 'left', buttons: 1, clickCount: 1, pointerType: 'pen' });
    for (let i = 1; i <= 6; i++) await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: from.x + 6 * i, y: from.y - 6 * i, button: 'left', buttons: 1, pointerType: 'pen' });
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: from.x + 36, y: from.y - 36, button: 'left', buttons: 0, clickCount: 1, pointerType: 'pen' });
    await qa.settle(150);
    expect(dist(foot, await jointAt(page, J.lFoot)), 'the pen drags a joint').toBeGreaterThan(20);
    const hand = await jointAt(page, J.rHand);
    const at = await onScreen(page, J.rHand);
    await touch.drag(at, { x: at.x + 20, y: at.y - 60 }, { steps: 8 });
    await qa.settle(150);
    expect(await jointAt(page, J.rHand), 'a finger after the pen leaves the hand where it is').toEqual(hand);
  });
});
