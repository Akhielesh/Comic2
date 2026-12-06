// @vitest-environment jsdom
// The one Style check card (style-from-drawings.md § Same hand) and its chat caller, on a synthetic comic, at 320, 768
// and 1440 wide: a phone wipes between "Your drawings" and page 1 with a swipe or a slider whose aria-valuetext says
// how much of each shows, the divider moving the way the thumb and the finger move (mirrored right to left; a
// cross-fade under reduced motion); a tablet and a desktop show both side by side. The check
// is words plus an icon; [Redraw page 1 closer · ≈x] sends the page's own quote and what drifted, [Keep going] is
// style_keep, [Change the look] opens Style for free; a governed person never reads a dollar; a failed tap says so.
import React from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_CAPS } from '../../../shared/comic/capabilities';
import type { ComicDoc, Page, QcStyle, RefAsset, StyleCheckCard as StyleCheckCardData } from '../../../shared/comic/doc';
import { makeSampleDoc } from '../board/__fixtures__/sampleDoc';
import { pageDrawUsd } from '../board/boardModel';
import { makeFakeStudio, resetUsageStatus, showDollarPrices, showUsagePrices, type FakeStudio } from '../conversation/testing/fixtures';
import { FormFactorProvider, formFactorFor } from '../mobile/useFormFactor';
import { compareValueText, StyleCheckCard } from './StyleCheckCard';
import { StyleCheckChatCard } from './StyleCheckChatCard';

beforeEach(showDollarPrices);
afterEach(() => {
  cleanup();
  resetUsageStatus();
  vi.unstubAllGlobals();
});

const drawing = (path: string, extra: Partial<RefAsset> = {}): RefAsset => ({ path, source: 'upload', at: 1, w: 800, h: 800, photo: false, ...extra });
const MISS: QcStyle = { fit: { score: 0.5, flags: ['thin_lines', 'shading'] }, sameHand: 0.4 };
const PASS: QcStyle = { fit: { score: 0.9, flags: [] }, sameHand: 0.85 };
const CARD: StyleCheckCardData = { type: 'style_check', id: 'card_sc', pageId: 'pg_1', rest: ['pg_2'], cover: true };

const comic = (style: QcStyle, verdict: 'miss' | 'pass' | 'kept' = 'miss', status: Page['render']['status'] = 'ready'): ComicDoc =>
  makeSampleDoc((d) => {
    d.style = { ...d.style, refs: [drawing('u/style/d1.png', { best: true }), drawing('u/style/d2.png')], lead: 'samples', strength: 'exact', pilot: { pageId: 'pg_1', verdict, at: 1 } };
    d.pages = d.pages.slice(0, 2).map((p, i) =>
      i === 0 ? { ...p, render: { ...p.render, status, asset: { path: 'u/proj/pages/p1.png', source: 'generated', at: 1 }, qc: { score: 0.8, issues: [], checkedAt: 1, style } } } : p
    );
  });

const studioFor = (doc: ComicDoc, extra: Partial<FakeStudio> = {}): FakeStudio => makeFakeStudio({ doc, caps: { ...DEFAULT_CAPS, styleSamples: true }, ...extra });

const at = (w: number, node: React.ReactElement) => render(<FormFactorProvider value={formFactorFor({ w, h: w < 600 ? 640 : 900, coarse: w < 1024 })}>{node}</FormFactorProvider>);

/** Reduced motion, as the system reports it. */
const reduceMotion = (on: boolean) =>
  vi.stubGlobal(
    'matchMedia',
    (query: string) => ({ matches: on && query.includes('reduce'), media: query, addEventListener: () => undefined, removeEventListener: () => undefined, addListener: () => undefined, removeListener: () => undefined }) as unknown as MediaQueryList
  );

