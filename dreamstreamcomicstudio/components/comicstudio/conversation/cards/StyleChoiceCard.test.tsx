// The looks card (docs/features/comic-studio-v4.md § Choosing a look): "Page 1 in 4 looks" at the book's shape, a tap
// opens a picture large and chooses nothing, a choice posts nothing and says so in one line with Undo, looks that did not
// come out are tried again as what they were, and other looks open the approval. Older sets (small samples, no page) keep
// working. Invented stories only.

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { DEFAULT_CAPS } from '../../../../shared/comic/capabilities';
import type { AssetRef, Card, ComicDoc, StyleOption } from '../../../../shared/comic/doc';
import type { DocOp } from '../../../../shared/comic/ops';
import { pageSigOf } from '../../../../shared/comic/keptLook';
import { quoteStyleOptions } from '../../board/boardModel';
import { costFormat } from '../cost';
import { makeFakeStudio, makeSampleDoc, resetUsageStatus, showDollarPrices, showUsagePrices } from '../testing/fixtures';
import { CardRenderer } from './CardRenderer';

beforeEach(showDollarPrices);
afterEach(resetUsageStatus);

const card: Card = { type: 'style_choice', id: 'card_s' };
const picture = (name: string): AssetRef => ({ path: `u/x/p/${name}.webp`, source: 'generated', at: 1, w: 1024, h: 1536 });
const NAMES = ['Noir ink', 'Webtoon', 'Ligne claire', 'Retro pop'];

/** Nothing drawn yet, page 1 written, and page 1 drawn in four looks. */
const pageDoc = (edit: (d: ComicDoc) => void = () => undefined): ComicDoc => {
  const doc = makeSampleDoc();
  doc.pages = doc.pages.map((p) => ({ ...p, render: { status: 'none', history: [] } }));
  const page = doc.pages[0];
  doc.style = {
    status: 'empty',
    refs: [],
    chosen: false,
    options: NAMES.map((name, i): StyleOption => ({ id: `lk_${i}`, name, spec: `${name} words`, pageId: page.id, pageSig: pageSigOf(doc, page), render: { status: 'ready', history: [], asset: picture(`look-${i}`), updatedAt: 1 } }))
  };
  edit(doc);
  return doc;
};
/** What the server commits for a choice, on the document. */
const choose = (doc: ComicDoc, i: number, keep = true): ComicDoc => {
  const o = doc.style.options[i];
  const next = { ...doc, style: { ...doc.style, status: 'locked' as const, name: o.name, spec: o.spec, board: o.render.asset, chosen: true } };
  if (keep) next.pages = doc.pages.map((p, n) => (n === 0 ? { ...p, render: { ...p.render, status: 'ready' as const, asset: o.render.asset } } : p));
  return next;
};
const pickEntry = (name: string) => ({ forward: [{ op: 'style', patch: { status: 'locked', name, chosen: true } } as DocOp], inverse: [], label: `look: ${name}` });

const show = (doc: ComicDoc, extra: Parameters<typeof makeFakeStudio>[0] = {}) => {
  const studio = makeFakeStudio({ doc, ...extra });
  const view = render(<CardRenderer card={card} studio={studio} />);
  return Object.assign(studio, view);
};
const openLook = async (name: string) => {
  fireEvent.click(screen.getByRole('button', { name: `See ${name} large` }));
  return screen.findByRole('dialog');
};

