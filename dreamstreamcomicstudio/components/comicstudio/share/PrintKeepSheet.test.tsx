// PUB-4: the Print & keep sheet. The trims' tiles behave as a radio group (one Tab stop, arrows move and choose); from
// the two-pane width "Check each page" is a heading, not a button that does nothing; a reader hears lettering near the
// edge as a fact, not an instruction; "Who is it for?" writes the same words fn-premiere writes and says truly where they
// go; the preview shows the page in its printed shape, never stretched; a phone (also on its side) gets the full-height
// sheet inside the safe areas with Download in a sticky footer.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { EDGE_WORD, type PagePrintFacts } from '../../../shared/comic/release/preflight';
import { fitArt, TRIM_SPECS, BLEED_IN } from '../../../shared/comic/release/print';
import { PRINT_WIDE_QUERY, PrintKeepPanel, PrintKeepSheet, READER_EDGE_WORD, TrimPreview } from './PrintKeepSheet';

const run = vi.fn(async () => 'Saved.');
/** Page 1 sits well inside; page 2 has a caption in the top-left corner, past the safe area. */
const facts: PagePrintFacts[] = [
  { n: 1, pxW: 2400, aspect: 2 / 3, boxes: [{ x: 0.3, y: 0.4, w: 0.3, h: 0.1 }] },
  { n: 2, pxW: 2400, aspect: 2 / 3, boxes: [{ x: 0, y: 0, w: 0.3, h: 0.08 }] }
];

let wideMatches = false;
const realMatchMedia = window.matchMedia;
beforeEach(() => {
  wideMatches = false;
  window.matchMedia = ((query: string) => ({
    matches: query === PRINT_WIDE_QUERY ? wideMatches : query.includes('prefers-reduced-motion'),
    media: query,
    onchange: null,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    addListener: () => undefined,
    removeListener: () => undefined,
    dispatchEvent: () => false
  })) as unknown as typeof window.matchMedia;
});
afterEach(() => {
  cleanup();
  window.matchMedia = realMatchMedia;
  run.mockClear();
});

describe('the tiles', () => {
  it('are one radio group with one Tab stop: the arrow keys move and choose, Home and End jump', () => {
    render(<PrintKeepPanel mode="owner" title="The Lantern Thief" facts={facts} run={run} link="https://comics.example/c/x" />);
    const group = screen.getByRole('radiogroup', { name: 'How to print it' });
    const radios = within(group).getAllByRole('radio');
    expect(radios.map((r) => r.getAttribute('tabindex'))).toEqual(['0', '-1', '-1']);
    radios[0].focus();
    fireEvent.keyDown(radios[0], { key: 'ArrowRight' });
    expect(radios[1]).toHaveAttribute('aria-checked', 'true');
    expect(document.activeElement).toBe(radios[1]);
    expect(radios.map((r) => r.getAttribute('tabindex'))).toEqual(['-1', '0', '-1']);
    fireEvent.keyDown(radios[1], { key: 'End' });
    expect(radios[2]).toHaveAttribute('aria-checked', 'true');
    fireEvent.keyDown(radios[2], { key: 'ArrowRight' }); // wraps
    expect(radios[0]).toHaveAttribute('aria-checked', 'true');
    fireEvent.keyDown(radios[0], { key: 'Home' });
    expect(radios[0]).toHaveAttribute('aria-checked', 'true');
  });
});

describe('the preflight', () => {
  it('on a phone it is a disclosure that opens; from the two-pane width it is a heading, never a dead button', () => {
    const { unmount } = render(<PrintKeepPanel mode="owner" title="T" facts={facts} initial="shop" run={run} />);
    const toggle = screen.getByRole('button', { name: /Check each page/ });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    unmount();
    render(<PrintKeepPanel mode="owner" title="T" facts={facts} initial="shop" run={run} wide />);
    expect(screen.queryByRole('button', { name: /Check each page/ })).toBeNull();
    expect(screen.getByRole('heading', { name: /Check each page/ })).toBeTruthy();
    expect(screen.getAllByText(EDGE_WORD)).toHaveLength(1);
    expect(screen.getByText('1 page needs a look')).toBeTruthy();
    // The list scrolls inside a long book, so the keyboard can reach it to scroll it (a Tab stop of its own).
    expect(screen.getByRole('list', { name: 'Each page as it will print' })).toHaveAttribute('tabindex', '0');
  });

  it('a reader hears lettering near the edge as a fact (they can’t move it), never the owner’s instruction', () => {
    render(<PrintKeepPanel mode="reader" title="T" facts={facts} initial="shop" run={run} wide />);
    expect(screen.queryByText(EDGE_WORD)).toBeNull();
    expect(screen.getAllByText(READER_EDGE_WORD)).toHaveLength(1);
    expect(screen.getByText('1 page has words near the edge')).toBeTruthy();
  });
});