describe('StyleCheckCard (the one card)', () => {
  it('says how much of each picture shows', () => {
    // The value is the divider's place from the start edge: all the way along, only the first picture shows.
    expect(compareValueText('Your drawings', 'Page 1', 100)).toBe('Your drawings only');
    expect(compareValueText('Your drawings', 'Page 1', 0)).toBe('Page 1 only');
    expect(compareValueText('Your drawings', 'Page 1', 40)).toBe('40% your drawings, 60% page 1');
  });

  it('phone: a wipe moved by the slider (a range with aria-valuetext) or a swipe', () => {
    reduceMotion(false);
    const { container } = render(
      <StyleCheckCard
        title="Your drawings ↔ Page 1"
        name="Your drawings beside page 1"
        left={{ label: 'Your drawings', src: 'https://cdn.test/d1.png', alt: 'One of your drawings' }}
        right={{ label: 'Page 1', src: 'https://cdn.test/p1.png', alt: 'Page 1 as it was drawn' }}
        layout="phone"
        check={{ tone: 'miss', text: 'Lines are thinner than yours; added shading; colours match.' }}
      />
    );
    const group = screen.getByRole('group', { name: 'Swipe between your drawings and page 1' });
    expect(group).toHaveAttribute('data-mode', 'wipe');
    const slider = within(group).getByRole('slider', { name: 'Compare your drawings and page 1' });
    expect(slider).toHaveAttribute('aria-valuetext', '50% your drawings, 50% page 1');
    const page = container.querySelectorAll<HTMLImageElement>('[data-slot="style-compare"] img')[1];
    const divider = () => container.querySelector<HTMLElement>('[data-slot="compare-divider"]');
    // The thumb moves right: so does the divider, and more of your drawings (left of it) shows.
    fireEvent.change(slider, { target: { value: '70' } });
    expect(slider).toHaveAttribute('aria-valuetext', '70% your drawings, 30% page 1');
    expect(divider()!.style.left).toBe('70%');
    expect(page.style.clipPath).toBe('inset(0 0 0 70%)');
    fireEvent.change(slider, { target: { value: '100' } });
    expect(slider).toHaveAttribute('aria-valuetext', 'Your drawings only');
    expect(page.style.clipPath).toBe('inset(0 0 0 100%)');
    expect(divider()).toBeNull();
    // A swipe puts the divider under the finger, and the slider follows.
    const pictures = container.querySelector<HTMLElement>('[data-slot="style-compare"] > div')!;
    pictures.getBoundingClientRect = () => ({ left: 0, top: 0, width: 200, height: 260, right: 200, bottom: 260, x: 0, y: 0, toJSON: () => ({}) });
    fireEvent.pointerDown(pictures, { pointerType: 'touch', clientX: 50, clientY: 10 });
    expect(slider).toHaveAttribute('aria-valuetext', '25% your drawings, 75% page 1');
    expect(divider()!.style.left).toBe('25%');
    // Both pictures are named for a screen reader even though the stack is drawn for the eye.
    expect(group.textContent).toContain('One of your drawings. Page 1 as it was drawn.');
    // The check is a word and an icon, never colour alone.
    expect(screen.getByRole('status')).toHaveTextContent('Lines are thinner than yours; added shading; colours match.');
  });

  it('phone under reduced motion: a cross-fade, nothing slides', () => {
    reduceMotion(true);
    const { container } = render(
      <StyleCheckCard
        title="t"
        name="n"
        left={{ label: 'Your drawings', src: 'a.png', alt: 'a' }}
        right={{ label: 'Page 1', src: 'b.png', alt: 'b' }}
        layout="phone"
        check={{ tone: 'pass', text: 'Same hand.' }}
      />
    );
    expect(screen.getByRole('group', { name: 'Swipe between your drawings and page 1' })).toHaveAttribute('data-mode', 'fade');
    fireEvent.change(screen.getByRole('slider'), { target: { value: '30' } });
    const page = container.querySelectorAll<HTMLImageElement>('[data-slot="style-compare"] img')[1];
    // 30% of your drawings: page 1 shows at 70%.
    expect(page.style.opacity).toBe('0.7');
    expect(page.style.clipPath).toBe('');
  });

  it('right to left: the first picture sits on the start (right) side and the divider still follows the thumb and the finger', () => {
    reduceMotion(false);
    const { container } = render(
      <div dir="rtl">
        <StyleCheckCard
          title="t"
          name="n"
          left={{ label: 'Your drawings', src: 'a.png', alt: 'a' }}
          right={{ label: 'Page 1', src: 'b.png', alt: 'b' }}
          layout="phone"
          check={{ tone: 'miss', text: 'Drifting.' }}
        />
      </div>
    );
    const slider = screen.getByRole('slider');
    fireEvent.change(slider, { target: { value: '30' } });
    const page = container.querySelectorAll<HTMLImageElement>('[data-slot="style-compare"] img')[1];
    // 30% from the right edge: the divider at 70% from the left, page 1 cut away on the right.
    expect(container.querySelector<HTMLElement>('[data-slot="compare-divider"]')!.style.left).toBe('70%');
    expect(page.style.clipPath).toBe('inset(0 30% 0 0)');
    const pictures = container.querySelector<HTMLElement>('[data-slot="style-compare"] > div')!;
    pictures.getBoundingClientRect = () => ({ left: 0, top: 0, width: 200, height: 260, right: 200, bottom: 260, x: 0, y: 0, toJSON: () => ({}) });
    // A finger 40 px from the left is 80% from the start (right) edge.
    fireEvent.pointerDown(pictures, { pointerType: 'touch', clientX: 40, clientY: 10 });
    expect(slider).toHaveAttribute('aria-valuetext', '80% your drawings, 20% page 1');
    expect(container.querySelector<HTMLElement>('[data-slot="compare-divider"]')!.style.left).toBe('20%');
  });
});

