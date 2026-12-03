// Chat's composer at the sizes its bugs were found at (fx-chatcompose), on the offline Chat scene (qa/app/scenes/chat.tsx).
// Phones (320×568, 360×740, 390×844, touch): the message box has a full-width row of its own, with Attach, the mic and
// Send on the row under it, every composer control owns a 44 px target, and the thread keeps room above the composer.
// A new chat (the chat-empty scene) at 320×568 and 852×393: the welcome starts inside the thread and scrolls.
// Wide screens (1440, 1920, 2560): the composer and the message column share one centred 768 px reading column, and a
// reply fills that column (beside its avatar) instead of 80 % of it; the person's own bubbles keep the 80 % cap.
import type { Page } from '@playwright/test';
import { test, expect } from './helpers/harness';

const BOX = 'textarea[aria-label="Message the model"]';

/**
 * Probes 21 px out on both axes and 15 px on the diagonals must land on the control (the layout smoke's hit-target rule).
 * The control is brought into view first: on a phone the toggles are one sideways-scrolling row, so a pill past its edge
 * is measured where a thumb meets it, after a swipe.
 */
const ownsTarget = (page: Page, selector: string) =>
  page.locator(selector).first().evaluate((el) => {
    el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    const r = el.getBoundingClientRect();
    return [[-21, 0], [21, 0], [0, -21], [0, 21], [-15, -15], [15, -15], [-15, 15], [15, 15]].every(([dx, dy]) => {
      const hit = document.elementFromPoint(r.x + r.width / 2 + dx, r.y + r.height / 2 + dy);
      return hit === el || (hit !== null && el.contains(hit));
    });
  });

for (const viewport of [{ width: 320, height: 568 }, { width: 360, height: 740 }, { width: 390, height: 844 }]) {
  test.describe(`Chat composer at ${viewport.width}×${viewport.height}`, () => {
    test.use({ viewport, hasTouch: true, isMobile: true });

    test('the message box gets the full width; tools and Send sit on a row under it; every control is 44 px', async ({ page, qa }) => {
      await qa.open({ surface: 'app', scene: 'chat', theme: 'light' });
      await expect(page.locator(BOX)).toBeVisible();
      const m = await page.evaluate((sel) => {
        const rect = (q: string) => document.querySelector(q)!.getBoundingClientRect();
        const box = rect(sel);
        const composer = document.querySelector('[data-chat-composer]')!;
        const cs = getComputedStyle(composer);
        return {
          box: { width: box.width, bottom: box.bottom },
          inner: composer.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight),
          sendTop: rect('button[aria-label="Send"]').top,
          attachTop: rect('button[aria-label="Attach files"]').top,
          // The thread's scroller (the reading column's parent).
          thread: (document.querySelector('[data-chat-column]')!.parentElement as HTMLElement).clientHeight,
          scrollWidth: document.documentElement.scrollWidth
        };
      }, BOX);
      // The squeeze was a 45–110 px box beside the tools: now the box spans the composer.
      expect(m.box.width, 'message box width').toBeGreaterThanOrEqual(m.inner - 2);
      expect(m.sendTop, 'Send sits under the box').toBeGreaterThanOrEqual(m.box.bottom - 1);
      expect(m.attachTop, 'Attach sits under the box').toBeGreaterThanOrEqual(m.box.bottom - 1);
      expect(m.scrollWidth, 'no sideways page scroll').toBeLessThanOrEqual(viewport.width + 1);
      // Even with a four-line draft, two attachments and four toggles, the thread keeps a readable band.
      expect(m.thread, 'the thread above the composer').toBeGreaterThanOrEqual(120);
      for (const sel of ['button[aria-label="Send"]', 'button[aria-label="Attach files"]', 'button[aria-label^="Remove "]', 'button[aria-pressed][title^="DreamStream"]']) {
        expect(await ownsTarget(page, sel), `${sel} owns a 44 px target`).toBe(true);
      }
    });
  });
}

