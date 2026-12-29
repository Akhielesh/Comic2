// The screens that hold a person's own work, at a phone, a laptop and a large screen, light and dark: a board of their own
// data, the Style page of a finished book, Chat's start screen, a book of varied layouts in the reader, and the page
// editor's four modes. Each is measured for what a person would notice: everything on screen, nothing cut, the content
// really there, and the one thing the screen is for works. Scenes: qa/app/scenes.
import type { Page } from '@playwright/test';
import { expect, test } from './helpers/harness';

const SIZES = [
  { name: 'phone', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, theme: 'light' },
  { name: 'laptop', viewport: { width: 1440, height: 900 }, hasTouch: false, isMobile: false, theme: 'dark' },
  { name: 'large screen', viewport: { width: 2000, height: 1125 }, hasTouch: false, isMobile: false, theme: 'light' }
] as const;

const expectFits = (page: Page) =>
  expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), { message: 'no sideways page scroll' }).toBeLessThanOrEqual(1);

/** Buttons whose words or edges leave the box that holds them, or the screen. */
const cutButtons = (page: Page, inside: string) =>
  page.evaluate((selector) => {
    const vw = document.documentElement.clientWidth;
    const out: string[] = [];
    // A row that swipes sideways (the look filters on a phone) shows part of its next one on purpose.
    const swipes = (el: HTMLElement) => {
      for (let a = el.parentElement; a; a = a.parentElement) if (/auto|scroll/.test(getComputedStyle(a).overflowX) && a.scrollWidth > a.clientWidth + 1) return true;
      return false;
    };
    for (const box of Array.from(document.querySelectorAll<HTMLElement>(selector))) {
      const b = box.getBoundingClientRect();
      for (const button of Array.from(box.querySelectorAll<HTMLElement>('button, [role="button"], a[href]'))) {
        if (!button.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue;
        const r = button.getBoundingClientRect();
        // Shown to a keyboard only, or scrolled away inside a list of its own.
        if (r.width <= 2 || r.height <= 2 || r.top >= b.bottom || r.bottom <= b.top) continue;
        const name = button.getAttribute('aria-label') || button.textContent?.trim() || button.tagName;
        if (!swipes(button) && (r.left < b.left - 1 || r.right > b.right + 1 || r.right > vw + 1 || r.left < -1)) out.push(`${name.slice(0, 60)} (${Math.round(r.left)} to ${Math.round(r.right)}, box ${Math.round(b.left)} to ${Math.round(b.right)})`);
        else if (button.scrollWidth > button.clientWidth + 1 && getComputedStyle(button).overflowX === 'hidden' && getComputedStyle(button).textOverflow !== 'ellipsis') out.push(`${name.slice(0, 60)} loses its end`);
      }
    }
    return out;
  }, inside);

for (const size of SIZES) {
  test.describe(`Screens on a ${size.name}`, () => {
    test.use({ viewport: size.viewport, hasTouch: size.hasTouch, isMobile: size.isMobile, colorScheme: size.theme });
    const theme = size.theme;

    for (const space of ['day', 'money', 'trip'] as const) {
      test(`a board of your own data (${space}): every tile is filled and whole, and nothing is asked of the server`, async ({ page, qa }) => {
        const asked: string[] = [];
        page.on('request', (r) => {
          if (new URL(r.url()).pathname.startsWith('/api')) asked.push(r.url());
        });
        await qa.open({ surface: 'app', scene: 'board-personal', theme, space });
        const tiles = page.getByRole('main').getByRole('article');
        await expect(tiles.first()).toBeVisible();
        await expect.poll(() => tiles.count()).toBeGreaterThanOrEqual(5);
        await expectFits(page);
        const seen = await tiles.evaluateAll((all) =>
          all.map((t) => {
            const r = t.getBoundingClientRect();
            return { name: t.getAttribute('aria-label') ?? '', width: r.width, right: r.right, words: (t.textContent ?? '').replace(t.querySelector('header')?.textContent ?? '', '').trim().length };
          })
        );
        for (const t of seen) {
          expect.soft(t.name, 'a tile says what it is').not.toBe('');
          expect.soft(t.words, `${t.name} shows its rows`).toBeGreaterThan(8);
          expect.soft(t.right, `${t.name} is on the screen`).toBeLessThanOrEqual(size.viewport.width + 1);
          expect.soft(t.width, `${t.name} is wide enough to read`).toBeGreaterThanOrEqual(150);
        }
        expect(await cutButtons(page, 'main article')).toEqual([]);
        expect(asked, 'a board of your own data reads nothing from the server').toEqual([]);
      });
    }

    test('a board of your own data: ticking a thing off counts at once', async ({ page, qa }) => {
      await qa.open({ surface: 'app', scene: 'board-personal', theme, space: 'day' });
      const box = page.getByRole('main').getByRole('checkbox', { name: /Book the dentist/ });
      await expect(box).not.toBeChecked();
      await box.click();
      await expect(page.getByRole('main').getByRole('checkbox', { name: /Book the dentist/ })).toBeChecked();
      await expectFits(page);
    });

    test('the Style page of a finished book: its own pages, whole, beside the look; then the looks to choose from', async ({ page, qa }) => {
      await qa.open({ surface: 'app', scene: 'style-page', theme });
      const wall = page.getByTestId('comic-wall');
      await expect(wall).toBeVisible();
      await expect
        .poll(() => wall.locator('img').evaluateAll((all) => all.length > 0 && all.every((i) => (i as HTMLImageElement).complete && (i as HTMLImageElement).naturalWidth > 0)), { message: 'every picture on the wall has loaded' })
        .toBe(true);
      const pictures = await wall.locator('img').evaluateAll((all) =>
        all.map((i) => {
          const r = i.getBoundingClientRect();
          const img = i as HTMLImageElement;
          return { name: img.alt, shape: r.width / r.height, own: img.naturalWidth / img.naturalHeight, right: r.right };
        })
      );
      // The wall holds as many whole pages as its room takes: the cover and a few on a phone, more beside the look.
      expect(pictures.length).toBeGreaterThanOrEqual(size.name === 'phone' ? 3 : 5);
      for (const p of pictures) {
        expect.soft(Math.abs(p.shape / p.own - 1), `${p.name} keeps its own shape`).toBeLessThan(0.06);
        expect.soft(p.right, `${p.name} is on the screen`).toBeLessThanOrEqual(size.viewport.width + 1);
      }
      await expect(page.getByText('out of date', { exact: false })).toHaveCount(0);
      await expectFits(page);
      expect(await cutButtons(page, 'main')).toEqual([]);

      await page.getByRole('button', { name: 'Change look', exact: true }).click();
      const gallery = page.getByTestId('look-gallery');
      await expect(gallery).toBeVisible();
      await expect.poll(() => gallery.getByRole('listitem').count()).toBeGreaterThanOrEqual(12);
      await expectFits(page);
      expect(await cutButtons(page, 'main')).toEqual([]);
      await page.getByRole('tab', { name: 'Lettering', exact: true }).click();
      await expect(page.getByRole('tabpanel')).toBeVisible();
      await expectFits(page);
      expect(await cutButtons(page, 'main')).toEqual([]);
    });

    for (const scene of ['chat-home', 'chat-home-new'] as const) {
      test(`Chat's start screen (${scene}): an idea fills the box with its first part picked out, and nothing is sent`, async ({ page, qa }) => {
        const asked: string[] = [];
        page.on('request', (r) => {
          if (new URL(r.url()).pathname.startsWith('/api')) asked.push(r.url());
        });
        await qa.open({ surface: 'app', scene, theme });
        const box = page.getByRole('textbox', { name: 'Message the model' });
        await expect(box).toBeInViewport();
        await expectFits(page);
        expect(await cutButtons(page, '[data-chat-empty]')).toEqual([]);
        await page.getByRole('button', { name: /^Plan a trip/ }).click();
        await expect(box).toHaveValue(/Plan a trip to \[place\]/);
        await expect.poll(() => box.evaluate((el) => (el as HTMLTextAreaElement).value.slice((el as HTMLTextAreaElement).selectionStart, (el as HTMLTextAreaElement).selectionEnd))).toBe('[place]');
        await expect(page.getByRole('button', { name: 'Send', exact: true })).toBeInViewport();
        await expectFits(page);
        expect(asked, 'opening the start screen asks the server for nothing').toEqual([]);
      });
    }

    test('a book of varied layouts reads from cover to last page: every page shows its art, inside the screen, in its own words', async ({ page, qa }) => {
      await qa.open({ surface: 'app', scene: 'reader-layouts', theme, page: 1 });
      const reader = page.getByTestId('immersive-reader');
      await expect(reader).toBeVisible();
      await reader.focus();
      const shown = () =>
        page.evaluate(() =>
          Array.from(document.querySelectorAll<HTMLElement>('[data-slot][data-visible="true"][aria-roledescription="page"]')).map((slot) => {
            const r = slot.getBoundingClientRect();
            const imgs = Array.from(slot.querySelectorAll('img'));
            return {
              id: slot.dataset.slot ?? '',
              art: imgs.some((i) => i.complete && i.naturalWidth > 0) || !!slot.querySelector('image'),
              inside: r.left >= -1 && r.right <= document.documentElement.clientWidth + 1 && r.top >= -1 && r.bottom <= window.innerHeight + 1,
              outside: Array.from(slot.querySelectorAll<HTMLElement>('[data-line-id]')).filter((w) => {
                const b = w.getBoundingClientRect();
                return b.left < r.left - 1 || b.right > r.right + 1 || b.top < r.top - 1 || b.bottom > r.bottom + 1;
              }).length
            };
          })
        );
      const read = new Set<string>();
      for (let turn = 0; turn < 14 && read.size < 12; turn += 1) {
        await expect.poll(async () => (await shown()).length > 0 && (await shown()).every((s) => s.art), { message: 'the page shows its art' }).toBe(true);
        const now = await shown();
        for (const s of now) {
          read.add(s.id);
          expect.soft(s.inside, `${s.id} is whole on the screen`).toBe(true);
          expect.soft(s.outside, `${s.id} keeps its words on the page`).toBe(0);
        }
        const before = now.map((s) => s.id).join();
        await page.keyboard.press('ArrowRight');
        if (read.size < 12) await expect.poll(async () => (await shown()).map((s) => s.id).join(), { message: 'the page turns' }).not.toBe(before);
      }
      expect(read.size, 'all twelve pages were read').toBe(12);
    });

    test('the page editor: each mode opens from the mode row with the page still in view', async ({ page, qa }) => {
      await qa.open({ surface: 'app', scene: 'page-editor', theme });
      const modes = page.getByRole('radiogroup', { name: 'Editing mode' });
      await expect(modes).toBeVisible();
      for (const name of ['Pictures', 'Words', 'Effects', 'Layout']) {
        await modes.getByRole('radio', { name }).click();
        await expect(modes.getByRole('radio', { name })).toBeChecked();
        await qa.settle(250);
        await expectFits(page);
        const sheet = await page.getByTestId('comic-page').first().boundingBox();
        expect(sheet, `${name}: the page is on the screen`).not.toBeNull();
        expect.soft(sheet!.width, `${name}: the page is large enough to work on`).toBeGreaterThanOrEqual(size.name === 'phone' ? 120 : 260);
        expect.soft(sheet!.y, `${name}: the page's top is in view`).toBeLessThan(size.viewport.height * 0.6);
        const row = await modes.boundingBox();
        expect.soft(row!.x, `${name}: the modes are whole on the screen`).toBeGreaterThanOrEqual(-1);
        expect.soft(row!.x + row!.width).toBeLessThanOrEqual(size.viewport.width + 1);
      }
    });
  });
}