describe('StyleCheckChatCard (the conversation’s Style check)', () => {
  it.each([
    [320, 'phone'],
    [768, 'side'],
    [1440, 'side']
  ] as const)('at %i wide it shows the %s layout', (w, layout) => {
    const studio = studioFor(comic(MISS));
    const { container } = at(w, <StyleCheckChatCard card={CARD} studio={studio} />);
    const section = screen.getByRole('region', { name: 'Your drawings beside page 1' });
    expect(section).toHaveAttribute('data-layout', layout);
    expect(screen.getByRole('heading', { name: 'Your drawings ↔ Page 1' })).toBeInTheDocument();
    if (layout === 'phone') expect(screen.getByRole('slider', { name: 'Compare your drawings and page 1' })).toHaveAttribute('aria-valuetext', '50% your drawings, 50% page 1');
    else {
      expect(screen.queryByRole('slider')).toBeNull();
      expect(screen.getByRole('img', { name: 'One of your drawings, the one the check read' })).toHaveAttribute('src', 'https://cdn.test/u/style/d1.png');
      expect(screen.getByRole('img', { name: 'Page 1 as it was drawn' })).toBeInTheDocument();
    }
    // Every button fits: nothing wider than the card.
    expect(container.querySelector('[data-slot="style-check-card"]')?.className).toContain('min-w-0');
  });

  it('a miss: the drift in words and three buttons; Redraw sends the page’s quote and what drifted', async () => {
    const doc = comic(MISS);
    const studio = studioFor(doc);
    at(1440, <StyleCheckChatCard card={CARD} studio={studio} />);
    expect(screen.getByRole('status')).toHaveTextContent('Lines are thinner than yours; added shading; colours match.');
    const usd = pageDrawUsd(doc, 'pg_1', false);
    const redraw = screen.getByRole('button', { name: /^Redraw page 1 closer, about \$/ });
    expect(redraw.textContent).toMatch(/^Redraw page 1 closer · ≈\$/);
    await act(async () => {
      fireEvent.click(redraw);
    });
    expect(studio.act).toHaveBeenCalledWith({ type: 'render_pages', pageIds: ['pg_1'], force: true, includeCover: false, styleNote: ['thin_lines', 'shading'], quotedUsd: usd });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Keep going' }));
    });
    expect(studio.act).toHaveBeenLastCalledWith({ type: 'style_keep', pageId: 'pg_1' });
    fireEvent.click(screen.getByRole('button', { name: 'Change the look' }));
    expect(studio.runClientAction).toHaveBeenCalledWith({ type: 'open_tab', tab: 'style' });
    expect(screen.getByText('Keep going keeps page 1 as it is and draws the other page and the cover under the approval you already gave.')).toBeInTheDocument();
  });

  it('a failed tap says so; a governed person reads a share of their usage, never a dollar', async () => {
    showUsagePrices(2);
    const studio = studioFor(comic(MISS), { act: vi.fn(async () => ({ ok: false, gated: false, error: 'Your usage ran out.' })) as never });
    const { container } = at(320, <StyleCheckChatCard card={CARD} studio={studio} />);
    expect(container.textContent).not.toMatch(/\$/);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /^Redraw page 1 closer/ }));
    });
    expect(screen.getByRole('alert')).toHaveTextContent('Your usage ran out.');
  });

  it('while page 1 draws again the buttons wait; kept or passed with nothing waiting, the card has nothing left to ask', async () => {
    const { rerender } = at(1440, <StyleCheckChatCard card={CARD} studio={studioFor(comic(MISS, 'miss', 'rendering'))} />);
    expect(screen.getByRole('status')).toHaveTextContent('Drawing page 1 again, closer to your drawings…');
    expect(screen.getByRole('button', { name: 'Keep going' })).toBeDisabled();
    // Page 1 drawn again closer passes while the rest still waits: Keep going is the one way on (nothing runs alone).
    const passed = studioFor(comic(PASS, 'pass'));
    rerender(
      <FormFactorProvider value={formFactorFor({ w: 1440, h: 900 })}>
        <StyleCheckChatCard card={{ ...CARD, at: 5 }} studio={passed} />
      </FormFactorProvider>
    );
    expect(screen.getByRole('status')).toHaveTextContent('Page 1 now reads as the same hand as your drawings.');
    expect(screen.queryByRole('button', { name: /^Redraw/ })).toBeNull();
    expect(screen.getByText('The rest still waits for you: Keep going draws it.')).toBeInTheDocument();
    expect(screen.getByText('Keep going draws the other page and the cover under the approval you already gave.')).toBeInTheDocument();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Keep going' }));
    });
    expect(passed.act).toHaveBeenLastCalledWith({ type: 'style_keep', pageId: 'pg_1' });
    // Nothing of the rest waits any more: nothing to ask.
    rerender(
      <FormFactorProvider value={formFactorFor({ w: 1440, h: 900 })}>
        <StyleCheckChatCard card={{ ...CARD, rest: [], cover: false }} studio={studioFor(comic(PASS, 'pass'))} />
      </FormFactorProvider>
    );
    expect(screen.queryByRole('button')).toBeNull();
    rerender(
      <FormFactorProvider value={formFactorFor({ w: 1440, h: 900 })}>
        <StyleCheckChatCard card={CARD} studio={studioFor(comic(MISS, 'kept'))} />
      </FormFactorProvider>
    );
    expect(screen.queryByRole('button', { name: 'Keep going' })).toBeNull();
  });

  it('a plan of work that ended: one plain line, and nothing more to run from the card', () => {
    const doc = comic(MISS);
    doc.workPlan = { id: 'wp_1', status: 'declined' } as ComicDoc['workPlan'];
    at(1440, <StyleCheckChatCard card={{ ...CARD, planId: 'wp_1' }} studio={studioFor(doc)} />);
    expect(screen.getByText('The plan of work ended, so nothing more runs from here.')).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
  });
});
