// Where a page card's menu opens (ClipMenu: Cover actions, Page N actions, a filmstrip clip's menu). It is placed against
// the part of its card that shows on screen, on the side with room, and never taller than that room, so a tall card
// near the foot of the screen (the Board at the iPhone app's largest text size, or any desk-sized Board) never sends its
// menu past the bottom edge. jsdom lays nothing out: the anchor's box is its inline style, the menu's height the one the
// layout smoke measured for a page card's menu at the largest text size.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { FormFactorProvider, formFactorFor } from '../mobile/useFormFactor';
import { ClipMenu, clipMenuItems, type ClipMenuItem } from './ClipMenu';
import type { ClipVM } from './bookModel';

const VIEW = { width: 1280, height: 800 };
const DESK = formFactorFor({ w: VIEW.width, h: VIEW.height });
const MENU_H = 512;
/** PopSheet's gutter between a fixed popover and the screen's edge. */
const GUTTER = 12;

const clip = {
  key: 'page-1',
  kind: 'page',
  label: 'Page 1',
  status: 'drawn',
  plate: false,
  drawn: true,
  busy: false,
  versions: 1,
  spentUsd: 0,
  savedUsd: 0,
  mismatch: null,
  continuity: false,
  ratio: 0.7,
  blocked: false
} as unknown as ClipVM;
const items: ClipMenuItem[] = [
  { action: 'open', label: 'Open page', icon: null },
  { action: 'versions', label: 'Versions', icon: null }
];

const box = (left: number, top: number, width: number, height: number): DOMRect =>
  ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) }) as DOMRect;

const styleBox = (el: HTMLElement): DOMRect => box(parseFloat(el.style.left) || 0, parseFloat(el.style.top) || 0, parseFloat(el.style.width) || 0, parseFloat(el.style.height) || 0);

const realRect = HTMLElement.prototype.getBoundingClientRect;
const realInner = { w: window.innerWidth, h: window.innerHeight };

beforeEach(() => {
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: VIEW.width });
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: VIEW.height });
  HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
    return this.hasAttribute('data-clip-menu-anchor') ? styleBox(this) : realRect.call(this);
  };
  Object.defineProperty(HTMLElement.prototype, 'scrollHeight', {
    configurable: true,
    get(this: HTMLElement) {
      return this.getAttribute('data-sheet') === 'popover' ? MENU_H : 0;
    }
  });
});

afterEach(() => {
  cleanup();
  HTMLElement.prototype.getBoundingClientRect = realRect;
  delete (HTMLElement.prototype as unknown as Record<string, unknown>).scrollHeight;
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: realInner.w });
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: realInner.h });
});

const open = (anchor: DOMRect, onClose: () => void = () => undefined) =>
  render(
    <FormFactorProvider value={DESK}>
      <button type="button">The card behind</button>
      <ClipMenu open onClose={onClose} clip={clip} anchor={anchor} items={items} onAction={() => undefined} />
    </FormFactorProvider>
  );

/**
 * The placed menu: its top and the most it may grow to. PopSheet writes `min(<room>px, 560px)`, which jsdom's style
 * parser keeps as `calc(<room>px)` once it has folded the constants; both start with the room.
 */
const placed = () => {
  const sheet = screen.getByRole('dialog', { name: 'Page 1 actions' });
  const room = /(\d+(?:\.\d+)?)px/.exec(sheet.style.maxHeight);
  return { sheet, top: parseFloat(sheet.style.top), maxHeight: room ? Number(room[1]) : NaN };
};

describe('ClipMenu: the menu opens inside the screen', () => {
  it('a tall card whose foot runs past the bottom edge opens its menu above it, as tall as the room there', () => {
    // The Board at the largest text size, 1280 × 800: "Page 1 actions" on a card from y 300 to 847.
    open(box(974, 300, 272, 547));
    const { sheet, top, maxHeight } = placed();
    expect(sheet.style.opacity).toBe('');
    expect(top).toBe(GUTTER);
    expect(maxHeight).toBe(300 - 8 - GUTTER);
    expect(top + maxHeight).toBeLessThanOrEqual(300 - 8);
    expect(top + maxHeight).toBeLessThanOrEqual(VIEW.height - GUTTER);
  });

  it('a card high on the screen keeps its menu below it, capped to the room down to the bottom edge', () => {
    open(box(20, 100, 272, 200));
    const { top, maxHeight } = placed();
    expect(top).toBe(300 + 8);
    expect(maxHeight).toBe(VIEW.height - 300 - 8 - GUTTER);
    expect(top + maxHeight).toBeLessThanOrEqual(VIEW.height - GUTTER);
  });

  it('a card scrolled partly above the screen counts only the part that shows', () => {
    open(box(20, -200, 272, 450));
    const anchor = document.querySelector<HTMLElement>('[data-clip-menu-anchor]')!;
    expect(anchor.style.top).toBe('0px');
    expect(anchor.style.height).toBe('250px');
    const { top, maxHeight } = placed();
    expect(top).toBe(250 + 8);
    expect(top + maxHeight).toBeLessThanOrEqual(VIEW.height - GUTTER);
  });

  it('the anchor is empty, hidden from assistive tech and takes no taps: a tap on the card behind closes the menu', () => {
    const onClose = vi.fn();
    open(box(974, 300, 272, 547), onClose);
    const anchor = document.querySelector<HTMLElement>('[data-clip-menu-anchor]')!;
    expect(anchor.childElementCount).toBe(0);
    expect(anchor.getAttribute('aria-hidden')).toBe('true');
    expect(anchor.className).toContain('pointer-events-none');
    expect(anchor.contains(screen.getByRole('menu', { name: 'Page 1 actions' }))).toBe(false);
    fireEvent.pointerDown(screen.getByRole('button', { name: 'The card behind' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('the cover in its own menu', () => {
  const rows = (drawn: boolean) =>
    clipMenuItems({ ...clip, key: 'cover', kind: 'cover', label: 'Cover', drawn, versions: drawn ? 1 : 0 } as ClipVM, {
      redrawUsd: 0.07,
      coverUsd: 0.08,
      canMoveLeft: false,
      canMoveRight: false,
      canAddPage: true,
      pageCount: 4,
      price: (usd) => `≈ $${usd.toFixed(2)}`
    });

  it('has one name for making it, the same as on its card, with the price beside it', () => {
    expect(rows(false).find((i) => i.action === 'cover_redesign')).toMatchObject({ label: 'Make the cover', meta: '≈ $0.08' });
    expect(rows(true).find((i) => i.action === 'cover_redesign')).toMatchObject({ label: 'Make another cover', meta: '≈ $0.08' });
    expect([...rows(false), ...rows(true)].some((i) => /design|paint/i.test(i.label))).toBe(false);
  });
});
