// The public Library's shelves and its Arrange panel, in the real app with made-up comics (helpers/realApp.ts; no
// account, no backend). What only a real browser can show: how covers fill a row, what the arrows do at the ends, a row
// dragged by its handle, the panel's shape on a phone and on a desktop, and that the arrangement is still there after a
// reload; that a See all page is, too. What each section holds is tested in components/PublicGallery.sections.test.tsx and
// services/libraryShelves.test.ts.
import type { Page } from '@playwright/test';
import { expect, test } from './helpers/harness';
import { openRealApp } from './helpers/realApp';

const comics = Array.from({ length: 24 }, (_, n) => {
  const at = new Date(Date.UTC(2026, 9, 1) + n * 3_600_000).toISOString();
  return {
    id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`, name: `Made-up comic ${n + 1}`, created_at: at, updated_at: at, cover_image_url: null,
    is_public: true, is_forced_private: false, content_rating: n % 3 ? 'PG' : 'PG-13', likes_count: 24 - n, views_count: 0,
    studioVersion: 4, shareSlug: `MadeUpComic${String(n).padStart(6, '0')}`, publicCover: `pub/${'A'.repeat(22)}/cover-${n}.webp`, publishedAt: Date.parse(at), studioPages: 12, styleCategory: ['Manga', 'Noir ink', 'Ligne claire'][n % 3]
  };
});

const openLibrary = async (page: Page, baseURL: string | undefined) => {
  await openRealApp(page, baseURL || 'http://127.0.0.1:4179', 'view=gallery', { projects: comics, guest: true });
  await expect(page.getByRole('region', { name: 'New comics' })).toBeVisible({ timeout: 60_000 });
};
const expectFits = (page: Page) =>
  expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), { message: 'no sideways page scroll' }).toBeLessThanOrEqual(1);
/** Which covers of a shelf are whole on the screen, which one is cut by its edge, and where the first whole one starts. */
const covers = (page: Page, name: string) =>
  page.getByRole('region', { name }).getByRole('list').evaluate((list) => {
    const wide = document.documentElement.clientWidth;
    const boxes = Array.from(list.children, (li) => li.getBoundingClientRect());
    const whole = boxes.flatMap((b, i) => (b.left >= -1 && b.right <= wide + 1 ? [i] : []));
    return { whole, peeks: boxes.some((b) => b.left < wide - 1 && b.right > wide + 1), start: Math.round(boxes[whole[0]].left) };
  });
const sectionsOnPage = (page: Page) => page.locator('[data-library-section]:not([hidden])').evaluateAll((all) => all.filter((el) => el.childElementCount).map((el) => el.getAttribute('data-library-section')));
const openArrange = async (page: Page) => {
  await page.getByRole('button', { name: 'Arrange', exact: true }).click();
  const panel = page.getByRole('dialog', { name: 'Arrange this page' });
  await expect(panel).toBeVisible();
  return panel;
};

test.describe('The Library on a desktop', () => {
  test.use({ viewport: { width: 1440, height: 900 }, colorScheme: 'light' });

  test('a shelf’s arrows go a row of covers at a time, hide at the ends, and never lose the focus', async ({ page, baseURL }) => {
    await openLibrary(page, baseURL);
    await expectFits(page);
    const shelf = page.getByRole('region', { name: 'New comics' });
    const [back, on] = [shelf.getByRole('button', { name: 'Scroll New comics left' }), shelf.getByRole('button', { name: 'Scroll New comics right' })];
    await expect(on).toBeVisible();
    await expect(back).toBeHidden();
    const first = await covers(page, 'New comics');
    expect(first.peeks, 'the next cover shows its edge').toBe(true);
    expect(first.whole.length).toBeGreaterThan(4);
    // From the keyboard, to the end: a step starts on the cover after the last whole one (or shows the last ones), on the
    // column's own line.
    const count = await shelf.getByRole('listitem').count();
    expect(count).toBeGreaterThan(first.whole.length);
    await on.focus();
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await covers(page, 'New comics')).whole[0]).toBe(Math.min(first.whole.at(-1)! + 1, count - first.whole.length));
    await expect.poll(async () => Math.abs((await covers(page, 'New comics')).start - first.start)).toBeLessThanOrEqual(2);
    await expect(back).toBeVisible();
    for (let i = 0; i < 4 && (await on.isVisible()); i += 1) await on.click();
    await expect(on).toBeHidden();
    await expect(back).toBeFocused();
  });

  test('a cover the keyboard reaches is brought into view', async ({ page, baseURL }) => {
    await openLibrary(page, baseURL);
    const links = page.getByRole('region', { name: 'New comics' }).getByRole('listitem').getByRole('link');
    await links.first().focus();
    for (let i = 1; i < (await links.count()); i += 1) await page.keyboard.press('Tab');
    await expect(links.last()).toBeFocused();
    await expect(links.last()).toBeInViewport({ ratio: 0.9 });
  });

  test('Arrange: a row dragged by its handle, a section switched off, still so after a reload, and put back', async ({ page, baseURL }) => {
    await openLibrary(page, baseURL);
    const before = await sectionsOnPage(page);
    const panel = await openArrange(page);
    // Beside the page, under its button.
    const box = (await panel.boundingBox())!;
    expect(box.width).toBeLessThan(480);
    expect(box.x).toBeGreaterThan(720);
    const row = (id: string) => panel.locator(`[data-section-row="${id}"]`);
    await row('styles').scrollIntoViewIfNeeded();
    const from = (await row('styles').locator('[data-row-handle]').boundingBox())!;
    const to = (await row('new').boundingBox())!;
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(from.x + from.width / 2, to.y + to.height / 2 + 6, { steps: 8 });
    await page.mouse.move(from.x + from.width / 2, to.y + 4, { steps: 4 });
    await page.mouse.up();
    await expect.poll(async () => (await sectionsOnPage(page)).indexOf('styles')).toBe(before.indexOf('new'));
    await panel.getByRole('switch', { name: 'Show Studio samples' }).click();
    await expect(page.locator('[data-library-section="samples"]')).toBeHidden();
    await expect(panel.getByText('Saved on this device.')).toBeAttached();
    const arranged = await sectionsOnPage(page);

    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('region', { name: 'New comics' })).toBeVisible({ timeout: 60_000 });
    await expect.poll(() => sectionsOnPage(page)).toEqual(arranged);

    const again = await openArrange(page);
    await again.getByRole('button', { name: 'Put everything back' }).click();
    await expect.poll(() => sectionsOnPage(page)).toEqual(before);
    await again.getByRole('button', { name: 'Undo' }).click();
    await expect.poll(() => sectionsOnPage(page)).toEqual(arranged);
    await page.keyboard.press('Escape');
    await expect(again).toBeHidden();
    await expect(page.getByRole('button', { name: 'Arrange', exact: true })).toBeFocused();
  });
});

test.describe('See all', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('is still open after a reload, and Back goes to the Library, on what opened it', async ({ page, baseURL }) => {
    await openLibrary(page, baseURL);
    const tile = page.locator('[data-library-style="Manga"]');
    await tile.click();
    const title = page.getByRole('heading', { level: 2, name: 'Manga', exact: true });
    await expect(title).toBeFocused();
    await expect(page.getByTestId('gallery-card')).toHaveCount(8);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(title).toBeVisible({ timeout: 60_000 });
    await expect(page.getByTestId('gallery-card')).toHaveCount(8);
    await page.goBack();
    await expect(page.getByRole('region', { name: 'New comics' })).toBeVisible();
    await tile.click();
    await expect(title).toBeFocused();
    await page.goBack();
    await expect(tile).toBeFocused();
    await expect(tile).toBeInViewport();
  });
});

test.describe('The featured comic', () => {
  for (const [width, height] of [[820, 1180], [1440, 900], [1920, 1080]]) {
    test(`is the largest cover on the page at ${width} px, at every cover size`, async ({ page, baseURL }) => {
      await page.setViewportSize({ width, height });
      await openLibrary(page, baseURL);
      const panel = await openArrange(page);
      for (const size of ['Medium', 'Large', 'Small']) {
        await panel.getByRole('radiogroup', { name: 'Cover size' }).getByRole('radio', { name: size }).click();
        await expect(page.locator(`[data-covers="${size.toLowerCase()}"]`).first()).toBeAttached();
        const [art, cover] = await page.evaluate(() => ['.library-featured-frame', '.library-grid .library-cover'].map((at) => document.querySelector(at)!.getBoundingClientRect().height));
        expect(art, size).toBeGreaterThan(cover);
      }
      await expectFits(page);
    });
  }
});

test.describe('The Library on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, colorScheme: 'dark' });

  test('shelves show whole covers and the edge of the next one, and Arrange is a sheet at the foot of the page', async ({ page, baseURL }) => {
    await openLibrary(page, baseURL);
    await expectFits(page);
    const shelf = await covers(page, 'New comics');
    expect(shelf.whole.length).toBeGreaterThanOrEqual(2);
    expect(shelf.peeks).toBe(true);
    const before = await sectionsOnPage(page);
    const panel = await openArrange(page);
    await expect.poll(async () => { const b = (await panel.boundingBox())!; return Math.round(b.width) >= 389 && b.y > 200; }, { message: 'a sheet the page still shows behind' }).toBe(true);
    // The arrows do what the handle does. New comics goes past the sections that have nothing to show here, until it
    // stands above For you, and nothing else has moved.
    expect(before.indexOf('new')).toBe(before.indexOf('picks') + 1);
    const order = before.map((id) => (id === 'picks' ? 'new' : id === 'new' ? 'picks' : id));
    const up = panel.getByRole('button', { name: 'Move New comics up' });
    for (let i = 0; i < 11 && (await sectionsOnPage(page)).join() !== order.join(); i += 1) await up.click();
    expect(await sectionsOnPage(page)).toEqual(order);
    // What was moved is in sight, in the half of the page above the sheet.
    const sheetTop = (await panel.boundingBox())!.y;
    await expect.poll(async () => { const y = (await page.locator('[data-library-section="new"]').boundingBox())!.y; return y >= 0 && y < sheetTop - 100; }, { message: 'the moved section above the sheet' }).toBe(true);
    await panel.getByRole('radiogroup', { name: 'Cover size' }).getByRole('radio', { name: 'Large' }).click();
    await expect.poll(async () => (await covers(page, 'New comics')).whole.length).toBe(1);
    await expectFits(page);
  });
});