describe('page 1 in four looks', () => {
  it('names the page and the looks, at the book’s shape, and says the one used is not paid again', () => {
    const s = show(pageDoc());
    expect(screen.getByRole('region', { name: 'Page 1 in 4 looks' })).toBeInTheDocument();
    for (const name of NAMES) expect(screen.getByRole('button', { name: `See ${name} large` })).toHaveTextContent(name);
    expect(screen.getByText(/The one you use becomes page 1, so it isn't paid again\./)).toBeInTheDocument();
    expect(s.container.querySelector('ul')!.className).toMatch(/grid-cols-2 .*min-width:30rem\)\]:grid-cols-4/);
    expect(s.container.querySelector('li [style*="aspect-ratio"]')!.getAttribute('style')).toMatch(/aspect-ratio: 2 ?\/ ?3/);
    // One word for it, and nothing about how it works inside.
    expect(s.container.textContent).not.toMatch(/\b(lock|direction|option|board|test|preset|sheet|render)/i);
    expect(s.container.textContent).not.toContain('Nano');
  });

  it('looking chooses nothing: a tap opens the picture large, Next shows the one beside it, Use this look sends it', async () => {
    const studio = show(pageDoc());
    const viewer = await openLook('Webtoon');
    expect(within(viewer).getByText('Webtoon')).toBeInTheDocument();
    expect(studio.act).not.toHaveBeenCalled();
    fireEvent.click(within(viewer).getByRole('button', { name: 'Next picture' }));
    expect(within(viewer).getByText('Ligne claire')).toBeInTheDocument();
    expect(studio.act).not.toHaveBeenCalled();
    fireEvent.click(within(viewer).getByRole('button', { name: 'Use this look' }));
    await waitFor(() => expect(studio.act).toHaveBeenCalledWith({ type: 'pick_style', optionId: 'lk_2' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('a look that gets ready while another is open large never takes its place', async () => {
    const drawing = pageDoc((d) => (d.style.options[0].render = { status: 'rendering', history: [], updatedAt: Date.now() }));
    const studio = show(drawing);
    expect(within(await openLook('Webtoon')).getByText('Webtoon')).toBeInTheDocument();
    // The look before it arrives: the picture on the screen stays the one that was opened, and so does the choice.
    studio.rerender(<CardRenderer card={card} studio={{ ...studio, doc: pageDoc() }} />);
    const viewer = screen.getByRole('dialog');
    expect(within(viewer).getAllByRole('button', { name: /^Picture \d/, hidden: true })).toHaveLength(4);
    expect(within(viewer).getByText('Webtoon')).toBeInTheDocument();
    fireEvent.click(within(viewer).getByRole('button', { name: 'Use this look' }));
    await waitFor(() => expect(studio.act).toHaveBeenCalledWith({ type: 'pick_style', optionId: 'lk_1' }));
  });

  it('a choice says so in one line with Undo, and the next one rewrites that line', () => {
    const doc = pageDoc();
    let entries = [pickEntry('Noir ink')];
    const undoEntries = () => entries;
    const studio = show(choose(doc, 0), { undoEntries });
    const line = screen.getByRole('status');
    expect(line).toHaveTextContent("Your book now uses Noir ink · UndoThis picture is page 1 now, so it isn't paid again.");
    expect(screen.getByRole('button', { name: /^Noir ink, the look your book uses/ })).toBeInTheDocument();
    // The others stay open to compare.
    expect(screen.getByRole('button', { name: 'See Webtoon large' })).toBeInTheDocument();
    fireEvent.click(within(line).getByRole('button', { name: 'Undo' }));
    expect(studio.undo).toHaveBeenCalledTimes(1);
    entries = [pickEntry('Noir ink'), pickEntry('Webtoon')];
    studio.rerender(<CardRenderer card={card} studio={makeFakeStudio({ doc: choose(doc, 1), undoEntries })} />);
    expect(screen.getAllByRole('status')).toHaveLength(1);
    expect(screen.getByRole('status')).toHaveTextContent(/^Your book now uses Webtoon · Undo/);
  });

  it('no Undo that would take back something else, or after a reload', () => {
    const other = { forward: [{ op: 'page', id: 'pg_2', patch: { title: 'Rain' } } as DocOp], inverse: [], label: 'Page 2' };
    show(choose(pageDoc(), 0), { undoEntries: () => [pickEntry('Noir ink'), other] }).unmount();
    show(choose(pageDoc(), 0));
    expect(screen.getByRole('status')).toHaveTextContent('Your book now uses Noir ink');
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
  });

  it('a page whose words changed since is not the picture: the line says it gets drawn with the book', () => {
    show(choose(pageDoc(), 0, false));
    expect(screen.getByRole('status')).toHaveTextContent('Page 1 gets drawn with the book.');
  });

  it('one line of help before the choice; that faces may change is said after it, and only while it is true', () => {
    const words = 'Faces may change a little once we draw the characters.';
    const before = show(pageDoc());
    expect(before.container.querySelectorAll('p')).toHaveLength(1);
    expect(before.container.querySelector('p')).toHaveTextContent("Tap a picture to see it large. The one you use becomes page 1, so it isn't paid again.");
    expect(before.container.textContent).not.toContain('Faces');
    before.unmount();
    const after = show(choose(pageDoc(), 0));
    expect(screen.getByRole('status')).toHaveTextContent(`This picture is page 1 now, so it isn't paid again. ${words}`);
    expect(after.container.textContent).not.toContain('Tap a picture');
    after.unmount();
    // Everyone on the page has a picture of their own already, or the picture did not become the page: nothing to add.
    const drawn = pageDoc((d) => (d.cast = d.cast.map((c) => ({ ...c, sheet: { status: 'ready', history: [], asset: picture(c.id) } }))));
    show(choose(drawn, 0)).unmount();
    show(choose(pageDoc(), 0, false));
    expect(document.body.textContent).not.toContain('Faces');
  });

  it('with other pages drawn it asks once before anything is sent, and Keep changes nothing', async () => {
    const drawn = pageDoc((d) => {
      d.pages[1].render = { status: 'ready', history: [], asset: picture('p2') };
      d.style.name = 'Modern heroic';
    });
    const studio = show(drawn);
    const viewer = await openLook('Noir ink');
    fireEvent.click(within(viewer).getByRole('button', { name: 'Use this look' }));
    expect(studio.act).not.toHaveBeenCalled();
    const ask = await screen.findByRole('alertdialog', { name: 'Switch to Noir ink?' });
    expect(ask).toHaveTextContent('1 page keeps the look it was drawn in and reads as out of date. Nothing is drawn again until you ask.');
    fireEvent.click(within(ask).getByRole('button', { name: 'Keep Modern heroic' }));
    expect(studio.act).not.toHaveBeenCalled();
    // The large picture it was asked from is gone: the focus is back on that look, never lost.
    await waitFor(() => expect(screen.getByRole('button', { name: 'See Noir ink large' })).toHaveFocus());
    fireEvent.click(within(await openLook('Noir ink')).getByRole('button', { name: 'Use this look' }));
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Switch look' }));
    await waitFor(() => expect(studio.act).toHaveBeenCalledWith({ type: 'pick_style', optionId: 'lk_0' }));
  });

  it('other looks open the approval (a quote of 0 always asks) and name their price first', () => {
    const doc = pageDoc();
    const studio = show(doc);
    const more = screen.getByRole('button', { name: /^See 4 other looks/ });
    expect(more).toHaveTextContent(costFormat({ governed: false }).approx(quoteStyleOptions(doc, 4, false, true, undefined, 'page')));
    fireEvent.click(more);
    const action = studio.act.mock.calls[0][0] as { type: string; pageId: string; presetIds: string[]; quotedUsd: number };
    expect(action).toMatchObject({ type: 'render_style_options', pageId: doc.pages[0].id, quotedUsd: 0 });
    expect(action.presetIds).toHaveLength(4);
  });

  it('no other looks once the page is drawn: nothing would show the page as it is', () => {
    show(choose(pageDoc(), 0));
    expect(screen.queryByRole('button', { name: /other looks/ })).toBeNull();
  });

  it('while drawing: how many, no choice hint until a picture is there, no other looks', () => {
    show(pageDoc((d) => d.style.options.forEach((o) => (o.render = { status: 'rendering', history: [], updatedAt: Date.now() }))));
    expect(screen.getByText('Drawing 4 of 4')).toBeInTheDocument();
    expect(screen.queryByText(/Tap a picture/)).toBeNull();
    expect(screen.queryByRole('button', { name: /See .* large|other looks/ })).toBeNull();
  });

  it('looks that did not come out are tried again together, as that page, at the price of a page each', async () => {
    const doc = pageDoc((d) => [1, 3].forEach((i) => (d.style.options[i].render = { status: 'failed', history: [], error: 'busy (rate limited) 429', updatedAt: Date.now() })));
    const studio = show(doc);
    const usd = quoteStyleOptions(doc, 2, false, true, undefined, 'page');
    const again = screen.getByRole('button', { name: /^Try 2 looks again/ });
    // Nothing to open and nothing to choose in their places.
    expect(screen.queryByRole('button', { name: /^(See|Use the) (Webtoon|Retro pop)/ })).toBeNull();
    expect(again).toHaveTextContent(costFormat({ governed: false }).approx(usd));
    fireEvent.click(again);
    await waitFor(() =>
      expect(studio.act).toHaveBeenCalledWith({
        type: 'render_style_options',
        directions: [
          { name: 'Webtoon', spec: 'Webtoon words' },
          { name: 'Retro pop', spec: 'Retro pop words' }
        ],
        pageId: doc.pages[0].id,
        quotedUsd: usd
      })
    );
  });

  it('someone with a share of usage never reads dollars; a young creator never reads about paying', () => {
    showUsagePrices();
    const share = show(pageDoc());
    expect(share.container.textContent).not.toMatch(/[$¢]/);
    share.unmount();
    const young = show(pageDoc(), { caps: { ...DEFAULT_CAPS, youngCreator: true } });
    expect(young.container.textContent).toContain("becomes page 1, so it isn't drawn again");
    expect(young.container.textContent).not.toMatch(/\bpaid\b/);
  });

  it('a picture the content check holds back is not one to open or use', () => {
    show(pageDoc((d) => (d.style.options[0].render.asset = { ...picture('held'), safety: { quarantined: true, at: 1 } })));
    expect(screen.queryByRole('button', { name: 'See Noir ink large' })).toBeNull();
    expect(screen.getByRole('button', { name: 'See Webtoon large' })).toBeInTheDocument();
  });
});

describe('a picture over the comic’s rating', () => {
  const veiled = (edit: (d: ComicDoc) => void = () => undefined) =>
    pageDoc((d) => {
      d.brief.audience = 'kids 6-9';
      d.style.options[0].render.asset = { ...picture('look-0'), safety: { assessed: 'PG-13', by: 'check', at: 1 } };
      edit(d);
    });

  it('stays behind the veil: it never opens large, also not from the picture beside it, and only its own button uses it', async () => {
    const studio = show(veiled());
    expect(studio.container.querySelectorAll('[data-safety="over_rating"]')).toHaveLength(1);
    expect(screen.getByText('Noir ink')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'See Noir ink large' })).toBeNull();
    // The large view holds the other three only.
    const viewer = await openLook('Webtoon');
    expect(within(viewer).getAllByRole('button', { name: /^Picture \d/, hidden: true })).toHaveLength(3);
    expect(viewer.textContent).not.toContain('Noir ink');
    fireEvent.click(within(viewer).getByRole('button', { name: 'Close' }));
    // A look at it in its own place still chooses nothing.
    fireEvent.click(screen.getByRole('button', { name: 'Show' }));
    expect(screen.queryByRole('button', { name: 'See Noir ink large' })).toBeNull();
    expect(studio.act).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Use the Noir ink look' }));
    await waitFor(() => expect(studio.act).toHaveBeenCalledWith({ type: 'pick_style', optionId: 'lk_0' }));
  });

  it('held back while it is open large, it closes: neither it nor the picture beside it stays up', async () => {
    const studio = show(pageDoc((d) => (d.brief.audience = 'kids 6-9')));
    await openLook('Noir ink');
    studio.rerender(<CardRenderer card={card} studio={{ ...studio, doc: veiled() }} />);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(studio.act).not.toHaveBeenCalled();
  });

  it('is asked about like the others when pages are drawn, and reads as your look once it is', async () => {
    const studio = show(veiled((d) => (d.pages[1].render = { status: 'ready', history: [], asset: picture('p2') })));
    fireEvent.click(screen.getByRole('button', { name: 'Use the Noir ink look' }));
    expect(studio.act).not.toHaveBeenCalled();
    expect(await screen.findByRole('alertdialog', { name: 'Switch to Noir ink?' })).toBeInTheDocument();
    studio.unmount();
    show(choose(veiled(), 0));
    expect(screen.getByText('Your look')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Use the Noir ink look' })).toBeNull();
  });

  it('when every picture is behind the veil there is nothing to tap, so the card does not say so', () => {
    show(veiled((d) => d.style.options.forEach((o) => (o.render.asset = { ...o.render.asset!, safety: { assessed: 'PG-13', by: 'check', at: 1 } }))));
    expect(screen.queryByText(/Tap a picture/)).toBeNull();
    expect(screen.getAllByRole('button', { name: /^Use the .* look$/ })).toHaveLength(4);
  });
});

describe('older sets: small samples of one moment', () => {
  /** Three small samples (one ready, one drawing, one failed) and nothing else drawn. */
  const samplesDoc = (): ComicDoc => {
    const doc = makeSampleDoc();
    doc.pages = doc.pages.map((p) => ({ ...p, render: { status: 'none', history: [] } }));
    return doc;
  };

  it('reads as quick samples, and a tap opens one large; the choice is the same plain action', async () => {
    const studio = show(samplesDoc());
    expect(screen.getByRole('region', { name: '3 looks' })).toBeInTheDocument();
    expect(screen.getByText('Drawing 1 of 3')).toBeInTheDocument();
    const viewer = await openLook('Inky noir');
    fireEvent.click(within(viewer).getByRole('button', { name: 'Use this look' }));
    await waitFor(() => expect(studio.act).toHaveBeenCalledWith({ type: 'pick_style', optionId: 'opt_a' }));
  });

  it('one that failed waits for the ones still drawing, then is tried again from its own words at its own price', () => {
    const busy = show(samplesDoc());
    expect(screen.getByRole('button', { name: /^Try Retro again/ })).toBeDisabled();
    busy.unmount();
    const doc = samplesDoc();
    doc.style.options = doc.style.options.filter((o) => o.id !== 'opt_b');
    const studio = show(doc);
    fireEvent.click(screen.getByRole('button', { name: /^Try Retro again/ }));
    expect(studio.act).toHaveBeenCalledWith({ type: 'render_style_options', directions: [{ name: 'Retro', spec: 'Halftone' }], quotedUsd: quoteStyleOptions(doc, 1, false, true) });
  });

  it('three other samples: the quote holds the writer call that thinks of them', () => {
    const doc = samplesDoc();
    doc.style.options = doc.style.options.filter((o) => o.id === 'opt_a');
    const studio = show(doc);
    fireEvent.click(screen.getByRole('button', { name: /^See 3 other looks/ }));
    expect(studio.act).toHaveBeenCalledWith({ type: 'render_style_options', quotedUsd: quoteStyleOptions(doc, 3, false) });
  });

  it('only the newest set shows: samples drawn before page 1 in four looks are not mixed with it', () => {
    show(pageDoc((d) => d.style.options.unshift({ id: 'old', name: 'Pastel', spec: 'Soft', render: { status: 'ready', history: [], asset: picture('old') } })));
    expect(screen.getByRole('region', { name: 'Page 1 in 4 looks' })).toBeInTheDocument();
    expect(screen.queryByText('Pastel')).toBeNull();
  });

  it('looks that are gone say how to get new ones', () => {
    const doc = samplesDoc();
    doc.style = { ...doc.style, options: [] };
    show(doc);
    expect(screen.getByText(/These looks are gone\. Ask to see page 1 in 4 looks/)).toBeInTheDocument();
  });

  it('the person’s drawings lead: the choice says it replaces them', async () => {
    const doc = samplesDoc();
    doc.style = { ...doc.style, lead: 'samples', refs: [{ path: 'u/s/d1.png', source: 'upload', at: 1, w: 800, h: 800, photo: false }] };
    const studio = show(doc, { caps: { ...DEFAULT_CAPS, styleSamples: true } });
    fireEvent.click(within(await openLook('Inky noir')).getByRole('button', { name: 'Use this look' }));
    await waitFor(() => expect(studio.act).toHaveBeenCalledWith({ type: 'pick_style', optionId: 'opt_a', switchFrom: 'samples' }));
  });

  it('while the drawings lead, a look used before them is not the look: it is offered again', async () => {
    const doc = choose(pageDoc(), 1);
    doc.style = { ...doc.style, lead: 'samples', refs: [{ path: 'u/s/d1.png', source: 'upload', at: 1, w: 800, h: 800, photo: false }] };
    const studio = show(doc, { caps: { ...DEFAULT_CAPS, styleSamples: true } });
    expect(screen.queryByText(/Your book now uses/)).toBeNull();
    fireEvent.click(within(await openLook('Webtoon')).getByRole('button', { name: 'Use this look' }));
    const ask = screen.queryByRole('alertdialog');
    if (ask) fireEvent.click(within(ask).getByRole('button', { name: 'Switch look' }));
    await waitFor(() => expect(studio.act).toHaveBeenCalledWith({ type: 'pick_style', optionId: 'lk_1', switchFrom: 'samples' }));
  });

  it('a file whose small copy is broken still opens (no dead picture)', () => {
    const doc = samplesDoc();
    show(doc, { isUnsignable: vi.fn(() => false) });
    expect(screen.getByAltText('Inky noir')).toHaveAttribute('src', 'https://cdn.test/u/x/p/opt_a.webp');
  });
});