describe('Who is it for?', () => {
  it('writes the dedication as fn-premiere does ("Grandma" is kept as "For Grandma") and says truly where it goes', () => {
    const onDedication = vi.fn();
    render(<PrintKeepPanel mode="owner" title="T" initial="keepsake" run={run} link="https://comics.example/c/x" onDedication={onDedication} />);
    const field = screen.getByLabelText('Who is it for?') as HTMLInputElement;
    fireEvent.change(field, { target: { value: '  Grandma ' } });
    fireEvent.blur(field);
    expect(onDedication).toHaveBeenCalledWith('For Grandma');
    expect(field.value).toBe('For Grandma');
    expect(screen.getByText(/inside the cover when people read it online/)).toBeTruthy();
    expect(screen.queryByText(/first page/)).toBeNull();
    // A sentence the person wrote is kept as written.
    fireEvent.change(field, { target: { value: 'To my brave little brother' } });
    fireEvent.blur(field);
    expect(onDedication).toHaveBeenLastCalledWith('To my brave little brother');
  });
});

describe('the preview', () => {
  const box = (el: Element) => ['x', 'y', 'width', 'height'].map((k) => Number(el.getAttribute(k)));
  it('draws a designed page on its paper with the art in the art’s own box, never stretched', () => {
    const live = { x: 0.08, y: 0.06, w: 0.84, h: 0.8 };
    const { container } = render(<TrimPreview trim="comic" url="blob:page" page={{ aspect: 0.66, live }} title="T" />);
    const paper = container.querySelector('[data-part="trim-preview-paper"]')!;
    const image = container.querySelector('image')!;
    const [px, py, pw, ph] = box(paper);
    const [ix, iy, iw, ih] = box(image);
    expect(image.getAttribute('preserveAspectRatio')).toBe('xMidYMid meet');
    expect(ix).toBeCloseTo(px + live.x * pw, 6);
    expect(iy).toBeCloseTo(py + live.y * ph, 6);
    expect(iw).toBeCloseTo(live.w * pw, 6);
    expect(ih).toBeCloseTo(live.h * ph, 6);
    // The paper is placed on the trim as the print file places the page.
    const t = TRIM_SPECS.comic;
    const fit = fitArt(0.66, 'comic');
    expect(px).toBeCloseTo(BLEED_IN + fit.x * t.w, 6);
    expect(pw).toBeCloseTo(fit.w * t.w, 6);
  });
  it('a plain page fills its own box, in its own shape', () => {
    const { container } = render(<TrimPreview trim="square" url="blob:page" page={{ aspect: 2 / 3 }} title="T" />);
    expect(container.querySelector('[data-part="trim-preview-paper"]')).toBeNull();
    const [, , iw, ih] = box(container.querySelector('image')!);
    expect(iw / ih).toBeCloseTo(2 / 3, 3);
  });
});

describe('the sheet', () => {
  it('a phone, upright or on its side, gets the full-height sheet inside the safe areas with a sticky Download', () => {
    render(<PrintKeepSheet open onClose={() => undefined} mode="owner" title="T" facts={facts} run={run} />);
    const sheet = document.querySelector('[data-part="print-keep"]') as HTMLElement;
    expect(sheet.dataset.layout).toBe('sheet');
    expect(sheet.className).toContain('pt-[max(1rem,var(--sa-top,0px))]');
    expect(sheet.className).toContain('pl-[max(1rem,var(--sa-left,0px))]');
    expect(sheet.className).toContain('pr-[max(1rem,var(--sa-right,0px))]');
    const footer = document.querySelector('[data-part="print-footer"]') as HTMLElement;
    expect(footer.className).toContain('sticky');
    expect(footer.className).not.toContain('sm:static');
    expect(document.querySelector('[data-part="trim-preview"]')).toBeNull();
  });
  it('two panes only with room both ways (768 wide and 600 tall); the footer then sits in the flow', () => {
    wideMatches = true;
    render(<PrintKeepSheet open onClose={() => undefined} mode="owner" title="T" facts={facts} run={run} previewUrl="blob:p" previewPage={{ aspect: 2 / 3 }} />);
    expect((document.querySelector('[data-part="print-keep"]') as HTMLElement).dataset.layout).toBe('wide');
    expect(document.querySelector('[data-part="trim-preview"]')).toBeTruthy();
    expect((document.querySelector('[data-part="print-footer"]') as HTMLElement).className).not.toContain('sticky');
    expect(PRINT_WIDE_QUERY).toBe('(min-width: 768px) and (min-height: 600px)');
  });
});
