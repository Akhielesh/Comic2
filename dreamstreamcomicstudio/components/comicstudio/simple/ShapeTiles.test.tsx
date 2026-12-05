// Shape tiles (KID-3, docs/features/simple-creation.md § The right book): two radiogroups (Length, Kind) whose tiles
// carry their reading minutes, a pick is one free format patch, the arrow keys move (mirrored right to left), and the
// tiles size to the screen (88 px at 320, 104 from 390, 128 on a tablet, 160 on a desktop; compact on a phone held
// sideways). Synthetic formats only.
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { DEFAULT_FORMAT, type Format } from '../../../shared/comic/doc';
import { FormFactorProvider, formFactorFor } from '../mobile/useFormFactor';
import { SHAPE_KINDS, ShapeTiles, shapeKindPatch, type ShapeTilesProps } from './ShapeTiles';

afterEach(cleanup);

const PHONE_320 = formFactorFor({ w: 320, h: 640, coarse: true });
const PHONE_390 = formFactorFor({ w: 390, h: 844, coarse: true });
const PHONE_SIDEWAYS = formFactorFor({ w: 844, h: 390, coarse: true });
const TABLET = formFactorFor({ w: 768, h: 1024, coarse: true });
const DESKTOP = formFactorFor({ w: 1440, h: 900, coarse: false });

const fmt = (patch: Partial<Format> = {}): Format => ({ ...DEFAULT_FORMAT, ...patch });

const renderAt = (ff: ReturnType<typeof formFactorFor>, props: Partial<ShapeTilesProps> = {}, dir: 'ltr' | 'rtl' = 'ltr') => {
  const onFormat = vi.fn();
  const utils = render(
    <FormFactorProvider value={ff}>
      <div dir={dir} style={{ direction: dir }}>
        <ShapeTiles format={fmt({ pageCount: 6 })} lengths={[4, 6, 8]} onFormat={onFormat} {...props} />
      </div>
    </FormFactorProvider>
  );
  return { ...utils, onFormat };
};

const lengthGroup = () => screen.getByRole('radiogroup', { name: 'Length' });
const kindGroup = () => screen.getByRole('radiogroup', { name: 'Kind' });

