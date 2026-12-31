// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChatArtifact, ProductFinderArtifact } from '../../../apiTypes';
import { savedFinder } from '../../../shared/products/keep';
import { SAMPLE_PRODUCTS } from '../gallery/productDemos';
import { ProductFinderCard } from './ProductFinderCard';
import { DensityProvider, LiveDataContext, type LiveDataApi } from './kit';
import { CardFrameProvider } from './kit/flow';
import { WidgetViewProvider } from './kit/viewState';
import { startChoices } from '../../../shared/products/rank';
import { keptChoices } from './products/choices';

const refreshArtifact = vi.hoisted(() => vi.fn());
vi.mock('../../../services/chatApi', () => ({ refreshArtifact }));

const NOW = Date.parse('2027-01-05T12:00:00Z');
const ago = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString();
/** The sample as if real shops had answered: its prices run out, and it asks again. */
const real = (minutes: number, over: Partial<ProductFinderArtifact> = {}): ProductFinderArtifact => ({
  ...SAMPLE_PRODUCTS.compare,
  id: 'real',
  products: SAMPLE_PRODUCTS.compare.products.map((p) => ({ ...p, ids: [`gid://shopify/p/${p.id}`] })),
  prices: { state: 'read', readAt: ago(minutes) },
  ...over
});
const answers = (prices: ProductFinderArtifact['prices'], price = 500): { artifacts: ChatArtifact[] } => {
  const d = real(0);
  return { artifacts: [{ type: 'product_finder', data: { ...d, pricesOnly: true, prices, products: d.products.map((p) => ({ ...p, offers: [{ ...p.offers[0], id: `new-${p.id}`, price }] })) } }] };
};

let width = 1000;
let looks: ((seen: boolean) => void)[] = [];
beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
  window.localStorage.clear();
  refreshArtifact.mockReset();
  width = 1000;
  looks = [];
  vi.stubGlobal('ResizeObserver', class {
    constructor(private tell: (e: unknown[]) => void) {}
    observe(target: Element) { this.tell([{ target, contentRect: { width, height: 400 }, borderBoxSize: [{ inlineSize: width, blockSize: 400 }], contentBoxSize: [{ inlineSize: width, blockSize: 400 }] }]); }
    unobserve() {}
    disconnect() {}
  });
  vi.stubGlobal('IntersectionObserver', class {
    constructor(private tell: (e: unknown[]) => void) {}
    observe(target: Element) { looks.push((isIntersecting) => this.tell([{ target, isIntersecting, intersectionRatio: isIntersecting ? 1 : 0 }])); }
    unobserve() {}
    disconnect() {}
  });
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() => ({ width, height: 400, top: 0, left: 0, right: width, bottom: 400, x: 0, y: 0, toJSON: () => ({}) }));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const show = (data: ProductFinderArtifact, { compact = false, live, showAll }: { compact?: boolean; live?: Partial<LiveDataApi>; showAll?: () => void } = {}) =>
  render(
    <LiveDataContext.Provider value={{ canRefresh: !!live, refreshing: false, refresh: async () => undefined, ...live }}>
      <WidgetViewProvider>
        <CardFrameProvider value={{ framed: true, inAnswer: true, edged: false, showAll }}>
          <DensityProvider value={compact ? 'compact' : 'detailed'}><ProductFinderCard data={data} /></DensityProvider>
        </CardFrameProvider>
      </WidgetViewProvider>
    </LiveDataContext.Provider>
  );
/** What a card says, with its hard spaces ("44 dB" stays on one line) read as spaces. */
const words = (el: Element | null | undefined) => (el?.textContent ?? '').replaceAll('\u00a0', ' ');
const inView = () => act(async () => looks.forEach((look) => look(true)));
const heads = () => within(screen.getByRole('table')).getAllByRole('columnheader').filter((h) => h.querySelector('button')).map((h) => words(h));
const slide = (name: RegExp, value: number) => fireEvent.change(screen.getByRole('slider', { name }), { target: { value: String(value) } });