// A new chat on a short screen (the chat-empty scene): the welcome is taller than the thread, so it must start at the
// thread's top and scroll. A centred fixed-height box put its overflow above the scroller, where no scroll reaches: the
// sparkle tile vanished and "Chat Studio" sat flush under the header.
for (const viewport of [{ width: 320, height: 568 }, { width: 852, height: 393 }]) {
  test.describe(`A new chat at ${viewport.width}×${viewport.height}`, () => {
    test.use({ viewport, hasTouch: true, isMobile: true });

    test('the whole welcome is in reach: its top at the top of the thread, its last control by scrolling', async ({ page, qa }) => {
      await qa.open({ surface: 'app', scene: 'chat-empty', theme: 'light' });
      await expect(page.locator(BOX)).toBeVisible();
      const m = await page.evaluate(() => {
        const welcome = document.querySelector('[data-chat-empty]') as HTMLElement;
        const scroller = document.querySelector('[data-chat-column]')!.parentElement as HTMLElement;
        scroller.scrollTop = 0;
        // The welcome's first child (the sparkle tile), not the welcome's own box: a fixed-height box stays in place
        // while what it centres spills out of its top.
        const tile = welcome.firstElementChild as HTMLElement;
        const top = { welcome: tile.getBoundingClientRect().top, scroller: scroller.getBoundingClientRect().top + scroller.clientTop };
        // The last control of the welcome, scrolled to the end of the thread.
        scroller.scrollTop = scroller.scrollHeight;
        const trigger = Array.from(welcome.querySelectorAll('button')).pop()!.getBoundingClientRect();
        const pane = scroller.getBoundingClientRect();
        return { top, trigger: { top: trigger.top, bottom: trigger.bottom }, pane: { top: pane.top, bottom: pane.bottom } };
      });
      expect(m.top.welcome, 'the welcome starts inside the thread, not above it').toBeGreaterThanOrEqual(m.top.scroller - 0.5);
      expect(m.trigger.bottom, '"Not sure which model?" is reachable').toBeLessThanOrEqual(m.pane.bottom + 0.5);
      expect(m.trigger.top).toBeGreaterThanOrEqual(m.pane.top - 0.5);
    });
  });
}

for (const viewport of [{ width: 1440, height: 900 }, { width: 1920, height: 1080 }, { width: 2560, height: 1440 }]) {
  test.describe(`Chat reading column at ${viewport.width}×${viewport.height}`, () => {
    test.use({ viewport });

    test('the composer and the message column share one centred 768 px column; replies fill it', async ({ page, qa }) => {
      await qa.open({ surface: 'app', scene: 'chat', theme: 'light' });
      await expect(page.locator(BOX)).toBeVisible();
      const m = await page.evaluate(() => {
        const r = (q: string) => document.querySelector(q)!.getBoundingClientRect();
        const c = r('[data-chat-composer]');
        const col = r('[data-chat-column]');
        // Each turn's message column (the avatar is its first child): assistant turns are flex-row, the person's reversed.
        const widest = (q: string) =>
          Math.max(0, ...Array.from(document.querySelectorAll(`[data-chat-column] > ${q} > :nth-child(2)`)).map((el) => el.getBoundingClientRect().width));
        return { composer: { x: c.x, width: c.width }, column: { x: col.x, width: col.width }, reply: widest('.flex-row'), mine: widest('.flex-row-reverse') };
      });
      // The scene's last reply is a long paragraph, so it wraps at its cap: the column less the avatar and its gap
      // (about 720 px), where 80 % of the column was 614 px.
      expect(m.reply, 'widest reply').toBeGreaterThanOrEqual(m.column.width - 60);
      expect(m.mine, 'widest own bubble').toBeLessThanOrEqual(m.column.width * 0.8 + 1);
      expect(m.composer.width).toBeLessThanOrEqual(768.5);
      expect(m.column.width).toBeLessThanOrEqual(768.5);
      expect(m.composer.width).toBeGreaterThan(700);
      // Centred on the same axis (the thread's scrollbar may shift it by a few px).
      expect(Math.abs(m.composer.x + m.composer.width / 2 - (m.column.x + m.column.width / 2))).toBeLessThan(12);
    });
  });
}