describe('ShapeTiles', () => {
  it('two radiogroups; every tile is named with its words and its reading minutes; the comic’s own length and kind are checked', () => {
    renderAt(DESKTOP);
    const lengths = within(lengthGroup()).getAllByRole('radio');
    expect(lengths.map((t) => t.getAttribute('aria-label'))).toEqual(['4 pages · about 3 minutes', '6 pages · about 4 minutes', '8 pages · about 6 minutes']);
    expect(within(lengthGroup()).getByRole('radio', { checked: true })).toHaveAccessibleName('6 pages · about 4 minutes');
    const kinds = within(kindGroup()).getAllByRole('radio');
    expect(kinds.map((t) => t.getAttribute('aria-label'))).toEqual([
      'Picture book · Big pictures · 6 pages, about 4 minutes',
      'Comic · Panels and balloons · 6 pages, about 4 minutes',
      'Manga · Reads right to left · 6 pages, about 4 minutes'
    ]);
    expect(within(kindGroup()).getByRole('radio', { checked: true })).toHaveAccessibleName(/^Comic/);
    // One tab stop per group: the checked tile.
    expect(lengths.filter((t) => t.tabIndex === 0)).toEqual([lengths[1]]);
    expect(kinds.filter((t) => t.tabIndex === 0)).toEqual([kinds[1]]);
  });

  it('a Length pick is one free page-count patch; the checked tile picks nothing', () => {
    const { onFormat } = renderAt(DESKTOP);
    fireEvent.click(within(lengthGroup()).getByRole('radio', { name: /^6 pages/ }));
    expect(onFormat).not.toHaveBeenCalled();
    fireEvent.click(within(lengthGroup()).getByRole('radio', { name: /^4 pages/ }));
    expect(onFormat).toHaveBeenCalledExactlyOnceWith({ pageCount: 4 });
  });

  it('a comic’s own length that is none of the three joins as its own tile, checked (a young creator’s 12)', () => {
    renderAt(DESKTOP, { format: fmt({ pageCount: 12 }) });
    const lengths = within(lengthGroup()).getAllByRole('radio');
    expect(lengths).toHaveLength(4);
    expect(within(lengthGroup()).getByRole('radio', { checked: true })).toHaveAccessibleName('12 pages · about 8 minutes');
  });

  it('a Kind pick: a picture book takes its 3:4 page; a manga reads right to left; leaving a manga goes back left to right', () => {
    const { onFormat } = renderAt(DESKTOP);
    fireEvent.click(within(kindGroup()).getByRole('radio', { name: /^Picture book/ }));
    expect(onFormat).toHaveBeenLastCalledWith({ kind: 'storybook', pageAspect: '3:4' });
    fireEvent.click(within(kindGroup()).getByRole('radio', { name: /^Manga/ }));
    expect(onFormat).toHaveBeenLastCalledWith({ kind: 'manga', readingDirection: 'rtl' });
    fireEvent.click(within(kindGroup()).getByRole('radio', { name: /^Comic/ }));
    expect(onFormat).toHaveBeenCalledTimes(2);

    expect(shapeKindPatch(fmt({ kind: 'manga', readingDirection: 'rtl' }), 'comic')).toEqual({ kind: 'comic', readingDirection: 'ltr' });
    expect(shapeKindPatch(fmt({ kind: 'storybook', pageAspect: '3:4' }), 'comic')).toEqual({ kind: 'comic', pageAspect: DEFAULT_FORMAT.pageAspect });
    expect(shapeKindPatch(fmt({ kind: 'manga' }), 'manga')).toEqual({});
    expect(SHAPE_KINDS.map((k) => k.kind)).toEqual(['storybook', 'comic', 'manga']);
  });

  it.each([
    ['a phone at 320', PHONE_320, '88'],
    ['a phone at 390', PHONE_390, '104'],
    ['a tablet at 768', TABLET, '128'],
    ['a desktop at 1440', DESKTOP, '160']
  ])('%s: tiles at %s px, three across', (_name, ff, px) => {
    const { container } = renderAt(ff);
    const root = container.querySelector('[data-shape-tiles]') as HTMLElement;
    expect(root).toHaveAttribute('data-tile-px', px);
    expect(root).not.toHaveAttribute('data-compact');
    for (const group of [lengthGroup(), kindGroup()]) expect(group.style.gridTemplateColumns).toBe(`repeat(3, minmax(0, ${px}px))`);
  });

  it('a phone held sideways: compact art, three across the full width, so both rows fit in one view', () => {
    const { container } = renderAt(PHONE_SIDEWAYS);
    const root = container.querySelector('[data-shape-tiles]') as HTMLElement;
    expect(root).toHaveAttribute('data-compact', 'true');
    expect(root).not.toHaveAttribute('data-tile-px');
    expect(kindGroup().style.gridTemplateColumns).toBe('repeat(3, minmax(0, 1fr))');
  });

  it.each([
    ['320', PHONE_320],
    ['768', TABLET],
    ['1440', DESKTOP]
  ])('the arrow keys move focus without picking, mirrored right to left (at %s)', (_w, ff) => {
    const ltr = renderAt(ff);
    let tiles = within(lengthGroup()).getAllByRole('radio');
    tiles[1].focus();
    fireEvent.keyDown(tiles[1], { key: 'ArrowRight' });
    expect(tiles[2]).toHaveFocus();
    fireEvent.keyDown(tiles[2], { key: 'Home' });
    expect(tiles[0]).toHaveFocus();
    fireEvent.keyDown(tiles[0], { key: 'End' });
    expect(tiles[2]).toHaveFocus();
    expect(ltr.onFormat).not.toHaveBeenCalled();
    ltr.unmount();

    const rtl = renderAt(ff, {}, 'rtl');
    tiles = within(lengthGroup()).getAllByRole('radio');
    tiles[1].focus();
    fireEvent.keyDown(tiles[1], { key: 'ArrowLeft' });
    expect(tiles[2]).toHaveFocus();
    fireEvent.keyDown(tiles[2], { key: 'ArrowRight' });
    expect(tiles[1]).toHaveFocus();
    expect(rtl.onFormat).not.toHaveBeenCalled();
  });

  it('the note under Length is in ink; More options says whether it is open and what it opens', () => {
    const onToggle = vi.fn();
    const { container, rerender, onFormat } = renderAt(DESKTOP, { note: 'About 6% of your usage to draw all 6.', more: { open: false, onToggle, controls: 'more-id' } });
    const note = screen.getByText('About 6% of your usage to draw all 6.');
    expect(note.className).toContain('text-[var(--ds-ink)]');
    expect(note.className).not.toMatch(/hue|accent|spark|success|warning/);
    const more = screen.getByRole('button', { name: 'More options' });
    expect(more).toHaveAttribute('aria-expanded', 'false');
    // The full panel is not in the page while collapsed, so the button names it only once it is open.
    expect(more).not.toHaveAttribute('aria-controls');
    fireEvent.click(more);
    expect(onToggle).toHaveBeenCalledTimes(1);
    rerender(
      <FormFactorProvider value={DESKTOP}>
        <ShapeTiles format={fmt({ pageCount: 6 })} lengths={[4, 6, 8]} onFormat={onFormat} more={{ open: true, onToggle, controls: 'more-id' }} />
      </FormFactorProvider>
    );
    expect(screen.getByRole('button', { name: 'Fewer options' })).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('button', { name: 'Fewer options' })).toHaveAttribute('aria-controls', 'more-id');
    expect(container.textContent).not.toMatch(/\$/);
  });
});