describe('side by side', () => {
  it('leads with the best fit, says why and what the next one does better', () => {
    show(SAMPLE_PRODUCTS.compare);
    expect(heads()[0]).toContain('Halvor S5');
    // The Tamsin is behind the Nimbo: no page says if it has the third rack that was asked for.
    expect(screen.getByText(/^The Halvor S5 comes first: .*The Nimbo D40 costs \$120 less\.$/)).toBeTruthy();
  });
  it('moves the order and the sentence at once when what matters changes', () => {
    show(SAMPLE_PRODUCTS.compare);
    slide(/^Budget/, 1000);
    slide(/noise level matters/, 3);
    slide(/how much price matters/i, 0);
    slide(/water per cycle matters/, 0);
    expect(heads()[0]).toContain('Vestra Quiet 3');
    expect(screen.getByText(/^The Vestra Quiet 3 comes first/)).toBeTruthy();
    expect(refreshArtifact).not.toHaveBeenCalled();
  });
  it('says so when the budget is below every price', () => {
    show(SAMPLE_PRODUCTS.compare);
    slide(/^Budget/, 400);
    expect(screen.getAllByText(/over your budget/).length).toBeGreaterThanOrEqual(5);
    expect(screen.getByText(/^Nothing here is within \$400\.|^Each one misses something/)).toBeTruthy();
  });
  it('says what no page says, and that one recall list was not checked', () => {
    show(SAMPLE_PRODUCTS.compare);
    expect(screen.getAllByText('No page says').length).toBeGreaterThan(1);
    expect(screen.getByText('Not checked')).toBeTruthy();
    expect(screen.getByText('Not rated')).toBeTruthy();
  });
  it('opens a product, leaves it out and puts it back', () => {
    show(SAMPLE_PRODUCTS.compare);
    fireEvent.click(screen.getByRole('button', { name: /^Corin\s600/ }));
    const panel = screen.getByRole('region', { name: 'Corin 600' });
    expect(within(panel).getByText(/Check if this model is in it/)).toBeTruthy();
    expect(within(panel).getByRole('link', { name: /door latch/ }).getAttribute('href')).toBe('https://recalls.example/');
    fireEvent.click(within(panel).getByRole('button', { name: 'Leave out' }));
    expect(heads().join()).not.toContain('Corin');
    fireEvent.click(screen.getByRole('button', { name: 'Put back the Corin 600' }));
    expect(heads().join()).toContain('Corin');
  });
  it('keeps the choices for the next time the same need is asked', () => {
    const first = show(SAMPLE_PRODUCTS.compare);
    slide(/^Budget/, 600);
    fireEvent.click(screen.getByRole('button', { name: 'Pick this one' }));
    first.unmount();
    expect(keptChoices(SAMPLE_PRODUCTS.compare)).toMatchObject({ budget: 600, pick: expect.any(String) });
    show(SAMPLE_PRODUCTS.compare);
    expect(screen.getByRole('button', { name: 'Your pick' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('slider', { name: /^Budget/ }).getAttribute('aria-valuetext')).toBe('$600');
  });
  it('a new budget in the question wins over the one kept from an earlier question', () => {
    const d = SAMPLE_PRODUCTS.compare;
    const first = show(d);
    slide(/^Budget/, 600);
    fireEvent.click(screen.getByRole('button', { name: 'Pick this one' }));
    first.unmount();
    expect(keptChoices({ ...d, budget: 1_200 })).toMatchObject({ budget: 1_200, pick: expect.any(String) });
    expect(keptChoices({ ...d, used: !d.used }).used).toBe(!d.used);
    const must = d.needs.map((n) => ({ ...n, must: !n.must }));
    expect(keptChoices({ ...d, needs: must }).must).toEqual(startChoices({ ...d, needs: must }).must);
    expect(keptChoices(d)).toMatchObject({ budget: 600 });
  });
  it('says at every price which size it is for', () => {
    const [a, ...rest] = SAMPLE_PRODUCTS.compare.products;
    const d = { ...SAMPLE_PRODUCTS.compare, id: 'sized', products: [{ ...a, offers: [{ ...a.offers[0], option: 'Twin', others: true as const }] }, ...rest] };
    for (const [w, compact] of [[1000, false], [340, false], [340, true]] as const) {
      width = w;
      show(d, { compact });
      expect(screen.getAllByText(/Twin, others cost more/).length).toBeGreaterThan(0);
      cleanup();
    }
  });
  it('shows a figure nobody can rank without a slider for it', () => {
    const [n] = SAMPLE_PRODUCTS.compare.needs.filter((x) => x.kind === 'number');
    show({ ...SAMPLE_PRODUCTS.compare, id: 'open', needs: SAMPLE_PRODUCTS.compare.needs.map((x) => (x === n ? { ...x, better: undefined, limit: undefined, must: undefined } : x)) });
    expect(screen.getByText('For you to judge')).toBeTruthy();
    expect(screen.queryByRole('slider', { name: new RegExp(n.label, 'i') })).toBeNull();
  });
  it('names the shop on every offer, with a link, and never colours a price', () => {
    const { container } = show(SAMPLE_PRODUCTS.compare);
    expect(screen.getAllByRole('link', { name: /Example Appliances/ }).length).toBeGreaterThan(0);
    for (const el of container.querySelectorAll('*')) if (/^\$\d/.test(el.textContent ?? '') && !el.children.length) expect(el.className).not.toMatch(/hue|success|danger|warning|accent/);
  });
  it('finds others in place of what was left out, on a press', () => {
    const refresh = vi.fn(async () => undefined);
    show(SAMPLE_PRODUCTS.compare, { live: { canRefresh: true, refresh } });
    fireEvent.click(screen.getByRole('button', { name: 'Leave out' }));
    fireEvent.click(screen.getByRole('button', { name: 'Find others instead' }));
    expect(refresh).toHaveBeenCalledWith({ leave_out: ['Halvor S5'] });
  });
});

describe('a narrow card', () => {
  it('is a list that opens in place', () => {
    width = 360;
    show(SAMPLE_PRODUCTS.compare);
    expect(screen.queryByRole('table')).toBeNull();
    const row = screen.getByRole('button', { name: /^Nimbo D40/ });
    expect(row.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(row);
    expect(row.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByText(/Plastic tubs come out wet/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'What matters to you' }));
    expect(screen.getByRole('slider', { name: /third rack matters/ }).getAttribute('aria-valuetext')).toBe('Must have');
  });
});

describe('compact', () => {
  it('shows the best few with price and shop, and opens one in full', () => {
    const showAll = vi.fn();
    show(SAMPLE_PRODUCTS.compare, { compact: true, showAll });
    const items = within(screen.getByRole('list', { name: 'Best fit first' })).getAllByRole('listitem');
    expect(items).toHaveLength(4);
    expect(words(items[0])).toMatch(/Halvor S5.*\$649.*Example Appliances and 3 more/);
    fireEvent.click(within(items[1]).getByRole('button'));
    expect(showAll).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Compare all 5' }));
    expect(showAll).toHaveBeenCalledTimes(2);
  });
  it('slides the budget without opening', () => {
    show(SAMPLE_PRODUCTS.compare, { compact: true });
    slide(/^Budget/, 550);
    expect(words(within(screen.getByRole('list', { name: 'Best fit first' })).getAllByRole('listitem')[0])).toContain('Nimbo D40');
  });
  it('one product: whether the price they were given is a good one, and that no earlier prices are kept', () => {
    show(SAMPLE_PRODUCTS.single, { compact: true });
    expect(screen.getAllByText(/\$720/).length).toBeGreaterThan(0);
    expect(screen.getByText(/no price history/i)).toBeTruthy();
  });
});

describe('when something is missing', () => {
  it('shops that never answered: the comparison stands and no price is shown', () => {
    for (const compact of [true, false]) {
      const { container, unmount } = show(SAMPLE_PRODUCTS.noShops, { compact });
      expect(screen.getAllByText(/The shops are not answering, so there are no prices/)).toHaveLength(1);
      // The one amount left is the budget in the title.
      expect(words(container).replaceAll('Quiet dishwasher under $700', '')).not.toMatch(/\$\d/);
      expect(words(container)).toContain('42 dB');
      expect(screen.queryByRole('slider', { name: /^Budget/ })).toBeNull();
      unmount();
    }
    expect(refreshArtifact).not.toHaveBeenCalled();
  });
  it('nothing found is said, with what is missing', () => {
    show({ ...SAMPLE_PRODUCTS.compare, products: [], missing: ['No page about this answered.'] });
    expect(screen.getByText('No page about this answered.')).toBeTruthy();
  });
  it('a product with nothing but a name', () => {
    const bare = { id: 'bare', name: 'Bare One', ids: [], offers: [], specs: [], liked: [], disliked: [], pages: [] };
    for (const compact of [true, false]) {
      show({ ...SAMPLE_PRODUCTS.compare, id: `bare-${compact}`, needs: [], products: [bare] }, { compact });
      expect(screen.getAllByText('Bare One').length).toBeGreaterThan(0);
      cleanup();
    }
  });
});

describe('prices that may not be kept', () => {
  const saved = () => savedFinder(real(600));
  it('a saved card asks the shops when it is looked at, once, with the ids alone', async () => {
    refreshArtifact.mockResolvedValue(answers({ state: 'read', readAt: ago(0) }));
    show(saved());
    expect(screen.queryByText('$649')).toBeNull();
    expect(refreshArtifact).not.toHaveBeenCalled();
    await inView();
    expect(refreshArtifact).toHaveBeenCalledTimes(1);
    expect(refreshArtifact.mock.calls[0]).toEqual(['find_products', { need: 'prices', offers_for: real(0).products.flatMap((p) => p.ids), country: 'US' }]);
    await waitFor(() => expect(screen.getAllByText('$500').length).toBeGreaterThan(0));
  });
  it('asks by name for one the shops had not answered about, and for the size that was named', async () => {
    refreshArtifact.mockResolvedValue(answers({ state: 'read', readAt: ago(0) }));
    const d = saved();
    show({ ...d, sizes: ['bed:king'], products: d.products.map((p, i) => (i ? p : { ...p, ids: [], unasked: true as const })) });
    await inView();
    expect(refreshArtifact.mock.calls[0][1]).toEqual({ need: 'prices', offers_for: d.products.slice(1).flatMap((p) => p.ids), names_for: [d.products[0].name], sizes: ['bed:king'], country: 'US' });
  });
  it('when they do not answer it says from when the last prices were, and offers to ask again', async () => {
    refreshArtifact.mockRejectedValueOnce(new Error('down')).mockResolvedValue(answers({ state: 'read', readAt: ago(0) }));
    show(saved());
    await inView();
    await waitFor(() => expect(screen.getAllByText(/The shops are not answering\. The last prices were from/).length).toBeGreaterThan(0));
    expect(words(document.body)).toContain('42 dB');
    expect(words(document.body)).not.toContain('$649');
    fireEvent.click(screen.getAllByRole('button', { name: /Ask again/ })[0]);
    await waitFor(() => expect(screen.getAllByText('$500').length).toBeGreaterThan(0));
    expect(refreshArtifact).toHaveBeenCalledTimes(2);
  });
  it('an answer that says the shops are down is not taken for no offers', async () => {
    refreshArtifact.mockResolvedValue(answers({ state: 'down', readAt: ago(0), why: 'no answer in time' }));
    show(saved());
    await inView();
    await waitFor(() => expect(screen.getAllByText(/The shops are not answering/).length).toBeGreaterThan(0));
    expect(screen.queryByText('No offer right now')).toBeNull();
  });
  it('prices of eleven minutes ago are not drawn, those of nine minutes ago are and nobody is asked', async () => {
    const { unmount } = show(real(11));
    expect(words(document.body)).not.toContain('$649');
    unmount();
    show(real(9, { id: 'real-9' }));
    await inView();
    expect(screen.getAllByText('$649').length).toBeGreaterThan(0);
    expect(refreshArtifact).not.toHaveBeenCalled();
  });
});
